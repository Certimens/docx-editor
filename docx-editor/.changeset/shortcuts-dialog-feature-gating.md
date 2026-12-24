---
'@casualoffice/docs': patch
---

The keyboard shortcuts dialog no longer lists a shortcut whose feature the host switched off: with `features={{ onlineLookups: false }}` the "Dictionary — Ctrl+Shift+Y" row is gone (the key combination does nothing in that case), and the outline shortcut follows `outline`. A `KeyboardShortcut` can name the `feature` it belongs to, so host-supplied shortcuts can be gated the same way.
