package utils

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPriceDateInJSON(t *testing.T) {
	want := Price{CentAmount: 10, CurrencyCode: "EUR", FetchedAt: 1767322800000, ItemID: "1"}
	data, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"fetchedAt":1767322800000`) {
		t.Errorf("the client reads fetchedAt: %s", data)
	}
	// Redis still holds prices written without the JSON tag
	for _, cached := range []string{string(data), `{"cent_amount":10,"currency_code":"EUR","FetchedAt":1767322800000,"NotFound":false,"ItemID":"1"}`} {
		var got Price
		if err := json.Unmarshal([]byte(cached), &got); err != nil || got != want {
			t.Errorf("%s: got %+v, %v", cached, got, err)
		}
	}
}
