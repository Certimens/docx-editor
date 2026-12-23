---
'@casualoffice/docs': minor
---

The AI assistant stays off until the host opts in: the writer controller boots only when a worker was registered with `setWriterWorkerUrl()`, and "Ask AI" and the AI context-menu entries need the `ai` prop (or a host transport) rather than just an API key found in localStorage. `@mlc-ai/web-llm` and `@huggingface/transformers` become optional peer dependencies — install them if you build the writer worker.
