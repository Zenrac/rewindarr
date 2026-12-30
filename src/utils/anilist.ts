// AniList's public GraphQL API, with its answers saved in config/anilist.json
import { AnimeMedia } from '@/types/anime'
import fs from 'fs/promises'
import { chunk, isPlainObject, uniqBy } from 'lodash'
import path from 'path'
import { getErrorCode, replaceFile } from './files'
import { isHostDown, markHostDown, markHostUp } from './hostBackoff'

type SavedMedia = {
  checkedAt: number
  // Null for an ID AniList doesn't know
  media: AnimeMedia | null
}

type MediaFile = {
  version: number
  media: Record<string, SavedMedia>
}

type AnilistState = {
  saved: Promise<Map<number, SavedMedia>> | null
  // One read at a time, to keep to the rate limit
  queue: Promise<void>
}

type AnilistMedia = {
  id: number
  source: string | null
  season: AnimeMedia['season']
  seasonYear: number | null
  endDate?: {
    year: number | null
    month: number | null
    day: number | null
  } | null
  coverImage?: { large: string | null } | null
  popularity?: number | null
  averageScore?: number | null
  tags?: {
    name: string
    rank: number
    isAdult: boolean
    isMediaSpoiler: boolean
    isGeneralSpoiler: boolean
  }[]
  studios: {
    edges: {
      isMain: boolean
      node: { id: number; name: string; isAnimationStudio: boolean }
    }[]
  } | null
}

const ANILIST_URL = 'https://graphql.anilist.co'
const VERSION = 4
const PAGE_SIZE = 50
const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000
const MISSING_TTL_MS = 7 * 24 * 60 * 60 * 1000
const TIMEOUT_MS = 10 * 1000
// AniList allows 30 requests a minute
const PACE_MS = 2 * 1000
const MAX_RETRY_MS = 60 * 1000
// How long a Rewind waits. The reading goes on after it.
const WAIT_MS = 10 * 1000
const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${PAGE_SIZE}) {
    media(id_in: $ids, type: ANIME) {
      id
      source
      season
      seasonYear
      endDate { year month day }
      coverImage { large }
      popularity
      averageScore
      tags { name rank isAdult isMediaSpoiler isGeneralSpoiler }
      studios { edges { isMain node { id name isAnimationStudio } } }
    }
  }
}`
const globalForAnilist = globalThis as unknown as {
  rewindarrAnilist?: AnilistState
}
const state: AnilistState = (globalForAnilist.rewindarrAnilist ??= {
  saved: null,
  queue: Promise.resolve(),
})

export function getAnilistFilePath(): string {
  return path.join(process.cwd(), 'config/anilist.json')
}

async function readMediaFile(): Promise<Map<number, SavedMedia>> {
  try {
    const file = JSON.parse(await fs.readFile(getAnilistFilePath(), 'utf8'))

    if (
      isPlainObject(file) &&
      file.version === VERSION &&
      isPlainObject(file.media)
    ) {
      return new Map(
        Object.entries((file as MediaFile).media).map(([id, saved]) => [
          Number(id),
          saved,
        ]),
      )
    }
  } catch (error) {
    if (getErrorCode(error) !== 'ENOENT') {
      console.warn('[ANILIST] - Unable to read the saved answers!', error)
    }
  }

  return new Map()
}

function getSaved(): Promise<Map<number, SavedMedia>> {
  state.saved ??= readMediaFile()

  return state.saved
}

async function writeMediaFile(): Promise<void> {
  const file: MediaFile = {
    version: VERSION,
    media: Object.fromEntries(await getSaved()),
  }

  await replaceFile(getAnilistFilePath(), JSON.stringify(file)).catch(
    (error) => {
      console.error('[ANILIST] - Unable to save the answers!', error)
    },
  )
}

// The main animation studios. An entry without a main one still counts its
// studio when there's only one.
export function toAnimeMedia(media: AnilistMedia): AnimeMedia {
  const animators = uniqBy(
    (media.studios?.edges ?? []).filter((edge) => edge.node.isAnimationStudio),
    (edge) => edge.node.id,
  )
  const main = uniqBy(
    (media.studios?.edges ?? []).filter(
      (edge) => edge.isMain && edge.node.isAnimationStudio,
    ),
    (edge) => edge.node.id,
  )
  const studios = main.length ? main : animators.length === 1 ? animators : []

  return {
    source: media.source,
    season: media.season,
    seasonYear: media.seasonYear,
    endsAt:
      media.endDate?.year && media.endDate.month
        ? Date.UTC(
            media.endDate.year,
            media.endDate.month - 1,
            media.endDate.day ?? 28,
          )
        : null,
    image: media.coverImage?.large ?? null,
    popularity: media.popularity ?? null,
    score: media.averageScore ?? null,
    tags: (media.tags ?? [])
      .filter(
        (tag) =>
          tag.rank >= 60 &&
          !tag.isAdult &&
          !tag.isMediaSpoiler &&
          !tag.isGeneralSpoiler,
      )
      .map((tag) => tag.name),
    studios: studios.map(({ node }) => ({ id: node.id, name: node.name })),
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchBatch(
  ids: number[],
  canRetry = true,
): Promise<AnilistMedia[] | null> {
  try {
    const response = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: QUERY, variables: { ids } }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (response.status === 429 && canRetry) {
      const seconds = Number(response.headers.get('retry-after')) || 60

      await response.body?.cancel()
      await wait(Math.min(seconds * 1000, MAX_RETRY_MS))

      return fetchBatch(ids, false)
    }

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`)
    }

    const media = (await response.json())?.data?.Page?.media

    if (!Array.isArray(media)) {
      throw new Error('Unexpected response')
    }

    markHostUp(ANILIST_URL)

    return media
  } catch (error) {
    markHostDown(ANILIST_URL)
    console.error("[ANILIST] - Couldn't read from AniList!", error)

    return null
  }
}

function isStale({ checkedAt, media }: SavedMedia): boolean {
  return Date.now() - checkedAt > (media ? FOUND_TTL_MS : MISSING_TTL_MS)
}

async function fetchMissing(ids: number[]): Promise<void> {
  const saved = await getSaved()
  const missing = ids.filter((id) => {
    const entry = saved.get(id)

    return !entry || isStale(entry)
  })

  for (const [i, batch] of chunk(missing, PAGE_SIZE).entries()) {
    if (i) {
      await wait(PACE_MS)
    }

    if (isHostDown(ANILIST_URL)) {
      return
    }

    const media = await fetchBatch(batch)

    if (!media) {
      return
    }

    const found = new Map(media.map((entry) => [entry.id, entry]))

    for (const id of batch) {
      const entry = found.get(id)

      saved.set(id, {
        checkedAt: Date.now(),
        media: entry ? toAnimeMedia(entry) : null,
      })
    }

    // After each batch, so a restart keeps what was read
    await writeMediaFile()
  }
}

// What AniList says about each ID. Null while some were never read, as partial
// numbers would change from one visit to the next.
export async function getAnimeMedia(
  ids: number[],
): Promise<Map<number, AnimeMedia | null> | null> {
  const saved = await getSaved()
  const isStaleOrMissing = ids.some((id) => {
    const entry = saved.get(id)

    return !entry || isStale(entry)
  })

  if (isStaleOrMissing) {
    state.queue = state.queue
      .then(() => fetchMissing(ids))
      .catch((error) => {
        console.error('[ANILIST] - Unable to update the answers!', error)
      })

    // An old answer is good enough to show while it's read again
    if (ids.some((id) => !saved.has(id))) {
      let timer: ReturnType<typeof setTimeout> | undefined

      await Promise.race([
        state.queue,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, WAIT_MS)
        }),
      ])
      clearTimeout(timer)
    }
  }

  return ids.every((id) => saved.has(id))
    ? new Map(ids.map((id) => [id, saved.get(id)!.media]))
    : null
}
