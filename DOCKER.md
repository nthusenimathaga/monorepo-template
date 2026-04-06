# Docker Setup

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose installed

## Services

### Redis

Redis 7 (Alpine) is used for BullMQ job queues and caching.

## Quick Start

```bash
# Start Redis
docker compose up -d

# Verify Redis is running
docker compose ps

# Check Redis health
docker exec neon-monorepo-redis redis-cli ping
# Expected output: PONG
```

## Management

```bash
# View logs
docker compose logs -f redis

# Stop Redis
docker compose down

# Stop Redis and remove data
docker compose down -v

# Restart Redis
docker compose restart redis
```

## Configuration

The container name is derived from the `APP_NAME` environment variable (defaults to `neon-monorepo`).

Redis runs with append-only persistence enabled (`--appendonly yes`), storing data in a named Docker volume `redis-data`.

### Connection Details

| Setting  | Value       |
|----------|-------------|
| Host     | `localhost` |
| Port     | `6379`      |
| Password | *(none)*    |
| DB       | `0`         |

These match the defaults in `.env.example`.
