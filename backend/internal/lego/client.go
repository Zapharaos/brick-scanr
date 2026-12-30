package lego

import (
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/throttle"
	"github.com/spf13/viper"
)

// Error types
var (
	// ErrProductNotFound indicates that the product was not found in LEGO API
	ErrProductNotFound = errors.New("product not found in lego api")
)

// Client handles all LEGO official API interactions
type Client struct {
	httpClient *http.Client
	throttler  *throttle.Throttler
}

// NewClient creates a new LEGO client instance
func NewClient() *Client {
	config := throttle.Config{
		DelayMinMs:              viper.GetInt("api_clients.lego.delay_min_ms"),
		DelayMaxMs:              viper.GetInt("api_clients.lego.delay_max_ms"),
		MaxRequests:             viper.GetInt("api_clients.lego.max_requests"),
		WindowSeconds:           viper.GetInt("api_clients.lego.window_seconds"),
		MaxAttempts:             viper.GetInt("api_clients.lego.retry.max_attempts"),
		InitialBackoffMs:        viper.GetInt("api_clients.lego.retry.initial_backoff_ms"),
		MaxBackoffMs:            viper.GetInt("api_clients.lego.retry.max_backoff_ms"),
		BackoffMultiplier:       viper.GetFloat64("api_clients.lego.retry.backoff_multiplier"),
		AdaptiveEnabled:         viper.GetBool("api_clients.lego.adaptive.enabled"),
		BaselineResponseTimeMs:  viper.GetInt("api_clients.lego.adaptive.baseline_response_time_ms"),
		SlowThresholdMultiplier: viper.GetFloat64("api_clients.lego.adaptive.slow_threshold_multiplier"),
	}

	return &Client{
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
		throttler: throttle.New("lego", config),
	}
}

// ThrottlerStatus returns the current status of the client's throttler.
func (c *Client) ThrottlerStatus() throttle.Status {
	return c.throttler.GetStatus()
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
