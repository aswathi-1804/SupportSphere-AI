from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.database.db import get_db
from backend.database.models import Memory
from backend.memory.long_term import save_long_term_memory

router = APIRouter()


class MemoryCreateRequest(BaseModel):
    user_id: str = "default"
    category: str
    title: str
    content: str
    user_approved: bool = True


@router.get("")
def list_memories(user_id: str = "default", db: Session = Depends(get_db)):
    rows = db.query(Memory).filter(Memory.user_id == user_id).all()
    return {"memories": [{"id": m.id, "title": m.title, "category": m.category, "content": m.content} for m in rows]}


@router.post("")
def create_memory_route(payload: MemoryCreateRequest, db: Session = Depends(get_db)):
    mem = save_long_term_memory(db, payload.user_id, payload.category, payload.title, payload.content, payload.user_approved)
    return {"id": mem.id, "title": mem.title}


@router.put("/{memory_id}")
def update_memory(memory_id: str, content: str, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter(Memory.id == memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    mem.content = content
    db.commit()
    return {"updated": True}


@router.delete("/{memory_id}")
def delete_memory(memory_id: str, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter(Memory.id == memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    db.delete(mem)
    db.commit()
    return {"deleted": True}
