from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = "gemini-4-hydrogen"
    embedding_model: str = "gemini-embedding-2"
    database_url: str = "sqlite:///./supportsphere.db"
    chroma_persist_directory: str = "./chroma_db"
    frontend_origin: str = "http://localhost:5173"
    max_agent_iterations: int = 6
    max_tool_calls: int = 8
    tool_timeout_seconds: float = 12.0

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
