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

func TestOutdatedPricesSurviveInRedis(t *testing.T) {
	viper.SetConfigFile("../../config/config.yaml")
	if err := viper.ReadInConfig(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(viper.Reset)

	for _, kind := range []string{"set", "brick"} {
		if viper.GetInt("redis.ttls."+kind) <= viper.GetInt("redis.ttls."+kind+"_price_freshness") {
			t.Errorf("%s: keys expire before their price is outdated", kind)
		}
	}
}
