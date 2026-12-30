package handlers

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/Zapharaos/brick-scanr-backend/internal/brick"
	"github.com/Zapharaos/brick-scanr-backend/internal/bricklink"
	"github.com/Zapharaos/brick-scanr-backend/internal/pickabrick"
	"github.com/Zapharaos/brick-scanr-backend/internal/rebrickable"
	"github.com/spf13/viper"
)

type fakeTransport func(*http.Request) string

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	body, status := f(r), http.StatusOK
	if body == "" {
		status = http.StatusNotFound
	}
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
}

// "old" is a design sold by LEGO but unknown to Rebrickable: BrickLink tells it is a
// variant of "main".
func TestResolvedDesignIsCached(t *testing.T) {
	useTestRedis(t)
	for _, client := range []string{"bricklink", "pickabrick", "rebrickable"} {
		viper.Set("api_clients."+client+".max_requests", 1000)
		viper.Set("api_clients."+client+".window_seconds", 1)
		viper.Set("api_clients."+client+".retry.max_attempts", 1)
	}
	viper.Set("api_clients.rebrickable.api_key", "test")
	t.Cleanup(bricklink.ReplaceGlobalClient(bricklink.NewClient()))
	t.Cleanup(pickabrick.ReplaceGlobalClient(pickabrick.NewClient()))
	t.Cleanup(rebrickable.ReplaceGlobalClient(rebrickable.NewClient()))

	searches := 0
	realTransport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = realTransport })
	http.DefaultTransport = fakeTransport(func(r *http.Request) string {
		switch r.URL.Host {
		case "www.bricklink.com":
			searches++
			return `{"result":{"typeList":[{"type":"P","items":[{"typeItem":"P","strItemNo":"main"}]}]}}`
		case "www.lego.com":
			return `{"data":{"elements":[{"id":"1","designId":"any","price":{"centAmount":5}}]}}`
		default: // Rebrickable
			if strings.Contains(r.URL.Path, "main") {
				return `{"part_num":"main","name":"Brick","molds":["old"]}`
			}
			return ""
		}
	})

	for visit := range 4 {
		w := httptest.NewRecorder()
		index, ok := fetchDesignIndexByDesignID(w, httptest.NewRequest(http.MethodGet, "/", nil), "old")
		if !ok {
			t.Fatalf("visit %d failed: %s", visit, w.Body)
		}
		if index["main"] == nil || index["old"] == nil {
			t.Fatalf("visit %d: missing design in %v", visit, index)
		}
		for id, want := range map[brick.DesignID]brick.DesignID{"old": "main", "main": "old"} {
			if got := index[id].Alternates; !slices.Equal(got, []brick.DesignID{want}) {
				t.Errorf("visit %d: alternates of %s are %v, want %s", visit, id, fmt.Sprint(got), want)
			}
		}
	}
	if searches != 1 {
		t.Errorf("BrickLink searched %d times, want 1", searches)
	}
}
