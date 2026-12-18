from dataclasses import dataclass


@dataclass(frozen=True)
class ExecutionLimits:
    max_iterations: int = 6
    max_tool_calls: int = 8
    tool_timeout_seconds: float = 12.0
