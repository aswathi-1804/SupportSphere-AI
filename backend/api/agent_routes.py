from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.agent.agent_core import SupportSphereAgent
from backend.database.db import get_db
from backend.database.models import AgentTask

router = APIRouter()


class AgentRunRequest(BaseModel):
    user_id: str = "default"
    actor_name: str = "User"
    prompt: str


@router.post("/run")
def run_agent(payload: AgentRunRequest, db: Session = Depends(get_db)):
    agent = SupportSphereAgent(db)
    return agent.execute(payload.user_id, payload.actor_name, payload.prompt)


@router.get("/tasks/{task_id}")
def get_task(task_id: str, db: Session = Depends(get_db)):
    task = db.query(AgentTask).filter(AgentTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return {"id": task.id, "status": task.status, "current_stage": task.current_stage, "final_response": task.final_response}


@router.post("/cancel/{task_id}")
def cancel_task(task_id: str, db: Session = Depends(get_db)):
    task = db.query(AgentTask).filter(AgentTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    task.status = "cancelled"
    db.commit()
    return {"status": "cancelled"}
