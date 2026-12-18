from sqlalchemy.orm import Session
from backend.database.models import Memory


def retrieve_user_memories(db: Session, user_id: str, limit: int = 5) -> list[Memory]:
    return (
        db.query(Memory)
        .filter(Memory.user_id == user_id, Memory.user_approved.is_(True))
        .order_by(Memory.updated_at.desc())
        .limit(limit)
        .all()
    )
