package brickowl

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"go.uber.org/zap"
	_ "modernc.org/sqlite" // pure Go driver: the Docker image is built without cgo
)

// Prices are in 1/priceScale of GBP, NULL when unknown. Days are counted from 1970-01-01, UTC.
// history starts with the day: each daily import then only appends to it. To read some items, list the
// days, then join on (day, item_id): "item_id IN (...)" alone scans everything.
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
-- days whose prices were imported, by type: tells a missed day from an item without any price
CREATE TABLE IF NOT EXISTS recorded (
	day  INTEGER NOT NULL,
	type TEXT NOT NULL,
	PRIMARY KEY (day, type)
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
) WITHOUT ROWID;
-- for the databases older than this table
INSERT INTO recorded SELECT DISTINCT day, type FROM history JOIN item ON item.id = item_id
	WHERE NOT EXISTS (SELECT 1 FROM recorded);`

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
		delay := time.Hour
		if attempts > 1 {
			delay = 10 * time.Hour // the last attempt survives a long outage
		}
		retryAt = now.Add(delay).Unix()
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

// checkSize refuses a file with less than half of the previous rows: cut between two lines, it looks
// valid. Once the data is more than 2 days late, it is accepted: refusing a real drop would lose the history.
func checkSize(ctx context.Context, tx *sql.Tx, d download, day int64, count, previous int) error {
	if count == 0 {
		return errors.New("nothing usable in the file")
	}
	if count >= previous/2 {
		return nil
	}
	var doneDay int64
	if err := tx.QueryRowContext(ctx, `SELECT coalesce(max(done_day), 0) FROM download WHERE name = ?`, d.name).Scan(&doneDay); err != nil {
		return err
	}
	if day-doneDay <= d.everyDays+2 {
		return fmt.Errorf("only %d rows, %d before: the file looks incomplete", count, previous)
	}
	zap.L().Warn("Much smaller marketplace file accepted, the previous one is too old", zap.String("download", d.name),
		zap.Int("rows", count), zap.Int("previous", previous))
	return nil
}

// savePrices replaces the current prices of a type and records the averages of the day, once.
// fetch gives each row to the function it receives.
func (s *store) savePrices(ctx context.Context, d download, itemType ItemType, day int64, fetch func(func(priceRow) error) error) (count int, err error) {
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		deleted, err := tx.ExecContext(ctx, `DELETE FROM price WHERE item_id IN (SELECT id FROM item WHERE type = ?)`, itemType)
		if err != nil {
			return err
		}
		previous, err := deleted.RowsAffected()
		if err != nil {
			return err
		}
		// Statements are closed with the transaction
		insertItem, err := tx.PrepareContext(ctx, `INSERT INTO item (type, boid) VALUES (?, ?) ON CONFLICT DO NOTHING`)
		if err != nil {
			return err
		}
		insertPrice, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO price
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
			result, err := insertPrice.ExecContext(ctx, p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7],
				row.lots[0], row.lots[1], itemType, row.boid)
			if err != nil {
				return err
			}
			if inserted, err := result.RowsAffected(); err != nil || inserted == 0 {
				return err // the first row of an item wins, for its price and its history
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
		if err := checkSize(ctx, tx, d, day, count, int(previous)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO recorded (day, type) VALUES (?, ?)`, day, itemType); err != nil {
			return err
		}
		return finishDownload(ctx, tx, d.name, day)
	})
	return count, err
}

// saveIdentifiers replaces the IDs of a type
func (s *store) saveIdentifiers(ctx context.Context, d download, itemType ItemType, day int64, boids map[string][]string) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		deleted, err := tx.ExecContext(ctx, `DELETE FROM identifier WHERE type = ?`, itemType)
		if err != nil {
			return err
		}
		previous, err := deleted.RowsAffected()
		if err != nil {
			return err
		}
		insert, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO identifier (type, value, boid) VALUES (?, ?, ?)`)
		if err != nil {
			return err
		}
		count := 0
		for boid, values := range boids {
			for _, value := range values {
				if value = strings.TrimSpace(value); value == "" {
					continue
				}
				if _, err := insert.ExecContext(ctx, itemType, value, boid); err != nil {
					return err
				}
				count++
			}
		}
		if err := checkSize(ctx, tx, d, day, count, int(previous)); err != nil {
			return err
		}
		return finishDownload(ctx, tx, d.name, day)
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

// rates returns the value of one euro in each known currency
func (s *store) rates(ctx context.Context) (map[string]float64, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT currency, per_euro FROM rate`)
	if err != nil {
		return nil, err
	}
	defer rows.Close() //nolint:errcheck // rows.Err tells about the failures
	rates := map[string]float64{"EUR": 1}
	for rows.Next() {
		var currency string
		var rate float64
		if err := rows.Scan(&currency, &rate); err != nil {
			return nil, err
		}
		rates[currency] = rate
	}
	return rates, rows.Err()
}

// recordedDays returns the days with recorded prices by type, from maxDays before the last one
func (s *store) recordedDays(ctx context.Context, maxDays int64) (days map[ItemType][]int64, first, last int64, err error) {
	rows, err := s.db.QueryContext(ctx, `SELECT day, type FROM recorded WHERE day > (SELECT max(day) FROM recorded) - ? ORDER BY day`, maxDays)
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close() //nolint:errcheck // rows.Err tells about the failures
	days = map[ItemType][]int64{}
	for rows.Next() {
		var itemType ItemType
		if err := rows.Scan(&last, &itemType); err != nil {
			return nil, 0, 0, err
		}
		if len(days) == 0 {
			first = last
		}
		days[itemType] = append(days[itemType], last)
	}
	return days, first, last, rows.Err()
}

// history gives the recorded averages of the items to handle, between two days included
func (s *store) history(ctx context.Context, itemIDs []int64, first, last int64, handle func(day, itemID int64, avgNew, avgUsed amount)) error {
	ids, err := json.Marshal(itemIDs)
	if err != nil {
		return err
	}
	// CROSS JOIN keeps this order: each price is then found by the primary key
	rows, err := s.db.QueryContext(ctx, `WITH RECURSIVE days (day) AS (SELECT ?1 UNION ALL SELECT day + 1 FROM days WHERE day < ?2),
			held (item_id) AS MATERIALIZED (SELECT value FROM json_each(?3))
		SELECT h.day, h.item_id, h.avg_new, h.avg_used FROM days CROSS JOIN held
		CROSS JOIN history h ON h.day = days.day AND h.item_id = held.item_id`, first, last, string(ids))
	if err != nil {
		return err
	}
	defer rows.Close() //nolint:errcheck // rows.Err tells about the failures
	for rows.Next() {
		var day, itemID int64
		var avgNew, avgUsed amount
		if err := rows.Scan(&day, &itemID, &avgNew, &avgUsed); err != nil {
			return err
		}
		handle(day, itemID, avgNew, avgUsed)
	}
	return rows.Err()
}

// day returns the day of the last successful download, and false before the first one
func (s *store) day(ctx context.Context, name string) (int64, bool, error) {
	var day sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT max(done_day) FROM download WHERE name = ?`, name).Scan(&day)
	return day.Int64, day.Valid, err
}

// price returns the prices of an item, with an empty BOID when it is not known
func (s *store) price(ctx context.Context, itemType ItemType, id string) (priceRow, error) {
	alias := id
	if itemType == ItemTypeSet && !strings.Contains(id, "-") {
		alias = id + "-1" // the first set of a number is known with or without "-1"
	}
	row, found, err := s.priceOf(ctx, itemType, id, alias)
	if number, ok := strings.CutSuffix(id, "-1"); ok && itemType == ItemTypeSet && err == nil && !found {
		row, _, err = s.priceOf(ctx, itemType, number, number)
	}
	return row, err
}

// priceOf looks for an item known by either ID. When several items match, one is found but the row is
// empty: the price could be the one of another item.
func (s *store) priceOf(ctx context.Context, itemType ItemType, id, alias string) (row priceRow, found bool, err error) {
	p := &row.prices
	var boids int
	err = s.db.QueryRowContext(ctx, `SELECT count(DISTINCT i.boid), coalesce(max(i.boid), ''), item.id,
			min_new, min_used, avg_new, avg_used, avg_6m_new, avg_6m_used, avg_2y_new, avg_2y_used, lots_new, lots_used
		FROM identifier i
		LEFT JOIN item ON item.type = i.type AND item.boid = i.boid
		LEFT JOIN price ON price.item_id = item.id
		WHERE i.type = ? AND i.value IN (?, ?)
		-- "1234" is not the first set of this number when the same item is also known as "1234-2"
		AND NOT (i.type = 'set' AND EXISTS (SELECT 1 FROM identifier v WHERE v.type = i.type AND v.boid = i.boid
			AND v.value > i.value || '-' AND v.value < i.value || '.' AND v.value <> i.value || '-1'))`, itemType, id, alias).
		Scan(&boids, &row.boid, &row.itemID, &p[0], &p[1], &p[2], &p[3], &p[4], &p[5], &p[6], &p[7], &row.lots[0], &row.lots[1])
	if err != nil || boids > 1 {
		return priceRow{}, boids > 1, err
	}
	return row, boids == 1, nil
}
