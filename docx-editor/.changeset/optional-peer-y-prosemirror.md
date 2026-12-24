---
'@casualoffice/docs': patch
---

Fix the build of an app that embeds the editor without collaboration: `DocxEditor` imported `y-prosemirror`, an optional peer, statically, and bundlers that check named imports (Vite 8 / Rolldown) failed with `MISSING_EXPORT "undoCommand"`. The undo commands are now imported only by an editor in collaboration mode.
