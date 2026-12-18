from backend.rag.chunker import chunk_text


def test_chunk_text_splits_with_overlap():
    text = "Sentence one. " * 80
    chunks = chunk_text(text, chunk_size=250, overlap=50)
    assert len(chunks) > 2
    assert all(len(c) <= 250 for c in chunks)
