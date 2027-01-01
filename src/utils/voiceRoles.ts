// The anime character each top actor voices, from AniList
import { TopPeople, TopPerson } from '@/types/statsSource'
import { chunk, orderBy, uniq } from 'lodash'
import { isHostDown, markHostDown, markHostUp } from './hostBackoff'

type Watched = { anilistId: number; name: string; duration: number }

type Name = { name: { full: string | null } }

type Character = {
  node: Name & { image: { large: string | null } | null }
  ja: Name[]
}

// The most watched entries, to stay well under AniList's rate limit
const MAX_ENTRIES = 30
const BATCH_SIZE = MAX_ENTRIES
const MAX_CHARACTERS = 3
const ANILIST_URL = 'https://graphql.anilist.co'
const TIMEOUT_MS = 8 * 1000
// Airing shows get new characters, so answers are read again after a day
const TTL_MS = 24 * 60 * 60 * 1000
const MAX_CACHED = 500
// Between batches read ahead, to stay under AniList's 30 requests a minute
const PACE_MS = 3 * 1000
// Its own key, so a failure here never stops the main AniList requests
const BACKOFF_KEY = `${ANILIST_URL}/characters`
const QUERY = `query ($ids: [Int]) {
  Page(perPage: ${BATCH_SIZE}) {
    media(id_in: $ids, type: ANIME) {
      id
      characters(sort: [ROLE, RELEVANCE], perPage: 25) {
        edges {
          node { name { full } image { large } }
          ja: voiceActors(language: JAPANESE) { name { full } }
        }
      }
    }
  }
}`

type Saved = { readAt: number; characters: Character[] }

// Shared between Next.js's bundles, so what's read ahead is there for the pages
const globalForRoles = globalThis as unknown as {
  rewindarrVoiceRoles?: Map<number, Saved>
}
const cache = (globalForRoles.rewindarrVoiceRoles ??= new Map<number, Saved>())

function isStale(id: number): boolean {
  return Date.now() - (cache.get(id)?.readAt ?? 0) > TTL_MS
}

// Word order, accents and long vowels differ between TMDB and AniList
export function toKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/oo/g, 'o')
    .replace(/ou/g, 'o')
    .replace(/uu/g, 'u')
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .sort()
    .join(' ')
}

async function readCharacters(ids: number[]): Promise<void> {
  for (const batch of chunk(ids.filter(isStale), BATCH_SIZE)) {
    if (isHostDown(ANILIST_URL) || isHostDown(BACKOFF_KEY)) {
      return
    }

    try {
      const response = await fetch(ANILIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: QUERY, variables: { ids: batch } }),
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`)
      }

      const data = await response.json()
      const media = data?.data?.Page?.media

      if (!Array.isArray(media)) {
        throw new Error('Unexpected response')
      }

      // An ID AniList doesn't return isn't asked for again
      for (const id of batch) {
        cache.delete(id)
        cache.set(id, {
          readAt: Date.now(),
          characters:
            media.find((entry) => entry.id === id)?.characters?.edges ?? [],
        })
      }

      // The oldest answers go first
      for (const id of cache.keys()) {
        if (cache.size <= MAX_CACHED) break

        cache.delete(id)
      }

      markHostUp(BACKOFF_KEY)
    } catch (error) {
      markHostDown(BACKOFF_KEY, { probe: false })
      throw error
    }
  }
}

// Reads the characters of the most watched entries ahead of the Rewinds that
// show them. False while some are still missing.
export async function warmVoiceRoles(
  watched: Pick<Watched, 'anilistId' | 'duration'>[],
): Promise<boolean> {
  const ids = uniq(
    orderBy(watched, 'duration', 'desc').map((entry) => entry.anilistId),
  )
    .filter(Boolean)
    .slice(0, MAX_CACHED)

  for (const [i, batch] of chunk(ids.filter(isStale), BATCH_SIZE).entries()) {
    if (i) {
      await new Promise((resolve) => setTimeout(resolve, PACE_MS))
    }

    await readCharacters(batch)
  }

  return !ids.some(isStale)
}

function findCharacters(
  person: TopPerson,
  watched: Watched[],
): TopPerson['characters'] {
  const key = toKey(person.name)
  const titles = new Set(person.titles.map((title) => title.toLowerCase()))
  const roles = new Map<
    string,
    { name: string; image: string; duration: number }
  >()

  for (const entry of watched) {
    if (!titles.has(entry.name.toLowerCase())) {
      continue
    }

    for (const { node, ja } of cache.get(entry.anilistId)?.characters ?? []) {
      const name = node.name.full
      const image = node.image?.large
      const isVoice = ja.some(
        (actor) => actor.name.full && toKey(actor.name.full) === key,
      )

      if (name && image && isVoice) {
        const duration = (roles.get(name)?.duration ?? 0) + entry.duration

        roles.set(name, { name, image, duration })
      }
    }
  }

  return orderBy([...roles.values()], 'duration', 'desc')
    .slice(0, MAX_CHARACTERS)
    .map(({ name, image }) => ({ name, image }))
}

export async function addVoiceRoles(
  people: TopPeople,
  watched: Watched[],
): Promise<TopPeople> {
  const actors = [...people.movieActors, ...people.showActors]
  const titles = new Set(
    actors.flatMap((person) =>
      person.titles.map((title) => title.toLowerCase()),
    ),
  )
  const ids = uniq(
    orderBy(
      watched.filter(
        (entry) => entry.anilistId && titles.has(entry.name.toLowerCase()),
      ),
      'duration',
      'desc',
    ).map((entry) => entry.anilistId),
  ).slice(0, MAX_ENTRIES)

  try {
    await readCharacters(ids)
  } catch (error) {
    console.error("[ANILIST] - Couldn't read the characters!", error)
  }

  const add = (list: TopPerson[]) =>
    list.map((person) => ({
      ...person,
      characters: findCharacters(person, watched),
    }))

  return {
    directors: people.directors,
    movieActors: add(people.movieActors),
    showActors: add(people.showActors),
  }
}
