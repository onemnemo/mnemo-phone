/**
 * Opens a .mnemo file that another app handed to Mnemo on Android or iOS. The shell stages the file
 * and holds its staging id until the page takes it, and the page runs it through the import dialog
 * for the kind of package it is. The dialog takes the staged file as it is, so the bytes never
 * travel through the page.
 */

import { apiFetch } from "@/api/client"
import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import type { StagedFile } from "@/components/transfer/import-queue"
import { discardIncoming } from "@/components/transfer/incoming"
import { useTransfer } from "@/flashcards/transfer/store"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import type { TranslateFn } from "@/i18n/types"
import { isAndroid, isIos } from "@/lib/platform"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"
import { toast } from "@/stores/toast"

declare global {
  interface Window {
    /** Called by the Android shell when it has a file for the page to open. */
    __mnemoTakePackage?: () => void
    /** Called by the iOS shell with the staging id of a file for the page to open. */
    __mnemoOpenPackage?: (stagingId: string) => void
  }
}

interface PackageBridge {
  takePackage(): string
}

interface IncomingPackage {
  fileName: string
  contentType: string
  sizeBytes: number
}

const STAGING_ID = /^[0-9a-f]{32}$/

function importFailed(reason: (t: TranslateFn) => string | undefined): void {
  const t = createTranslate(useI18nStore.getState().bundle)
  toast.warning(t("Common", "ImportFailedTitle"), { description: reason(t) })
}

const unreadable = (t: TranslateFn) => t("Common", "ImportOpenedFileUnreadable")

function openImport(contentType: string, file: StagedFile): boolean {
  const staged = [file]
  const hash = window.location.hash
  if (contentType === "notes") {
    useNoteTransfer.getState().open({ direction: "import", scope: null, staged })
    if (!hash.startsWith("#/notes")) navigate("notes")
    return true
  }
  if (contentType === "flashcards") {
    useTransfer.getState().open({ direction: "import", scope: null, staged })
    return true
  }
  if (contentType === "mindmaps") {
    useMindmapTransfer.getState().open({ direction: "import", scope: null, staged })
    // The dialog lives on the library page, not on an open map.
    if (hash !== "#/mindmap") navigate("mindmap")
    return true
  }
  return false
}

// Counts takes, so a package that arrives while an earlier one is still being read wins.
let latestTake = 0

/** Reads what a staged package holds and opens the import dialog that takes it. */
export async function openIncomingPackage(stagingId: string): Promise<void> {
  // The shell's failed marker, or anything else that is not an id it minted.
  if (!STAGING_ID.test(stagingId)) {
    importFailed(unreadable)
    return
  }
  const take = ++latestTake
  let incoming: IncomingPackage
  try {
    incoming = await apiFetch<IncomingPackage>(`/transfer/incoming/${stagingId}`)
  } catch (error) {
    void discardIncoming(stagingId)
    if (take === latestTake) importFailed((t) => describeError(t, error) ?? unreadable(t))
    return
  }
  if (take !== latestTake) {
    void discardIncoming(stagingId)
    return
  }
  // From here the dialog owns the staged file, and gives it back if it is closed unused.
  if (!openImport(incoming.contentType, { stagingId, name: incoming.fileName, sizeBytes: incoming.sizeBytes })) {
    void discardIncoming(stagingId)
    importFailed((t) => t("Errors", "UnsupportedFormat"))
  }
}

export function installPhonePackageOpen(): () => void {
  if (isIos) return installIosPackageOpen()
  if (!isAndroid) return () => {}
  const bridge = (window as { MnemoAndroid?: Partial<PackageBridge> }).MnemoAndroid
  if (typeof bridge?.takePackage !== "function") return () => {}

  const take = () => {
    const offered = bridge.takePackage!()
    if (offered) void openIncomingPackage(offered)
  }
  window.__mnemoTakePackage = take
  // A file that arrived before the page was up is waiting already.
  take()
  return () => {
    if (window.__mnemoTakePackage === take) delete window.__mnemoTakePackage
  }
}

interface IosBridge {
  postMessage(message: string): void
}

// WKWebView has no synchronous bridge, so the shell holds the id until the page says it is ready.
function installIosPackageOpen(): () => void {
  const open = (stagingId: string) => void openIncomingPackage(stagingId)
  window.__mnemoOpenPackage = open
  const bridge = (window as { webkit?: { messageHandlers?: { mnemo?: Partial<IosBridge> } } }).webkit?.messageHandlers?.mnemo
  bridge?.postMessage?.("ready")
  return () => {
    if (window.__mnemoOpenPackage === open) delete window.__mnemoOpenPackage
  }
}
