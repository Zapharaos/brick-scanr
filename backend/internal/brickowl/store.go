package brickowl

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite" // pure Go driver: the Docker image is built without cgo
)

// Prices are in 1/priceScale of GBP, NULL when unknown. Days are counted from 1970-01-01, UTC.
// history starts with the day: each daily import then only appends to it.
const schema = `
CREATE TABLE IF NOT EXISTS item (
	id   INTEGER PRIMARY KEY,
	type TEXT NOT NULL,
	boid TEXT NOT NULL,
	UNIQUE (type, boid)
);
CREATE TABLE IF NOT EXISTS identifier (
	type  TEXT NOT NULL,
	value TEXT NOT NULL,
	boid  TEXT NOT NULL,
	PRIMARY KEY (type, value, boid)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS price (
	item_id     INTEGER PRIMARY KEY REFERENCES item (id),
	min_new     INTEGER, min_used     INTEGER,
	avg_new     INTEGER, avg_used     INTEGER,
	avg_6m_new  INTEGER, avg_6m_used  INTEGER,
	avg_2y_new  INTEGER, avg_2y_used  INTEGER,
	lots_new    INTEGER, lots_used    INTEGER
);
CREATE TABLE IF NOT EXISTS history (
	day      INTEGER NOT NULL,
	item_id  INTEGER NOT NULL REFERENCES item (id),
	avg_new  INTEGER CHECK (avg_new > 0),
	avg_used INTEGER CHECK (avg_used > 0),
	PRIMARY KEY (day, item_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS rate (
	currency TEXT PRIMARY KEY,
	per_euro REAL NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS download (
	name        TEXT PRIMARY KEY,
	done_day    INTEGER,
	attempt_day INTEGER NOT NULL,
	attempts    INTEGER NOT NULL,
	retry_at    INTEGER NOT NULL
) WITHOUT ROWID;`

// store keeps the prices, their history and the state of the downloads in SQLite
type store struct {
	db *sql.DB
}

func openStore(path string) (*store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return nil, fmt.Errorf("failed to create the database directory: %w", err)
	}
	// WAL: prices are read while a file is being imported
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(8)
	if _, err := db.Exec(schema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to initialize the database: %w", err)
	}
	return &store{db: db}, nil
}

// inTx commits when f succeeds, and keeps the previous data otherwise
func (s *store) inTx(ctx context.Context, f func(tx *sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // does nothing after a commit
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func dayOf(t time.Time) int64 { return t.Unix() / 86400 }

// startDownload tells if a download is due, and counts the attempt before it is made: the limits
// of Brick Owl hold even if we crash or restart
func (s *store) startDownload(ctx context.Context, d download, now time.Time) (due bool, err error) {
	today := dayOf(now)
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		var doneDay sql.NullInt64
		var attemptDay, attempts, retryAt int64
		err := tx.QueryRowContext(ctx, `SELECT done_day, attempt_day, attempts, retry_at FROM download WHERE name = ?`, d.name).
			Scan(&doneDay, &attemptDay, &attempts, &retryAt)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if attemptDay != today {
			attempts = 0
		}
		if (doneDay.Valid && today-doneDay.Int64 < d.everyDays) || attempts >= maxAttemptsPerDay || now.Unix() < retryAt {
			return nil
		}
		due = true
		attempts++
		retryAt = now.Add(time.Duration(attempts*attempts) * time.Hour).Unix()
		_, err = tx.ExecContext(ctx, `INSERT INTO download (name, attempt_day, attempts, retry_at) VALUES (?, ?, ?, ?)
			ON CONFLICT (name) DO UPDATE SET attempt_day = excluded.attempt_day, attempts = excluded.attempts, retry_at = excluded.retry_at`,
			d.name, today, attempts, retryAt)
		return err
	})
	return due, err
}

// postponeDownload forbids any attempt before a date asked by the server
func (s *store) postponeDownload(ctx context.Context, name string, until time.Time) error {
	_, err := s.db.ExecContext(ctx, `UPDATE download SET retry_at = max(retry_at, ?) WHERE name = ?`, until.Unix(), name)
	return err
}

func finishDownload(ctx context.Context, tx *sql.Tx, name string, day int64) error {
	_, err := tx.ExecContext(ctx, `UPDATE download SET done_day = ?, retry_at = 0 WHERE name = ?`, day, name)
	return err
}

// savePrices replaces the current prices of a type and records the averages of the day, once.
// fetch gives each row to the function it receives.
func (s *store) savePrices(ctx context.Context, name string, itemType ItemType, day int64, fetch func(func(priceRow) error) error) (count int, err error) {
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		var previous int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM price WHERE item_id IN (SELECT id FROM item WHERE type = ?)`, itemType).Scan(&previous); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM price WHERE item_id IN (SELECT id FROM item WHERE type = ?)`, itemType); err != nil {
			return err
		}
		// Statements are closed with the transaction
		insertItem, err := tx.PrepareContext(ctx, `INSERT INTO item (type, boid) VALUES (?, ?) ON CONFLICT DO NOTHING`)
		if err != nil {
			return err
		}
		insertPrice, err := tx.PrepareContext(ctx, `INSERT OR REPLACE INTO price
			SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM item WHERE type = ? AND boid = ?`)
		if err != nil {
			return err
		}
		insertHistory, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO history
			SELECT ?, id, ?, ? FROM item WHERE type = ? AND boid = ?`)
		if err != nil {
			return err
		}

		if err := fetch(func(row priceRow) error {
			if row.prices == ([len(priceColumns)]amount{}) {
				return nil // nothing known about this item
			}
			if _, err := insertItem.ExecContext(ctx, itemType, row.boid); err != nil {
				return err
			}
			p := row.prices
			if _, err := insertPrice.ExecContext(ctx, p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7],
				row.lots[0], row.lots[1], itemType, row.boid); err != nil {
				return err
			}
			if p[2] != nil || p[3] != nil {
				if _, err := insertHistory.ExecContext(ctx, day, p[2], p[3], itemType, row.boid); err != nil {
					return err
				}
			}
			count++
			return nil
		}); err != nil {
			return err
		}
		// A file cut between two lines looks valid
		if count == 0 || count < previous/2 {
			return fmt.Errorf("only %d items with a price, %d before: the file looks incomplete", count, previous)
		}
		return finishDownload(ctx, tx, name, day)
	})
	return count, err
}

// saveIdentifiers replaces the IDs of a type
func (s *store) saveIdentifiers(ctx context.Context, name string, itemType ItemType, day int64, boids map[string][]string) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM identifier WHERE type = ?`, itemType); err != nil {
			return err
		}
		insert, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO identifier (type, value, boid) VALUES (?, ?, ?)`)
		if err != nil {
			return err
		}
		for boid, values := range boids {
			for _, value := range values {
				if value = strings.TrimSpace(value); value == "" {
					continue
				}
				if _, err := insert.ExecContext(ctx, itemType, value, boid); err != nil {
					return err
				}
			}
		}
		return finishDownload(ctx, tx, name, day)
	})
}

// saveRates replaces the known exchange rates
func (s *store) saveRates(ctx context.Context, name string, day int64, rates map[string]float64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM rate`); err != nil {
			return err
		}
		for currency, rate := range rates {
			if _, err := tx.ExecContext(ctx, `INSERT INTO rate (currency, per_euro) VALUES (?, ?)`, currency, rate); err != nil {
				return err
			}
		}
		return finishDownload(ctx, tx, name, day)
	})
}

// rate returns the value of one GBP in a currency, and false when it is not known
func (s *store) rate(ctx context.Context, currency string) (float64, bool, error) {
	var rate sql.NullFloat64
	err := s.db.QueryRowContext(ctx, `SELECT CASE WHEN ?1 = 'EUR' THEN 1.0 ELSE (SELECT per_euro FROM rate WHERE currency = ?1) END
		/ (SELECT per_euro FROM rate WHERE currency = ?2)`, currency, sourceCurrency).Scan(&rate)
	return rate.Float64, rate.Valid, err
}

// day returns the day of the current prices of a type, and false before the first download
func (s *store) day(ctx context.Context, name string) (int64, bool, error) {
	var day sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT max(done_day) FROM download WHERE name = ?`, name).Scan(&day)
	return day.Int64, day.Valid, err
}

// price returns the prices of an item, with an empty BOID when it is not known
func (s *store) price(ctx context.Context, itemType ItemType, id string) (priceRow, error) {
	for _, value := range candidates(itemType, id) {
		row, err := s.priceOf(ctx, itemType, value)
		if err != nil || row.boid != "" {
			return row, err
		}
	}
	return priceRow{}, nil
}

// priceOf ignores an ID shared by several Brick Owl items: the price could be the one of another item
func (s *store) priceOf(ctx context.Context, itemType ItemType, value string) (row priceRow, err error) {
	p := &row.prices
	var boids int
	err = s.db.QueryRowContext(ctx, `SELECT count(*), coalesce(max(i.boid), ''),
			min_new, min_used, avg_new, avg_used, avg_6m_new, avg_6m_used, avg_2y_new, avg_2y_used, lots_new, lots_used
		FROM identifier i
		LEFT JOIN item ON item.type = i.type AND item.boid = i.boid
		LEFT JOIN price ON price.item_id = item.id
		WHERE i.type = ? AND i.value = ?
		-- "1234" is not the first set of this number when the same item is also known as "1234-2"
		AND NOT (i.type = 'set' AND EXISTS (SELECT 1 FROM identifier v WHERE v.type = i.type AND v.boid = i.boid
			AND v.value > i.value || '-' AND v.value < i.value || '.' AND v.value <> i.value || '-1'))`, itemType, value).
		Scan(&boids, &row.boid, &p[0], &p[1], &p[2], &p[3], &p[4], &p[5], &p[6], &p[7], &row.lots[0], &row.lots[1])
	if err != nil || boids > 1 {
		return priceRow{}, err
	}
	return row, nil
}

// candidates lists the IDs to look for. The first set of a number is known with or without "-1".
func candidates(itemType ItemType, id string) []string {
	if itemType == ItemTypeSet {
		if number, ok := strings.CutSuffix(id, "-1"); ok {
			return []string{id, number}
		}
		if !strings.Contains(id, "-") {
			return []string{id + "-1", id}
		}
	}
	return []string{id}
}
