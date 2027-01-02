package set

import (
	"github.com/Zapharaos/brick-scanr-backend/internal/brickowl"
	"github.com/Zapharaos/brick-scanr-backend/internal/utils"
	"github.com/Zapharaos/go-spit"
	"github.com/Zapharaos/lingo"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
)

const (
	pickabrickName = "Pick-a-Brick"
	brickowlName   = "Brick Owl"
	brickowlURL    = "https://www.brickowl.com"
)

// exportSourceLabels returns the translated name of each source
func exportSourceLabels(localizer interface{}) [sourceCount]string {
	return [sourceCount]string{
		sourcePickabrick: pickabrickName,
		sourceNew:        brickowlName + " - " + lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.new-average")),
		sourceUsed:       brickowlName + " - " + lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.used-average")),
	}
}

// exportGetTableColumns returns the columns for the export table, with translated labels.
// The sources are only told apart when the prices are compared.
func exportGetTableColumns(localizer interface{}, compared bool) spit.Columns {
	var columns spit.Columns

	// Basic columns
	labelIndex := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.index"))
	labelStatus := lingo.MustTranslate(localizer, lingo.NewMessage("status.label"))
	labelColor := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.color"))
	labelName := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.name"))
	labelDesign := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.design"))
	labelElement := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.element"))
	labelQuantity := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.quantity"))
	labelUnitPrice := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.price-unit"))
	labelTotalPrice := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.price-total"))
	labelURL := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.url"))

	if compared {
		labelUnitPrice = pickabrickName + " - " + labelUnitPrice
		labelTotalPrice = pickabrickName + " - " + labelTotalPrice
	}

	columns = append(columns,
		spit.NewColumn("index", labelIndex),
		spit.NewColumn("status", labelStatus),
		spit.NewColumn("color", labelColor),
		spit.NewColumn("name", labelName),
		spit.NewColumn("element", labelElement),
		spit.NewColumn("design", labelDesign),
		spit.NewColumn("quantity", labelQuantity),
		spit.NewColumn("unit-price", labelUnitPrice),
		spit.NewColumn("total-price", labelTotalPrice),
		spit.NewColumn("url", labelURL),
	)
	if !compared {
		return columns
	}

	labelDate := lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.price-date"))
	sources := exportSourceLabels(localizer)
	return append(columns,
		spit.NewColumn("pickabrick-date", pickabrickName+" - "+labelDate),
		spit.NewColumn("brickowl-new", sources[sourceNew]),
		spit.NewColumn("brickowl-used", sources[sourceUsed]),
		spit.NewColumn("brickowl-date", brickowlName+" - "+labelDate),
		spit.NewColumn("brickowl-url", brickowlName),
		spit.NewColumn("cheapest", lingo.MustTranslate(localizer, lingo.NewMessage("set.export.columns.cheapest"))),
	)
}

// ExportBuildTable builds a spit table from a set and the marketplace prices of its parts, if any
func ExportBuildTable(set Locale, localizer interface{}, tag language.Tag, market brickowl.Prices) *spit.Table {
	comparisons := comparePrices(set.Bricks, market, tag)
	sources := exportSourceLabels(localizer)
	marketPrice := func(o offer) string {
		if o.amount == nil {
			return "-"
		}
		formatted := utils.FormatAmount(*o.amount, o.currency, tag)
		if market.Approximate {
			return "≈ " + formatted
		}
		return formatted
	}

	var data spit.DataSlice
	for i, b := range set.Bricks {
		rowData := make(map[string]interface{})

		// Map the status enum value to a translation key
		var statusKey string
		switch b.Status {
		case utils.StatusOutOfStock:
			statusKey = "status.out-of-stock"
			break
		case utils.StatusAvailable:
			statusKey = "status.available"
			break
		default:
			statusKey = "status.unknown"
			break
		}

		rowData["index"] = b.Index
		rowData["status"] = lingo.MustTranslate(localizer, lingo.NewMessage(statusKey))
		rowData["color"] = b.Color.Name
		rowData["name"] = b.Name
		if b.ID != nil {
			rowData["element"] = b.ID.ElementID
			rowData["design"] = b.ID.DesignID
		}
		rowData["quantity"] = b.Quantity
		rowData["unit-price"] = b.Price.Formatted(tag)
		rowData["total-price"] = b.TotalPrice.Formatted(tag)
		rowData["pickabrick-date"] = pickabrickDate(b)
		rowData["url"] = b.PickabrickURL

		c := comparisons[i]
		rowData["brickowl-new"] = marketPrice(c.offers[sourceNew])
		rowData["brickowl-used"] = marketPrice(c.offers[sourceUsed])
		rowData["brickowl-date"] = c.date
		rowData["brickowl-url"] = c.url
		rowData["cheapest"] = "-"
		if c.cheapest != noSource {
			rowData["cheapest"] = sources[c.cheapest]
		}

		data = append(data, rowData)
	}

	columns := exportGetTableColumns(localizer, market.Available)
	if !market.Available {
		return &spit.Table{Data: data, Columns: columns}
	}

	// Totals of the sources, then the notices they need
	totals := totalBySource(set.Bricks, comparisons, tag)
	total := "-"
	if t := totals[sourcePickabrick]; t.amount != nil {
		total = utils.FormatAmount(*t.amount, t.currency, tag)
	}
	data = append(data,
		spit.Data{},
		spit.Data{
			"name":          lingo.MustTranslate(localizer, lingo.NewMessage("set.export.totals")),
			"total-price":   total,
			"brickowl-new":  marketPrice(totals[sourceNew].offer),
			"brickowl-used": marketPrice(totals[sourceUsed].offer),
		},
		spit.Data{
			"name":          lingo.MustTranslate(localizer, lingo.NewMessage("set.export.missing")),
			"total-price":   totals[sourcePickabrick].missing,
			"brickowl-new":  totals[sourceNew].missing,
			"brickowl-used": totals[sourceUsed].missing,
		},
		spit.Data{},
	)
	notices := []string{"set.export.notice.shipping"}
	if totals[sourcePickabrick].missing+totals[sourceNew].missing+totals[sourceUsed].missing > 0 {
		notices = append(notices, "set.export.notice.not-comparable")
	}
	if market.Approximate {
		notices = append(notices, "set.export.notice.approximate")
	}
	if unit, _ := currency.FromTag(tag); unit.String() != market.Currency {
		notices = append(notices, "set.export.notice.other-currency")
	}
	for _, notice := range notices {
		data = append(data, spit.Data{"index": lingo.MustTranslate(localizer, lingo.NewMessage(notice))})
	}
	data = append(data, spit.Data{"index": brickowlName + ": " + brickowlURL})

	return &spit.Table{
		Data:    data,
		Columns: columns,
	}
}
