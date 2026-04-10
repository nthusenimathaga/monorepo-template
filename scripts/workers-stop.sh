#!/usr/bin/env bash
# Stop all 4 worker instances
# Usage: pnpm run workers:stop

echo "Stopping 4 workers..."

for i in 1 2 3 4; do
  PID_FILE=".workers/worker-$i.pid"
  
  if [ -f "$PID_FILE" ]; then
    PID=$(cat "$PID_FILE")
    if kill "$PID" 2>/dev/null; then
      echo "✓ worker-$i stopped (PID: $PID)"
    else
      echo "✗ worker-$i: failed to stop (PID was: $PID)"
    fi
    rm "$PID_FILE"
  fi
done

echo ""
echo "✓ All workers stopped."
