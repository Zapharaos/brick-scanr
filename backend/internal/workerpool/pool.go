package workerpool

import (
	"context"
	"sync"
	"time"

	"go.uber.org/zap"
)

// Pool processes items concurrently and hands the results over in batches
type Pool[TJob any, TResult any] struct {
	config        Config
	workerFunc    WorkerFunc[TJob, TResult]
	batchHandler  BatchHandler[TResult]
	errorHandler  ErrorHandler
	ctx           context.Context
	cancel        context.CancelFunc
	jobs          chan TJob
	results       chan TResult
	collectorDone chan error
	wg            sync.WaitGroup
	totalJobs     int
	currentBatch  []TResult
}

// WorkerFunc processes a job and returns a result
type WorkerFunc[TJob any, TResult any] func(ctx context.Context, job TJob) (TResult, error)

// ErrorHandler handles errors from workers
type ErrorHandler func(err error)

// BatchHandler handles a batch of results
type BatchHandler[TResult any] func(batch []TResult) error

// NewPool creates a new worker pool
func NewPool[TJob any, TResult any](
	ctx context.Context,
	config Config,
	workerFunc WorkerFunc[TJob, TResult],
	batchHandler BatchHandler[TResult],
) *Pool[TJob, TResult] {
	poolCtx, cancel := context.WithCancel(ctx)

	// Set defaults
	if config.Workers < 1 {
		config.Workers = 1
	}

	if config.BatchSize < 1 {
		config.BatchSize = 10
	}
	if config.FlushInterval == 0 {
		config.FlushInterval = 500 * time.Millisecond
	}

	return &Pool[TJob, TResult]{
		config:        config,
		workerFunc:    workerFunc,
		batchHandler:  batchHandler,
		ctx:           poolCtx,
		cancel:        cancel,
		jobs:          make(chan TJob, config.Workers*2),
		results:       make(chan TResult, config.Workers*2),
		collectorDone: make(chan error, 1),
		currentBatch:  make([]TResult, 0, config.BatchSize),
	}
}

// SetErrorHandler sets a custom error handler
func (p *Pool[TJob, TResult]) SetErrorHandler(handler ErrorHandler) {
	p.errorHandler = handler
}

// Process processes all jobs and returns when complete
func (p *Pool[TJob, TResult]) Process(jobs []TJob) error {
	p.totalJobs = len(jobs)

	if p.totalJobs == 0 {
		return nil
	}

	zap.L().Debug("starting worker pool",
		zap.Int("num_workers", p.config.Workers),
		zap.Int("total_jobs", p.totalJobs),
		zap.Int("batch_size", p.config.BatchSize),
	)

	// Start workers
	for i := 0; i < p.config.Workers; i++ {
		p.wg.Add(1)
		go p.worker(i)
	}

	// Start result collector
	go p.collectBatched()

	// Submit jobs
	for _, job := range jobs {
		select {
		case <-p.ctx.Done():
			return p.ctx.Err()
		case p.jobs <- job:
		}
	}
	close(p.jobs)

	// Wait for workers
	p.wg.Wait()
	close(p.results)

	// Wait for collector to finish
	return <-p.collectorDone
}

// worker processes jobs from the jobs channel
func (p *Pool[TJob, TResult]) worker(workerID int) {
	defer p.wg.Done()

	for {
		select {
		case <-p.ctx.Done():
			return

		case job, ok := <-p.jobs:
			if !ok {
				return
			}

			// Process job
			result, err := p.workerFunc(p.ctx, job)
			if err != nil {
				if p.errorHandler != nil {
					p.errorHandler(err)
				}
				// Still send result (may be zero-value) to track progress
				// Batch handler can decide whether to include it
			}

			// Always send result to ensure progress tracking
			select {
			case <-p.ctx.Done():
				return
			case p.results <- result:
			}
		}
	}
}

// collectBatched collects results and sends them in batches
func (p *Pool[TJob, TResult]) collectBatched() {
	flushTicker := time.NewTicker(p.config.FlushInterval)
	defer flushTicker.Stop()

	for {
		select {
		case <-p.ctx.Done():
			p.collectorDone <- p.ctx.Err()
			return

		case result, ok := <-p.results:
			if !ok {
				// Channel closed - send final batch if any
				if len(p.currentBatch) > 0 {
					if err := p.batchHandler(p.currentBatch); err != nil {
						p.cancel()
						p.collectorDone <- err
						return
					}
					p.currentBatch = p.currentBatch[:0]
				}
				p.collectorDone <- nil
				return
			}

			// Add to current batch
			p.currentBatch = append(p.currentBatch, result)

			// Send batch if full
			if len(p.currentBatch) >= p.config.BatchSize {
				if err := p.batchHandler(p.currentBatch); err != nil {
					p.cancel()
					p.collectorDone <- err
					return
				}
				p.currentBatch = p.currentBatch[:0]
			}

		case <-flushTicker.C:
			// Periodic flush of partial batch
			if len(p.currentBatch) > 0 {
				if err := p.batchHandler(p.currentBatch); err != nil {
					p.cancel()
					p.collectorDone <- err
					return
				}
				p.currentBatch = p.currentBatch[:0]
			}
		}
	}
}
