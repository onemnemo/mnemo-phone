import { useDeleteDeck } from "@/flashcards/api"
import { useDeleteMindmap } from "@/mindmap/api"
import { useDeleteNote } from "@/notes/api"
import type { TrashActionDto } from "@/trash/types"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteLibraryFolder } from "./api"
import { useConfirmHiddenKinds, type LibraryScope } from "./folder-removal"
import type { TreeDragHandle } from "./tree/geometry"

export function useRemoveItems(scope: LibraryScope) {
  const undo = useUndoDelete()
  const confirmHidden = useConfirmHiddenKinds(scope)
  const deleteFolder = useDeleteLibraryFolder()
  const deleteNote = useDeleteNote()
  const deleteDeck = useDeleteDeck()
  const deleteMap = useDeleteMindmap()

  const removeOne = ({ kind, itemKind, id }: TreeDragHandle): Promise<TrashActionDto> => {
    if (kind === "folder") return deleteFolder.mutateAsync(id)
    if (itemKind === "deck") return deleteDeck.mutateAsync(id)
    return itemKind === "map" ? deleteMap.mutateAsync(id) : deleteNote.mutateAsync(id)
  }

  return async (handles: readonly TreeDragHandle[]): Promise<boolean> => {
    const folders = handles.filter((handle) => handle.kind === "folder").map(({ id, label }) => ({ id, name: label }))
    if (!(await confirmHidden(folders))) return false
    const done: TrashActionDto[] = []
    try {
      for (const handle of handles) done.push(await removeOne(handle))
    } catch {
      // The mutation reports the failure. What went before it can still be undone.
    }
    undo(done)
    return true
  }
}
