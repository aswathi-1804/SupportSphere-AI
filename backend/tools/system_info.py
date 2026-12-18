import platform
from pydantic import BaseModel


class SystemInfoInput(BaseModel):
    scope: str = "server"


def run_system_info(_args: SystemInfoInput) -> dict:
    return {
        "server_environment": {
            "system": platform.system(),
            "release": platform.release(),
            "machine": platform.machine(),
            "python_version": platform.python_version(),
        },
        "note": "Server runtime telemetry only; excludes credentials and local user workstation files.",
    }
