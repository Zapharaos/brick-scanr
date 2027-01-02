package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/database"
	"github.com/Zapharaos/brick-scanr-backend/internal/rebrickable"
	"github.com/Zapharaos/brick-scanr-backend/internal/set"
	"github.com/Zapharaos/brick-scanr-backend/internal/setruntime"
	"github.com/Zapharaos/brick-scanr-backend/internal/utils"
	"github.com/alicebob/miniredis/v2"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/spf13/viper"
	"golang.org/x/text/language"
)

// useTestRedis points the global database at an in-memory Redis
func useTestRedis(t *testing.T) {
	t.Helper()
	mr := miniredis.RunT(t)
	port, _ := strconv.Atoi(mr.Port())
	viper.Set("redis.host", mr.Host())
	viper.Set("redis.port", port)
	viper.Set("redis.ttls.set", 3600)
	viper.Set("redis.ttls.brick", 3600)
	viper.Set("redis.ttls.set_price_freshness", 3600)
	viper.Set("redis.ttls.brick_price_freshness", 3600)
	t.Cleanup(viper.Reset)
	database.DB().SetRedis(database.NewRedisDB())
}

func TestExportRefusesIncompleteSet(t *testing.T) {
	useTestRedis(t)

	// The inventory is there, but the prices are still being fetched
	s := set.Locale{Core: set.Core{ID: uuid.New(), InventoryStatus: set.FetchStatusCompleted}}
	if err := set.RedisSetLocale(context.Background(), s, utils.GetLocale(), true, true); err != nil {
		t.Fatal(err)
	}

	r := chi.NewRouter()
	r.Post("/export/{id}", ExportSet)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/export/"+s.ID.String(), nil))

	if w.Code != http.StatusInternalServerError {
		t.Errorf("status %d, want 500", w.Code)
	}
	if !json.Valid(w.Body.Bytes()) {
		t.Errorf("the answer is not just the error: %q", w.Body.String())
	}
}

func TestConcurrentRequestsShareOneFetch(t *testing.T) {
	useTestRedis(t)

	// Rebrickable never answers, so the first fetch is still running during the whole test
	var calls atomic.Int32
	release := make(chan struct{})
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		<-release
		w.WriteHeader(http.StatusNotFound)
	}))
	defer api.Close()
	viper.Set("api_clients.rebrickable.api_base_url", api.URL)
	viper.Set("api_clients.rebrickable.api_key", "test")
	viper.Set("api_clients.rebrickable.max_requests", 100)
	viper.Set("api_clients.rebrickable.window_seconds", 1)
	viper.Set("api_clients.rebrickable.retry.max_attempts", 1)
	rebrickable.ReplaceGlobalClient(rebrickable.NewClient())

	// A set found by a search, whose inventory was never fetched
	s := set.Locale{Core: set.Core{ID: uuid.New(), Number: "75192-1"}}
	s.Price = utils.Price{CentAmount: 100, CurrencyCode: "EUR", FetchedAt: time.Now().UnixMilli()}
	if err := set.RedisSetLocale(context.Background(), s, language.French, true, true); err != nil {
		t.Fatal(err)
	}

	h := NewHandler(setruntime.NewHandler(context.Background()), nil)
	const n = 20
	ids := make([]string, n)
	// The fetch outlives the requests, and uses the global database that the next test replaces
	defer func() {
		close(release)
		for _, id := range ids {
			runtimeID, _ := uuid.Parse(id)
			for h.srh.GetRuntimeSet(runtimeID) != nil {
				time.Sleep(10 * time.Millisecond)
			}
		}
	}()
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, err := h.resolveSetDetails(context.Background(), s.ID, language.French)
			if err != nil {
				t.Errorf("request %d failed: %v", i, err)
			}
			ids[i] = res.WebsocketID
		}()
	}
	wg.Wait()
	for _, id := range ids {
		if id == "" || id != ids[0] {
			t.Fatalf("requests did not join the same runtime: %v", ids)
		}
	}

	time.Sleep(200 * time.Millisecond)
	if got := calls.Load(); got != 1 {
		t.Errorf("Rebrickable called %d times, want 1", got)
	}
}
