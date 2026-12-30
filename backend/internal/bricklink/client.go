package bricklink

import (
	"net/http"
	"sync"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/throttle"
	"github.com/spf13/viper"
)

// Client handles all BrickLink API interactions
type Client struct {
	httpClient *http.Client
	throttler  *throttle.Throttler
}

// NewClient creates a new BrickLink client instance
func NewClient() *Client {
	config := throttle.Config{
		DelayMinMs:              viper.GetInt("api_clients.bricklink.delay_min_ms"),
		DelayMaxMs:              viper.GetInt("api_clients.bricklink.delay_max_ms"),
		MaxRequests:             viper.GetInt("api_clients.bricklink.max_requests"),
		WindowSeconds:           viper.GetInt("api_clients.bricklink.window_seconds"),
		MaxAttempts:             viper.GetInt("api_clients.bricklink.retry.max_attempts"),
		InitialBackoffMs:        viper.GetInt("api_clients.bricklink.retry.initial_backoff_ms"),
		MaxBackoffMs:            viper.GetInt("api_clients.bricklink.retry.max_backoff_ms"),
		BackoffMultiplier:       viper.GetFloat64("api_clients.bricklink.retry.backoff_multiplier"),
		AdaptiveEnabled:         viper.GetBool("api_clients.bricklink.adaptive.enabled"),
		BaselineResponseTimeMs:  viper.GetInt("api_clients.bricklink.adaptive.baseline_response_time_ms"),
		SlowThresholdMultiplier: viper.GetFloat64("api_clients.bricklink.adaptive.slow_threshold_multiplier"),
	}

	return &Client{
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
		throttler: throttle.New("bricklink", config),
	}
}

var (
	_globalClient     *Client
	_globalClientOnce sync.Once
)

// C is used to access the global Client singleton
func C() *Client {
	_globalClientOnce.Do(func() {
		_globalClient = NewClient()
	})
	return _globalClient
}

// ReplaceGlobalClient affects a new client to the global client singleton
func ReplaceGlobalClient(client *Client) func() {
	prev := _globalClient
	_globalClient = client
	return func() { ReplaceGlobalClient(prev) }
}
