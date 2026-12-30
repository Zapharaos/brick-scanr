package brickowl

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const csvHeader = "boid,current_min_new,current_min_used,current_average_new,current_average_used," +
	"6months_average_new,6months_average_used,2year_average_new,2year_average_used,current_total_lots_new,current_total_lots_used\n"

const testSets = "10,400,300,500,,,,,,3,2\n11,1,1,1,1,1,1,1,1,1,1\n12,1,1,1,1,1,1,1,1,1,1\n13,1,1,1,1,1,1,1,1,1,1\n15,1,1,1,1,1,1,1,1,1,1\n"

func TestParsePricesByColumnName(t *testing.T) {
	// Reordered columns, one we do not know, empty, zero and invalid values
	const file = "\ufeff\"current_average_used\",added_later,boid,current_total_lots_new,current_total_lots_used,current_min_new,current_min_used," +
		"current_average_new,6months_average_new,6months_average_used,2year_average_new,2year_average_used\r\n" +
		"0.2,x,357756-38,12,0,0.0341,,0.05,NaN,-1,Inf,abc\r\n" +
		",x,2,,,0,0.00001,,,,,\r\n"
	var rows []priceRow
	if err := parsePrices(strings.NewReader(file), func(row priceRow) error {
		rows = append(rows, row)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[0].boid != "357756-38" {
		t.Fatalf("rows: %+v", rows)
	}
	want := map[int]int64{0: 341, 2: 500, 3: 2000} // new min, new and used averages
	for i, value := range rows[0].prices {
		if w, known := want[i]; known != (value != nil) || known && *value != w {
			t.Errorf("%s: got %v, want %d", priceColumns[i], value, w)
		}
	}
	if lots := rows[0].lots; *lots[0] != 12 || *lots[1] != 0 {
		t.Errorf("lots: %d new, %d used", *lots[0], *lots[1])
	}
	if rows[1].prices != ([len(priceColumns)]amount{}) || rows[1].lots[0] != nil {
		t.Errorf("empty and zero prices must be unknown: %+v", rows[1])
	}

	for name, file := range map[string]string{
		"missing column":    "boid,current_min_new\n1,2\n",
		"duplicated column": strings.Replace(csvHeader, "current_min_used", "current_min_new,current_min_used", 1),
		"cut line":          csvHeader + "1,1,1,1,1,1,1,1,1,1,1\n2,1,1",
		"empty":             "",
	} {
		if err := parsePrices(strings.NewReader(file), func(priceRow) error { return nil }); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

// fakeBrickOwl serves the files, and counts the requests by path and type
type fakeBrickOwl struct {
	prices   map[string]string
	status   int
	cut      bool
	requests map[string]int
}

func (f *fakeBrickOwl) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.requests[r.URL.Path+r.URL.Query().Get("type")]++
	if f.status != 0 {
		w.Header().Set("Retry-After", "7200")
		w.WriteHeader(f.status)
		return
	}
	switch r.URL.Path {
	case "/catalog/price_history_bulk":
		body := csvHeader + f.prices[r.URL.Query().Get("type")]
		if f.cut {
			w.Header().Set("Content-Length", fmt.Sprint(len(body)+100))
		}
		_, _ = fmt.Fprint(w, body)
	case "/catalog/id_list":
		if r.URL.Query().Get("type") == "Set" {
			_, _ = fmt.Fprint(w, `{"boids":{"10":["75192-1"],"11":["75192-2"],"12":["6000"],"13":["7000-1"],"14":["7000-1"],"15":["8000","8000-2"],`+
				`"16":["7000"],"17":["9000-1","9000"],"18":["9000-1"],"19":["9100-1"],"20":["9100"]}}`)
		} else {
			_, _ = fmt.Fprint(w, `{"boids":{"20-1":["300121","4211398"]}}`)
		}
	case "/rates":
		_, _ = fmt.Fprint(w, `<e:Envelope xmlns:e="e" xmlns="ecb"><Cube><Cube time="2026-12-29"><Cube currency="USD" rate="1.2"/><Cube currency="GBP" rate="0.8"/></Cube></Cube></e:Envelope>`)
	}
}

func newTestService(t *testing.T, fake *fakeBrickOwl) *Service {
	t.Helper()
	fake.requests = map[string]int{}
	server := httptest.NewServer(fake)
	t.Cleanup(server.Close)
	store, err := openStore(filepath.Join(t.TempDir(), "sub", "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.db.Close() })
	return &Service{store: store, client: &client{httpClient: server.Client(), apiKey: "test", apiBaseURL: server.URL, ratesURL: server.URL + "/rates"}}
}

func (s *Service) one(t *testing.T, itemType ItemType, id, currency string) (Prices, Price) {
	t.Helper()
	prices, err := s.Prices(context.Background(), []Query{{Type: itemType, ID: id}}, currency)
	if err != nil {
		t.Fatal(err)
	}
	return prices, prices.Prices[0]
}

func (s *Service) historyDays(t *testing.T) (days int) {
	t.Helper()
	if err := s.store.db.QueryRow(`SELECT count(DISTINCT day) FROM history`).Scan(&days); err != nil {
		t.Fatal(err)
	}
	return days
}

func TestFailedDownloadKeepsPreviousData(t *testing.T) {
	ctx := context.Background()
	day1 := time.Date(2026, 1, 1, 6, 0, 0, 0, time.UTC)
	good := map[string]string{"set": testSets, "part": "20-1,0.05,,0.1,,,,,,9,0\n"}
	fake := &fakeBrickOwl{prices: good}
	s := newTestService(t, fake)
	s.refresh(ctx, day1)

	if _, price := s.one(t, ItemTypeSet, "75192-1", "GBP"); *price.AvgNew != 500 || price.AvgUsed != nil || price.Date != "2026-01-01" {
		t.Fatalf("first download: %+v", price)
	}

	// The same day is not downloaded again
	s.refresh(ctx, day1.Add(10*time.Hour))
	if n := fake.requests["/catalog/price_history_bulkset"]; n != 1 || s.historyDays(t) != 1 {
		t.Errorf("%d requests and %d days for the same day", n, s.historyDays(t))
	}

	// Every failure of the next days keeps the prices of the first one
	for i, breakIt := range []func(){
		func() { fake.prices = map[string]string{"set": "10,1,1,1,1,1,1,1,1,1,1\n"} }, // cut between two lines
		func() { fake.status = http.StatusInternalServerError },
		func() { fake.status, fake.cut = 0, true },
		func() {
			fake.cut, fake.prices = false, map[string]string{"set": "10,1,1,1,1,1,1,1,1,1,1\n11,1", "part": "bad"}
		},
	} {
		breakIt()
		s.refresh(ctx, day1.AddDate(0, 0, i+1))
		if _, price := s.one(t, ItemTypeSet, "75192-1", "GBP"); *price.AvgNew != 500 || price.Date != "2026-01-01" || s.historyDays(t) != 1 {
			t.Errorf("failure %d: %+v, %d days", i, price, s.historyDays(t))
		}
	}

	// The missed days stay a gap
	fake.prices = good
	s.refresh(ctx, day1.AddDate(0, 0, 5))
	if _, price := s.one(t, ItemTypeSet, "75192-1", "GBP"); price.Date != "2026-01-06" || s.historyDays(t) != 2 {
		t.Errorf("after the failures: %+v, %d days", price, s.historyDays(t))
	}
}

func TestLastingDropIsAccepted(t *testing.T) {
	ctx := context.Background()
	day1 := time.Date(2026, 1, 1, 6, 0, 0, 0, time.UTC)
	fake := &fakeBrickOwl{prices: map[string]string{"set": testSets, "part": "20-1,0.05,,0.1,,,,,,9,0\n"}}
	s := newTestService(t, fake)
	s.refresh(ctx, day1)
	fake.prices["set"] = "10,1,1,1,1,1,1,1,1,1,1\n10,9,,,,,,,,,\n" // the first row of an item wins
	for day, date := range []string{"2026-01-01", "2026-01-01", "2026-01-01", "2026-01-01", "2026-01-05"} {
		s.refresh(ctx, day1.AddDate(0, 0, day))
		if _, price := s.one(t, ItemTypeSet, "75192-1", "GBP"); price.Date != date {
			t.Errorf("day %d: prices of %s, want %s", day, price.Date, date)
		}
	}
	if _, price := s.one(t, ItemTypeSet, "75192-1", "GBP"); *price.MinNew != 1 || *price.AvgNew != 1 {
		t.Errorf("duplicated row: %+v", price)
	}

	// Same rule for the IDs, which are refreshed every 7 days
	ids := download{name: identifiersDownload(ItemTypeSet), everyDays: 7}
	small := map[string][]string{"10": {"75192-1"}}
	if err := s.store.saveIdentifiers(ctx, ids, ItemTypeSet, dayOf(day1)+9, small); err == nil {
		t.Error("a much smaller ID list was accepted")
	}
	if err := s.store.saveIdentifiers(ctx, ids, ItemTypeSet, dayOf(day1)+10, small); err != nil {
		t.Error(err)
	}
	if err := s.store.saveIdentifiers(ctx, ids, ItemTypeSet, dayOf(day1)+100, map[string][]string{"10": {" "}}); err == nil {
		t.Error("an empty ID list was accepted")
	}
}

func TestDownloadAttemptsAreLimited(t *testing.T) {
	fake := &fakeBrickOwl{status: http.StatusTooManyRequests}
	s := newTestService(t, fake)
	day := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	s.refresh(context.Background(), day)
	s.refresh(context.Background(), day.Add(90*time.Minute))
	if n := fake.requests["/catalog/price_history_bulkset"]; n != 1 {
		t.Errorf("%d requests before the end of Retry-After", n)
	}
	if prices, _ := s.Prices(context.Background(), []Query{{Type: ItemTypeSet, ID: "75192-1"}}, "EUR"); prices.Available {
		t.Error("prices are available before any download")
	}
	for hour := range 24 {
		s.refresh(context.Background(), day.Add(time.Duration(hour)*time.Hour))
		if n := fake.requests["/catalog/price_history_bulkset"]; hour == 11 && n != 2 {
			t.Errorf("%d requests at 11:00, the last one must wait", n)
		}
	}
	if n := fake.requests["/catalog/price_history_bulkset"] + fake.requests["/catalog/price_history_bulkpart"]; n != 6 {
		t.Errorf("%d requests in a day, want the 6 allowed", n)
	}
}

func TestPricesAreConvertedAndMatched(t *testing.T) {
	s := newTestService(t, &fakeBrickOwl{prices: map[string]string{"set": testSets, "part": "20-1,0.05,,0.1,,,,,,9,0\n"}})
	s.refresh(context.Background(), time.Now())

	for currency, want := range map[string]struct {
		code   string
		approx bool
		value  float64
	}{
		"GBP": {"GBP", false, 0.1},
		"EUR": {"EUR", true, 0.125},
		"USD": {"USD", true, 0.15},
		"KRW": {"GBP", false, 0.1}, // no rate
	} {
		prices, price := s.one(t, ItemTypePart, "300121", currency)
		if prices.Currency != want.code || prices.Approximate != want.approx || *price.AvgNew != want.value || price.MinUsed != nil {
			t.Errorf("%s: %+v, average %v", currency, prices, *price.AvgNew)
		}
	}

	for id, boid := range map[string]string{
		"75192-1": "10", "75192": "10", "75192-2": "11", // exact, then the first set of the number
		"6000-1": "12", "6000-2": "", // listed without a suffix
		"7000-1": "", "7000": "", // shared by two items, even if another one is listed without the suffix
		"9000-1": "", "9000": "",
		"9100-1": "19", "9100": "", // two items for the bare number
		"8000-1": "", "8000": "", // the item is the second set of this number
		"nope": "",
	} {
		want := ""
		if boid != "" {
			want = "https://www.brickowl.com/boid/" + boid
		}
		if _, price := s.one(t, ItemTypeSet, id, "GBP"); price.URL != want {
			t.Errorf("%s: got %q, want %q", id, price.URL, want)
		}
	}
}

func TestHistoryKeepsTheGaps(t *testing.T) {
	ctx := context.Background()
	day1 := time.Date(2025, 1, 1, 6, 0, 0, 0, time.UTC)
	fake := &fakeBrickOwl{}
	s := newTestService(t, fake)
	parts := func(rest string) string { return "21,,,1,1,,,,,1,1\n" + rest }
	for _, download := range []struct {
		day    int
		prices string
	}{
		{0, "20-1,,,0.1,0.4,,,,,1,1\n"},
		{366, "20-1,,,0.1,0.4,,,,,1,1\n"},
		// nothing is downloaded on day 367
		{368, ""}, // no price for this item
		{369, "20-1,,,0.2,,,,,,1,0\n"},
		{370, "the import of the parts fails\n"},
	} {
		fake.prices = map[string]string{"set": testSets, "part": parts(download.prices)}
		s.refresh(ctx, day1.AddDate(0, 0, download.day))
	}

	queries := []Query{{ItemTypePart, "300121"}, {ItemTypePart, "4211398"}, {ItemTypePart, "404"}, {ItemTypeSet, "7000-1"}, {ItemTypeSet, "75192"}}
	history, err := s.History(ctx, queries, "EUR")
	if err != nil {
		t.Fatal(err)
	}
	if !history.Available || history.Currency != "EUR" || !history.Approximate || len(history.Dates) != 5 ||
		history.Dates[0] != "2026-01-02" || history.Dates[4] != "2026-01-06" {
		t.Fatalf("%d days from %s: %+v", len(history.Dates), history.Dates[0], history)
	}
	last := func(prices []*float64) string {
		var text []string
		for _, price := range prices[len(prices)-4:] {
			if price == nil {
				text = append(text, "-")
			} else {
				text = append(text, fmt.Sprint(*price))
			}
		}
		return strings.Join(text, " ")
	}
	if parts, sets := history.Missed[ItemTypePart], history.Missed[ItemTypeSet]; fmt.Sprint(parts) != "[2026-01-03 2026-01-06]" || fmt.Sprint(sets) != "[2026-01-03]" {
		t.Errorf("missed: %s for the parts, %s for the sets", parts, sets)
	}
	for i, item := range history.Items {
		if item.Query != queries[i] {
			t.Errorf("item %d: %+v, want %+v", i, item.Query, queries[i])
		}
	}
	for _, item := range history.Items[:2] { // the same item under two IDs
		if len(item.New) != 5 || last(item.New) != "- - 0.25 -" || last(item.Used) != "- - - -" {
			t.Errorf("%s: new %s, used %s", item.ID, last(item.New), last(item.Used))
		}
	}
	for _, item := range history.Items[2:4] { // unknown, then ambiguous
		if item.New != nil || item.Used != nil {
			t.Errorf("%s has a history: %+v", item.ID, item)
		}
	}
	if set := history.Items[4]; last(set.New) != "- 625 625 625" || set.Used != nil {
		t.Errorf("%s: new %s, used %v", set.ID, last(set.New), set.Used)
	}
}

func TestSaturatedHistoriesDoNotBlockThePrices(t *testing.T) {
	s := newTestService(t, &fakeBrickOwl{prices: map[string]string{"set": testSets, "part": "20-1,0.05,,0.1,,,,,,9,0\n"}})
	s.refresh(context.Background(), time.Now())
	defer func(wait time.Duration) { historyWait = wait }(historyWait)
	historyWait = 10 * time.Millisecond
	for range cap(historySlots) {
		historySlots <- struct{}{}
	}
	queries := []Query{{ItemTypePart, "300121"}}
	if _, err := s.History(context.Background(), queries, "EUR"); !errors.Is(err, ErrBusy) {
		t.Errorf("saturated: %v, want ErrBusy", err)
	}
	if _, price := s.one(t, ItemTypePart, "300121", "EUR"); price.AvgNew == nil {
		t.Error("no price while the histories are saturated")
	}
	for range cap(historySlots) {
		<-historySlots
	}
	if _, err := s.History(context.Background(), queries, "EUR"); err != nil || len(historySlots) != 0 {
		t.Errorf("after the saturation: %v, %d slots used", err, len(historySlots))
	}
}

func TestDatabaseWithoutRecordedDays(t *testing.T) {
	path := filepath.Join(t.TempDir(), "test.db")
	old, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.db.Exec(`INSERT INTO item VALUES (1, 'set', '1'), (2, 'part', '2');
		INSERT INTO history VALUES (5, 1, 1, 1), (5, 2, 1, 1), (7, 1, 1, 1); DROP TABLE recorded`); err != nil {
		t.Fatal(err)
	}
	_ = old.db.Close()
	upgraded, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer upgraded.db.Close() //nolint:errcheck // end of the test
	days, first, last, err := upgraded.recordedDays(context.Background(), maxHistoryDays)
	if got := fmt.Sprint(days, first, last, err); got != "map[part:[5] set:[5 7]] 5 7 <nil>" {
		t.Error(got)
	}
}

func TestRatesFollowTheCurrency(t *testing.T) {
	s := newTestService(t, &fakeBrickOwl{prices: map[string]string{"set": testSets, "part": "20-1,0.05,,0.1,,,,,,9,0\n"}})
	s.refresh(context.Background(), time.Now())
	for currency, want := range map[string]string{
		"EUR": "map[GBP:0.8 USD:1.2]",
		"GBP": "map[EUR:1.25 USD:1.5]",
		"KRW": "map[EUR:1.25 USD:1.5]", // unknown: the prices are in GBP
	} {
		prices, _ := s.one(t, ItemTypePart, "300121", currency)
		for other, rate := range prices.Rates {
			prices.Rates[other] = math.Round(rate*1e6) / 1e6
		}
		if got := fmt.Sprint(prices.Rates); got != want {
			t.Errorf("%s: %s, want %s", currency, got, want)
		}
	}
	if _, err := s.store.db.Exec(`DELETE FROM rate`); err != nil {
		t.Fatal(err)
	}
	if prices, _ := s.one(t, ItemTypePart, "300121", "EUR"); prices.Currency != "GBP" || len(prices.Rates) != 0 {
		t.Errorf("without rates: %+v", prices)
	}
}
