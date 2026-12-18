import json
from backend.agent.orchestrator import run_agent_orchestration
from sqlalchemy.orm import Session


class SupportSphereAgent:
    def __init__(self, db: Session):
        self.db = db

    def execute(self, user_id: str, actor_name: str, user_request: str) -> dict:
        return run_agent_orchestration(self.db, user_id=user_id, actor_name=actor_name, user_request=user_request)
