#!/usr/bin/env bash
# Check if all 4 workers are running and healthy

echo "Checking worker health..."
echo ""

if [ ! -d ".workers" ]; then
  echo "No .workers directory found. Workers may not be running."
  echo "Start them with: pnpm workers:start"
  exit 1
fi

for i in 1 2 3 4; do
  PID_FILE=".workers/worker-$i.pid"
  
  if [ ! -f "$PID_FILE" ]; then
    echo "✗ worker-$i: PID file not found"
    continue
  fi
  
  PID=$(cat "$PID_FILE")
  
  if ps -p "$PID" > /dev/null 2>&1; then
    echo "✓ worker-$i: Running (PID: $PID)"
  else
    echo "✗ worker-$i: Not running (PID was: $PID)"
  fi
done

echo ""
echo "Capacity check:"
echo "  4 workers × 50 concurrency = 200 parallel steps"
echo "  @ 250ms poll interval = ~4 workflows/sec"
echo "  = ~345,000 workflows/day (up from ~22,000)"
echo ""
echo "Queue status:"
echo "  Logs: tail -f logs/worker-*.log"
echo ""
