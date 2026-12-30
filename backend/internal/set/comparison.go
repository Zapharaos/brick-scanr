package set

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/brickowl"
	"github.com/Zapharaos/brick-scanr-backend/internal/utils"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
)

// Sources of a price. On equal prices, the first one is the cheapest.
const (
	sourcePickabrick = iota
	sourceNew
	sourceUsed
	sourceCount
)

const noSource = -1

// offer is the price of one unit at a source, or the total of a source. A nil amount is unknown, never 0.
type offer struct {
	amount   *float64
	currency string
	// soldOut is true when it is known that nobody sells it: its price is kept, but never wins
	soldOut bool
}

// comparison holds the prices of a part. The set page compares them in the same way: see price-comparison.service.ts
type comparison struct {
	offers   [sourceCount]offer
	cheapest int
	// date and url of the marketplace prices
	date, url string
}

// sourceTotal is the price of all the parts at a source, and the number of lines it does not include:
// those without a price, and those whose price is in another currency
type sourceTotal struct {
	offer
	missing, otherCurrency int
}

// elementIDs lists the known elements of a part, the main one first
func elementIDs(b Brick) (ids []string) {
	add := func(id string) {
		if id = strings.TrimSpace(id); id != "" && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	if b.ID != nil {
		add(string(b.ID.ElementID))
	}
	for _, id := range b.IDs {
		add(string(id.ElementID))
	}
	return ids
}

// MarketplaceQueries lists the distinct elements of the parts
func MarketplaceQueries(bricks []Brick) (queries []brickowl.Query) {
	seen := map[string]bool{}
	for _, b := range bricks {
		for _, id := range elementIDs(b) {
			if !seen[id] {
				seen[id] = true
				queries = append(queries, brickowl.Query{Type: brickowl.ItemTypePart, ID: id})
			}
		}
	}
	return queries
}

// comparePrices compares the prices of each part in the currency of the locale: the others are kept, but never win
func comparePrices(bricks []Brick, market brickowl.Prices, tag language.Tag) []comparison {
	unit, _ := currency.FromTag(tag)
	// Only the items known to the marketplace have a link
	known := map[string]brickowl.Price{}
	for _, price := range market.Prices {
		if price.URL != "" {
			known[price.ID] = price
		}
	}

	result := make([]comparison, len(bricks))
	for i, b := range bricks {
		c := comparison{cheapest: noSource}
		if b.Price.CentAmount > 0 && !b.Price.IsNotFound() {
			amount := float64(b.Price.CentAmount) / 100
			c.offers[sourcePickabrick] = offer{&amount, b.Price.CurrencyCode, b.Status == utils.StatusOutOfStock}
		}
		for _, id := range elementIDs(b) {
			price, ok := known[id]
			if !ok || (c.url != "" && price.AvgNew == nil && price.AvgUsed == nil) {
				continue
			}
			c.date, c.url = price.Date, price.URL
			c.offers[sourceNew] = offer{price.AvgNew, market.Currency, price.LotsNew != nil && *price.LotsNew == 0}
			c.offers[sourceUsed] = offer{price.AvgUsed, market.Currency, price.LotsUsed != nil && *price.LotsUsed == 0}
			if price.AvgNew != nil || price.AvgUsed != nil {
				break
			}
		}
		for source, o := range c.offers {
			if o.amount != nil && !o.soldOut && o.currency == unit.String() &&
				(c.cheapest == noSource || *o.amount < *c.offers[c.cheapest].amount) {
				c.cheapest = source
			}
		}
		result[i] = c
	}
	return result
}

// totalBySource adds up quantity x unit price for each source, in the currency of the locale only
func totalBySource(bricks []Brick, comparisons []comparison, tag language.Tag) (totals [sourceCount]sourceTotal) {
	unit, _ := currency.FromTag(tag)
	for source := range totals {
		total := &totals[source]
		for i, c := range comparisons {
			o := c.offers[source]
			if o.amount == nil {
				total.missing++
				continue
			}
			if o.currency != unit.String() {
				total.otherCurrency++
				continue
			}
			if total.amount == nil {
				total.offer = offer{amount: new(float64), currency: o.currency}
			}
			*total.amount += *o.amount * float64(bricks[i].Quantity)
		}
		if total.amount != nil {
			*total.amount = math.Round(*total.amount*10000) / 10000 // drops the noise of the additions
		}
	}
	return totals
}

// pickabrickDate returns the day a price was fetched, empty when it is unknown
func pickabrickDate(b Brick) string {
	if b.Price.FetchedAt == 0 {
		return ""
	}
	return time.UnixMilli(b.Price.FetchedAt).UTC().Format(time.DateOnly)
}
