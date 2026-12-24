---
'@casualoffice/docs': patch
---

Fix the page freezing for several seconds when spell-check loads a large dictionary (French: about 3.5 s on first open). The dictionary is now read into the engine in short slices that give the thread back, so the page keeps painting and taking keystrokes; the engine built this way is identical.
