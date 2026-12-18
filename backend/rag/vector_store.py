import chromadb
from backend.config import settings


def get_chroma_collection():
    client = chromadb.PersistentClient(path=settings.chroma_persist_directory)
    return client.get_or_create_collection(name="supportsphere_kb")
