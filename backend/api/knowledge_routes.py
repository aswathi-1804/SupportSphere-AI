import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.database.db import get_db
from backend.database.models import KnowledgeDocument
from backend.rag.chunker import chunk_text
from backend.rag.document_processor import extract_text_from_bytes
from backend.rag.embeddings import embed_chunks
from backend.rag.retriever import retrieve_relevant_passages
from backend.rag.vector_store import get_chroma_collection

router = APIRouter()


class SearchRequest(BaseModel):
    query: str
    top_k: int = 4


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form("Other"),
    user_id: str = Form("default"),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    text, file_type = extract_text_from_bytes(file.filename or "doc.txt", raw)
    chunks = chunk_text(text)
    doc_id = str(uuid.uuid4())
    vectors = embed_chunks(chunks)
    col = get_chroma_collection()
    col.add(
        ids=[f"{doc_id}_{i}" for i in range(len(chunks))],
        documents=chunks,
        embeddings=vectors,
        metadatas=[{"document_id": doc_id, "title": title, "category": category} for _ in chunks],
    )
    doc = KnowledgeDocument(id=doc_id, user_id=user_id, title=title, filename=file.filename or "doc.txt", file_type=file_type, category=category, content_text=text, chunk_count=len(chunks))
    db.add(doc)
    db.commit()
    return {"id": doc_id, "chunk_count": len(chunks)}


@router.get("/documents")
def list_documents(db: Session = Depends(get_db)):
    docs = db.query(KnowledgeDocument).all()
    return {"documents": [{"id": d.id, "title": d.title, "category": d.category, "chunk_count": d.chunk_count} for d in docs]}


@router.delete("/documents/{document_id}")
def delete_document(document_id: str, db: Session = Depends(get_db)):
    doc = db.query(KnowledgeDocument).filter(KnowledgeDocument.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    db.delete(doc)
    db.commit()
    return {"deleted": True}


@router.post("/search")
def search_knowledge(payload: SearchRequest):
    return {"passages": retrieve_relevant_passages(payload.query, payload.top_k)}
