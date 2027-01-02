package database

import (
	"io"
	"net"
	"sync/atomic"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/spf13/viper"
)

func TestRedisRecoversByItself(t *testing.T) {
	mr := miniredis.RunT(t)
	// Hangs up while Redis is down. Stopping miniredis would free its port, which the
	// miniredis of another package could take.
	proxy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = proxy.Close() }()
	var up atomic.Bool
	go func() {
		for {
			client, err := proxy.Accept()
			if err != nil {
				return
			}
			if !up.Load() {
				_ = client.Close()
				continue
			}
			server, err := net.Dial("tcp", mr.Addr())
			if err != nil {
				_ = client.Close()
				continue
			}
			go func() { _, _ = io.Copy(server, client) }()
			go func() { _, _ = io.Copy(client, server) }()
		}
	}()
	viper.Set("redis.host", "127.0.0.1")
	viper.Set("redis.port", proxy.Addr().(*net.TCPAddr).Port)
	t.Cleanup(viper.Reset)

	// Redis is down when the application starts
	db := NewRedisDB()
	defer db.Close()
	if db.IsHealthy() {
		t.Fatal("healthy while Redis is down")
	}

	up.Store(true)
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
