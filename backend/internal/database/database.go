package database

// Databases holds all the database connections
type Databases struct {
	redis RedisDB
}

// Redis returns the redis database connection
func (db *Databases) Redis() RedisDB {
	return db.redis
}

// SetRedis sets the redis database connection while preserving other connections
func (db *Databases) SetRedis(redis RedisDB) {
	db.redis.Close()
	db.redis = redis
}

var _databases Databases

// DB returns the global Databases struct
func DB() *Databases {
	return &_databases
}
