package router

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/brickowl"
	"github.com/spf13/viper"
)

// From the daily download to the answer of the API, against a fake Brick Owl
func TestMarketplacePrices(t *testing.T) {
	viper.SetConfigFile("../../config/config.yaml")
	if err := viper.ReadInConfig(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(viper.Reset)

	post := func(path, body string, result any) int {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/marketplace/"+path, strings.NewReader(body))
		req.Header.Set("Accept-Language", "fr-FR")
		w := httptest.NewRecorder()
		New(nil, nil).Router.ServeHTTP(w, req)
		_ = json.Unmarshal(w.Body.Bytes(), result)
		return w.Code
	}
	request := func(body string) (status int, prices brickowl.Prices) {
		status = post("prices", body, &prices)
		return status, prices
	}
	requestHistory := func(body string) (status int, history brickowl.History) {
		status = post("history", body, &history)
		return status, history
	}
	const items = `{"items":[{"type":"part","id":"300121"},{"type":"set","id":"75192-1"},{"type":"part","id":"404"}]}`

	brickowl.Start(context.Background())()
	if status, prices := request(items); status != http.StatusOK || prices.Available {
		t.Fatalf("without an API key: %d, %+v", status, prices)
	}
	if status, history := requestHistory(items); status != http.StatusOK || history.Available {
		t.Fatalf("history without an API key: %d, %+v", status, history)
	}

	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.UserAgent(), "BrickScanr") || r.URL.Path != "/rates" && r.Header.Get("Authorization") != "Bearer test" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		switch r.URL.RequestURI() {
		case "/catalog/price_history_bulk?type=part", "/catalog/price_history_bulk?type=set":
			_, _ = fmt.Fprint(w, "boid,current_min_new,current_min_used,current_average_new,current_average_used,6months_average_new,6months_average_used,"+
				"2year_average_new,2year_average_used,current_total_lots_new,current_total_lots_used\n1-2,0.08,,0.4,,,,,,5,0\n")
		case "/catalog/id_list?type=Part&id_type=item_no":
			_, _ = fmt.Fprint(w, `{"boids":{"1-2":["300121"]}}`)
		case "/catalog/id_list?type=Set&id_type=set_number":
			_, _ = fmt.Fprint(w, `{"boids":{"1-2":["75192"]}}`)
		case "/rates":
			_, _ = fmt.Fprint(w, `<Envelope><Cube><Cube time="2026-12-29"><Cube currency="GBP" rate="0.8"/></Cube></Cube></Envelope>`)
		}
	}))
	defer fake.Close()
	viper.Set("api_clients.brickowl.api_key", "test")
	viper.Set("api_clients.brickowl.api_base_url", fake.URL)
	viper.Set("api_clients.ecb.rates_url", fake.URL+"/rates")
	viper.Set("marketplace.database_path", filepath.Join(t.TempDir(), "test.db"))
	ctx, cancel := context.WithCancel(context.Background())
	stop := brickowl.Start(ctx)
	defer func() { cancel(); stop() }()

	var prices brickowl.Prices
	for range 100 { // the rates come last
		if _, prices = request(items); prices.Currency == "EUR" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if prices.Currency != "EUR" || !prices.Approximate || len(prices.Prices) != 3 {
		t.Fatalf("got %+v", prices)
	}
	for _, price := range prices.Prices[:2] {
		if *price.MinNew != 0.1 || *price.AvgNew != 0.5 || price.MinUsed != nil || *price.LotsNew != 5 ||
			price.URL != "https://www.brickowl.com/boid/1-2" || price.Date != time.Now().UTC().Format(time.DateOnly) {
			t.Errorf("got %+v", price)
		}
	}
	if unknown := prices.Prices[2]; unknown.URL != "" || unknown.AvgNew != nil {
		t.Errorf("unknown item: %+v", unknown)
	}
	if status, history := requestHistory(items); status != http.StatusOK || history.Currency != "EUR" || len(history.Dates) != 1 ||
		len(history.Items) != 3 || *history.Items[0].New[0] != 0.5 || history.Items[0].Used != nil || history.Items[2].New != nil {
		t.Errorf("history: %d, %+v", status, history)
	}

	for _, body := range []string{"", "[]", `{"items":[]}`, `{"items":[{"type":"minifig","id":"1"}]}`, `{"items":[{"type":"set"}]}`,
		`{"items":[` + strings.Repeat(`{"type":"set","id":"1"},`, 1000) + `{"type":"set","id":"1"}]}`} {
		if status, _ := request(body); status != http.StatusBadRequest {
			t.Errorf("%.40s: status %d, want 400", body, status)
		}
		if status, _ := requestHistory(body); status != http.StatusBadRequest {
			t.Errorf("history of %.40s: status %d, want 400", body, status)
		}
	}
}
