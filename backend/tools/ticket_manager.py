import random
import uuid
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.database.models import Ticket, TicketHistory


class TicketActionInput(BaseModel):
    action: str
    ticket_id: str | None = None
    title: str | None = None
    description: str | None = None
    category: str = "Other"
    priority: str = "Medium"


def run_ticket_action(args: TicketActionInput, db: Session, user_id: str, actor_name: str, approved: bool = False) -> dict:
    if args.action == "create":
        tid = str(uuid.uuid4())
        code = f"SUP-{random.randint(10000, 99999)}"
        ticket = Ticket(
            id=tid,
            ticket_code=code,
            user_id=user_id,
            title=args.title or "IT Support Request",
            description=args.description or "",
            category=args.category,
            priority=args.priority,
            status="Open",
            assigned_team="Tier-1 Service Desk",
        )
        db.add(ticket)
        db.add(TicketHistory(id=str(uuid.uuid4()), ticket_id=tid, actor_id=user_id, actor_name=actor_name, action="created", new_value="Open"))
        db.commit()
        return {"ticket_id": tid, "ticket_code": code, "status": "Open"}
    if args.action == "escalate":
        if not approved:
            raise PermissionError("Human approval required to escalate ticket.")
        ticket = db.query(Ticket).filter(Ticket.id == args.ticket_id, Ticket.user_id == user_id).first()
        if not ticket:
            raise ValueError("Ticket not found.")
        ticket.status = "Escalated"
        db.commit()
        return {"ticket_id": ticket.id, "status": "Escalated"}
    rows = db.query(Ticket).filter(Ticket.user_id == user_id).order_by(Ticket.created_at.desc()).limit(20).all()
    return {"tickets": [{"id": t.id, "ticket_code": t.ticket_code, "title": t.title, "status": t.status} for t in rows]}
