package utils

import (
	"math"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/lego"
	"github.com/Zapharaos/brick-scanr-backend/internal/pickabrick"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/message"
	"golang.org/x/text/number"
)

type Price struct {
	CentAmount   int    `json:"cent_amount"`
	CurrencyCode string `json:"currency_code"`
	FetchedAt    int64  `json:"fetchedAt"` // older cached prices are under FetchedAt, which is read too
	NotFound     bool
	ItemID       string
}

// IsZero checks if the price is zero or not found
func (p *Price) IsZero() bool {
	return p == nil || (p.CentAmount == 0 && !p.NotFound)
}

// IsNotFound checks if the price is found
func (p *Price) IsNotFound() bool {
	return p != nil && p.NotFound
}

// IsOutdated checks if the price is outdated based on the provided TTL duration
func (p *Price) IsOutdated(ttl time.Duration) bool {
	return time.Since(time.UnixMilli(p.FetchedAt)) > ttl
}

// IsValid checks if the price is valid and up-to-date based on the provided TTL duration
func (p *Price) IsValid(ttl time.Duration) bool {
	return !p.IsZero() && !p.IsOutdated(ttl)
}

// IsLower checks if the price is lower than the provided centAmount
func (p *Price) IsLower(centAmount int) bool {
	return p.CentAmount < centAmount
}

// Formatted returns a formatted string representation of the price
func (p *Price) Formatted(tag language.Tag) string {
	// If the price is zero or not found, return a placeholder (e.g., "-")
	if p.IsZero() || p.IsNotFound() {
		return "-"
	}

	// Default if no tag provided
	if tag == (language.Tag{}) {
		tag = GetLocale()
	}

	return FormatAmount(float64(p.CentAmount)/100, p.CurrencyCode, tag)
}

// FormatAmount formats an amount of 4 decimals at most, like the pages do: lower than a cent, it must not read as 0
func FormatAmount(amount float64, currencyCode string, tag language.Tag) string {
	var symbol interface{} = currencyCode
	if unit, err := currency.ParseISO(currencyCode); err == nil {
		symbol = currency.Symbol(unit)
	}
	digits := 2
	if amount < 0.1 {
		digits = 4
	} else {
		// Half a cent is rounded up, as browsers do, and not to the even cent
		amount = math.Round(math.Round(amount*10000)/100) / 100
	}
	return message.NewPrinter(tag).Sprint(symbol, " ", number.Decimal(amount, number.MinFractionDigits(2), number.MaxFractionDigits(digits)))
}

// MapPriceFromPickabrick maps a pickabrick.Price to internal Price representation
func MapPriceFromPickabrick(price pickabrick.Price) Price {
	return Price{
		CentAmount:   price.CentAmount,
		CurrencyCode: price.CurrencyCode,
	}
}

// MapPriceFromLego maps a lego.Price to internal Price representation
func MapPriceFromLego(price lego.Price) Price {
	return Price{
		CentAmount:   price.CentAmount,
		CurrencyCode: price.CurrencyCode,
	}
}
