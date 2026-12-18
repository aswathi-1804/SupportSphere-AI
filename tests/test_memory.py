from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from backend.database.db import Base
from backend.memory.long_term import save_long_term_memory
from backend.memory.memory_retriever import retrieve_user_memories


def test_memory_save_and_retrieve():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    save_long_term_memory(db, "u1", "Device", "OS Profile", "Windows 11 24H2", approved=True)
    memories = retrieve_user_memories(db, "u1")
    assert len(memories) == 1
    assert memories[0].title == "OS Profile"
