---
'@casualoffice/docs': patch
---

Keyboard fixes for the dialogs that are not on the shared shell: Custom spacing and Borders and shading now take focus when they open (it used to stay in the document, so Tab never reached them), they and Bookmarks keep Tab inside while open, and the command palette closes with Escape from anywhere in it, not only from the search field. When a dialog closes and the element that opened it is gone (a menu entry), focus returns to the document instead of falling to the page body.
