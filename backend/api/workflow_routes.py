import json
import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.database.db import get_db
from backend.database.models import WorkflowDefinition

router = APIRouter()


class CreateWorkflowRequest(BaseModel):
    user_id: str = "default"
    name: str
    description: str
    category: str
    steps: list[dict]
    required_tools: list[str]


@router.get("")
def list_workflows(db: Session = Depends(get_db)):
    rows = db.query(WorkflowDefinition).all()
    return {"workflows": [{"id": w.id, "name": w.name, "category": w.category} for w in rows]}


@router.post("")
def create_workflow(payload: CreateWorkflowRequest, db: Session = Depends(get_db)):
    wf = WorkflowDefinition(
        id=str(uuid.uuid4()),
        user_id=payload.user_id,
        name=payload.name,
        description=payload.description,
        category=payload.category,
        steps_json=json.dumps(payload.steps),
        required_tools_json=json.dumps(payload.required_tools),
    )
    db.add(wf)
    db.commit()
    return {"id": wf.id, "name": wf.name}


@router.post("/{workflow_id}/run")
def run_workflow(workflow_id: str, db: Session = Depends(get_db)):
    wf = db.query(WorkflowDefinition).filter(WorkflowDefinition.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return {"workflow_id": wf.id, "status": "completed"}
