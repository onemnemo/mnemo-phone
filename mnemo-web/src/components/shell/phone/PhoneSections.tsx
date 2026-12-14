import type { UseQueryResult } from "@tanstack/react-query"
import { useState } from "react"

import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { readNavigation } from "@/components/shell/sidebar/navigation"
import { useDecksQuery } from "@/flashcards/api"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import type { TranslateFn } from "@/i18n/types"
import { KIND_ICON } from "@/library/types"
import { useMindmapListQuery } from "@/mindmap/api"
import { useNotesQuery } from "@/notes/api"
import type { DeckSummaryDto, NoteSummaryDto } from "@/api/types"
import type { MindmapDocumentSummary } from "@/mindmap/model/document"

import { newestFirst } from "./list-model"
import { PhoneList, type ListQuery, type PhoneEntry } from "./PhoneList"
import { NoteGlyph } from "./PhoneRow"

const HOME_SHOWN = 40

function stateOf(...queries: UseQueryResult<unknown, unknown>[]): ListQuery {
  return {
    pending: queries.some((query) => query.isPending),
    failed: queries.some((query) => query.isError),
    retry: () => {
      for (const query of queries) if (query.isError) void query.refetch()
    },
  }
}

function noteEntry(note: NoteSummaryDto, t: TranslateFn): PhoneEntry {
  return {
    id: `note:${note.id}`,
    folderId: note.folderId,
    favourite: note.isFavorite,
    at: note.modifiedAt,
    mark: <NoteGlyph emoji={note.emoji} empty={note.isEmpty} />,
    title: note.title.trim() || t("Notes", "Untitled"),
    open: () => navigate("notes", note.id),
  }
}

// A deck that was never studied ranks by when it was made, so a new deck still shows near the top.
function deckEntry(deck: DeckSummaryDto, t: TranslateFn): PhoneEntry {
  const due = deck.dueCounts.total
  return {
    id: `deck:${deck.id}`,
    folderId: deck.folderId,
    favourite: false,
    at: deck.lastStudied ?? deck.createdAt,
    mark: deck.icon ? <NoteGlyph emoji={deck.icon} /> : <AppIcon name={KIND_ICON.deck} size={19} />,
    title: deck.name,
    badge: due > 0 ? tPlural(t, "Phone", { one: "DueCountOne", many: "DueCountMany" }, due) : undefined,
    open: () => navigate("flashcard-deck", deck.id),
  }
}

function mapEntry(map: MindmapDocumentSummary, t: TranslateFn): PhoneEntry {
  return {
    id: `map:${map.id}`,
    folderId: map.folderId ?? null,
    favourite: map.isFavorite ?? false,
    at: map.modifiedAt ?? null,
    mark: <AppIcon name={KIND_ICON.map} size={19} />,
    title: map.title.trim() || t("Mindmap", "UntitledMap"),
    open: () => navigate("mindmap", map.id),
  }
}

// Notes, decks and maps in one list, most recently touched first. Sections hidden in the sidebar stay out, as on desktop.
export function PhoneHome({ title }: { title: string | null }) {
  const t = useT()
  const [hidden] = useState(() => readNavigation().hidden)
  const notes = useNotesQuery(!hidden.includes("notes"))
  const decks = useDecksQuery(!hidden.includes("decks"))
  const maps = useMindmapListQuery(!hidden.includes("maps"))
  const shown = [hidden.includes("notes") ? null : notes, hidden.includes("decks") ? null : decks, hidden.includes("maps") ? null : maps]
  const entries = [
    ...(shown[0] ? (notes.data ?? []).map((note) => ({ ...noteEntry(note, t), label: t("Phone", "KindNote") })) : []),
    ...(shown[1] ? (decks.data ?? []).map((deck) => ({ ...deckEntry(deck, t), label: t("Phone", "KindDeck") })) : []),
    ...(shown[2] ? (maps.data ?? []).map((map) => ({ ...mapEntry(map, t), label: t("Phone", "KindMap") })) : []),
  ]
    .sort(newestFirst)
    .slice(0, HOME_SHOWN)
  const queries = shown.filter((query): query is NonNullable<typeof query> => query !== null)
  return <PhoneList title={title} entries={entries} query={stateOf(...queries)} favourites={false} folders={false} />
}

export function PhoneNotes({ title }: { title: string | null }) {
  const t = useT()
  const notes = useNotesQuery()
  const entries = (notes.data ?? []).map((note) => noteEntry(note, t))
  return <PhoneList title={title} entries={entries} query={stateOf(notes)} filterKey="mnemo.phone.notes-folder" />
}

export function PhoneDecks({ title }: { title: string | null }) {
  const t = useT()
  const decks = useDecksQuery()
  const entries = (decks.data ?? []).map((deck) => deckEntry(deck, t))
  return <PhoneList title={title} entries={entries} query={stateOf(decks)} filterKey="mnemo.phone.decks-folder" favourites={false} />
}

export function PhoneMaps({ title }: { title: string | null }) {
  const t = useT()
  const maps = useMindmapListQuery()
  const entries = (maps.data ?? []).map((map) => mapEntry(map, t))
  return <PhoneList title={title} entries={entries} query={stateOf(maps)} filterKey="mnemo.phone.maps-folder" />
}
