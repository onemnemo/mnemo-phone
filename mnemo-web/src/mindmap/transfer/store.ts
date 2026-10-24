import { create } from "zustand"

import type { StagedFile } from "@/components/transfer/import-queue"

export interface MindmapTransferScope {
  label: string
  mapIds: string[]
  folderIds?: string[]
}

export interface MindmapImportDestination {
  folderId: string
  label: string
}

export interface MindmapTransferTarget {
  direction: "import" | "export" | "both"
  scope: MindmapTransferScope | null
  destination?: MindmapImportDestination | null
  dropped?: readonly File[]
  /** Files the host already holds, queued for import as the dialog opens. */
  staged?: readonly StagedFile[]
}

interface MindmapTransferState {
  target: MindmapTransferTarget | null
  /** Counts opens that carry handed over files, so such a dialog starts fresh. */
  opened: number
  open: (target: MindmapTransferTarget) => void
  close: () => void
}

// A store because the entry points sit far apart.
export const useMindmapTransfer = create<MindmapTransferState>((set) => ({
  target: null,
  opened: 0,
  open: (target) => set((state) => ({ target, opened: target.staged ? state.opened + 1 : state.opened })),
  close: () => set({ target: null }),
}))
