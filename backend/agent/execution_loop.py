import json
import uuid
from google.genai import types
from backend.safety.execution_limits import ExecutionLimits
from backend.safety.permissions import requires_human_approval
from backend.services.gemini_service import generate_with_tools
from backend.tools.tool_registry import REGISTERED_TOOLS


def run_gemini_tool_loop(
    system_instruction: str,
    user_prompt: str,
    db,
    user_id: str,
    actor_name: str,
    limits: ExecutionLimits = ExecutionLimits(),
) -> str:
    declarations = [
        types.FunctionDeclaration(name=name, description=f"SupportSphere tool {name}")
        for name in REGISTERED_TOOLS
    ]
    contents: list = [user_prompt]
    tool_calls = 0

    for _ in range(limits.max_iterations):
        response = generate_with_tools(contents, system_instruction, declarations)
        function_calls = getattr(response, "function_calls", None) or []
        if not function_calls:
            return response.text or "Completed."

        for call in function_calls:
            if tool_calls >= limits.max_tool_calls:
                break
            tool_calls += 1
            entry = REGISTERED_TOOLS.get(call.name)
            if not entry:
                result = {"error": f"Unknown tool: {call.name}"}
            else:
                args = entry["schema"](**(call.args or {}))
                if requires_human_approval(call.name, getattr(args, "action", None)):
                    result = {"status": "approval_required", "message": "Human confirmation required."}
                else:
                    result = entry["runner"](args, db=db, user_id=user_id, actor_name=actor_name)
            contents.append(json.dumps({"tool": call.name, "id": str(uuid.uuid4()), "result": result}))

    return "Reached maximum execution iterations."
