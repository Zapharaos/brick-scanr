package searchruntime

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"golang.org/x/text/language"
)

type fakeClient struct {
	id      uuid.UUID
	packets chan Packet
	closed  chan struct{}
}

func newFakeClient() *fakeClient {
	return &fakeClient{id: uuid.New(), packets: make(chan Packet, 10), closed: make(chan struct{}, 10)}
}

func (c *fakeClient) ID() uuid.UUID           { return c.id }
func (c *fakeClient) LastActivity() time.Time { return time.Now() }
func (c *fakeClient) SendPacket(p Packet)     { c.packets <- p }
func (c *fakeClient) close()                  { c.closed <- struct{}{} }

func batch(done int, items ...string) batchChange {
	bc := batchChange{done: done, total: 3, category: CategorySets}
	for _, i := range items {
		bc.items = append(bc.items, batchItem{responseItem: i})
	}
	return bc
}

// connect registers a client and returns the number of items it received up to the
// complete packet.
func connect(t *testing.T, rt *Runtime) int {
	t.Helper()
	c := newFakeClient()
	rt.register <- c
	items := 0
	for {
		select {
		case p := <-c.packets:
			switch p := p.(type) {
			case *PacketBatch:
				items += len(p.Items)
			case *PacketComplete:
				<-c.closed
				return items
			}
		case <-time.After(2 * time.Second):
			t.Fatal("client never received the complete packet")
		}
	}
}

func TestLateClientsReceiveAllResults(t *testing.T) {
	h := NewHandler(context.Background())
	process := func(rt *Runtime) {
		rt.pushBatchChange(batch(2, "a", "b"))
		rt.pushBatchChange(batch(3, "c"))
		rt.SignalComplete()
	}
	rt := h.RunSearch(context.Background(), "falcon", "", 1, language.AmericanEnglish, make([]SearchResult, 3), 40, true, process)

	if got := connect(t, rt); got != 3 {
		t.Fatalf("first client got %d items, want 3", got)
	}

	// The search is over by now: it must still be reachable and complete
	if h.GetRuntime(rt.ID) == nil {
		t.Fatal("finished runtime is no longer reachable")
	}
	again := h.RunSearch(context.Background(), "falcon", "", 1, language.AmericanEnglish, make([]SearchResult, 3), 40, true, func(*Runtime) {
		t.Error("a finished search must be reused, not processed again")
	})
	if got := connect(t, again); got != 3 {
		t.Fatalf("late client got %d items, want 3", got)
	}
}

func TestDifferentSearchesAreNotShared(t *testing.T) {
	h := NewHandler(context.Background())
	process := func(rt *Runtime) { rt.SignalComplete() }
	sets := h.RunSearch(context.Background(), "falcon", "set", 1, language.AmericanEnglish, make([]SearchResult, 3), 40, true, process)
	bricks := h.RunSearch(context.Background(), "falcon", "brick", 1, language.AmericanEnglish, make([]SearchResult, 3), 40, true, process)
	if sets.ID == bricks.ID {
		t.Fatal("a brick search reused the results of a set search")
	}
	next := h.RunSearch(context.Background(), "falcon", "set", 2, language.AmericanEnglish, make([]SearchResult, 3), 40, false, process)
	if next.ID == sets.ID {
		t.Fatal("the second page reused the results of the first one")
	}
}
