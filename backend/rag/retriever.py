from backend.rag.embeddings import embed_chunks
from backend.rag.vector_store import get_chroma_collection


def retrieve_relevant_passages(query: str, top_k: int = 4) -> list[dict]:
    collection = get_chroma_collection()
    if collection.count() == 0:
        return []
    [query_vec] = embed_chunks([query])
    results = collection.query(query_embeddings=[query_vec], n_results=top_k)
    passages = []
    docs = (results.get("documents") or [[]])[0]
    metas = (results.get("metadatas") or [[]])[0]
    dists = (results.get("distances") or [[]])[0]
    for doc, meta, dist in zip(docs, metas, dists):
        passages.append({
            "content": doc,
            "metadata": meta,
            "score": round(max(0.0, 1.0 - float(dist)), 4),
        })
    return passages
