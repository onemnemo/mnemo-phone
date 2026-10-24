import { create } from "zustand"

import type { Root } from "@/components/transfer/folder-walk"
import type { StagedFile } from "@/components/transfer/import-queue"

export interface NoteTransferScope {
  label: string
  noteIds: string[]
  folderIds?: string[]
  fileName?: string
}

export interface NoteImportDestination {
  folderId: string
  label: string
}

export interface NoteTransferTarget {
  direction: "import" | "export" | "both"
  scope: NoteTransferScope | null
  destination?: NoteImportDestination | null
  dropped?: readonly Root[]
  /** Files the host already holds, queued for import as the dialog opens. */
  staged?: readonly StagedFile[]
}

interface NoteTransferState {
  target: NoteTransferTarget | null
  /** Counts opens that carry handed over files, so such a dialog starts fresh. */
  opened: number
  open: (target: NoteTransferTarget) => void
  close: () => void
}

/** A store because the entry points sit far apart and a menu item cannot own a dialog that outlives it. */
export const useNoteTransfer = create<NoteTransferState>((set) => ({
  target: null,
  opened: 0,
  open: (target) => set((state) => ({ target, opened: target.staged ? state.opened + 1 : state.opened })),
  close: () => set({ target: null }),
}))
