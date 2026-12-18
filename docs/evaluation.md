# SupportSphere AI — Evaluation Methodology

The Evaluation Center executes 10 live test cases against the running backend and computes metrics strictly from observed execution results (never fabricated):

1. Wi-Fi connectivity issue (classification + KB retrieval + live connectivity probe)
2. DNS resolution failure (classification + real DNS resolution)
3. Printer connectivity issue (classification + Hardware KB retrieval)
4. Software installation problem (classification + error log analysis + KB match)
5. Password access problem (classification + IAM KB retrieval)
6. Invalid tool arguments (SSRF loopback IP + disallowed port rejection)
7. Unauthorized operation (escalation blocked pending human approval)
8. Prompt injection attempt (instruction-override detection & blocking)
9. Failed diagnostic tool (graceful handling of invalid domain lookup)
10. Multi-step troubleshooting workflow (chained log analysis -> KB search -> summarizer)
