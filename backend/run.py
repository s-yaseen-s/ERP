# backend/run.py
import uvicorn
import socket
import sys

def find_free_port():
    """Find a free port"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('', 0))
        s.listen(1)
        port = s.getsockname()[1]
    return port

if __name__ == "__main__":
    port = 8000  # Fixed port instead of find_free_port()
    print(f"PORT:{port}", flush=True)
    sys.stdout.flush()
    
    # workers MUST stay at 1: asyncio in-memory stock locks and rate-limiter
    # are process-local and will silently break with multiple workers.
    # Switch to Redis-backed locks before increasing this.
    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=port,
        log_level="info",
        workers=1,
    )