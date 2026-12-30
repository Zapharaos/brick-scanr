package handlers

import (
	"sync"

	"github.com/Zapharaos/brick-scanr-backend/internal/searchruntime"
	"github.com/Zapharaos/brick-scanr-backend/internal/setruntime"
)

type Handler struct {
	srh  *setruntime.Handler
	srch *searchruntime.Handler

	// launchLocks makes "look for a running fetch, else start one" atomic per set.
	// Sets are spread over a fixed number of locks, so there is nothing to clean up.
	launchLocks [64]sync.Mutex
}

// NewHandler creates a new handler wrapping both the set and search runtime handlers
func NewHandler(setHandler *setruntime.Handler, searchHandler *searchruntime.Handler) *Handler {
	return &Handler{
		srh:  setHandler,
		srch: searchHandler,
	}
}
