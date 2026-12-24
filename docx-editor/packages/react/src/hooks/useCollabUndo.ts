/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * Undo / redo for a collab session, without making the collaboration
 * stack a requirement of the editor.
 *
 * Under collab, undo is owned by y-prosemirror's UndoManager (native
 * history is disabled), so the toolbar and the ref must run its
 * commands. But `y-prosemirror` is an optional peer: a host that embeds
 * the editor without collaboration does not install it, and a static
 * import here puts it in the module graph of every `<DocxEditor>` —
 * which a bundler that checks named imports (Vite / Rolldown) refuses to
 * build.
 *
 * The commands are therefore imported the first time an editor mounts
 * with external content, which is the only time they can do anything.
 * Until that import resolves — a few milliseconds, the module is already
 * loaded by whoever built the collab plugins — both report "nothing to
 * undo".
 */

import { useEffect, useState } from 'react';
import type { EditorState, Transaction } from 'prosemirror-state';

/** A y-prosemirror history command; without `dispatch` it only asks. */
export type CollabUndoCommand = (
  state: EditorState,
  dispatch?: (tr: Transaction) => void
) => boolean;

export interface CollabUndo {
  undo: CollabUndoCommand;
  redo: CollabUndoCommand;
}

const nothingToDo: CollabUndoCommand = () => false;
const NOT_LOADED: CollabUndo = { undo: nothingToDo, redo: nothingToDo };

/**
 * The y-prosemirror undo / redo commands once `enabled` (the editor's
 * content is driven by a CRDT); inert commands before that and for an
 * editor that never collaborates.
 */
export function useCollabUndo(enabled: boolean): CollabUndo {
  const [commands, setCommands] = useState<CollabUndo>(NOT_LOADED);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    void import('y-prosemirror').then(
      (y) => {
        if (!mounted) return;
        setCommands({
          undo: (state, dispatch) => !!y.undoCommand(state, dispatch),
          redo: (state, dispatch) => !!y.redoCommand(state, dispatch),
        });
      },
      () => {
        // External content without y-prosemirror: a CRDT of the host's
        // own. There is no history of ours to drive.
      }
    );
    return () => {
      mounted = false;
    };
  }, [enabled]);

  return commands;
}
