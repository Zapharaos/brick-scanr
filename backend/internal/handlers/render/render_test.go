package render

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestErrorsAreSentAsJSON(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		NotFound(w, r, errors.New("nope"))
	}))
	defer srv.Close()

	resp, err := http.Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if got := resp.Header.Get("Content-Type"); resp.StatusCode != http.StatusNotFound || got != "application/json" {
		t.Errorf("got %d %q, want 404 application/json", resp.StatusCode, got)
	}
}
