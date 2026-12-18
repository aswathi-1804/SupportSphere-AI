from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.database.db import get_db
from backend.database.models import Ticket
from backend.tools.ticket_manager import TicketActionInput, run_ticket_action

router = APIRouter()


class CreateTicketRequest(BaseModel):
    user_id: str = "default"
    actor_name: str = "User"
    title: str
    description: str
    category: str = "Other"
    priority: str = "Medium"


@router.get("")
def list_tickets(db: Session = Depends(get_db)):
    rows = db.query(Ticket).order_by(Ticket.created_at.desc()).all()
    return {"tickets": [{"id": t.id, "ticket_code": t.ticket_code, "title": t.title, "status": t.status, "priority": t.priority} for t in rows]}


@router.post("")
def create_ticket(payload: CreateTicketRequest, db: Session = Depends(get_db)):
    return run_ticket_action(
        TicketActionInput(action="create", title=payload.title, description=payload.description, category=payload.category, priority=payload.priority),
        db=db,
        user_id=payload.user_id,
        actor_name=payload.actor_name,
    )


@router.get("/{ticket_id}")
def get_ticket(ticket_id: str, db: Session = Depends(get_db)):
    ticket = db.query(Ticket).filter(Ticket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return {"id": ticket.id, "ticket_code": ticket.ticket_code, "title": ticket.title, "status": ticket.status}


@router.put("/{ticket_id}")
def update_ticket(ticket_id: str, status: str, db: Session = Depends(get_db)):
    ticket = db.query(Ticket).filter(Ticket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    ticket.status = status
    db.commit()
    return {"id": ticket.id, "status": ticket.status}
