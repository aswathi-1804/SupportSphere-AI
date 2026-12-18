from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.config import settings
from backend.database.db import init_db
from backend.api import (
    agent_routes,
    knowledge_routes,
    memory_routes,
    ticket_routes,
    tool_routes,
    workflow_routes,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="SupportSphere AI Backend",
    version="1.0.0",
    description="Autonomous IT Helpdesk & Intelligent Troubleshooting Agent powered by Gemini, ChromaDB RAG, and FastAPI.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(agent_routes.router, prefix="/api/agent", tags=["Agent"])
app.include_router(ticket_routes.router, prefix="/api/tickets", tags=["Tickets"])
app.include_router(knowledge_routes.router, prefix="/api/knowledge", tags=["Knowledge Base"])
app.include_router(memory_routes.router, prefix="/api/memory", tags=["Memory"])
app.include_router(tool_routes.router, prefix="/api/tools", tags=["Tools"])
app.include_router(workflow_routes.router, prefix="/api/workflows", tags=["Workflows"])


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "SupportSphere AI (FastAPI)",
        "geminiConfigured": bool(settings.gemini_api_key),
        "geminiModel": settings.gemini_model,
    }
