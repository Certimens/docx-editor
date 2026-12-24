---
'@casualoffice/docs': minor
---

Spell-check now reads and queries its dictionary in a Web Worker. Building the engine for a language that inflects (French: three million word forms) took seconds on the page's thread and, even sliced, still paused it for up to 0.4 s several times; in the worker the page is not held at all. The worker ships with the package (`dist/spell.worker.mjs`, same origin — `worker-src 'self'` is the only CSP it needs) and is started automatically; when a worker cannot be started the dictionary is read on the page's thread as before. `spellCheck.worker` (`false`, or a function returning a `Worker`) opts out or supplies the worker. Results are unchanged; a word the worker has not seen yet is passed until its verdict arrives a moment later.
