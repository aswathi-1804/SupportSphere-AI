from sqlalchemy.orm import Session
from backend.database.models import Message


def get_short_term_context(db: Session, conversation_id: str, limit: int = 10) -> list[dict]:
    rows = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.desc())
        .limit(limit)
        .all()
    )
    return [{"role": r.role, "content": r.content} for r in reversed(rows)]
