package setruntime

import (
	"testing"
	"time"

	"github.com/Zapharaos/brick-scanr-backend/internal/wsruntime"
	"github.com/google/uuid"
)

func TestFailedInventoryReleasesListeners(t *testing.T) {
	setID := uuid.New()
	ih := NewInventoryHolder()

	if !ih.Access(setID).IsWriter {
		t.Fatal("first access must be the writer")
	}
	reader := ih.Access(setID)

	released := make(chan struct{})
	go func() {
		reader.Inventory.listen(func(wsruntime.Progress) {})
		close(released)
	}()

	ih.StopInventory(setID, true)

	select {
	case <-released:
	case <-time.After(2 * time.Second):
		t.Fatal("listener still blocked after the writer failed")
	}
	if !reader.Inventory.failed.Load() {
		t.Error("listener cannot tell that the inventory failed")
	}
	if !ih.Access(setID).IsWriter {
		t.Error("a retry after a failure must fetch the inventory again")
	}
}
