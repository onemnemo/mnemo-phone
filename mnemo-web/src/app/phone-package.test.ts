// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useTransfer } from "@/flashcards/transfer/store"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"
import { toast } from "@/stores/toast"

import { installPhonePackageOpen, openIncomingPackage } from "./phone-package"

const platform = vi.hoisted(() => ({ android: true, ios: false }))
vi.mock("@/lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
  get isIos() {
    return platform.ios
  },
}))

const ID = "0123456789abcdef0123456789abcdef"
const OTHER = "fedcba9876543210fedcba9876543210"

type Route = (init?: RequestInit) => Response | Promise<Response>

function serve(routes: Record<string, Route>) {
  const calls: string[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      calls.push(`${method} ${url}`)
      const route = routes[`${method} ${url}`]
      return route ? route(init) : new Response(null, { status: 404 })
    }),
  )
  return calls
}

const json = (body: unknown, status = 200) => () =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

const deleted = () => new Response(null, { status: 204 })

function package_(contentType: string, fileName = "biology.mnemo", id = ID) {
  return {
    [`GET /api/transfer/incoming/${id}`]: json({ fileName, contentType, sizeBytes: 2048 }),
    [`DELETE /api/transfer/incoming/${id}`]: deleted,
  }
}

const cleanups: (() => void)[] = []

beforeEach(() => {
  window.location.hash = "#/overview"
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  platform.android = true
  delete (window as { MnemoAndroid?: unknown }).MnemoAndroid
  useNoteTransfer.getState().close()
  useTransfer.getState().close()
  useMindmapTransfer.getState().close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("opening a package another app handed over", () => {
  it("opens the note import with the staged file queued and goes to the notes page", async () => {
    const calls = serve(package_("notes"))

    await openIncomingPackage(ID)

    const target = useNoteTransfer.getState().target
    expect(target?.direction).toBe("import")
    expect(target?.staged).toEqual([{ stagingId: ID, name: "biology.mnemo", sizeBytes: 2048 }])
    expect(window.location.hash).toBe("#/notes")
    // The dialog owns the staged file now, and nothing downloads it.
    expect(calls).toEqual([`GET /api/transfer/incoming/${ID}`])
  })

  it("stays on an open note while the note import opens over it", async () => {
    serve(package_("notes"))
    window.location.hash = "#/notes/abc"

    await openIncomingPackage(ID)

    expect(useNoteTransfer.getState().target).not.toBeNull()
    expect(window.location.hash).toBe("#/notes/abc")
  })

  it("opens the deck import where the user already is", async () => {
    serve(package_("flashcards", "deck.mnemo"))

    await openIncomingPackage(ID)

    expect(useTransfer.getState().target?.staged?.[0]?.name).toBe("deck.mnemo")
    expect(window.location.hash).toBe("#/overview")
  })

  it("leaves an open map for the map library, where its import lives", async () => {
    serve(package_("mindmaps"))
    window.location.hash = "#/mindmap/map-1"

    await openIncomingPackage(ID)

    expect(useMindmapTransfer.getState().target?.staged).toHaveLength(1)
    expect(window.location.hash).toBe("#/mindmap")
  })

  it("says why a backup is refused, opens nothing and gives the file back", async () => {
    const warning = vi.spyOn(toast, "warning").mockImplementation(() => "")
    const calls = serve({
      [`GET /api/transfer/incoming/${ID}`]: json(
        { error: "profile_backup_requires_restore", message: "This is a full backup." },
        400,
      ),
      [`DELETE /api/transfer/incoming/${ID}`]: deleted,
    })

    await openIncomingPackage(ID)

    expect(warning).toHaveBeenCalledTimes(1)
    expect(warning.mock.calls[0]?.[1]?.description).toBeTruthy()
    expect(useNoteTransfer.getState().target).toBeNull()
    expect(calls).toContain(`DELETE /api/transfer/incoming/${ID}`)
  })

  it("refuses a kind no dialog takes and gives the file back", async () => {
    const warning = vi.spyOn(toast, "warning").mockImplementation(() => "")
    const calls = serve(package_("settings"))

    await openIncomingPackage(ID)

    expect(warning).toHaveBeenCalledTimes(1)
    expect(warning.mock.calls[0]?.[1]?.description).toBe("UnsupportedFormat")
    expect(useNoteTransfer.getState().target).toBeNull()
    expect(useTransfer.getState().target).toBeNull()
    expect(useMindmapTransfer.getState().target).toBeNull()
    expect(calls).toContain(`DELETE /api/transfer/incoming/${ID}`)
  })

  it("says the file could not be read when the shell could not stage it, without asking the host", async () => {
    const warning = vi.spyOn(toast, "warning").mockImplementation(() => "")
    const calls = serve({})

    await openIncomingPackage("failed")

    expect(warning).toHaveBeenCalledTimes(1)
    expect(warning.mock.calls[0]?.[1]?.description).toBe("ImportOpenedFileUnreadable")
    expect(calls).toEqual([])
  })

  it("opens only the newer package when one arrives while the first is still being read", async () => {
    const warning = vi.spyOn(toast, "warning").mockImplementation(() => "")
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const calls = serve({
      [`GET /api/transfer/incoming/${ID}`]: async () => {
        await held
        return json({ fileName: "first.mnemo", contentType: "notes", sizeBytes: 1 })()
      },
      [`DELETE /api/transfer/incoming/${ID}`]: deleted,
      ...package_("flashcards", "second.mnemo", OTHER),
    })

    const first = openIncomingPackage(ID)
    await openIncomingPackage(OTHER)
    release()
    await first

    expect(useTransfer.getState().target?.staged?.[0]?.stagingId).toBe(OTHER)
    expect(useNoteTransfer.getState().target).toBeNull()
    expect(calls).toContain(`DELETE /api/transfer/incoming/${ID}`)
    expect(calls).not.toContain(`DELETE /api/transfer/incoming/${OTHER}`)
    expect(warning).not.toHaveBeenCalled()
  })
})

describe("taking the package from the shell", () => {
  it("takes a package that was waiting before the page started, and later ones when called", async () => {
    serve(package_("flashcards"))
    const offered = [ID, "", ID]
    const takePackage = vi.fn(() => offered.shift() ?? "")
    ;(window as { MnemoAndroid?: unknown }).MnemoAndroid = { takePackage }

    cleanups.push(installPhonePackageOpen())
    await vi.waitFor(() => expect(useTransfer.getState().target).not.toBeNull())
    useTransfer.getState().close()

    window.__mnemoTakePackage!()
    window.__mnemoTakePackage!()
    await vi.waitFor(() => expect(useTransfer.getState().target).not.toBeNull())
    expect(takePackage).toHaveBeenCalledTimes(3)
  })

  it("does nothing on the desktop or without the bridge", () => {
    platform.android = false
    const takePackage = vi.fn(() => ID)
    ;(window as { MnemoAndroid?: unknown }).MnemoAndroid = { takePackage }
    cleanups.push(installPhonePackageOpen())
    expect(window.__mnemoTakePackage).toBeUndefined()

    platform.android = true
    delete (window as { MnemoAndroid?: unknown }).MnemoAndroid
    cleanups.push(installPhonePackageOpen())
    expect(window.__mnemoTakePackage).toBeUndefined()
    expect(takePackage).not.toHaveBeenCalled()
  })

  it("removes its hook when uninstalled", () => {
    ;(window as { MnemoAndroid?: unknown }).MnemoAndroid = { takePackage: () => "" }
    const uninstall = installPhonePackageOpen()
    expect(window.__mnemoTakePackage).toBeTypeOf("function")
    uninstall()
    expect(window.__mnemoTakePackage).toBeUndefined()
  })
})

describe("taking the package from the iOS shell", () => {
  afterEach(() => {
    platform.android = true
    platform.ios = false
    delete (window as { webkit?: unknown }).webkit
  })

  it("tells the shell it is ready and opens the id the shell sends", async () => {
    platform.android = false
    platform.ios = true
    serve(package_("flashcards"))
    const postMessage = vi.fn()
    ;(window as { webkit?: unknown }).webkit = { messageHandlers: { mnemo: { postMessage } } }

    cleanups.push(installPhonePackageOpen())
    expect(postMessage).toHaveBeenCalledWith("ready")
    window.__mnemoOpenPackage!(ID)
    await vi.waitFor(() => expect(useTransfer.getState().target).not.toBeNull())
  })

  it("removes its hook when uninstalled", () => {
    platform.android = false
    platform.ios = true
    const uninstall = installPhonePackageOpen()
    expect(window.__mnemoOpenPackage).toBeTypeOf("function")
    uninstall()
    expect(window.__mnemoOpenPackage).toBeUndefined()
  })
})
