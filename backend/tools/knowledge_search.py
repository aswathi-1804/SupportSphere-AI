from pydantic import BaseModel, Field
from backend.rag.retriever import retrieve_relevant_passages


class KnowledgeSearchInput(BaseModel):
    query: str = Field(..., min_length=2, max_length=500)
    top_k: int = Field(default=4, ge=1, le=8)


def run_knowledge_search(args: KnowledgeSearchInput) -> dict:
    passages = retrieve_relevant_passages(args.query, top_k=args.top_k)
    return {"match_count": len(passages), "passages": passages}
