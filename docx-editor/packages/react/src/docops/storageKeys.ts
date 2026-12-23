/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * localStorage keys shared between the DocOps panel and the editor shell.
 * Kept apart from `DocOpsPanel.tsx` so the shell can read them without
 * pulling the panel (and the agent runtime behind it) into its own chunk.
 */

/** Where the DocOps panel keeps the user-supplied LLM API key. */
export const API_KEY_STORAGE = 'casual_docops_api_key';
