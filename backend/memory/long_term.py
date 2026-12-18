import uuid
from sqlalchemy.orm import Session
from backend.database.models import Memory


def save_long_term_memory(db: Session, user_id: str, category: str, title: str, content: str, approved: bool = True) -> Memory:
    mem = Memory(
        id=str(uuid.uuid4()),
        user_id=user_id,
        memory_type="long_term",
        category=category,
        title=title,
        content=content,
        user_approved=approved,
    )
    db.add(mem)
    db.commit()
    db.refresh(mem)
    return mem
