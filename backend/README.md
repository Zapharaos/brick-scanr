**Frontend:** [ui](../ui)

![GitHub Release](https://img.shields.io/github/v/release/Zapharaos/brick-scanr)
![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/Zapharaos/brick-scanr/golang.yml)

![GitHub License](https://img.shields.io/github/license/Zapharaos/brick-scanr)

# BrickScanr Backend

**BrickScanr Backend** is a high-performance RESTful API service that powers the BrickScanr application. Built with Go, it provides comprehensive data aggregation and real-time search capabilities for LEGO® sets and bricks, integrating multiple data sources including BrickLink, LEGO Pick-a-Brick, and official LEGO APIs.

## 🎯 What is BrickScanr Backend?

The backend service provides:
- **Search** for LEGO sets and individual bricks
- **Browse** detailed information about sets including part inventories and instructions
- **Analyze** pricing data
- **Track** availability
- **Export** data for personal use or analysis
- **Caching Layer** - Redis-based caching for optimal performance
- **Rate Limiting** - Adaptive throttling to respect external API limits
- **Multi-language Support** - Internationalized responses

## 🛠️ Technologies

Built with modern Go technologies and best practices:

- **Go 1.26** - High-performance compiled language
- **Chi** - Lightweight HTTP router
- **Redis** - In-memory caching
- **SQLite** - Marketplace prices and their daily history
- **Viper** - Configuration management
- **Zap** - Structured, high-performance logging
- **Swagger/OpenAPI** - API documentation and client generation
- **Docker** - Containerized deployment

### Key Features

- **Adaptive Rate Limiting** - Smart throttling based on API response times
- **Concurrent Processing** - Efficient goroutine-based request handling
- **Health Monitoring** - Database connection health checks
- **Swagger Documentation** - Auto-generated API documentation

## 🚀 Getting Started

### Prerequisites

- **Go**: 1.26.12 or higher
- **Docker**: 20.x or higher (for containerized deployment)
- **Docker Compose**: 2.x or higher
- **Make**: For build automation (optional but recommended)
- **Redis**: 7.x or higher (included in Docker setup)

### Installation

1. Clone the repository:
```bash
git clone https://github.com/Zapharaos/brick-scanr.git
cd brick-scanr/backend
```

2. Install Go dependencies:
```bash
go mod download
```

3. Install build tools:

```bash
# Make (if not already installed)
sudo apt-get install make # Linux/WSL
choco install make # Windows (not recommended, some commands may not work)

# Swagger CLI for API documentation
go install github.com/swaggo/swag/cmd/swag@latest
```

4. Configure environment:
```bash
# From the repository root: copy the example, then set the Redis password and API key
cp .env.example .env
```

## 💻 Development

### With Docker

This project uses Docker. Get started [here](https://www.docker.com/get-started).

#### Start

From the repository root, to start the API and Redis:
```bash
docker compose up
# add -d to run in detached mode
# add --build to rebuild the images
```

**Configuration:** Set your environment in `.env` file (see `.env.example`), at the repository root.

---

### Without Docker

#### IDE - GoLand (recommended)

We recommend using GoLand for debugging. See [Run/debug configuration](https://www.jetbrains.com/help/go/run-debug-configuration.html).

- Create a new `Go build` configuration
- Set `Package path` to `github.com/Zapharaos/brick-scanr-backend`
- Enable `Run after build`
- Set `Working directory` to the `backend` folder
- Add `Environment variables` to override any config variables you need
  - If using local Redis: `BRICK_SCANR_REDIS_HOST=localhost`
  - Any other overrides: `BRICK_SCANR_*`

#### Command line (not recommended)

You can run with the following command:
```bash
go run .
```

---

### Manual Build

```bash
# Build executable
make build

# Run it
./bin/brick-scanr-backend
```

---

### Configuration

- **`config/config.yaml`** - Default configuration
- **`BRICK_SCANR_*`** - Environment variables overriding any key, e.g. `BRICK_SCANR_LOGGER_LEVEL=info`. Lists are space-separated.
- **`../.env`** - Variables read by Docker Compose

---

### Marketplace prices

With a [Brick Owl](https://www.brickowl.com/api_docs) API key (`BRICK_SCANR_API_CLIENTS_BRICKOWL_API_KEY`), the API downloads the prices of all sets and parts once a day (UTC), the Brick Owl IDs once a week, and the exchange rates of the European Central Bank once a day. A failed download keeps the previous data, and is tried again 1 hour then 10 hours later at the earliest, 3 times a day at most, even after a restart. A file with less than half of the previous rows is refused as incomplete, for up to 3 days in a row. Without a key, nothing is downloaded and no marketplace price is shown.

Prices are kept in GBP in an SQLite database, `data/marketplace.db` (`marketplace.database_path`), on the `marketplace-data` volume with Docker Compose. It also records one average price per item and per day, **which cannot be downloaded again**: any other deployment must mount a durable volume on `/root/data`, and the database should be backed up.

The database uses a write-ahead log: copying the file alone, while the API runs, can miss data or be corrupted. This command makes a consistent copy in the current folder, without stopping the API:

```bash
docker run --rm -v brickscanr-dev_marketplace-data:/data -v "$PWD:/backup" alpine \
  sh -c "apk add -q sqlite && sqlite3 /data/marketplace.db '.backup /backup/marketplace-backup.db'"
```

To restore it, stop the API, replace `marketplace.db` in the volume and delete `marketplace.db-wal` and `marketplace.db-shm`.

---

### Swagger Generation

Generate the swagger file (reused by frontend):

```bash
make swagger
```

## 📜 Scripts

```bash
make build          # Build Go executable
make run            # Run compiled executable
make swagger        # Generate Swagger documentation
make swagger-init   # Initialize Swagger YAML
make swagger-ui     # Serve Swagger UI
make swagger-gen    # Generate TypeScript client
make help           # Show all available commands
```

## 🤝 Contributing

Contributions are welcome! Please follow these guidelines:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Code Style

- Follow Go best practices and [Effective Go](https://go.dev/doc/effective_go)
- Use `gofmt` to format code
- Run `go vet` to check for common issues
- Write unit tests for new features
- Ensure all tests pass before submitting PR (`go test ./...`)
- Update Swagger documentation for API changes

### Testing

Run tests with:
```bash
go test ./...
```

Run tests with coverage:
```bash
go test -cover ./...
```

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](../LICENSE) file for details.

Copyright (c) 2026 Matthieu FREITAG

## 📚 Additional Resources

- [Go Documentation](https://go.dev/doc/)
- [Chi Router](https://github.com/go-chi/chi)
- [Redis Documentation](https://redis.io/docs/)
- [Viper Configuration](https://github.com/spf13/viper)
- [Zap Logging](https://github.com/uber-go/zap)
- [Swagger/OpenAPI](https://swagger.io/docs/)

## ⚠️ Disclaimer

Marketplace prices come from [Brick Owl](https://www.brickowl.com), which is not affiliated with this application and must be credited with a link wherever they are shown.

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this application.

BrickLink® is a trademark of the LEGO Group. This application may use data from BrickLink but is not affiliated with, endorsed by, or sponsored by BrickLink or the LEGO Group.
