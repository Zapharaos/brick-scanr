package bricklink

import (
	"context"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/database"
	"github.com/Zapharaos/brick-scanr-backend/internal/throttle"
	"github.com/alicebob/miniredis/v2"
	"github.com/spf13/viper"
	"golang.org/x/text/language"
)

type roundTripper func(*http.Request) string

func (f roundTripper) RoundTrip(r *http.Request) (*http.Response, error) {
	return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(f(r)))}, nil
}

func TestSearchIsReusedUntilItExpires(t *testing.T) {
	mr := miniredis.RunT(t)
	port, _ := strconv.Atoi(mr.Port())
	viper.Set("redis.host", mr.Host())
	viper.Set("redis.port", port)
	viper.Set("redis.ttls.search", 600)
	t.Cleanup(viper.Reset)
	database.DB().SetRedis(database.NewRedisDB())

	requests := 0
	client := &Client{
		throttler: throttle.New("test", throttle.Config{MaxRequests: 10, WindowSeconds: 1, MaxAttempts: 1}),
		httpClient: &http.Client{Transport: roundTripper(func(r *http.Request) string {
			requests++
			if got := r.URL.Query().Get("type"); got != ItemTypeSet {
				t.Errorf("type = %q, want %q", got, ItemTypeSet)
			}
			return `{"result":{"typeList":[{"type":"S","count":1522,"items":[{"idItem":1,"typeItem":"S","strItemNo":"75192-1"}]}]}}`
		})},
	}
	search := func(query string) {
		t.Helper()
		results, err := client.Search(context.Background(), query, ItemTypeSet, language.French)
		if err != nil {
			t.Fatal(err)
		}
		if len(results.Sets) != 1 || results.Sets[0].StrItemNo != "75192-1" || results.Count.Sets != 1522 {
			t.Fatalf("unexpected results: %+v", results)
		}
	}

	search("Star Wars")
	search("star wars ")
	if requests != 1 {
		t.Errorf("%d requests to BrickLink, want 1", requests)
	}
	mr.FastForward(11 * time.Minute)
	search("star wars")
	if requests != 2 {
		t.Errorf("%d requests to BrickLink once expired, want 2", requests)
	}
}

func TestPage(t *testing.T) {
	results := SearchResults{Sets: make([]SearchItem, 30), Parts: make([]SearchItem, 5)}
	for _, tt := range []struct {
		page, sets, parts int
		more              bool
	}{{1, 12, 5, true}, {2, 12, 0, true}, {3, 6, 0, false}, {4, 0, 0, false}} {
		sets, parts, more := results.Page(tt.page, 12)
		if len(sets) != tt.sets || len(parts) != tt.parts || more != tt.more {
			t.Errorf("page %d: %d sets, %d parts, more %v", tt.page, len(sets), len(parts), more)
		}
	}
	if _, _, more := (SearchResults{Sets: make([]SearchItem, 24)}).Page(2, 12); more {
		t.Error("a full last page must not announce another one")
	}
}
