import { useEffect, useRef } from "react"

import type { StagedFile } from "./import-queue"

/**
 * Queues the staged files a dialog was opened with. Waits for the formats, since they decide which
 * files the queue accepts, and queues each list once.
 */
export function useSeededFiles(
  staged: readonly StagedFile[] | undefined,
  ready: boolean,
  addStaged: (staged: readonly StagedFile[]) => void,
): void {
  const seeded = useRef<readonly StagedFile[] | undefined>(undefined)
  const add = useRef(addStaged)
  add.current = addStaged
  useEffect(() => {
    if (!ready || !staged?.length || seeded.current === staged) return
    seeded.current = staged
    add.current(staged)
  }, [staged, ready])
}
