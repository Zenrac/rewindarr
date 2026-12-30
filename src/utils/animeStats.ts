// The anime stories' numbers, from the user's plays. Each title's AniList ID
// comes from Jellyfin, and from the anime list for a title Jellyfin has none
// for.
import { AnimeMedia, AnimeShare, AnimeStats } from '@/types/anime'
import { HistoryPlay } from '@/types/statsSource'
import { chunk, maxBy, orderBy, sumBy, uniq } from 'lodash'
import { getAnimeMedia } from './anilist'
import {
  AnimeIds,
  AnimeList,
  findAnilistId,
  findEpisodeEntry,
  getAnimeList,
} from './animeList'
import { getTracearrMedia } from './fetchTracearr'
import getSettings from './getSettings'
import { isTracearrSource } from './helpers'
import { canStreamFromJellyfin, fetchJellyfin } from './jellyfinAudio'
import { normalizeJellyfinId } from './mediaServer'
import { getRatingKey, groupPlays } from './playStats'
import { LOOKUP_CONCURRENCY, mapWithLimit } from './topPeople'

type Title = {
  type: 'movie' | 'show'
  name: string
  plays: HistoryPlay[]
  // The Jellyfin item, null without one
  itemId: string | null
  // Tracearr's ID, which outlives the item
  mediaId: string | null
  anilistId: number | null
  ids: AnimeIds
}

// A title's time on one AniList entry, in milliseconds
type Watched = {
  anilistId: number
  name: string
  duration: number
}

const TOP = 5
const SEASON_TITLES = 3
const BATCH_SIZE = 50
// Under this share of the time found on AniList, the numbers would say little
// about the user
const MIN_COVERAGE = 0.5
const ANIME_STORIES = ['studios', 'source_material', 'airing_season'] as const

function toTitle(plays: HistoryPlay[]): Title {
  const newestFirst = orderBy(plays, 'startedAt', 'desc')
  const play = newestFirst[0]
  const isMovie = play.mediaType === 'movie'
  const ratingKey = newestFirst.map(getRatingKey).find(Boolean)

  return {
    type: isMovie ? 'movie' : 'show',
    name: (isMovie ? play.title : play.showTitle) || play.title,
    plays,
    itemId: ratingKey ? normalizeJellyfinId(ratingKey) : null,
    mediaId:
      newestFirst
        .map((play) => (isMovie ? play.mediaId : play.showMediaId))
        .find(Boolean) ?? null,
    anilistId: null,
    // An episode's own IDs aren't its show's
    ids: isMovie ? { tmdb: play.tmdbId, imdb: play.imdbId } : {},
  }
}

// Metadata plugins spell the providers' names their own way
function readProviderId(
  providerIds: Record<string, string>,
  provider: string,
): string | undefined {
  return Object.entries(providerIds).find(
    ([name]) => name.toLowerCase() === provider,
  )?.[1]
}

// Fills in what Jellyfin knows about the titles that are in it, and gives back
// the ones that aren't. Null when Jellyfin couldn't be read.
async function readJellyfinIds(titles: Title[]): Promise<Title[] | null> {
  const settings = getSettings()
  const byItemId = new Map(
    titles.flatMap((title) =>
      title.itemId ? [[title.itemId, title] as const] : [],
    ),
  )
  const found = new Set<Title>()

  for (const ids of chunk([...byItemId.keys()], BATCH_SIZE)) {
    const query = new URLSearchParams({
      Ids: ids.join(','),
      Fields: 'ProviderIds',
    })
    const response = await fetchJellyfin(settings, `/Items?${query}`)

    if (!response?.ok) {
      await response?.body?.cancel()

      return null
    }

    const data = await response.json()

    for (const item of data?.Items ?? []) {
      const title = byItemId.get(normalizeJellyfinId(String(item.Id)))

      if (!title) {
        continue
      }

      const providerIds: Record<string, string> = item.ProviderIds ?? {}

      title.anilistId = Number(readProviderId(providerIds, 'anilist')) || null
      title.ids = {
        tvdb: Number(readProviderId(providerIds, 'tvdb')) || null,
        tmdb: Number(readProviderId(providerIds, 'tmdb')) || null,
        imdb: readProviderId(providerIds, 'imdb') ?? null,
      }
      found.add(title)
    }
  }

  return titles.filter((title) => !found.has(title))
}

// A title re-added to the library, or removed from it, is found through
// Tracearr instead
async function readTracearrIds(titles: Title[]): Promise<void> {
  if (!isTracearrSource(getSettings())) {
    return
  }

  const moved: Title[] = []

  await mapWithLimit(titles, LOOKUP_CONCURRENCY, async (title) => {
    const media = await getTracearrMedia(title.mediaId)

    if (media.ids) {
      title.ids = media.ids
    }

    const itemId = media.ratingKey
      ? normalizeJellyfinId(String(media.ratingKey))
      : null

    if (itemId && itemId !== title.itemId) {
      title.itemId = itemId
      moved.push(title)
    }
  })

  if (moved.length) {
    await readJellyfinIds(moved)
  }
}

// Each title's time, split by the AniList entries its episodes belong to
function toWatched(titles: Title[], list: AnimeList | null): Watched[] {
  return titles.flatMap((title) => {
    const anilistId =
      title.anilistId ??
      (list ? findAnilistId(list, title.type, title.ids) : null)
    const durations = new Map<number | null, number>()

    for (const play of title.plays) {
      const entry =
        anilistId && list && title.type === 'show'
          ? findEpisodeEntry(
              list,
              anilistId,
              play.seasonNumber,
              play.episodeNumber,
            )
          : anilistId

      durations.set(entry, (durations.get(entry) ?? 0) + play.durationMs)
    }

    return [...durations].map(([entry, duration]) => ({
      // 0 for a title not found, whose time still counts against the coverage
      anilistId: entry ?? 0,
      name: title.name,
      duration,
    }))
  })
}

// Each name's share of the time on the entries that have any
function rankShares(
  entries: { duration: number; names: string[] }[],
): AnimeShare[] {
  const named = entries.filter((entry) => entry.names.length)
  const total = sumBy(named, 'duration')
  const durations = new Map<string, number>()

  for (const { duration, names } of named) {
    for (const name of names) {
      durations.set(name, (durations.get(name) ?? 0) + duration)
    }
  }

  return total
    ? orderBy(
        [...durations],
        [(entry) => entry[1], (entry) => entry[0]],
        ['desc', 'asc'],
      )
        .slice(0, TOP)
        .map(([name, duration]) => ({ name, share: duration / total }))
    : []
}

function getTopSeason(
  entries: (Watched & { media: AnimeMedia })[],
): AnimeStats['season'] {
  const dated = entries.filter(
    (entry) => entry.media.season && entry.media.seasonYear,
  )
  const seasons = new Map<string, typeof dated>()

  for (const entry of dated) {
    const key = `${entry.media.seasonYear}|${entry.media.season}`

    seasons.set(key, [...(seasons.get(key) ?? []), entry])
  }

  const top = maxBy([...seasons.values()], (group) => sumBy(group, 'duration'))

  if (!top) {
    return null
  }

  const { season, seasonYear } = top[0].media

  return {
    season: season!,
    year: seasonYear!,
    share: sumBy(top, 'duration') / sumBy(dated, 'duration'),
    titles: uniq(
      orderBy(top, 'duration', 'desc').map(({ name }) => name),
    ).slice(0, SEASON_TITLES),
  }
}

export function summarizeAnime(
  watched: Watched[],
  media: Map<number, AnimeMedia | null>,
): AnimeStats | null {
  const found = watched.flatMap((entry) => {
    const details = media.get(entry.anilistId)

    return details && entry.duration > 0 ? [{ ...entry, media: details }] : []
  })
  const total = sumBy(watched, 'duration')

  if (!total || sumBy(found, 'duration') / total < MIN_COVERAGE) {
    return null
  }

  return {
    studios: rankShares(
      found.map(({ duration, media }) => ({
        duration,
        names: media.studios.map((studio) => studio.name),
      })),
    ),
    sources: rankShares(
      found.map(({ duration, media }) => ({
        duration,
        names: media.source ? [media.source] : [],
      })),
    ),
    season: getTopSeason(found),
  }
}

async function readAnimeStats(
  plays: HistoryPlay[],
): Promise<AnimeStats | null> {
  const titles = groupPlays(
    plays.filter(
      (play) => play.mediaType === 'movie' || play.mediaType === 'episode',
    ),
  ).map(toTitle)

  if (!titles.length) {
    return null
  }

  const [list, missing] = await Promise.all([
    getAnimeList(),
    readJellyfinIds(titles),
  ])

  if (!missing) {
    return null
  }

  await readTracearrIds(missing)

  const watched = toWatched(titles, list)
  const media = await getAnimeMedia(
    uniq(watched.map((entry) => entry.anilistId).filter(Boolean)),
  )

  return media && summarizeAnime(watched, media)
}

// Null when turned off, without Jellyfin, or when too little is known. The
// stories are left out then.
export async function getAnimeStats(
  plays: HistoryPlay[],
): Promise<AnimeStats | null> {
  const settings = getSettings()
  const { isAnilistActive, hiddenStories } = settings.rewind

  if (
    !isAnilistActive ||
    !canStreamFromJellyfin(settings) ||
    ANIME_STORIES.every((story) => hiddenStories.includes(story))
  ) {
    return null
  }

  try {
    return await readAnimeStats(plays)
  } catch (error) {
    console.error("[REWIND] - Couldn't get the anime stats!", error)

    return null
  }
}
