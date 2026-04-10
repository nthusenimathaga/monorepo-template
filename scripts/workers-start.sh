#!/usr/bin/env bash
# Start 4 worker instances in parallel with optimized settings
# Usage: pnpm run workers:start
# Or: bash scripts/workers-start.sh

set -e

echo "Starting 4 worker replicas with optimized settings:"
echo "  - WORKER_CONCURRENCY=50 (up from 10)"
echo "  - WORKER_POLL_INTERVAL_MS=250 (down from 1000)"
echo ""

# Clean up old processes if any
pkill -f "tsx src/index.ts" || true
sleep 1

# Start 4 workers in background
echo "[worker-1] Starting..."
(set -a; source .env; WORKER_CONCURRENCY=50 WORKER_POLL_INTERVAL_MS=250 pnpm --filter @neon-monorepo/worker dev > logs/worker-1.log 2>&1) &
WORKER_1_PID=$!

echo "[worker-2] Starting..."
(set -a; source .env; WORKER_CONCURRENCY=50 WORKER_POLL_INTERVAL_MS=250 pnpm --filter @neon-monorepo/worker dev > logs/worker-2.log 2>&1) &
WORKER_2_PID=$!

echo "[worker-3] Starting..."
(set -a; source .env; WORKER_CONCURRENCY=50 WORKER_POLL_INTERVAL_MS=250 pnpm --filter @neon-monorepo/worker dev > logs/worker-3.log 2>&1) &
WORKER_3_PID=$!

echo "[worker-4] Starting..."
(set -a; source .env; WORKER_CONCURRENCY=50 WORKER_POLL_INTERVAL_MS=250 pnpm --filter @neon-monorepo/worker dev > logs/worker-4.log 2>&1) &
WORKER_4_PID=$!

# Save PIDs for cleanup
mkdir -p .workers
echo "$WORKER_1_PID" > .workers/worker-1.pid
echo "$WORKER_2_PID" > .workers/worker-2.pid
echo "$WORKER_3_PID" > .workers/worker-3.pid
echo "$WORKER_4_PID" > .workers/worker-4.pid

echo ""
echo "✓ Started 4 workers:"
echo "  - worker-1 (PID: $WORKER_1_PID)"
echo "  - worker-2 (PID: $WORKER_2_PID)"
echo "  - worker-3 (PID: $WORKER_3_PID)"
echo "  - worker-4 (PID: $WORKER_4_PID)"
echo ""
echo "Monitor logs:"
echo "  tail -f logs/worker-*.log"
echo ""
echo "Stop with:"
echo "  pnpm run workers:stop"
echo ""
