def classify_issue(text: str) -> str:
    lower = text.lower()
    if any(k in lower for k in ("printer", "spooler", "usb", "hardware")):
        return "Hardware"
    if any(k in lower for k in ("password", "mfa", "lockout", "login", "sso")):
        return "Account access"
    if any(k in lower for k in ("email", "outlook", "smtp", "imap")):
        return "Email"
    if any(k in lower for k in ("phishing", "malware", "security", "breach")):
        return "Security"
    if any(k in lower for k in ("windows", "bsod", "install", "msi", "1603", "error")):
        return "Software"
    if any(k in lower for k in ("wi-fi", "wifi", "dns", "internet", "vpn", "network")):
        return "Network"
    return "Other"


def create_execution_plan(category: str) -> list[str]:
    return [
        f"Classify request under {category}",
        "Retrieve relevant knowledge-base passages and user memories",
        "Select and validate diagnostic tools via Gemini Function Calling",
        "Execute permitted diagnostics and synthesize final response",
    ]
