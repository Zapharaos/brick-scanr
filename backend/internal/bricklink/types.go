package bricklink

// SearchItem represents a single item from BrickLink search results
type SearchItem struct {
	IDItem      int     `json:"idItem"`
	TypeItem    string  `json:"typeItem"`
	StrItemNo   string  `json:"strItemNo"`
	StrItemName string  `json:"strItemName"`
	StrPCC      *string `json:"strPCC"`

	N4NewSellerCnt  int `json:"n4NewSellerCnt"`
	N4UsedSellerCnt int `json:"n4UsedSellerCnt"`
}

// Kinds of items to search for, all of them by default
const (
	ItemTypeAll  = ""
	ItemTypeSet  = "S"
	ItemTypePart = "P"
)

// SearchResults holds the first items of the search, most relevant first, and how many BrickLink found in all
type SearchResults struct {
	Sets  []SearchItem
	Parts []SearchItem
	Count struct{ Sets, Parts int }
}

// Page returns up to size sets and size parts, and whether there are others after them.
// The first page is 1.
func (r SearchResults) Page(page, size int) (sets, parts []SearchItem, more bool) {
	slice := func(items []SearchItem) []SearchItem {
		start := min((page-1)*size, len(items))
		return items[start:min(start+size, len(items))]
	}
	return slice(r.Sets), slice(r.Parts), page*size < max(len(r.Sets), len(r.Parts))
}

type searchTypeList struct {
	Type  string       `json:"type"`
	Count int          `json:"count"`
	Items []SearchItem `json:"items"`
}

type searchResult struct {
	TypeList       []searchTypeList `json:"typeList"`
	NCustomItemCnt int              `json:"nCustomItemCnt"`
}

type searchResponse struct {
	Result        searchResult `json:"result"`
	ReturnCode    int          `json:"returnCode"`
	ReturnMessage string       `json:"returnMessage"`
	ErrorTicket   int          `json:"errorTicket"`
	ProcssingTime int          `json:"procssingTime"`
	StrRefNo      string       `json:"strRefNo"`
}

// setDetailsResponse represents the response structure from BrickLink's getItemImageList API
type setDetailsResponse struct {
	Item          Set    `json:"item"`
	ReturnCode    int    `json:"returnCode"`
	ReturnMessage string `json:"returnMessage"`
	ErrorTicket   int    `json:"errorTicket"`
	ProcssingTime int    `json:"procssingTime"`
	StrRefNo      string `json:"strRefNo"`
}

type Set struct {
	TypeItem       string    `json:"typeItem"`
	StrItemName    string    `json:"strItemName"`
	StrItemNo      string    `json:"strItemNo"`
	N1Seq          int       `json:"n1Seq"`
	StrItemNoFull  string    `json:"strItemNoFull"`
	NYearReleased  int       `json:"nYearReleased"`
	NInvSetCnt     int       `json:"nInvSetCnt"`
	NInvPartCnt    int       `json:"nInvPartCnt"`
	NInvMinifigCnt int       `json:"nInvMinifigCnt"`
	NInvBookCnt    int       `json:"nInvBookCnt"`
	NInvGearCnt    int       `json:"nInvGearCnt"`
	ImageList      ImageList `json:"imglist"`
	HasLegacyLarge bool      `json:"hasLegacyLarge"`
}

type ImageType string

const (
	ImageTypeMain ImageType = "M"
)

type Image struct {
	Type       ImageType `json:"type"`
	Thumb1Url  string    `json:"thumb1_url"`
	Thumb2Url  string    `json:"thumb2_url"`
	MainUrl    string    `json:"main_url"`
	IdColorImg int       `json:"idColorImg"`
	TypeItem   string    `json:"typeItem"`
}

type ImageList []Image

func (il ImageList) GetMainImageURL() string {
	for _, img := range il {
		if img.Type == ImageTypeMain {
			return img.MainUrl
		}
	}
	return ""
}
