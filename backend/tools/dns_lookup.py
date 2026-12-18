import socket
import time
from pydantic import BaseModel, Field


class DnsLookupInput(BaseModel):
    domain: str = Field(..., min_length=3, max_length=253)


def run_dns_lookup(args: DnsLookupInput) -> dict:
    domain = args.domain.strip().lower()
    if domain in {"localhost", "169.254.169.254"} or domain.endswith((".local", ".internal")):
        raise ValueError("Restricted internal hostname.")
    start = time.perf_counter()
    try:
        infos = socket.getaddrinfo(domain, None)
        ips = sorted({info[4][0] for info in infos})
        return {"domain": domain, "status": "resolved", "records": ips, "duration_ms": round((time.perf_counter() - start) * 1000)}
    except socket.gaierror as exc:
        return {"domain": domain, "status": "failed", "records": [], "error": str(exc)}
