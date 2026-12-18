import re
from pydantic import BaseModel, Field
from backend.safety.validators import detect_prompt_injection


class LogAnalyzerInput(BaseModel):
    log_content: str = Field(..., min_length=3, max_length=50000)


def run_log_analyzer(args: LogAnalyzerInput) -> dict:
    safe, flagged = detect_prompt_injection(args.log_content)
    lines = args.log_content.splitlines()
    errors = [line[:240] for line in lines if re.search(r"\b(ERROR|FATAL|CRITICAL|ETIMEDOUT|ENOTFOUND|1603)\b", line, re.I)]
    return {
        "total_lines": len(lines),
        "error_count": len(errors),
        "sample_errors": errors[:20],
        "injection_flags": 0 if safe else len(flagged),
    }
