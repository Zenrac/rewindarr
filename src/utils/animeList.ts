// The community's mapping between AniList and TVDB, TMDB and IMDb
// (https://github.com/Fribb/anime-lists, ODbL). It tells which AniList entry a
// season of a show is, which the media server's ID for the whole show can't.
import fs from 'fs/promises'
import { isPlainObject } from 'lodash'
import path from 'path'
import { getErrorCode, replaceFile } from './files'
import { isHostDown, markHostDown, markHostUp } from './hostBackoff'

export type AnimeListEntry = {
  anilist: number
  type?: string
  tvdb?: number
  tmdbShow?: number
  tmdbMovies?: number[]
  imdb?: string[]
  // The TVDB season, and how many of its episodes come before this entry
  season?: number
  offset?: number
}

export type AnimeList = {
  byAnilist: Map<number, AnimeListEntry>
  byTvdb: Map<number, AnimeListEntry[]>
  byTmdbShow: Map<number, AnimeListEntry[]>
  byTmdbMovie: Map<number, AnimeListEntry>
  byImdb: Map<string, AnimeListEntry[]>
}

export type AnimeIds = {
  tvdb?: number | null
  tmdb?: number | null
  imdb?: string | null
}

type ListFile = {
  version: number
  fetchedAt: number
  entries: AnimeListEntry[]
}

type ListState = {
  list: Promise<{ list: AnimeList; fetchedAt: number } | null> | null
}

const LIST_URL =
  'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json'
const VERSION = 1
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000
const TIMEOUT_MS = 15 * 1000
// The entries that hold episodes of a show, unlike its specials and movies
const SEASON_TYPES = ['TV', 'ONA']
const globalForList = globalThis as unknown as {
  rewindarrAnimeList?: ListState
}
const state: ListState = (globalForList.rewindarrAnimeList ??= { list: null })

export function getAnimeListFilePath(): string {
  return path.join(process.cwd(), 'config/anime-list.json')
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

// Only the fields used here, of the entries that are on AniList
export function parseAnimeList(data: unknown): AnimeListEntry[] {
  if (!Array.isArray(data)) {
    return []
  }

  return data.flatMap((raw) => {
    if (typeof raw?.anilist_id !== 'number') {
      return []
    }

    const movies = raw.themoviedb_id?.movie

    return [
      {
        anilist: raw.anilist_id,
        type: raw.type,
        tvdb: toNumber(raw.tvdb_id),
        tmdbShow: toNumber(raw.themoviedb_id?.tv),
        tmdbMovies: Array.isArray(movies) ? movies : undefined,
        imdb: Array.isArray(raw.imdb_id) ? raw.imdb_id : undefined,
        season: toNumber(raw.season?.tvdb),
        offset: toNumber(raw.episode_offset?.tvdb),
      },
    ]
  })
}

function append<K>(
  map: Map<K, AnimeListEntry[]>,
  key: K | undefined,
  entry: AnimeListEntry,
): void {
  if (key === undefined) {
    return
  }

  const entries = map.get(key)

  if (entries) {
    entries.push(entry)
  } else {
    map.set(key, [entry])
  }
}

export function indexAnimeList(entries: AnimeListEntry[]): AnimeList {
  const list: AnimeList = {
    byAnilist: new Map(),
    byTvdb: new Map(),
    byTmdbShow: new Map(),
    byTmdbMovie: new Map(),
    byImdb: new Map(),
  }

  for (const entry of entries) {
    list.byAnilist.set(entry.anilist, entry)
    append(list.byTvdb, entry.tvdb, entry)
    append(list.byTmdbShow, entry.tmdbShow, entry)
    entry.tmdbMovies?.forEach((id) => list.byTmdbMovie.set(id, entry))
    entry.imdb?.forEach((id) => append(list.byImdb, id, entry))
  }

  return list
}

async function readListFile(): Promise<ListFile | null> {
  try {
    const file = JSON.parse(await fs.readFile(getAnimeListFilePath(), 'utf8'))

    return isPlainObject(file) &&
      file.version === VERSION &&
      Array.isArray(file.entries)
      ? file
      : null
  } catch (error) {
    if (getErrorCode(error) !== 'ENOENT') {
      console.warn('[ANIME] - Unable to read the saved anime list!', error)
    }

    return null
  }
}

async function fetchList(): Promise<ListFile | null> {
  if (isHostDown(LIST_URL)) {
    return null
  }

  try {
    const response = await fetch(LIST_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`)
    }

    const entries = parseAnimeList(await response.json())

    if (!entries.length) {
      throw new Error('The list has no entries')
    }

    markHostUp(LIST_URL)

    return { version: VERSION, fetchedAt: Date.now(), entries }
  } catch (error) {
    markHostDown(LIST_URL)
    console.error("[ANIME] - Couldn't download the anime list!", error)

    return null
  }
}

async function loadList() {
  const saved = await readListFile()
  const isFresh = saved && Date.now() - saved.fetchedAt < REFRESH_MS
  const fetched = isFresh ? null : await fetchList()

  if (fetched) {
    await replaceFile(getAnimeListFilePath(), JSON.stringify(fetched)).catch(
      (error) => {
        console.error('[ANIME] - Unable to save the anime list!', error)
      },
    )
  }

  // An old list beats none
  const file = fetched ?? saved

  return file
    ? { list: indexAnimeList(file.entries), fetchedAt: file.fetchedAt }
    : null
}

// Null when it was never downloaded and can't be now
export async function getAnimeList(): Promise<AnimeList | null> {
  const loaded = await state.list

  if (loaded && Date.now() - loaded.fetchedAt < REFRESH_MS) {
    return loaded.list
  }

  state.list = loadList()

  return (await state.list)?.list ?? null
}

// For a title the media server has no AniList ID for. A show's first season
// stands for it.
export function findAnilistId(
  list: AnimeList,
  type: 'movie' | 'show',
  { tvdb, tmdb, imdb }: AnimeIds,
): number | null {
  if (type === 'movie') {
    const movie =
      (tmdb ? list.byTmdbMovie.get(tmdb) : undefined) ??
      (imdb ? list.byImdb.get(imdb)?.[0] : undefined)

    return movie?.anilist ?? null
  }

  const entries =
    (tvdb ? list.byTvdb.get(tvdb) : undefined) ??
    (tmdb ? list.byTmdbShow.get(tmdb) : undefined) ??
    []
  const seasons = entries.filter(
    (entry) => SEASON_TYPES.includes(entry.type ?? '') && entry.season !== 0,
  )

  seasons.sort(
    (a, b) =>
      (a.season ?? 1) - (b.season ?? 1) || (a.offset ?? 0) - (b.offset ?? 0),
  )

  return seasons[0]?.anilist ?? null
}

// The entry an episode belongs to, from its show's entry. That entry when the
// list can't tell.
export function findEpisodeEntry(
  list: AnimeList,
  showId: number,
  season: number | null,
  episode: number | null,
): number {
  const show = list.byAnilist.get(showId)

  // Season 0 holds the specials
  if (!show?.tvdb || !season) {
    return showId
  }

  // A later season the library keeps as a show of its own
  if (season === 1 && (show.season ?? 1) > 1) {
    return showId
  }

  const parts = (list.byTvdb.get(show.tvdb) ?? []).filter(
    (entry) =>
      SEASON_TYPES.includes(entry.type ?? '') &&
      entry.season === season &&
      (entry.offset ?? 0) < (episode ?? 1),
  )

  // The latest part to have started by the episode, and among equals the
  // show's own entry, then a TV one
  parts.sort(
    (a, b) =>
      (b.offset ?? 0) - (a.offset ?? 0) ||
      Number(b.anilist === showId) - Number(a.anilist === showId) ||
      Number(b.type === 'TV') - Number(a.type === 'TV'),
  )

  return parts[0]?.anilist ?? showId
}
