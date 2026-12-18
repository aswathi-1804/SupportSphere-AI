import uuid
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from backend.database.models import Notification


class NotificationInput(BaseModel):
    recipient: str = Field(..., min_length=2)
    subject: str = Field(..., min_length=2)
    message: str = Field(..., min_length=2)
    ticket_id: str | None = None


def run_notification(args: NotificationInput, db: Session, user_id: str) -> dict:
    nid = str(uuid.uuid4())
    notif = Notification(
        id=nid,
        user_id=user_id,
        ticket_id=args.ticket_id,
        recipient=args.recipient,
        subject=args.subject,
        message=args.message,
        delivery_status="recorded",
    )
    db.add(notif)
    db.commit()
    return {"notification_id": nid, "delivery_status": "recorded"}
