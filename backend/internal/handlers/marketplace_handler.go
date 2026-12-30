package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/Zapharaos/brick-scanr-backend/internal/brickowl"
	"github.com/Zapharaos/brick-scanr-backend/internal/handlers/render"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
)

const (
	marketplaceMaxItems    = 1000
	marketplaceMaxIDLength = 32
	marketplaceMaxBody     = 100 << 10
)

// MarketplacePricesRequest lists the items whose prices are requested
type MarketplacePricesRequest struct {
	Items []brickowl.Query `json:"items" maxItems:"1000"`
}

// FetchMarketplacePrices godoc
//
//	@Id				FetchMarketplacePrices
//	@Summary		Get the current marketplace prices of sets and parts
//	@Description	Prices of the Brick Owl stores, updated daily and converted to the currency of the locale. They must be credited to Brick Owl with the link of the item. An omitted price is unknown. The requested items are neither stored nor logged.
//	@Tags			Marketplace
//	@Accept			json
//	@Produce		json
//	@Param			request	body	MarketplacePricesRequest	true	"Set numbers and element IDs"
//	@Security		Bearer
//	@Success		200	{object}	brickowl.Prices			"Prices, in the order of the request"
//	@Failure		400	{object}	render.ErrorResponse	"Bad Request"
//	@Router			/api/v1/marketplace/prices [post]
func FetchMarketplacePrices(w http.ResponseWriter, r *http.Request) {
	var request MarketplacePricesRequest
	// The errors are logged: they must not quote the request
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, marketplaceMaxBody)).Decode(&request); err != nil {
		render.BadRequest(w, r, errors.New("invalid or too large body"))
		return
	}
	if len(request.Items) == 0 || len(request.Items) > marketplaceMaxItems {
		render.BadRequest(w, r, fmt.Errorf("between 1 and %d items are required", marketplaceMaxItems))
		return
	}
	for _, item := range request.Items {
		if (item.Type != brickowl.ItemTypeSet && item.Type != brickowl.ItemTypePart) || item.ID == "" || len(item.ID) > marketplaceMaxIDLength {
			render.BadRequest(w, r, errors.New("invalid item"))
			return
		}
	}

	prices, err := marketplacePrices(r.Context(), request.Items, GetLanguageFromContext(r))
	if err != nil {
		render.Error(w, r, err, "Failed to read the marketplace prices")
		return
	}
	render.JSON(w, r, prices)
}

// marketplacePrices returns the prices in the currency of the locale, unavailable when they are turned off
func marketplacePrices(ctx context.Context, items []brickowl.Query, tag language.Tag) (brickowl.Prices, error) {
	service := brickowl.S()
	if service == nil {
		return brickowl.Prices{Prices: []brickowl.Price{}}, nil
	}
	unit, _ := currency.FromTag(tag)
	return service.Prices(ctx, items, unit.String())
}
