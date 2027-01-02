package set

import (
	"math"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/brick"
	"github.com/Zapharaos/brick-scanr-backend/internal/brickowl"
	"github.com/Zapharaos/brick-scanr-backend/internal/utils"
	"github.com/Zapharaos/lingo"
	"golang.org/x/text/language"
)

func value(amount float64) *float64 { return &amount }

func testBrick(quantity, cents int, currency string, ids ...string) Brick {
	b := Brick{Inventory: brick.Inventory{Quantity: quantity}}
	for _, id := range ids {
		b.IDs = append(b.IDs, brick.ID{ElementID: brick.ElementID(id)})
	}
	b.Price = utils.Price{CentAmount: cents, CurrencyCode: currency, NotFound: cents == 0,
		FetchedAt: time.Date(2026, 1, 2, 3, 0, 0, 0, time.UTC).UnixMilli()}
	b.CalculateTotalPrice()
	return b
}

func withLots(price brickowl.Price, lots int64) brickowl.Price {
	price.LotsNew = &lots
	return price
}

func testMarket(currency string) brickowl.Prices {
	price := func(id string, avgNew, avgUsed *float64) brickowl.Price {
		return brickowl.Price{Query: brickowl.Query{Type: brickowl.ItemTypePart, ID: id}, AvgNew: avgNew, AvgUsed: avgUsed,
			Date: "2026-01-01", URL: "https://www.brickowl.com/boid/" + id}
	}
	return brickowl.Prices{Available: true, Currency: currency, Approximate: currency != "GBP", Prices: []brickowl.Price{
		price("1", value(0.0123), value(0.5)),
		price("2", nil, nil),
		price("3", nil, value(2)),
		withLots(price("5", value(0.5), nil), 2),
		withLots(price("6", value(0.2), nil), 0),
		{Query: brickowl.Query{Type: brickowl.ItemTypePart, ID: "4"}},
	}}
}

var testBricks = []Brick{
	testBrick(10, 10, "EUR", "1"),
	testBrick(2, 0, "", "2", "3"), // only known under its second element
	testBrick(3, 100, "EUR", "4"),
	testBrick(4, 0, "", ""), // no price anywhere
	outOfStock(testBrick(1, 10, "EUR", "5")),
	testBrick(1, 100, "EUR", "6"), // no lot left on Brick Owl
}

func outOfStock(b Brick) Brick {
	b.Status = utils.StatusOutOfStock
	return b
}

func TestCompareSources(t *testing.T) {
	if queries := MarketplaceQueries(append(testBricks, testBricks...)); len(queries) != 6 {
		t.Errorf("queries: %+v", queries)
	}

	for currency, want := range map[string][]int{
		"EUR": {sourceNew, sourceUsed, sourcePickabrick, noSource, sourceNew, sourcePickabrick},
		"GBP": {sourcePickabrick, noSource, sourcePickabrick, noSource, noSource, sourcePickabrick}, // no rate: never compared with euros
	} {
		comparisons := comparePrices(testBricks, testMarket(currency), language.MustParse("fr-FR"))
		for i, c := range comparisons {
			if c.cheapest != want[i] {
				t.Errorf("%s, line %d: cheapest source %d, want %d", currency, i, c.cheapest, want[i])
			}
		}
		for source, total := range totalBySource(testBricks, comparisons, language.MustParse("fr-FR")) {
			// The totals keep the prices that cannot be bought now, but only those in the currency of the locale
			wantAmount, wantOther := []float64{5.1, 0.823, 9}[source], 0
			if currency == "GBP" && source != sourcePickabrick {
				wantAmount, wantOther = 0, []int{0, 3, 2}[source]
			}
			amount := 0.0
			if total.amount != nil {
				amount = *total.amount
			}
			if math.Abs(amount-wantAmount) > 1e-9 || total.missing != []int{2, 3, 4}[source] || total.otherCurrency != wantOther {
				t.Errorf("%s, source %d: %v, %d missing, %d in another currency", currency, source, amount, total.missing, total.otherCurrency)
			}
		}
	}

	// Amounts in two currencies are never added
	mixed := []Brick{testBrick(1, 100, "EUR", "8"), testBrick(1, 100, "USD", "9")}
	total := totalBySource(mixed, comparePrices(mixed, brickowl.Prices{}, language.MustParse("fr-FR")), language.MustParse("fr-FR"))[sourcePickabrick]
	if *total.amount != 1 || total.currency != "EUR" || total.missing != 0 || total.otherCurrency != 1 {
		t.Errorf("mixed currencies: %v %s, %d missing, %d in another currency", *total.amount, total.currency, total.missing, total.otherCurrency)
	}
}

// Same results as Intl.NumberFormat in the pages
func TestAmountsAreFormattedLikeThePages(t *testing.T) {
	for amount, want := range map[float64]string{0.695: "$ 0.70", 0.705: "$ 0.71", 1.005: "$ 1.01", 0.0123: "$ 0.0123", 0.05: "$ 0.05", 1234.5: "$ 1,234.50"} {
		if got := utils.FormatAmount(amount, "USD", language.AmericanEnglish); got != want {
			t.Errorf("%v: got %q, want %q", amount, got, want)
		}
	}
	if got := (&utils.Price{CentAmount: 18400, CurrencyCode: "KRW"}).Formatted(language.Korean); got != "₩ 184.00" {
		t.Errorf("won: got %q", got)
	}
}

func TestExportColumns(t *testing.T) {
	tag := language.MustParse("en-US")
	service, err := lingo.NewI18n(tag, "../../config/translations", "active")
	if err != nil {
		t.Fatal(err)
	}
	lingo.SetLocalizerService(service)
	localizer, _, err := lingo.GetLocalizer(tag)
	if err != nil {
		t.Fatal(err)
	}

	bricks := []Brick{testBrick(10, 10, "USD", "1"), testBrick(2, 0, "", "3")}
	table := ExportBuildTable(Locale{Core: Core{Bricks: bricks}}, localizer, tag, testMarket("USD"))
	var labels, notices []string
	for _, column := range table.Columns {
		labels = append(labels, column.Label)
	}
	for _, label := range []string{"Pick-a-Brick - Unit price", "Pick-a-Brick - Price date", "Brick Owl - New, average", "Brick Owl - Used, average",
		"Brick Owl - Price date", "Cheapest source"} {
		if !slices.Contains(labels, label) {
			t.Errorf("no column %q in %q", label, labels)
		}
	}
	for _, row := range table.Data[len(bricks):] {
		if notice, ok := row["index"].(string); ok {
			notices = append(notices, notice)
		}
	}
	if text := strings.Join(notices, "\n"); !strings.Contains(text, "Shipping") || !strings.Contains(text, "cannot be compared") ||
		!strings.Contains(text, "https://www.brickowl.com") || !strings.Contains(text, "Approximate") {
		t.Errorf("notices: %q", text)
	}
	check := func(row map[string]interface{}, want map[string]interface{}) {
		t.Helper()
		for column, value := range want {
			if row[column] != value {
				t.Errorf("%s: got %q, want %q", column, row[column], value)
			}
		}
	}
	check(table.Data[0], map[string]interface{}{"brickowl-new": "≈ $ 0.0123", "brickowl-used": "≈ $ 0.50", "cheapest": "Brick Owl - New, average",
		"brickowl-date": "2026-01-01", "pickabrick-date": "2026-01-02", "brickowl-url": "https://www.brickowl.com/boid/1"})
	check(table.Data[1], map[string]interface{}{"unit-price": "-", "brickowl-new": "-", "cheapest": "Brick Owl - Used, average"})
	check(table.Data[3], map[string]interface{}{"total-price": "$ 1.00", "brickowl-new": "≈ $ 0.12", "brickowl-used": "≈ $ 9.00"})
	check(table.Data[4], map[string]interface{}{"total-price": 1, "brickowl-new": 1, "brickowl-used": 0})

	// Without marketplace prices: as before the comparison
	table = ExportBuildTable(Locale{Core: Core{Bricks: bricks}}, localizer, tag, brickowl.Prices{})
	labels = nil
	for _, column := range table.Columns {
		labels = append(labels, column.Label)
	}
	if want := []string{"Index", "Status", "Color", "Name", "Element", "Design", "Quantity", "Unit price", "Total price", "Lego.com"}; !slices.Equal(labels, want) {
		t.Errorf("columns: got %q, want %q", labels, want)
	}
	if len(table.Data) != len(bricks) {
		t.Errorf("%d rows, want %d", len(table.Data), len(bricks))
	}
	check(table.Data[0], map[string]interface{}{"unit-price": "$ 0.10", "total-price": "$ 1.00"})
}
