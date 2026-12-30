package throttle

import (
	"context"
	"math/rand/v2"
	"time"

	"go.uber.org/zap"
)

// Wait blocks until it's safe to make a request according to throttling rules
// It applies the server blocks, a random delay and sliding window throttling
func (t *Throttler) Wait(ctx context.Context) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	// Random delay to keep since the last request, drawn once per call
	delay := time.Duration(t.config.DelayMinMs) * time.Millisecond
	if spread := t.config.DelayMaxMs - t.config.DelayMinMs; spread > 0 {
		delay += time.Duration(rand.IntN(spread+1)) * time.Millisecond
	}

	// Every rule is checked again after each sleep: a concurrent caller may have sent its
	// request in the meantime, or the server may have blocked us
	for {
		now := time.Now()
		waitTime := t.timeToWait(now, delay)
		if waitTime <= 0 {
			t.requestLog = append(t.requestLog, now)
			t.lastRequest = now
			return nil
		}

		t.mu.Unlock()
		select {
		case <-ctx.Done():
			t.mu.Lock()
			return ctx.Err()
		case <-time.After(waitTime):
		}
		t.mu.Lock()
	}
}

// timeToWait returns how long to wait before the next request, 0 if it can be sent now.
// Must be called with the mutex locked.
func (t *Throttler) timeToWait(now time.Time, delay time.Duration) time.Duration {
	// Check if we're currently blocked by the server
	if waitTime := t.blockedUntil.Sub(now); waitTime > 0 {
		zap.L().Warn("Throttler: blocked by server",
			zap.String("client", t.name),
			zap.Duration("wait_time", waitTime),
			zap.Time("blocked_until", t.blockedUntil))
		return waitTime
	}
	if !t.blockedUntil.IsZero() {
		t.blockedUntil = time.Time{}
		t.status.IsBlocked = false
		zap.L().Info("Throttler: block period ended", zap.String("client", t.name))
	}

	// Keep the delay since the last request (base delay + adaptive delay)
	if t.config.AdaptiveEnabled {
		delay += time.Duration(t.adaptiveDelayMs) * time.Millisecond
	}
	if waitTime := t.lastRequest.Add(delay).Sub(now); waitTime > 0 {
		return waitTime
	}

	// Clean up old requests outside the sliding window
	windowDuration := time.Duration(t.config.WindowSeconds) * time.Second
	cutoff := now.Add(-windowDuration)
	for len(t.requestLog) > 0 && !t.requestLog[0].After(cutoff) {
		t.requestLog = t.requestLog[1:]
	}
	if len(t.requestLog) == 0 || len(t.requestLog) < t.config.MaxRequests {
		return 0
	}

	// Need to wait until the oldest request falls outside the window
	waitUntil := t.requestLog[0].Add(windowDuration)

	// Track sliding-window saturation so GetStatus can surface a "paused" state.
	// Consecutive parks within saturationGap are stitched into one episode; a
	// longer gap starts a fresh one.
	if now.Sub(t.lastSaturatedAt) > saturationGap {
		t.saturatedSince = now
	}
	t.lastSaturatedAt = now
	t.pausedUntil = waitUntil

	zap.L().Debug("Throttler: throttling - max requests reached",
		zap.String("client", t.name),
		zap.Int("max_requests", t.config.MaxRequests),
		zap.Duration("window", windowDuration),
		zap.Time("wait_until", waitUntil))
	return waitUntil.Sub(now)
}
