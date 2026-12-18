from google import genai
from google.genai import types
from backend.config import settings


def get_gemini_client() -> genai.Client:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")
    return genai.Client(api_key=settings.gemini_api_key)


def generate_embeddings(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    client = get_gemini_client()
    response = client.models.embed_content(
        model=settings.embedding_model,
        contents=texts,
    )
    return [list(emb.values) for emb in (response.embeddings or [])]


def generate_with_tools(contents: list, system_instruction: str, tool_declarations: list):
    client = get_gemini_client()
    return client.models.generate_content(
        model=settings.gemini_model,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=system_instruction,
            tools=[types.Tool(function_declarations=tool_declarations)],
        ),
    )
