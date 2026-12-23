---
'@casualoffice/docs': minor
---

Spell-check can now check any language the host has a Hunspell dictionary for. The new `spellCheck` prop (or `configureSpellCheck()`) takes the language, a `loadDictionary(language)` loader, optional `alsoAccept` languages whose words are not flagged, and `singleLetterWords`. Nothing is fetched until spell-check is switched on, and the engine itself is now loaded on demand. `setSpellAssetUrls()` keeps working.
