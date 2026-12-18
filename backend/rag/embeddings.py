from backend.services.gemini_service import generate_embeddings


def embed_chunks(chunks: list[str]) -> list[list[float]]:
    return generate_embeddings(chunks)
