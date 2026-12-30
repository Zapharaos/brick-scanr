// Package brickowl provides the marketplace prices of Brick Owl, from the files it publishes daily.
package brickowl

import (
	"context"
	"errors"
	"maps"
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

	// maxHistoryDays keeps the size of an answer reasonable
	maxHistoryDays = 365
)

// ErrBusy tells that too many histories are being read
var ErrBusy = errors.New("too many histories are being read")

var (
	// historySlots leaves most of the database connections to the prices. Not a middleware: it would
	// hold a slot until the answer is sent, so that two slow clients would block everyone.
	historySlots = make(chan struct{}, 2)
	historyWait  = 5 * time.Second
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
	// Rates give the value of one unit of Currency in the other known currencies
	Rates map[string]float64 `json:"rates,omitempty"`
}

// ItemHistory holds one average price per date of the response, null when none was recorded.
// A condition without any recorded price is omitted.
type ItemHistory struct {
	Query
	New  []*float64 `json:"new,omitempty"`
	Used []*float64 `json:"used,omitempty"`
}

// History is the answer to a list of queries, in the same order
type History struct {
	// Available is false when the marketplace prices are turned off, or not downloaded yet for the requested types
	Available bool `json:"available"`
	// Currency of all the prices: GBP when the rate of the requested one is not known
	Currency string `json:"currency,omitempty"`
	// Approximate is true when the prices were converted from GBP, all with the current rate
	Approximate bool `json:"approximate"`
	// Dates (YYYY-MM-DD) are all the days from the first to the last recorded one, for the last 365 days at most
	Dates []string `json:"dates"`
	// Missed are the dates when nothing was recorded for a type. On the others, a null price means that no store sold the item.
	Missed map[ItemType][]string `json:"missed,omitempty"`
	Items  []ItemHistory         `json:"items"`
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

// conversion gives the prices in a currency, or in GBP when its rate is not known
type conversion struct {
	currency string
	rate     float64 // value of one GBP
	perUnit  map[string]float64
}

func (s *Service) conversion(ctx context.Context, currency string) (conversion, error) {
	rates, err := s.store.rates(ctx)
	if err != nil {
		return conversion{}, err
	}
	source := rates[sourceCurrency]
	if source == 0 {
		return conversion{currency: sourceCurrency, rate: 1}, nil
	}
	if rates[currency] == 0 {
		currency = sourceCurrency
	}
	c := conversion{currency: currency, rate: rates[currency] / source, perUnit: map[string]float64{}}
	for other, rate := range rates {
		if other != currency {
			c.perUnit[other] = rate / rates[currency]
		}
	}
	return c, nil
}

func (c conversion) apply(value amount) *float64 {
	if value == nil {
		return nil
	}
	converted := math.Round(float64(*value)*c.rate) / priceScale
	return &converted
}

func formatDay(day int64) string { return time.Unix(day*86400, 0).UTC().Format(dateFormat) }

// priceDates returns the date of the prices by type, without the types that are not downloaded yet
func (s *Service) priceDates(ctx context.Context) (map[ItemType]string, error) {
	dates := map[ItemType]string{}
	for _, itemType := range []ItemType{ItemTypeSet, ItemTypePart} {
		day, ok, err := s.store.day(ctx, pricesDownload(itemType))
		if err != nil {
			return nil, err
		}
		_, mapped, err := s.store.day(ctx, identifiersDownload(itemType))
		if err != nil {
			return nil, err
		}
		if ok && mapped {
			dates[itemType] = formatDay(day)
		}
	}
	return dates, nil
}

// anyAvailable is false when nothing is downloaded for the requested types. Prices cannot be found
// without the IDs: saying "unknown" for every item would be misleading.
func anyAvailable(queries []Query, dates map[ItemType]string) bool {
	return slices.ContainsFunc(queries, func(query Query) bool { return dates[query.Type] != "" })
}

// Prices returns the current prices of the items, converted to a currency when its rate is known
func (s *Service) Prices(ctx context.Context, queries []Query, currency string) (Prices, error) {
	conversion, err := s.conversion(ctx, currency)
	if err != nil {
		return Prices{}, err
	}
	dates, err := s.priceDates(ctx)
	if err != nil {
		return Prices{}, err
	}
	if !anyAvailable(queries, dates) {
		return Prices{Prices: []Price{}}, nil
	}

	result := Prices{Available: true, Currency: conversion.currency, Approximate: conversion.currency != sourceCurrency,
		Prices: make([]Price, len(queries)), Rates: conversion.perUnit}
	convert := conversion.apply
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

// History returns the average prices recorded for the items, day by day. All are converted with the
// current rate: the history then shows the changes of the prices, not those of the rates.
func (s *Service) History(ctx context.Context, queries []Query, currency string) (History, error) {
	select {
	case historySlots <- struct{}{}:
		defer func() { <-historySlots }()
	case <-time.After(historyWait):
		return History{}, ErrBusy
	case <-ctx.Done():
		return History{}, ctx.Err()
	}

	conversion, err := s.conversion(ctx, currency)
	if err != nil {
		return History{}, err
	}
	dates, err := s.priceDates(ctx)
	if err != nil {
		return History{}, err
	}
	if !anyAvailable(queries, dates) {
		return History{Dates: []string{}, Items: []ItemHistory{}}, nil
	}

	recorded, first, last, err := s.store.recordedDays(ctx, maxHistoryDays)
	if err != nil {
		return History{}, err
	}
	days := int(last - first + 1)
	result := History{Available: true, Currency: conversion.currency, Approximate: conversion.currency != sourceCurrency,
		Dates: make([]string, days), Missed: map[ItemType][]string{}, Items: make([]ItemHistory, len(queries))}
	for i := range result.Dates {
		day := first + int64(i)
		result.Dates[i] = formatDay(day)
		for _, itemType := range []ItemType{ItemTypeSet, ItemTypePart} {
			if !slices.Contains(recorded[itemType], day) {
				result.Missed[itemType] = append(result.Missed[itemType], result.Dates[i])
			}
		}
	}

	positions := map[int64][]int{} // the same item can be asked under two IDs
	for i, query := range queries {
		result.Items[i].Query = query
		row, err := s.store.price(ctx, query.Type, query.ID)
		if err != nil {
			return History{}, err
		}
		if row.itemID.Valid {
			positions[row.itemID.Int64] = append(positions[row.itemID.Int64], i)
		}
	}
	set := func(prices *[]*float64, day int64, value amount) {
		if value == nil {
			return
		}
		if *prices == nil {
			*prices = make([]*float64, days)
		}
		(*prices)[day-first] = conversion.apply(value)
	}
	err = s.store.history(ctx, slices.Sorted(maps.Keys(positions)), first, last, func(day, itemID int64, avgNew, avgUsed amount) {
		for _, i := range positions[itemID] {
			set(&result.Items[i].New, day, avgNew)
			set(&result.Items[i].Used, day, avgUsed)
		}
	})
	return result, err
}
