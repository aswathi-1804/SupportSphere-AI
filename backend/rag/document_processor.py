from io import BytesIO
from pypdf import PdfReader
from docx import Document


def extract_text_from_bytes(filename: str, content: bytes) -> tuple[str, str]:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        reader = PdfReader(BytesIO(content))
        text = "\n\n".join(page.extract_text() or "" for page in reader.pages)
        return text.strip(), "pdf"
    if lower.endswith(".docx"):
        doc = Document(BytesIO(content))
        text = "\n\n".join(p.text for p in doc.paragraphs if p.text.strip())
        return text.strip(), "docx"
    if lower.endswith((".txt", ".md", ".log")):
        return content.decode("utf-8", errors="replace").strip(), "txt"
    raise ValueError("Unsupported file type. Upload PDF, DOCX, or TXT.")
