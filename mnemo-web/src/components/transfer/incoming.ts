import { apiFetch, apiSend } from "@/api/client"

/** The import a staged file can be taken into. */
export type IncomingKind = "notes" | "flashcards" | "mindmaps"

/** Takes a file the host already holds as an upload of the given kind, without sending its bytes. */
export function adoptIncoming<U>(stagingId: string, kind: IncomingKind): Promise<U> {
  return apiFetch<U>(`/transfer/incoming/${encodeURIComponent(stagingId)}/${kind}`, { method: "POST" })
}

/** Gives back a staged file nothing will take. Failures are swallowed, since the host sweeps it later. */
export function discardIncoming(stagingId: string): Promise<void> {
  return apiSend(`/transfer/incoming/${encodeURIComponent(stagingId)}`, { method: "DELETE" }).catch(() => {})
}
