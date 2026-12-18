# SupportSphere AI

**Autonomous IT Helpdesk & Intelligent Troubleshooting Agent**

SupportSphere AI is a full-stack Generative AI IT helpdesk platform combining Gemini Function Calling, Retrieval-Augmented Generation (RAG), persistent user-scoped memory, eight registered diagnostic and ticketing tools, workflow automation, real-time execution monitoring, and a responsible-AI safety layer.

---

## 1. Project Overview
IT service desks spend significant time triaging recurring network, OS, software, email, printer, and account-access issues. SupportSphere AI automates initial diagnostics safely: it classifies the problem, retrieves relevant troubleshooting runbooks, runs allowlisted diagnostic checks, enforces human confirmation before sensitive changes, and creates or escalates structured support tickets.

## 2. Problem Statement
Conventional helpdesk chatbots cannot verify live connectivity, inspect error logs safely, maintain audit trails, or prevent unauthorized actions. Organizations need an agentic architecture that connects LLM reasoning with real diagnostic tools under strict security and human-approval guardrails.

## 3. Project Objectives
- Integrate **Google Gemini** (`gemini-4-hydrogen` + `gemini-embedding-2`) for multi-step function calling and semantic retrieval.
- Ground answers in uploaded **PDF, DOCX, and TXT** troubleshooting documentation treated strictly as untrusted reference data.
- Provide **8 registered diagnostic & ticketing tools** with schema validation, timeouts, idempotency, and audit logging.
- Persist **tickets, audit history, conversations, tasks, steps, memories, workflows, and evaluations** in SQLite.

## 4. Features
- **Dashboard**: Real SQLite KPIs, status/category breakdowns, tool execution metrics, and recent resolutions.
- **AI Support Workspace**: Conversational troubleshooting with attachments, Markdown rendering, ticket creation, human-approval prompts, and live step inspection.
- **Ticket Management**: Full CRUD, search/filtering, team assignment (admin), escalation confirmation, and audit history.
- **Knowledge Base & RAG**: Document upload (PDF/DOCX/TXT), overlapping chunking, Gemini embeddings, semantic search, and deletion confirmation.
- **AI Agent Center & Execution Monitor**: 9-stage orchestration pipeline visualization, real-time SSE/polling task monitor, and task cancellation.
- **Diagnostic Tools**: Network Connectivity Checker, DNS Lookup, System Information (server vs client separated), Error Log Analyzer, Knowledge Search, Ticket Manager, Troubleshooting Summarizer, and Notification Service.
- **Memory Center**: User-controlled short-term and long-term memory management.
- **Automation Studio**: 4 built-in multi-step workflows plus a custom Workflow Builder.
- **Evaluation Center**: Live 10-case benchmark suite calculating real classification, tool, RAG, safety, and latency metrics.

## 5. Technology Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, `react-markdown`.
- **Full-Stack Runtime**: Express + `tsx` + Node `node:sqlite` + `@google/genai` (runs live on port 3000).
- **Python Companion Backend**: FastAPI, Pydantic, SQLAlchemy, ChromaDB, `google-genai` Python SDK (`backend/`).
- **Testing**: Node integration tests + Pytest suite (`tests/`).
- **Deployment**: Netlify (`netlify.toml`) + Render (`render.yaml`).

## 6. System Architecture Diagram

```mermaid
flowchart TB
    UI[React + TypeScript + Vite Frontend\n11 Workspace Modules] -->|REST / SSE + Bearer Auth| API[Backend API Router\nExpress / FastAPI]
    API --> Auth[Scrypt Auth & RBAC Ownership]
    API --> Safety[Safety Layer\nPrompt Guard · SSRF Allowlist · Zod/Pydantic]
    API --> Agent[Agent Orchestrator\nGemini Function Calling Loop]
    Agent --> Gemini[Google Gemini API\ngemini-4-hydrogen & gemini-embedding-2]
    Agent --> RAG[RAG Engine\nPDF/DOCX/TXT Chunker & Vector Store]
    Agent --> Memory[Memory Center\nShort-Term & Long-Term]
    Agent --> Tools[Central Tool Registry\n8 Allowlisted Diagnostic & Ticket Tools]
    API --> DB[(SQLite Database\nsupportsphere.db)]
    Tools --> DB
```

## 7. Agent Workflow Diagram

```mermaid
flowchart LR
    U[User Request] --> C[Issue Understanding & Classification]
    C --> M[Memory & RAG Retrieval]
    M --> P[Task Planning]
    P --> G[Gemini Function Calling]
    G --> S{Safety & Approval Check}
    S -->|Blocked| B[Refuse & Audit Log]
    S -->|Needs Approval| H[Pause for Human Confirmation]
    H -->|Approved| T[Execute Tool]
    S -->|Permitted| T[Execute Tool]
    T --> R[Process Result & Persist Step]
    R -->|More Steps| G
    R -->|Complete| F[Generate Structured Response]
```

## 8. Installation & Environment Configuration

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Set `GEMINI_API_KEY` in `.env` (or in AI Studio **Settings > Secrets**). Never place API keys in frontend code.

## 9. Running the Full-Stack App (Node + Vite)
```bash
npm install
npm run dev
```
The server starts on `http://localhost:3000`.

## 10. Running the Python FastAPI Backend
```bash
python3 -m venv venv
source venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

## 11. API Documentation
- `GET /api/health` — Service & configuration status
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/bootstrap-admin`
- `POST /api/agent/run`, `GET /api/agent/tasks/{task_id}`, `POST /api/agent/tasks/{task_id}/approve`, `POST /api/agent/cancel/{task_id}`
- `GET /api/tickets`, `POST /api/tickets`, `GET /api/tickets/{ticket_id}`, `PUT /api/tickets/{ticket_id}`
- `POST /api/knowledge/upload`, `GET /api/knowledge/documents`, `DELETE /api/knowledge/documents/{document_id}`, `POST /api/knowledge/search`
- `GET /api/memory`, `POST /api/memory`, `PUT /api/memory/{memory_id}`, `DELETE /api/memory/{memory_id}`
- `GET /api/tools`, `POST /api/tools/{tool_name}/execute`
- `GET /api/workflows`, `POST /api/workflows`, `POST /api/workflows/{workflow_id}/run`
- `GET /api/evaluation/metrics`, `POST /api/evaluation/run`

## 12. Testing
Run live Node backend integration tests:
```bash
node --test tests/api_integration.test.mjs
```
Run Python unit tests:
```bash
pytest tests/
```

## 13. Deployment
- **Frontend (Netlify)**: Uses `netlify.toml` (`npm run build`, publish `dist/`). Update the `/api/*` redirect URL to your deployed Render backend URL.
- **Backend (Render)**: Uses `render.yaml` (`uvicorn backend.main:app --host 0.0.0.0 --port $PORT`). Configure `GEMINI_API_KEY` and `FRONTEND_ORIGIN` in Render environment variables.

## 14. Limitations & Future Scope
- **Limitations**: Network and DNS probes run from the backend server network rather than the user's local NIC; external email delivery requires configuring `NOTIFICATION_WEBHOOK_URL`.
- **Future Scope**: Enterprise SSO (SAML/OIDC), signed local diagnostic agent helper for endpoint NIC telemetry, and multi-tenant PostgreSQL support.
