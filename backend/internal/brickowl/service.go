// Package brickowl provides the marketplace prices of Brick Owl, from the files it publishes daily.
package brickowl

import (
	"context"
	"errors"
	"math"
	"net/url"
	"slices"
	"time"

	"github.com/spf13/viper"
	"go.uber.org/zap"
)

const (
	sourceCurrency = "GBP"

	// maxAttemptsPerDay is per type of item: Brick Owl allows 6 price files per day for the 2 types
	maxAttemptsPerDay = 3

	refreshInterval = 15 * time.Minute
	dateFormat      = "2006-01-02"
)

// Query identifies an item: a set number, or a LEGO element ID for a part
type Query struct {
	Type ItemType `json:"type"`
	ID   string   `json:"id" example:"75192-1"`
}

// Price holds the prices of an item, all in the currency of the response. A missing price is unknown.
type Price struct {
	Query

	// URL of the item page, which must be linked wherever its prices are shown
	URL string `json:"url,omitempty"`
	// Date of the prices (YYYY-MM-DD): the UTC day of their download, as the file gives none
	Date string `json:"date,omitempty"`

	MinNew    *float64 `json:"min_new,omitempty"`
	MinUsed   *float64 `json:"min_used,omitempty"`
	AvgNew    *float64 `json:"avg_new,omitempty"`
	AvgUsed   *float64 `json:"avg_used,omitempty"`
	Avg6mNew  *float64 `json:"avg_6m_new,omitempty"`
	Avg6mUsed *float64 `json:"avg_6m_used,omitempty"`
	Avg2yNew  *float64 `json:"avg_2y_new,omitempty"`
	Avg2yUsed *float64 `json:"avg_2y_used,omitempty"`
	LotsNew   *int64   `json:"lots_new,omitempty"`
	LotsUsed  *int64   `json:"lots_used,omitempty"`
}

// Prices is the answer to a list of queries, in the same order
type Prices struct {
	// Available is false when the marketplace prices are turned off, or not downloaded yet for the requested types
	Available bool `json:"available"`
	// Currency of all the prices: GBP when the rate of the requested one is not known
	Currency string `json:"currency,omitempty"`
	// Approximate is true when the prices were converted from GBP
	Approximate bool    `json:"approximate"`
	Prices      []Price `json:"prices"`
}

type download struct {
	name      string
	everyDays int64
	run       func(ctx context.Context, d download, day int64) error
}

// Service downloads the prices every day and serves them
type Service struct {
	client *client
	store  *store
}

var _globalService *Service

// S is used to access the global Service singleton, nil when the marketplace prices are turned off
func S() *Service {
	return _globalService
}

// Start sets the global service and refreshes its data until ctx is done. The returned function
// waits for the current refresh, then closes the database.
func Start(ctx context.Context) (stop func()) {
	client := newClient()
	if client.apiKey == "" {
		zap.L().Warn("Brick Owl API key is not configured; marketplace prices are turned off. " +
			"Set BRICK_SCANR_API_CLIENTS_BRICKOWL_API_KEY.")
		return func() {}
	}

	path := viper.GetString("marketplace.database_path")
	if path == "" {
		path = "data/marketplace.db"
	}
	store, err := openStore(path)
	if err != nil {
		zap.L().Error("Marketplace prices are turned off", zap.Error(err))
		return func() {}
	}

	service := &Service{client: client, store: store}
	_globalService = service
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(refreshInterval)
		defer ticker.Stop()
		for {
			service.refresh(ctx, time.Now())
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()

	return func() {
		<-done
		_globalService = nil
		if err := store.db.Close(); err != nil {
			zap.L().Error("Failed to close the marketplace database", zap.Error(err))
		}
	}
}

func pricesDownload(itemType ItemType) string { return "prices:" + string(itemType) }

func identifiersDownload(itemType ItemType) string { return "identifiers:" + string(itemType) }

// refresh makes the downloads that are due. Prices come first: a missed day cannot be recovered.
func (s *Service) refresh(ctx context.Context, now time.Time) {
	var downloads []download
	for _, itemType := range []ItemType{ItemTypeSet, ItemTypePart} {
		downloads = append(downloads, download{pricesDownload(itemType), 1, func(ctx context.Context, d download, day int64) error {
			count, err := s.store.savePrices(ctx, d, itemType, day, func(handle func(priceRow) error) error {
				return s.client.fetchPrices(ctx, itemType, handle)
			})
			if err == nil {
				zap.L().Info("Brick Owl prices updated", zap.String("type", string(itemType)), zap.Int("items", count))
			}
			return err
		}})
	}
	for _, itemType := range []ItemType{ItemTypeSet, ItemTypePart} {
		downloads = append(downloads, download{identifiersDownload(itemType), 7, func(ctx context.Context, d download, day int64) error {
			boids, err := s.client.fetchIdentifiers(ctx, itemType)
			if err != nil {
				return err
			}
			zap.L().Info("Brick Owl IDs downloaded", zap.String("type", string(itemType)), zap.Int("items", len(boids)))
			return s.store.saveIdentifiers(ctx, d, itemType, day, boids)
		}})
	}
	downloads = append(downloads, download{"rates", 1, func(ctx context.Context, d download, day int64) error {
		rates, err := s.client.fetchRates(ctx)
		if err != nil {
			return err
		}
		return s.store.saveRates(ctx, d.name, day, rates)
	}})

	for _, d := range downloads {
		due, err := s.store.startDownload(ctx, d, now)
		if err == nil && due {
			err = d.run(ctx, d, dayOf(now))
		}
		if ctx.Err() != nil {
			return
		}
		if err == nil {
			continue
		}
		zap.L().Error("Marketplace download failed, the previous data is kept", zap.String("download", d.name), zap.Error(err))
		var status *statusError
		if errors.As(err, &status) && status.retryAfter > 0 {
			// The quotas are reset every day, a longer delay cannot be right
			until := now.Add(min(status.retryAfter, 24*time.Hour))
			if err := s.store.postponeDownload(ctx, d.name, until); err != nil {
				zap.L().Error("Failed to postpone a marketplace download", zap.String("download", d.name), zap.Error(err))
			}
		}
	}
}

// Prices returns the current prices of the items, converted to a currency when its rate is known
func (s *Service) Prices(ctx context.Context, queries []Query, currency string) (Prices, error) {
	result := Prices{Available: true, Currency: currency, Approximate: true, Prices: make([]Price, len(queries))}
	rate, ok, err := s.store.rate(ctx, currency)
	if err != nil {
		return Prices{}, err
	}
	if !ok || currency == sourceCurrency {
		rate, result.Currency, result.Approximate = 1, sourceCurrency, false
	}

	dates := map[ItemType]string{}
	for _, itemType := range []ItemType{ItemTypeSet, ItemTypePart} {
		day, ok, err := s.store.day(ctx, pricesDownload(itemType))
		if err != nil {
			return Prices{}, err
		}
		_, mapped, err := s.store.day(ctx, identifiersDownload(itemType))
		if err != nil {
			return Prices{}, err
		}
		if ok && mapped {
			dates[itemType] = time.Unix(day*86400, 0).UTC().Format(dateFormat)
		}
	}
	// Prices cannot be found without the IDs. Saying "unknown" for every item would be misleading.
	if !slices.ContainsFunc(queries, func(query Query) bool { return dates[query.Type] != "" }) {
		return Prices{Prices: []Price{}}, nil
	}

	convert := func(value amount) *float64 {
		if value == nil {
			return nil
		}
		converted := math.Round(float64(*value)*rate) / priceScale
		return &converted
	}
	for i, query := range queries {
		row, err := s.store.price(ctx, query.Type, query.ID)
		if err != nil {
			return Prices{}, err
		}
		price := Price{Query: query}
		if row.boid != "" {
			p := row.prices
			price = Price{
				Query: query, URL: "https://www.brickowl.com/boid/" + url.PathEscape(row.boid), Date: dates[query.Type],
				MinNew: convert(p[0]), MinUsed: convert(p[1]), AvgNew: convert(p[2]), AvgUsed: convert(p[3]),
				Avg6mNew: convert(p[4]), Avg6mUsed: convert(p[5]), Avg2yNew: convert(p[6]), Avg2yUsed: convert(p[7]),
				LotsNew: row.lots[0], LotsUsed: row.lots[1],
			}
		}
		result.Prices[i] = price
	}
	return result, nil
}
