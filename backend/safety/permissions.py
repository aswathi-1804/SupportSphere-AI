SENSITIVE_ACTIONS = {"ticket_manager:escalate", "ticket_manager:resolve", "knowledge:delete_system"}


def requires_human_approval(tool_name: str, action: str | None = None) -> bool:
    key = f"{tool_name}:{action}" if action else tool_name
    return key in SENSITIVE_ACTIONS
