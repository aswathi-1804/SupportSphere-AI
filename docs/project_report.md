# SupportSphere AI — Capstone Project Report

## 1. Problem Statement
Enterprise IT helpdesks face repetitive triage bottlenecks across Wi-Fi/DNS failures, OS crashes, software installation errors, printer spooler stalls, email configuration, and account lockouts. Static FAQ bots lack real diagnostic verification and safety controls.

## 2. Solution Summary
SupportSphere AI implements an autonomous, safety-bounded IT troubleshooting agent combining:
- **Gemini Function Calling** (`gemini-4-hydrogen`) over 8 registered, schema-validated tools.
- **Retrieval-Augmented Generation (RAG)** with `gemini-embedding-2` and persistent vector indexing over PDF, DOCX, and TXT runbooks.
- **Human-in-the-Loop Governance** requiring explicit approval for ticket escalations and administrative state changes.
- **Persistent SQLite State & Memory** tracking tickets, audit history, agent task steps, short-term/long-term memories, workflows, and evaluation runs.
