import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteLibraryFolder } from "./api"
import { hiddenKindCounts } from "./tree-model"
import { KIND_ORDER, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

const COUNT_KEYS: Record<LibraryKind, string> = {
  note: "Pages",
  deck: "Decks",
  map: "Maps",
}

export interface LibraryScope {
  filter: LibraryFilter
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}

type Removed = Pick<LibraryFolder, "id" | "name">

// Asks before a delete that takes items the current filter hides.
export function useConfirmHiddenKinds({ filter, folders, items }: LibraryScope) {
  const t = useT()
  const lt = (key: string, params?: Record<string, string | number>) => t("Library", key, params)

  return async (removed: readonly Removed[]): Promise<boolean> => {
    const hidden: Partial<Record<LibraryKind, number>> = {}
    for (const folder of removed) {
      const counts = hiddenKindCounts(folder.id, folders, items, filter)
      for (const kind of KIND_ORDER) hidden[kind] = (hidden[kind] ?? 0) + (counts[kind] ?? 0)
    }
    const parts = KIND_ORDER.filter((kind) => hidden[kind]).map((kind) =>
      tPlural(t, "Library", COUNT_KEYS[kind], hidden[kind] ?? 0),
    )
    if (parts.length === 0) return true
    const joined = parts.length === 2 ? lt("JoinTwo", { 0: parts[0], 1: parts[1] }) : parts[0]
    const single = removed.length === 1
    return dialog.confirm({
      title: lt(single ? "HoldsTitle" : "MoveToTrash"),
      message: single ? lt("HoldsMessage", { 0: removed[0].name, 1: joined }) : lt("HoldsManyMessage", { 0: joined }),
      confirmLabel: lt(single ? "DeleteFolder" : "MoveToTrash"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })
  }
}

export function useRemoveFolder(scope: LibraryScope) {
  const undo = useUndoDelete()
  const confirmHidden = useConfirmHiddenKinds(scope)
  const deleteFolder = useDeleteLibraryFolder()

  return async (folder: Removed): Promise<boolean> => {
    if (!(await confirmHidden([folder]))) return false
    undo(await deleteFolder.mutateAsync(folder.id))
    return true
  }
}
