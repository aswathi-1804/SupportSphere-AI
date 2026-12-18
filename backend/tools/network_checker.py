import socket
import time
from pydantic import BaseModel, Field
from backend.safety.validators import is_allowed_diagnostic_host


class NetworkCheckInput(BaseModel):
    host: str = Field(..., min_length=1, max_length=253)
    port: int = Field(default=443)


def run_network_check(args: NetworkCheckInput) -> dict:
    if args.port not in (53, 80, 443):
        raise ValueError("Only ports 53, 80, and 443 are allowed.")
    allowed, target_or_err = is_allowed_diagnostic_host(args.host)
    if not allowed:
        raise ValueError(target_or_err)
    start = time.perf_counter()
    try:
        with socket.create_connection((target_or_err, args.port), timeout=5.0):
            latency_ms = round((time.perf_counter() - start) * 1000)
            return {"host": target_or_err, "port": args.port, "reachable": True, "latency_ms": latency_ms}
    except OSError as exc:
        latency_ms = round((time.perf_counter() - start) * 1000)
        return {"host": target_or_err, "port": args.port, "reachable": False, "latency_ms": latency_ms, "error": str(exc)}
