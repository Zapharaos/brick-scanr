package throttle

import (
	"context"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// sendAll makes n concurrent callers wait and returns when each was let through, in order
func sendAll(t *testing.T, th *Throttler, n int) []time.Duration {
	start := time.Now()
	var mu sync.Mutex
	var sent []time.Duration
	var wg sync.WaitGroup
	for range n {
		wg.Go(func() {
			if err := th.Wait(context.Background()); err != nil {
				t.Error(err)
			}
			mu.Lock()
			sent = append(sent, time.Since(start))
			mu.Unlock()
		})
	}
	wg.Wait()
	slices.Sort(sent)
	return sent
}

func TestWaitSpacesConcurrentRequests(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		th := New("test", Config{DelayMinMs: 200, DelayMaxMs: 300, MaxRequests: 5, WindowSeconds: 10})
		sent := sendAll(t, th, 8)
		for i := 1; i < len(sent); i++ {
			if gap := sent[i] - sent[i-1]; gap < 200*time.Millisecond {
				t.Errorf("only %v between requests %d and %d", gap, i-1, i)
			}
		}
		if sent[5] < 10*time.Second {
			t.Errorf("6th request sent after %v, the window allows 5 per 10s", sent[5])
		}
	})
}

func TestWaitHonorsServerBlock(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		th := New("test", Config{DelayMinMs: 200, DelayMaxMs: 200, MaxRequests: 100, WindowSeconds: 1})
		_ = th.Wait(context.Background())
		go func() { // the server blocks us while the next requests are already waiting
			time.Sleep(100 * time.Millisecond)
			th.mu.Lock()
			th.blockedUntil = time.Now().Add(time.Minute)
			th.mu.Unlock()
		}()
		if first := sendAll(t, th, 3)[0]; first < time.Minute {
			t.Errorf("request sent after %v, while blocked for a minute", first)
		}
	})
}
