import { create } from "zustand"

import type { StagedFile } from "@/components/transfer/import-queue"

export interface TransferScope {
  label: string
  deckIds: string[]
  folderIds?: string[]
  /** Both scopes send the same ids. This flag alone decides backup or export. */
  wholeCollection?: boolean
}

export interface ImportDestination {
  folderId: string
  label: string
}

export interface TransferTarget {
  direction: "import" | "export" | "both"
  scope: TransferScope | null
  destination?: ImportDestination | null
  dropped?: readonly File[]
  /** Files the host already holds, queued for import as the dialog opens. */
  staged?: readonly StagedFile[]
}

interface TransferState {
  target: TransferTarget | null
  /** Counts opens that carry handed over files, so such a dialog starts fresh. */
  opened: number
  open: (target: TransferTarget) => void
  close: () => void
}

/** A store because the two entry points sit far apart. A menu cannot own a dialog. */
export const useTransfer = create<TransferState>((set) => ({
  target: null,
  opened: 0,
  open: (target) => set((state) => ({ target, opened: target.staged ? state.opened + 1 : state.opened })),
  close: () => set({ target: null }),
}))
