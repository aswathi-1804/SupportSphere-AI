from fastapi import APIRouter
from backend.tools.tool_registry import REGISTERED_TOOLS

router = APIRouter()


@router.get("")
def list_tools():
    return {"tools": [{"name": k, "permission": v["permission"]} for k, v in REGISTERED_TOOLS.items()]}
