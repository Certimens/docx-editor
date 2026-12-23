---
'@casualoffice/docs': patch
---

Fix the strings `DocxEditor` builds itself (context menu, version preview bar, command palette) staying in English whatever `i18n` the host passed: the component read its translations above the `LocaleProvider` it renders. It is now wrapped so the locale is in place first.
