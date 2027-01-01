// The anime stories' numbers, from the user's plays. Each title's AniList ID
// comes from Jellyfin, and from the anime list for a title Jellyfin has none
// for.
import { AnimeMedia, AnimeShare, AnimeStats, AnimeTitle } from '@/types/anime'
import { HistoryPlay, TopPeople } from '@/types/statsSource'
import { chunk, groupBy, maxBy, minBy, orderBy, sumBy, uniq } from 'lodash'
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
import { getRatingKey, groupPlays, isCountedPlay } from './playStats'
import { toDateKey } from './timeZone'
import { LOOKUP_CONCURRENCY, mapWithLimit } from './topPeople'
import { addVoiceRoles, warmVoiceRoles } from './voiceRoles'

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
  isInLibrary?: boolean
}

// A title's time on one AniList entry, in milliseconds
type Watched = {
  anilistId: number
  mediaType: 'movie' | 'show'
  ids: AnimeIds
  ratingKey: string | null
  name: string
  duration: number
  plays: number
  // The episodes played, none for a movie
  episodes: string[]
  itemId?: string | null
  // When a show's episodes were played
  dates?: { at: number; duration: number; episode: string }[]
}

const TOP = 5
const TAG_TOP = 8
// An anime only tried for a few minutes doesn't count
const MIN_PICK_MS = 15 * 60 * 1000
const CHARACTERS_WAIT_MS = 2000
const BATCH_SIZE = 50
// Under this much anime, the numbers would say little about the user
const MIN_ANIME_MS = 10 * 60 * 60 * 1000
// How long after its last episode a season still counts as watched live
const SIMULCAST_GRACE_MS = 14 * 24 * 60 * 60 * 1000
// Longer runs are caught up with, however they're dated
const MAX_SIMULCAST_MONTHS = 7
const PROTAGONIST_TAGS = new Map<string, 'male' | 'female'>([
  ['male protagonist', 'male'],
  ['female protagonist', 'female'],
])
const ANIME_STORIES = [
  'studios',
  'source_material',
  'airing_season',
  'simulcast',
  'anime_tags',
  'anime_protagonists',
  'anime_low',
  'anime_high',
] as const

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
      title.isInLibrary = true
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
    const entries = new Map<
      number | null,
      {
        duration: number
        plays: number
        episodes: Set<string>
        dates: { at: number; duration: number; episode: string }[]
      }
    >()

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
      const current = entries.get(entry) ?? {
        duration: 0,
        plays: 0,
        episodes: new Set<string>(),
        dates: [],
      }

      current.duration += play.durationMs
      current.plays += 1

      if (title.type === 'show') {
        const episode =
          play.episodeNumber == null
            ? play.title
            : `${play.seasonNumber}-${play.episodeNumber}`

        current.dates.push({
          at: new Date(play.startedAt).getTime(),
          duration: play.durationMs,
          episode,
        })
        current.episodes.add(episode)
      }

      entries.set(entry, current)
    }

    return [...entries].map(
      ([entry, { duration, plays, episodes, dates }]) => ({
        // 0 for a title not found
        anilistId: entry ?? 0,
        mediaType: title.type,
        ids: title.ids,
        ratingKey: title.itemId,
        name: title.name,
        duration,
        plays,
        episodes: [...episodes],
        dates,
        itemId: title.isInLibrary ? title.itemId : null,
      }),
    )
  })
}

// Each name's share of the time on the entries that have any
function rankShares(
  entries: { duration: number; names: string[] }[],
  limit = TOP,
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
        .slice(0, limit)
        .map(([name, duration]) => ({ name, share: duration / total }))
    : []
}

function rankTitleShares(
  entries: (Watched & { media: AnimeMedia })[],
  getNames: (entry: Watched & { media: AnimeMedia }) => string[],
  limit = TOP,
): AnimeStats['studios'] {
  const named = entries
    .map((entry) => ({ ...entry, names: [...new Set(getNames(entry))] }))
    .filter((entry) => entry.names.length)
  const total = sumBy(named, 'duration')
  const durations = new Map<
    string,
    {
      duration: number
      titles: Map<number, AnimeTitle & { episodeIds: Set<string> }>
    }
  >()

  for (const entry of named) {
    for (const name of entry.names) {
      const current = durations.get(name) ?? {
        duration: 0,
        titles: new Map(),
      }
      const title = current.titles.get(entry.anilistId)

      current.duration += entry.duration

      if (title) {
        title.duration += entry.duration
        entry.episodes.forEach((episode) => title.episodeIds.add(episode))
        title.itemId ??= entry.itemId
        title.image ??= entry.media.image
      } else {
        current.titles.set(entry.anilistId, {
          name: entry.name,
          image: entry.media.image,
          itemId: entry.itemId,
          duration: entry.duration,
          episodes: 0,
          episodeIds: new Set(entry.episodes),
        })
      }

      durations.set(name, current)
    }
  }

  return total
    ? orderBy(
        [...durations],
        [(entry) => entry[1].duration, (entry) => entry[0]],
        ['desc', 'asc'],
      )
        .slice(0, limit)
        .map(([name, value]) => {
          const titles = orderBy(
            [...value.titles.values()],
            [(title) => title.duration, (title) => title.name],
            ['desc', 'asc'],
          )

          return {
            name,
            share: value.duration / total,
            count: titles.length,
            episodes: sumBy(titles, (title) => title.episodeIds.size),
            duration: value.duration,
            titles: titles.map(({ episodeIds, ...title }) => ({
              ...title,
              episodes: episodeIds.size,
            })),
          }
        })
    : []
}

function getProtagonistShares(
  entries: (Watched & { media: AnimeMedia })[],
): AnimeStats['protagonists'] {
  const tagged = entries.flatMap(({ duration, media }) => {
    const protagonists = [
      ...new Set(
        media.tags.flatMap((tag) => {
          const protagonist = PROTAGONIST_TAGS.get(tag.trim().toLowerCase())

          return protagonist ? [protagonist] : []
        }),
      ),
    ]

    return protagonists.length ? [{ duration, protagonists }] : []
  })

  if (!tagged.length) {
    return null
  }

  const total = sumBy(tagged, 'duration')
  const durations = { male: 0, female: 0 }

  for (const { duration, protagonists } of tagged) {
    const share = duration / protagonists.length

    for (const protagonist of protagonists) {
      durations[protagonist] += share
    }
  }

  return {
    male: durations.male / total,
    female: durations.female / total,
  }
}

// The year with the most watch time among the rewind's plays
function getRewindYear(plays: HistoryPlay[], timeZone?: string): number {
  const byYear = groupBy(plays, (play) =>
    toDateKey(new Date(play.startedAt).getTime(), timeZone).slice(0, 4),
  )

  return Number(
    maxBy(Object.keys(byYear), (y) => sumBy(byYear[y], 'durationMs')),
  )
}

// Left out without an ID to find a theme by
function getExternalIds(entries: Watched[]): Pick<AnimeTitle, 'external'> {
  const entry = entries.find(({ ids }) => ids.tvdb || ids.tmdb)

  return entry
    ? {
        external: {
          mediaType: entry.mediaType,
          tvdbId: entry.ids.tvdb ?? null,
          tmdbId: entry.ids.tmdb ?? null,
        },
      }
    : {}
}

function rankSeasons(
  entries: (Watched & { media: AnimeMedia })[],
  year: number,
): AnimeStats['seasons'] {
  const dated = entries.filter(
    (entry) => entry.media.season && entry.media.seasonYear === year,
  )
  const total = sumBy(dated, 'duration')
  const groups = Object.values(groupBy(dated, ({ media }) => media.season!))

  return orderBy(groups, (group) => sumBy(group, 'duration'), 'desc').map(
    (group) => {
      // One card per anime, even if the library has it twice
      const titles = orderBy(
        Object.values(groupBy(group, 'name')).map((same) => ({
          name: same[0].name,
          image: maxBy(same, 'duration')!.media.image,
          itemId: same.find((entry) => entry.itemId)?.itemId,
          duration: sumBy(same, 'duration'),
          episodes: uniq(same.flatMap((entry) => entry.episodes)).length,
          ...getExternalIds(same),
        })),
        'duration',
        'desc',
      )
      const duration = sumBy(titles, 'duration')

      return {
        season: group[0].media.season!,
        year,
        share: duration / total,
        count: titles.length,
        duration,
        episodes: sumBy(titles, 'episodes'),
        titles,
      }
    },
  )
}

// Whether the anime was watched as it aired or caught up with later, from the
// time on shows with a broadcast season
function getSimulcast(
  entries: (Watched & { media: AnimeMedia })[],
): AnimeStats['simulcast'] {
  const seasonStartMonths = { WINTER: 0, SPRING: 3, SUMMER: 6, FALL: 9 }

  let total = 0
  let live = 0

  const titles = new Map<
    string,
    {
      name: string
      image: string | null
      itemId?: string | null
      liveDuration: number
      catchUpDuration: number
      liveEpisodes: Set<string>
      catchUpEpisodes: Set<string>
    }
  >()

  let catchUp = 0

  for (const { media, name, itemId, dates = [] } of entries) {
    if (!media.season || !media.seasonYear) {
      continue
    }

    const month = seasonStartMonths[media.season]
    const start = Date.UTC(media.seasonYear, month, 1)
    const end = Math.min(
      media.endsAt ?? Infinity,
      Date.UTC(media.seasonYear, month + MAX_SIMULCAST_MONTHS, 1),
    )

    for (const { at, duration, episode } of dates) {
      total += duration

      const isLive =
        at >= start - SIMULCAST_GRACE_MS && at < end + SIMULCAST_GRACE_MS
      const title = titles.get(name) ?? {
        name,
        image: media.image,
        itemId,
        liveDuration: 0,
        catchUpDuration: 0,
        liveEpisodes: new Set(),
        catchUpEpisodes: new Set(),
      }

      // A few days early, for premieres before the season's first month
      if (isLive) {
        live += duration
        title.liveDuration += duration
        title.liveEpisodes.add(episode)
      } else {
        catchUp += duration
        title.catchUpDuration += duration
        title.catchUpEpisodes.add(episode)
      }

      title.image ??= media.image
      title.itemId ??= itemId
      titles.set(name, title)
    }
  }

  const getTitles = (category: 'liveDuration' | 'catchUpDuration') =>
    orderBy(
      [...titles.values()].filter((title) => title[category] > 0),
      category,
      'desc',
    ).map(({ name, image, itemId }) => ({ name, image, itemId }))
  const groupedTitles = [...titles.values()]

  return total
    ? {
        share: live / total,
        liveDuration: live,
        liveEpisodes: sumBy(groupedTitles, (title) => title.liveEpisodes.size),
        catchUpDuration: catchUp,
        catchUpEpisodes: sumBy(
          groupedTitles,
          (title) => title.catchUpEpisodes.size,
        ),
        liveTitles: getTitles('liveDuration'),
        catchUpTitles: getTitles('catchUpDuration'),
      }
    : null
}

function pickExtreme(
  entries: (Watched & { media: AnimeMedia })[],
  field: 'popularity' | 'score',
  highest: boolean,
): AnimeStats['hidden'] {
  const candidates = entries.filter(
    (entry) => entry.duration >= MIN_PICK_MS && entry.media[field] !== null,
  )
  const extreme = highest
    ? maxBy(candidates, (entry) => entry.media[field]!)
    : minBy(candidates, (entry) => entry.media[field]!)

  return extreme
    ? {
        anilistId: extreme.anilistId,
        name: extreme.name,
        image: extreme.media.image,
        value: extreme.media[field]!,
        mediaType: extreme.mediaType,
        ratingKey: extreme.ratingKey,
        ids: {
          tmdb: extreme.ids.tmdb ?? null,
          imdb: extreme.ids.imdb ?? null,
          tvdb: extreme.ids.tvdb ?? null,
        },
        itemId: extreme.itemId,
        duration: extreme.duration,
        plays: extreme.plays,
        item: null,
      }
    : null
}

export function summarizeAnime(
  watched: Watched[],
  media: Map<number, AnimeMedia | null>,
  year: number,
  minDuration = MIN_ANIME_MS,
  // Tag names the admin left out, from the same list as the genres
  excludedTags: string[] = [],
): AnimeStats | null {
  const excluded = new Set(excludedTags.map((tag) => tag.trim().toLowerCase()))
  const found = watched.flatMap((entry) => {
    const details = media.get(entry.anilistId)

    return details && entry.duration > 0 ? [{ ...entry, media: details }] : []
  })

  if (!found.length || sumBy(found, 'duration') < minDuration) {
    return null
  }

  const episodesByTitle = new Map<number, Set<string>>()

  for (const entry of found) {
    const episodes = episodesByTitle.get(entry.anilistId) ?? new Set<string>()

    entry.episodes.forEach((episode) => episodes.add(episode))
    episodesByTitle.set(entry.anilistId, episodes)
  }

  return {
    count: episodesByTitle.size,
    episodes: sumBy([...episodesByTitle.values()], (episodes) => episodes.size),
    studios: rankTitleShares(
      found,
      (entry) => entry.media.studios.map(({ name }) => name),
      4,
    ),
    sources: rankTitleShares(
      found,
      (entry) => (entry.media.source ? [entry.media.source] : []),
      4,
    ),
    seasons: rankSeasons(found, year),
    tags: rankShares(
      found.map((entry) => ({
        ...entry,
        names: entry.media.tags.filter((tag) => {
          const key = tag.trim().toLowerCase()

          return !PROTAGONIST_TAGS.has(key) && !excluded.has(key)
        }),
      })),
      TAG_TOP,
    ),
    protagonists: getProtagonistShares(found),
    simulcast: getSimulcast(found),
    hidden: pickExtreme(found, 'popularity', false),
    worst: pickExtreme(found, 'score', false),
    mostPopular: pickExtreme(found, 'popularity', true),
    bestRated: pickExtreme(found, 'score', true),
  }
}

// Each title's time on its AniList entries, null when Jellyfin couldn't be read
async function readWatched(plays: HistoryPlay[]): Promise<Watched[] | null> {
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

  return toWatched(titles, list)
}

const watchedByPlays = new WeakMap<HistoryPlay[], Promise<Watched[] | null>>()

function getWatched(plays: HistoryPlay[]): Promise<Watched[] | null> {
  const watched = watchedByPlays.get(plays) ?? readWatched(plays)

  watchedByPlays.set(plays, watched)

  return watched
}

async function readAnimeStats(
  plays: HistoryPlay[],
  year: number | null,
  minPlayPercent: number,
  timeZone?: string,
  onPending?: () => void,
): Promise<AnimeStats | null> {
  const countedPlays = plays.filter((play) =>
    isCountedPlay(play, minPlayPercent),
  )
  const watched = await getWatched(countedPlays)

  if (!watched) {
    if (hasVideoPlays(countedPlays)) {
      onPending?.()
    }

    return null
  }

  const media = await getAnimeMedia(
    uniq(watched.map((entry) => entry.anilistId).filter(Boolean)),
  )

  if (!media) {
    onPending?.()
  }

  return (
    media &&
    summarizeAnime(
      watched,
      media,
      year ?? getRewindYear(countedPlays, timeZone),
      MIN_ANIME_MS,
      getSettings().rewind.excludedGenres,
    )
  )
}

// The top actors with the character they voice, unchanged when turned off
export async function addCharacters(
  people: TopPeople,
  plays: HistoryPlay[],
): Promise<TopPeople> {
  const settings = getSettings()

  if (
    !settings.rewind.isAnilistActive ||
    !canStreamFromJellyfin(settings) ||
    (!people.movieActors.length && !people.showActors.length) ||
    (['shows_actors', 'movies_actors'] as const).every((story) =>
      settings.rewind.hiddenStories.includes(story),
    )
  ) {
    return people
  }

  try {
    // Shared with the anime stats. The wait is only for the characters.
    const countedPlays = plays.filter((play) =>
      isCountedPlay(play, settings.general.minPlayPercent),
    )
    const watched = await getWatched(countedPlays)

    if (!watched) {
      return people
    }

    const roles = addVoiceRoles(people, watched)

    let timer: ReturnType<typeof setTimeout> | undefined

    const timeout = new Promise<TopPeople>((resolve) => {
      timer = setTimeout(() => resolve(people), CHARACTERS_WAIT_MS)
    })

    return await Promise.race([roles, timeout]).finally(() =>
      clearTimeout(timer),
    )
  } catch (error) {
    console.error("[REWIND] - Couldn't get the characters!", error)

    return people
  }
}

// With AniList on, Jellyfin to tell the titles apart and a story to show them
export function hasAnimeStories(settings = getSettings()): boolean {
  const { isAnilistActive, hiddenStories } = settings.rewind

  return (
    isAnilistActive &&
    canStreamFromJellyfin(settings) &&
    !ANIME_STORIES.every((story) => hiddenStories.includes(story))
  )
}

function hasVideoPlays(plays: HistoryPlay[]): boolean {
  return plays.some(
    (play) => play.mediaType === 'movie' || play.mediaType === 'episode',
  )
}

// Reads what AniList says about everything played, ahead of the Rewinds that
// show it. Gives how many anime are ready, null while some are still missing.
export async function readAnimeAhead(
  plays: HistoryPlay[],
): Promise<number | null> {
  const { general, rewind } = getSettings()
  const counted = plays.filter((play) =>
    isCountedPlay(play, general.minPlayPercent),
  )

  if (!hasVideoPlays(counted)) {
    return 0
  }

  const watched = await readWatched(counted)

  if (!watched) {
    return null
  }

  const media = await getAnimeMedia(
    uniq(watched.map((entry) => entry.anilistId).filter(Boolean)),
  )

  if (!media) {
    return null
  }

  const anime = watched.filter((entry) => media.get(entry.anilistId))
  const hasActorStories = (['shows_actors', 'movies_actors'] as const).some(
    (story) => !rewind.hiddenStories.includes(story),
  )

  if (hasActorStories && !(await warmVoiceRoles(anime))) {
    return null
  }

  return uniq(anime.map((entry) => entry.anilistId)).length
}

// Null when turned off, without Jellyfin, or when too little is known. The
// stories are left out then. `onPending` is called when they're only left out
// because something isn't read yet.
export async function getAnimeStats(
  plays: HistoryPlay[],
  year: number | null,
  timeZone?: string,
  onPending?: () => void,
): Promise<AnimeStats | null> {
  const settings = getSettings()

  if (!hasAnimeStories(settings)) {
    return null
  }

  try {
    return await readAnimeStats(
      plays,
      year,
      settings.general.minPlayPercent,
      timeZone,
      onPending,
    )
  } catch (error) {
    console.error("[REWIND] - Couldn't get the anime stats!", error)
    onPending?.()

    return null
  }
}
