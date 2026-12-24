---
'@casualoffice/docs': patch
---

Fix shortcut hints that showed the Mac ⌘ / ⇧ glyphs on Windows and Linux: the command palette's entries and the list buttons' tooltips were written with the glyphs hard-coded, so "⌘O" appeared where the key is Ctrl+O. They are now written in the portable form and drawn per platform like every other hint.
