# SupportSphere AI — System Architecture

## Overview
SupportSphere AI separates presentation, orchestration, RAG retrieval, safety validation, and persistence into modular layers:

1. **Frontend (React + TypeScript + Vite + Tailwind CSS)**: 11 enterprise modules sharing a unified dark-navy sidebar shell, dual-theme switcher, and in-memory Bearer token session management.
2. **Backend API & Agent Orchestrator**:
   - **Live Full-Stack Server (`server.ts` + `server/`)**: Express + Node SQLite (`supportsphere.db`) + `@google/genai` Interactions API + SSE streaming for immediate preview & deployment.
   - **Python FastAPI Reference Backend (`backend/`)**: FastAPI + SQLAlchemy + ChromaDB + `google-genai` Python SDK structured for standalone Render deployment.
3. **Safety & Responsible AI Layer**: Prompt-injection filtering, host allowlisting (SSRF prevention), Zod/Pydantic argument validation, human approval gates, execution limits, and SQLite audit logging.
