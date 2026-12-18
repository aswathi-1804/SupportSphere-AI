import json
from datetime import datetime, timezone
from sqlalchemy.orm import Session
from backend.database.models import AgentTask, TaskStep


def create_task_record(db: Session, task_id: str, user_id: str, user_request: str, category: str, plan: list[str]) -> AgentTask:
    task = AgentTask(
        id=task_id,
        user_id=user_id,
        user_request=user_request,
        category=category,
        current_stage="UNDERSTANDING",
        plan_json=json.dumps(plan),
        status="running",
    )
    db.add(task)
    db.commit()
    return task


def record_step(db: Session, step_id: str, task_id: str, order: int, stage: str, summary: str, status: str) -> None:
    db.add(TaskStep(id=step_id, task_id=task_id, step_order=order, stage=stage, summary=summary, status=status))
    db.query(AgentTask).filter(AgentTask.id == task_id).update({"current_stage": stage})
    db.commit()


def complete_task(db: Session, task_id: str, status: str, final_response: str | None = None, error: str | None = None) -> None:
    db.query(AgentTask).filter(AgentTask.id == task_id).update({
        "status": status,
        "current_stage": "COMPLETED" if status == "completed" else "ERROR",
        "final_response": final_response,
        "error_message": error,
        "completed_at": datetime.now(timezone.utc),
    })
    db.commit()
