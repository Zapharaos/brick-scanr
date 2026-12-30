package brickowl

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/throttle"
	"github.com/spf13/viper"
	"go.uber.org/zap"
)

// ItemType is the kind of catalog item, named as in the Brick Owl price files
type ItemType string

const (
	ItemTypeSet  ItemType = "set"
	ItemTypePart ItemType = "part"
)

const (
	// userAgent must be specific to the tool, as required by the Brick Owl API terms
	userAgent = "BrickScanr (+https://github.com/Zapharaos/brick-scanr)"

	// maxDownloadSize is far above the documented 50 MB, it only protects from an endless answer
	maxDownloadSize = 500 << 20

	// priceScale is the number of units stored per GBP: a part may cost less than a penny
	priceScale = 10_000
)

// amount is a price in 1/priceScale of GBP, nil when unknown
type amount = *int64

// priceRow holds the prices of an item, in the order of priceColumns
type priceRow struct {
	itemID sql.NullInt64 // only when read from the store
	boid   string
	prices [len(priceColumns)]amount
	lots   [len(lotColumns)]*int64
}

var (
	priceColumns = [...]string{
		"current_min_new", "current_min_used",
		"current_average_new", "current_average_used",
		"6months_average_new", "6months_average_used",
		"2year_average_new", "2year_average_used",
	}
	lotColumns = [...]string{"current_total_lots_new", "current_total_lots_used"}
)

// statusError is an unexpected answer, with the delay asked by the server if any
type statusError struct {
	status     int
	retryAfter time.Duration
}

func (e *statusError) Error() string { return fmt.Sprintf("unexpected status code: %d", e.status) }

// client downloads the Brick Owl files and the exchange rates of the European Central Bank.
// It never retries: the service spreads the attempts over the day, as few are allowed.
type client struct {
	httpClient *http.Client
	apiKey     string
	apiBaseURL string
	ratesURL   string
}

func newClient() *client {
	apiBaseURL := viper.GetString("api_clients.brickowl.api_base_url")
	if apiBaseURL == "" {
		apiBaseURL = "https://api.brickowl.com/v1"
	}
	ratesURL := viper.GetString("api_clients.ecb.rates_url")
	if ratesURL == "" {
		ratesURL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
	}
	return &client{
		httpClient: &http.Client{Timeout: 15 * time.Minute},
		apiKey:     strings.TrimSpace(viper.GetString("api_clients.brickowl.api_key")),
		apiBaseURL: strings.TrimRight(apiBaseURL, "/"),
		ratesURL:   ratesURL,
	}
}

func (c *client) get(ctx context.Context, requestURL, authorization string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("User-Agent", userAgent)
	if authorization != "" {
		req.Header.Set("Authorization", authorization)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch data: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close()
		return nil, &statusError{status: resp.StatusCode, retryAfter: throttle.ParseRetryAfter(resp)}
	}
	return http.MaxBytesReader(nil, resp.Body, maxDownloadSize), nil
}

// fetchPrices streams the prices of every item of a type to handle
func (c *client) fetchPrices(ctx context.Context, itemType ItemType, handle func(priceRow) error) error {
	body, err := c.get(ctx, c.apiBaseURL+"/catalog/price_history_bulk?type="+url.QueryEscape(string(itemType)), "Bearer "+c.apiKey)
	if err != nil {
		return err
	}
	defer func() { _ = body.Close() }()
	return parsePrices(body, handle)
}

// fetchIdentifiers returns the IDs (LEGO element IDs or set numbers) of every Brick Owl item (BOID) of a type
func (c *client) fetchIdentifiers(ctx context.Context, itemType ItemType) (map[string][]string, error) {
	query := "type=Part&id_type=item_no"
	if itemType == ItemTypeSet {
		query = "type=Set&id_type=set_number"
	}
	body, err := c.get(ctx, c.apiBaseURL+"/catalog/id_list?"+query, "Bearer "+c.apiKey)
	if err != nil {
		return nil, err
	}
	defer func() { _ = body.Close() }()

	var list struct {
		Boids map[string][]string `json:"boids"`
	}
	if err := json.NewDecoder(body).Decode(&list); err != nil {
		return nil, fmt.Errorf("failed to parse JSON response: %w", err)
	}
	if len(list.Boids) == 0 {
		return nil, errors.New("the ID list is empty")
	}
	return list.Boids, nil
}

// fetchRates returns the value of one euro in each currency
func (c *client) fetchRates(ctx context.Context) (map[string]float64, error) {
	body, err := c.get(ctx, c.ratesURL, "")
	if err != nil {
		return nil, err
	}
	defer func() { _ = body.Close() }()

	var envelope struct {
		Rates []struct {
			Currency string  `xml:"currency,attr"`
			Rate     float64 `xml:"rate,attr"`
		} `xml:"Cube>Cube>Cube"`
	}
	if err := xml.NewDecoder(body).Decode(&envelope); err != nil {
		return nil, fmt.Errorf("failed to parse XML response: %w", err)
	}
	rates := make(map[string]float64, len(envelope.Rates))
	for _, rate := range envelope.Rates {
		if rate.Rate > 0 && !math.IsInf(rate.Rate, 0) {
			rates[rate.Currency] = rate.Rate
		}
	}
	if rates[sourceCurrency] == 0 {
		return nil, fmt.Errorf("no %s rate in the answer", sourceCurrency)
	}
	return rates, nil
}

// parsePrices reads the CSV by column name: Brick Owl may add or reorder columns
func parsePrices(r io.Reader, handle func(priceRow) error) error {
	// The BOM must go first: before a quoted name, the CSV reader refuses it
	buffered := bufio.NewReader(r)
	if bom, _ := buffered.Peek(3); string(bom) == "\ufeff" {
		_, _ = buffered.Discard(3)
	}
	reader := csv.NewReader(buffered)
	reader.ReuseRecord = true
	header, err := reader.Read()
	if err != nil {
		return fmt.Errorf("failed to read the CSV header: %w", err)
	}
	index := make(map[string][]int, len(header))
	for i, name := range header {
		name = strings.TrimSpace(name)
		index[name] = append(index[name], i)
	}
	column := func(name string) int {
		if len(index[name]) != 1 {
			err = fmt.Errorf("CSV column %q found %d times, want 1", name, len(index[name]))
			return 0
		}
		return index[name][0]
	}
	boid := column("boid")
	var prices [len(priceColumns)]int
	for i, name := range priceColumns {
		prices[i] = column(name)
	}
	var lots [len(lotColumns)]int
	for i, name := range lotColumns {
		lots[i] = column(name)
	}
	if err != nil {
		return err
	}

	rejected := 0
	for {
		// A line cut short has fewer fields than the header, which is an error here
		record, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fmt.Errorf("failed to read the CSV: %w", err)
		}
		row := priceRow{boid: strings.Clone(strings.TrimSpace(record[boid]))}
		if row.boid == "" {
			rejected++
			continue
		}
		for i, col := range prices {
			value, ok := parseNumber(record[col], priceScale)
			if !ok {
				rejected++
			}
			// Also covers a price too low for our precision: unknown, never 0
			if value != nil && *value > 0 {
				row.prices[i] = value
			}
		}
		for i, col := range lots {
			var ok bool
			if row.lots[i], ok = parseNumber(record[col], 1); !ok {
				rejected++
			}
		}
		if err := handle(row); err != nil {
			return err
		}
	}
	if rejected > 0 {
		zap.L().Warn("Invalid values ignored in the Brick Owl prices", zap.Int("count", rejected))
	}
	return nil
}

// parseNumber returns the scaled value, nil when it is empty. It is not ok when the value is not a valid amount.
func parseNumber(s string, scale float64) (value *int64, ok bool) {
	s = strings.TrimSpace(s)
	if s == "" || strings.EqualFold(s, "null") {
		return nil, true
	}
	number, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(number) || number < 0 || number > 1e9 {
		return nil, false
	}
	scaled := int64(math.Round(number * scale))
	return &scaled, true
}
