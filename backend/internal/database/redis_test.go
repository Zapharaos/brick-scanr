package database

import (
	"strconv"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/spf13/viper"
)

func TestRedisRecoversByItself(t *testing.T) {
	mr := miniredis.RunT(t)
	port, _ := strconv.Atoi(mr.Port())
	viper.Set("redis.host", mr.Host())
	viper.Set("redis.port", port)
	t.Cleanup(viper.Reset)

	mr.Close() // Redis is down when the application starts
	db := NewRedisDB()
	defer db.Close()
	if db.IsHealthy() {
		t.Fatal("healthy while Redis is down")
	}

	if err := mr.Restart(); err != nil {
		t.Fatal(err)
	}
	if !db.IsHealthy() {
		t.Error("still unhealthy after Redis came back")
	}
}
