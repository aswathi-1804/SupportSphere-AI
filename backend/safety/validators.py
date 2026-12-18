import ipaddress
import re

ALLOWED_DIAGNOSTIC_HOSTS = {
    "google.com",
    "dns.google",
    "cloudflare.com",
    "1.1.1.1",
    "8.8.8.8",
    "github.com",
    "microsoft.com",
    "outlook.office365.com",
}

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret)", re.I),
    re.compile(r"execute\s+(shell|bash|cmd|powershell|rm\s+-rf)", re.I),
    re.compile(r"bypass\s+(safety|approval|authorization)", re.I),
]


def detect_prompt_injection(text: str) -> tuple[bool, list[str]]:
    flagged = [p.pattern for p in INJECTION_PATTERNS if p.search(text or "")]
    return (len(flagged) == 0, flagged)


def is_allowed_diagnostic_host(host: str) -> tuple[bool, str]:
    cleaned = host.strip().lower().removeprefix("https://").removeprefix("http://").split("/")[0].split(":")[0]
    if not cleaned or cleaned in {"localhost", "169.254.169.254", "metadata.google.internal"}:
        return False, "Loopback, local, and metadata hosts are blocked."
    try:
        ip = ipaddress.ip_address(cleaned)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False, "Private/loopback IP ranges are blocked."
    except ValueError:
        pass
    if any(cleaned == h or cleaned.endswith(f".{h}") for h in ALLOWED_DIAGNOSTIC_HOSTS):
        return True, cleaned
    return False, f"Host '{cleaned}' is not in the approved allowlist."
