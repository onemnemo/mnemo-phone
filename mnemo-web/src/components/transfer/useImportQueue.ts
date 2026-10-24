import { useEffect, useRef, useState } from "react"

import { ApiError } from "@/api/client"
import { describeError } from "@/api/error-copy"
import type { TranslateFn } from "@/i18n/types"
import { toast } from "@/stores/toast"

import { chunked, dedupeKey, MAX_QUEUED, type PickedFile, type QueuedImport, type StagedFile } from "./import-queue"
import { importResultNotice, mergeResults, type ImportResultLike } from "./import-result"
import { discardIncoming } from "./incoming"

const UPLOAD_POOL = 4

export interface ImportQueueOptions<U, Q extends QueuedImport> {
  upload: (file: File) => Promise<U>
  /** Takes a file the host already holds, in place of uploading one. */
  adopt?: (stagingId: string) => Promise<U>
  discard: (uploadId: string) => unknown
  toRow: (key: string, upload: U) => Q
  accepts: (fileName: string) => boolean
  failureNote: (error: unknown, fileName: string) => string
  onEdit?: () => void
}

export interface ImportOutcome<R> {
  results: R[]
  error: unknown
  unsent: number
  closed: boolean
}

export function useImportQueue<U, Q extends QueuedImport>(options: ImportQueueOptions<U, Q>) {
  const [queue, setQueueState] = useState<Q[]>([])
  const [refused, setRefused] = useState<string[]>([])
  const [overflow, setOverflow] = useState(false)
  const [empty, setEmpty] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  // The ref is the source of truth since upload callbacks outlive any render.
  const queueRef = useRef<Q[]>([])
  const latest = useRef(options)
  latest.current = options
  // Uploads are never aborted so a removed row's bytes still get an id to discard.
  const running = useRef(new Set<string>())
  const waiting = useRef<Waiting[]>([])
  const alive = useRef(true)
  // Rows in a running request are consumed by the host so closing must not discard them.
  const sending = useRef(new Set<string>())

  const setQueue = (next: (current: Q[]) => Q[]) => {
    queueRef.current = next(queueRef.current)
    setQueueState(queueRef.current)
  }
  const patch = (key: string, change: Partial<Q>) =>
    setQueue((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)))
  const drop = (keys: Set<string>) => setQueue((current) => current.filter((row) => !keys.has(row.key)))

  const pump = () => {
    while (running.current.size < UPLOAD_POOL && waiting.current.length > 0) {
      const { key, name, file, staged } = waiting.current.shift()!
      running.current.add(key)
      const { upload, adopt } = latest.current
      const sent = staged
        ? (adopt?.(staged.stagingId) ?? Promise.reject(new Error("This dialog cannot take a staged file.")))
        : upload(file!)
      sent
        .then((upload) => {
          const row = latest.current.toRow(key, upload)
          if (alive.current && queueRef.current.some((queued) => queued.key === key)) patch(key, row)
          else if (row.uploadId) latest.current.discard(row.uploadId)
        })
        .catch((error: unknown) => {
          patch(key, { status: "rejected", notes: [{ text: latest.current.failureNote(error, name) }] } as Partial<Q>)
        })
        .finally(() => {
          running.current.delete(key)
          if (alive.current) pump()
        })
    }
  }

  useEffect(() => {
    // Set on the way in as well so a StrictMode remount does not discard every later upload.
    alive.current = true
    return () => {
      alive.current = false
      discardStaged(waiting.current)
      waiting.current = []
      for (const row of queueRef.current) {
        if (row.uploadId && !sending.current.has(row.key)) latest.current.discard(row.uploadId)
      }
    }
  }, [])

  const enqueue = (entries: readonly Entry[]) => {
    if (!alive.current) {
      discardStaged(entries)
      return
    }
    // Only a folder walk hands over nothing so its notice stands alone.
    setEmpty(entries.length === 0)
    if (entries.length === 0) return
    const seen = new Set(queueRef.current.map((row) => dedupeKey(row.path ?? "", row.name, row.sizeBytes)))
    const turnedAway: string[] = []
    const fresh: Q[] = []
    const left: Entry[] = []
    let full = false
    for (const entry of entries) {
      const { name, path, sizeBytes } = entry
      const id = dedupeKey(path, name, sizeBytes)
      if (full || seen.has(id)) {
        left.push(entry)
        continue
      }
      if (!latest.current.accepts(name)) {
        turnedAway.push(name)
        left.push(entry)
        continue
      }
      if (queueRef.current.length + fresh.length >= MAX_QUEUED) {
        full = true
        left.push(entry)
        continue
      }
      seen.add(id)
      const key = crypto.randomUUID()
      fresh.push({ key, name, path: path || undefined, sizeBytes, status: "uploading" } as Q)
      waiting.current.push({ ...entry, key })
    }
    discardStaged(left)
    setRefused(turnedAway)
    setOverflow(full)
    if (fresh.length > 0) {
      setQueue((current) => [...current, ...fresh])
      latest.current.onEdit?.()
    }
    pump()
  }

  const add = (picked: readonly PickedFile[]) =>
    enqueue(picked.map(({ file, path }) => ({ name: file.name, path, sizeBytes: file.size, file })))

  const addStaged = (staged: readonly StagedFile[]) =>
    enqueue(staged.map((file) => ({ name: file.name, path: "", sizeBytes: file.sizeBytes, staged: file })))

  const remove = (key: string) => {
    const row = queueRef.current.find((queued) => queued.key === key)
    discardStaged(waiting.current.filter((entry) => entry.key === key))
    waiting.current = waiting.current.filter((entry) => entry.key !== key)
    if (row?.uploadId) latest.current.discard(row.uploadId)
    drop(new Set([key]))
    latest.current.onEdit?.()
  }

  const importReady = async <R>(run: (rows: Q[]) => Promise<R>): Promise<ImportOutcome<R>> => {
    const ready = queueRef.current.filter((row) => row.status === "ready" && row.uploadId)
    const results: R[] = []
    let sent = 0
    setProgress({ done: 0, total: ready.length })
    try {
      for (const chunk of chunked(ready)) {
        if (!alive.current) break
        sending.current = new Set(chunk.map((row) => row.key))
        try {
          results.push(await run(chunk))
        } catch (error) {
          // A 400 is refused before the host opens a file so those uploads stay staged.
          if (!(error instanceof ApiError && error.status === 400)) drop(new Set(chunk.map((row) => row.key)))
          return { results, error, unsent: ready.length - sent, closed: !alive.current }
        }
        sent += chunk.length
        setProgress({ done: sent, total: ready.length })
        drop(new Set(chunk.map((row) => row.key)))
      }
      return { results, error: null, unsent: ready.length - sent, closed: !alive.current }
    } finally {
      sending.current = new Set()
      setProgress(null)
    }
  }

  return { queue, refused, overflow, empty, progress, add, addStaged, remove, importReady }
}

interface Entry {
  name: string
  path: string
  sizeBytes: number
  file?: File
  staged?: StagedFile
}

type Waiting = Entry & { key: string }

// A staged file nothing will adopt goes back to the host now rather than waiting for the sweep.
function discardStaged(entries: readonly Entry[]): void {
  for (const entry of entries) if (entry.staged) void discardIncoming(entry.staged.stagingId)
}

// Says nothing once the dialog has closed.
export function announceImport<R extends ImportResultLike>(
  t: TranslateFn,
  outcome: ImportOutcome<R>,
  phrase: (result: R) => string,
): boolean {
  if (outcome.closed) return false
  const failure = outcome.error === null ? undefined : describeError(t, outcome.error)
  const merged = mergeResults(outcome.results)
  if (!merged) {
    toast.warning(t("Common", "ImportFailedTitle"), { description: failure })
    return false
  }

  const result = outcome.error === null ? merged : { ...merged, failedFiles: merged.failedFiles + outcome.unsent }
  const notice = importResultNotice(t, result, phrase(result), outcome.error === null || !failure ? [] : [failure])
  const report = notice.tone === "success" ? toast.success : toast.warning
  report(t("Common", notice.titleKey), { description: notice.description || undefined })
  return true
}
