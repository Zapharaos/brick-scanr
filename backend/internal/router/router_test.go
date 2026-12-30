package router

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/spf13/viper"
)

func TestRateLimitCannotBeBypassed(t *testing.T) {
	viper.SetConfigFile("../../config/config.yaml")
	if err := viper.ReadInConfig(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(viper.Reset)
	if viper.GetInt("rate_limit.search.requests") == 0 {
		t.Error("the search limit is not configured: every search would be blocked")
	}
	viper.Set("rate_limit.search.requests", 0) // never reach the handler, it calls BrickLink

	// blocked sends requests with a new forged IP each time. The handlers have no backend
	// here and fail (500), only the 429 answers matter.
	blocked := func(method, path string) int {
		r := New(nil, nil).Router
		count := 0
		for i := range 70 {
			req := httptest.NewRequest(method, path, nil)
			req.Header.Set("X-Forwarded-For", "203.0.113.7") // set by the proxy
			req.Header.Set("X-Real-IP", fmt.Sprintf("10.0.0.%d", i))
			req.Header.Set("True-Client-IP", fmt.Sprintf("10.0.0.%d", i))
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code == http.StatusTooManyRequests {
				count++
			}
		}
		return count
	}

	for _, tc := range []struct {
		method, path string
		want         int
	}{
		{http.MethodPost, "/api/v1/set/details/some-slug", 60},
		{http.MethodPost, "/api/v1/set/export/some-slug", 60},
		{http.MethodGet, "/api/v1/search/falcon", 70},
	} {
		if got := blocked(tc.method, tc.path); got != tc.want {
			t.Errorf("%s: %d requests blocked, want %d", tc.path, got, tc.want)
		}
	}
}
