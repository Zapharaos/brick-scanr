package app

import (
	"github.com/Zapharaos/brick-scanr-backend/internal/database"
)

// InitRedis init the redis database.
func InitRedis() {
	database.DB().SetRedis(database.NewRedisDB())
}
