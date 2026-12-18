from pydantic import BaseModel, Field


class SummarizerInput(BaseModel):
    issue_description: str = Field(..., min_length=3)
    diagnostic_findings: str = Field(..., min_length=3)


def run_summarizer(args: SummarizerInput) -> dict:
    return {
        "issue_summary": args.issue_description,
        "findings_digest": args.diagnostic_findings[:600],
        "escalation_recommended": any(k in args.diagnostic_findings.lower() for k in ("fail", "error", "timeout", "denied")),
    }
