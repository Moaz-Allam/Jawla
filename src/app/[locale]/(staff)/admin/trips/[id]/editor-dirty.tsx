"use client";

import { createContext, type ReactNode, useContext, useState } from "react";

// Whether the trip editor holds unsaved changes. The publishing panel reads it: publishing checks
// the saved trip, so it asks the admin to save first.

type DirtyState = { dirty: boolean; setDirty: (dirty: boolean) => void };

const EditorDirtyContext = createContext<DirtyState>({ dirty: false, setDirty: () => {} });

export function EditorDirtyProvider({ children }: { children: ReactNode }) {
  const [dirty, setDirty] = useState(false);
  return <EditorDirtyContext value={{ dirty, setDirty }}>{children}</EditorDirtyContext>;
}

export function useEditorDirty(): DirtyState {
  return useContext(EditorDirtyContext);
}
