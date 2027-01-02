package database

import (
	"context"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/spf13/viper"
	"go.uber.org/zap"
)

type RedisDB struct {
	Client *redis.Client
	TTLS   TTLS
}

type TTLS struct {
	Set                      time.Duration // physical Redis TTL (how long the keys survive)
	SetPriceFreshness        time.Duration // logical freshness TTL (when a price is considered stale)
	Brick                    time.Duration // physical Redis TTL (how long the keys survive)
	BrickPriceFreshness      time.Duration // logical freshness TTL (when a price is considered stale)
	SetBricklinkMinThreshold time.Duration
	Search                   time.Duration // how long the results of a BrickLink search are reused
}

// NewRedisDB creates a new Redis client. It is usable even when Redis is unreachable: the
// client (re)connects by itself as soon as Redis is back.
func NewRedisDB() RedisDB {
	zap.L().Info("Connecting to Redis...")

	// Connect to Redis
	host := viper.GetString("redis.host")
	port := viper.GetInt("redis.port")
	client := redis.NewClient(&redis.Options{
		Addr:     fmt.Sprintf("%s:%d", host, port),
		Password: viper.GetString("redis.password"),
		DB:       viper.GetInt("redis.db"),
		PoolSize: viper.GetInt("redis.pool_size"),
	})

	// Verify connection
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	_, err := client.Ping(ctx).Result()
	if err != nil {
		zap.L().Error("Redis is unreachable for now", zap.Error(err))
	} else {
		zap.L().Info("Connected to Redis")
	}

	// Load TTL settings, converted from seconds to time.Duration
	ttls := TTLS{
		Set:                      viper.GetDuration("redis.ttls.set") * time.Second,
		SetPriceFreshness:        viper.GetDuration("redis.ttls.set_price_freshness") * time.Second,
		Brick:                    viper.GetDuration("redis.ttls.brick") * time.Second,
		BrickPriceFreshness:      viper.GetDuration("redis.ttls.brick_price_freshness") * time.Second,
		SetBricklinkMinThreshold: viper.GetDuration("redis.ttls.set_bricklink_min_threshold") * time.Second,
		Search:                   viper.GetDuration("redis.ttls.search") * time.Second,
	}

	return RedisDB{
		Client: client,
		TTLS:   ttls,
	}
}

// IsHealthy checks if the Redis connection is healthy by running a ping command.
func (r RedisDB) IsHealthy() bool {
	// No Redis connection
	if r.Client == nil {
		return false
	}

	// Create a context with a timeout
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Attempt to ping Redis
	_, err := r.Client.Ping(ctx).Result()
	return err == nil
}

// Close closes the Redis connection.
func (r RedisDB) Close() {
	if r.Client != nil {
		err := r.Client.Close()
		if err != nil {
			zap.L().Error("Failed to close Redis connection", zap.Error(err))
		}
	}
}
