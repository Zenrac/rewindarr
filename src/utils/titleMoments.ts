import { Play, PlayMediaType } from '@/types/playHistory'
import { ItemRow, TopMediaItems } from '@/types/statsSource'
import type { StatsSource } from '@/types/statsSource'
import { TitleCard, TitleMoments } from '@/types/titleMoments'
import { groupBy, mapValues, minBy, orderBy, sumBy } from 'lodash'
import { getTranslations } from 'next-intl/server'
import { PLAY_LIBRARY_TYPES, RewindStoryId } from './constants'
import { secondsToTime } from './formatting'
import { fetchTmdbDetails } from './getMediaAdditionalData'
import getSettings from './getSettings'
import {
  getItemTotals,
  groupPlays,
  isCountedPlay,
  isPlayOfItem,
} from './playStats'
import { getStatsSource } from './statsSource'
import { LOOKUP_CONCURRENCY, mapWithLimit } from './topPeople'

// The media whose release year is worth travelling to
const VIDEO_TYPES: PlayMediaType[] = ['movie', 'episode']

// Less than this on a movie reads as a misclick, not a try
export const MIN_GAVE_UP_MS = 10 * 60 * 1000

const MIN_GAVE_UP_PERCENT = 10
// Past this, only the credits were left
const MAX_GAVE_UP_PERCENT = 90

// A title played this recently may still be finished
export const GAVE_UP_AFTER_MS = 14 * 24 * 60 * 60 * 1000

const MAX_TRIED_SHOWS = 4
// More posters than a line holds would be looked up for nothing
const MAX_TRIED_POSTERS = 16
// Fewer episodes watched again don't make it a show the user went back to
const MIN_REWATCHED_EPISODES = 2
const MAX_REWATCHED_SHOWS = 3

export type ComfortWatch = {
  // The newest play of it, for its card
  play: Play
  watches: number
  isEpisode: boolean
}

export type TimeTravel = {
  // The decade's first year, such as 1990
  decade: number
  // Of the time on movies and shows with a year, from 0 to 1
  share: number
  oldest: { play: Play; year: number }
}

export type Discoveries = {
  shows: number
  artists: number
  // Null when each find is a title another story already headlines
  top: { play: Play; durationMs: number } | null
  // The headlined finds bigger than the top one, the biggest first
  after: string[]
}

// A title a story before the discoveries makes its headline
export type Headline = Pick<ItemRow, 'title'> &
  Partial<Pick<ItemRow, 'media_id' | 'year'>> & { type: TitleCard['type'] }

export type GaveUp = {
  play: Play
  // From 0 to 1
  percent: number
}

export type TriedShows = {
  count: number
  shows: { play: Play; episodes: number }[]
}

function ofType(plays: Play[], mediaType: PlayMediaType): Play[] {
  return plays.filter((play) => play.mediaType === mediaType)
}

function getNewest(plays: Play[]): Play {
  return orderBy(plays, 'startedAt', 'desc')[0]
}

// A title's play from its oldest year, the newest of them for its card
function getOldestPlay(plays: Play[]): Play {
  return orderBy(plays, ['year', 'startedAt'], ['asc', 'desc'])[0]
}

// A show's episodes are told apart by their season and number, or without
// those by their title
function getEpisodeKey(play: Play): string {
  return play.seasonNumber !== null && play.episodeNumber !== null
    ? `${play.seasonNumber}x${play.episodeNumber}`
    : play.title.trim().toLowerCase()
}

function getTriedShowEpisodeKey(play: Play): string {
  if (play.seasonNumber !== null && play.episodeNumber !== null) {
    return getEpisodeKey(play)
  }

  const mediaId = play.mediaId ?? play.ratingKey

  return mediaId ? `id:${mediaId}` : getEpisodeKey(play)
}

// Sources split some watches into plays and log reopening an item at its end,
// so the plays that count are capped by how many times its length the time on
// it adds up to. The time includes the short plays a split watch starts with.
function getWatchCount(plays: Play[], minPercent: number): number {
  const countedPlays = plays.filter((play) => isCountedPlay(play, minPercent))
  // The source's length where it gives one. Otherwise a play from the start
  // lasts its percent of the length, a resumed one less, and only the plays
  // that count get far enough to tell it.
  const length =
    Math.max(0, ...plays.map((play) => play.lengthMs ?? 0)) ||
    Math.max(
      0,
      ...countedPlays.map(({ durationMs, percentComplete }) =>
        percentComplete ? durationMs / (percentComplete / 100) : 0,
      ),
    )

  // Without a length or a percent complete, the length is unknown
  if (!length) {
    return countedPlays.length
  }

  // A watch counts from three quarters of the length
  return Math.min(
    countedPlays.length,
    Math.floor(sumBy(plays, 'durationMs') / length + 0.25),
  )
}

// The movie the user watched the most times, or an episode they watched more
// times than any movie, from twice up. Each watch needs a play that counts.
export function getComfortWatch(
  plays: Play[],
  minPercent: number,
): ComfortWatch | null {
  const movies = groupPlays(ofType(plays, 'movie'))
  const episodes = groupPlays(ofType(plays, 'episode')).flatMap((showPlays) =>
    Object.values(groupBy(showPlays, getEpisodeKey)),
  )
  // A tie goes to the movie, and then to the most time
  const [top] = orderBy(
    [...movies, ...episodes].map((group) => ({
      group,
      watches: getWatchCount(group, minPercent),
      isMovie: group[0].mediaType === 'movie',
      duration: sumBy(group, 'durationMs'),
    })),
    ['watches', 'isMovie', 'duration'],
    ['desc', 'desc', 'desc'],
  )

  if (!top || top.watches < 2) {
    return null
  }

  return {
    play: getNewest(top.group),
    watches: top.watches,
    isEpisode: !top.isMovie,
  }
}

// The release decade the user spent the most time in, and the oldest movie or
// show they watched. The plays carry an episode's own year, when it aired, so
// a long-running show counts towards each of its decades.
export function getTimeTravel(
  plays: Play[],
  minPercent: number,
): TimeTravel | null {
  const datedPlays = plays.filter(
    (play) => VIDEO_TYPES.includes(play.mediaType) && play.year,
  )
  const decades = mapValues(
    groupBy(datedPlays, (play) => Math.floor((play.year ?? 0) / 10) * 10),
    (decadePlays) => sumBy(decadePlays, 'durationMs'),
  )
  const totalDuration = sumBy(datedPlays, 'durationMs')
  const [topDecade] = orderBy(
    Object.entries(decades),
    ([, duration]) => duration,
    'desc',
  )
  // A play that doesn't count can't take the user furthest back
  const countedPlays = datedPlays.filter((play) =>
    isCountedPlay(play, minPercent),
  )
  const titles = VIDEO_TYPES.flatMap((mediaType) =>
    groupPlays(ofType(countedPlays, mediaType)),
  )
  const [oldestTitle] = orderBy(
    titles,
    [
      (group) => getOldestPlay(group).year,
      (group) => sumBy(group, 'durationMs'),
    ],
    ['asc', 'desc'],
  )
  const oldest = oldestTitle && getOldestPlay(oldestTitle)

  // Without a second decade, there's no travelling
  if (Object.keys(decades).length < 2 || !totalDuration || !oldest?.year) {
    return null
  }

  return {
    decade: Number(topDecade[0]),
    share: topDecade[1] / totalDuration,
    oldest: { play: oldest, year: oldest.year },
  }
}

// The shows and artists the user played for the first time in the period,
// with a play that counts, and the one they spent the most time on that no
// story before has headlined. All the user's plays include those in the
// period. A user without plays before the period would find everything new,
// so there's nothing to tell them.
export function getDiscoveries(
  plays: Play[],
  allPlays: Play[],
  minPercent: number,
  headlines: Headline[] = [],
): Discoveries | null {
  const periodIds = new Set(plays.map((play) => play.id))
  const isInPeriod = (play: Play) => periodIds.has(play.id)
  const periodStart = minBy(plays, 'startedAt')?.startedAt

  if (
    periodStart === undefined ||
    !allPlays.some((play) => !isInPeriod(play) && play.startedAt < periodStart)
  ) {
    return null
  }

  // Each new title's plays in the period
  function getNew(mediaType: PlayMediaType): Play[][] {
    return groupPlays(ofType(allPlays, mediaType))
      .filter((group) => {
        const firstPlay = minBy(group, 'startedAt')

        return (
          !!firstPlay &&
          isInPeriod(firstPlay) &&
          group.some(
            (play) => isInPeriod(play) && isCountedPlay(play, minPercent),
          )
        )
      })
      .map((group) => group.filter(isInPeriod))
  }

  // A title's plays can differ in whether they have a media id
  function getHeadline(group: Play[]): Headline | undefined {
    return headlines.find(
      (headline) =>
        headline.type === PLAY_LIBRARY_TYPES[group[0].mediaType] &&
        group.some((play) => isPlayOfItem(play, { year: null, ...headline })),
    )
  }

  const shows = getNew('episode')
  const artists = getNew('track')
  const finds = orderBy(
    [...shows, ...artists],
    (group) => sumBy(group, 'durationMs'),
    'desc',
  )

  if (!finds.length) {
    return null
  }

  const after: string[] = []

  let top: Play[] | undefined

  for (const group of finds) {
    const headline = getHeadline(group)

    if (!headline) {
      top = group
      break
    }

    after.push(headline.title)
  }

  return {
    shows: shows.length,
    artists: artists.length,
    top: top
      ? { play: getNewest(top), durationMs: sumBy(top, 'durationMs') }
      : null,
    after,
  }
}

// Each top list's first place, when a story the admin hasn't hidden shows
// it, as the stories decide: the shows and movies stories end on it, and
// their countdowns need a second place. The music story names the top track
// instead, when there is one, and the top artists show even when there's only
// one.
export function getTopHeadlines(
  top: TopMediaItems,
  hiddenStories: readonly RewindStoryId[],
  hasTopTrack: boolean,
): Headline[] {
  const isShown = (story: RewindStoryId) => !hiddenStories.includes(story)
  const lists: [TitleCard['type'], ItemRow[], boolean][] = [
    [
      'show',
      top.shows,
      isShown('shows') || (top.shows.length > 1 && isShown('shows_top')),
    ],
    [
      'movie',
      top.movies,
      isShown('movies') || (top.movies.length > 1 && isShown('movies_top')),
    ],
    [
      'artist',
      top.audio,
      (!hasTopTrack && isShown('audio')) || isShown('audio_top'),
    ],
  ]

  return lists.flatMap(([type, items, isHeadlined]) =>
    items[0] && isHeadlined ? [{ ...items[0], type }] : [],
  )
}

// The comfort watch's card is its movie, or an episode's show
function getComfortHeadline({ play, isEpisode }: ComfortWatch): Headline {
  return isEpisode
    ? {
        type: 'show',
        title: play.showTitle || play.title,
        media_id: play.showMediaId,
      }
    : {
        type: 'movie',
        title: play.title,
        year: play.year,
        media_id: play.mediaId,
      }
}

// A movie the user played in the period but has never finished, the one they
// got the furthest in. It needs enough of their time not to be a misclick,
// and to be left long enough that they're not still in the middle of it.
export function getGaveUp(
  plays: Play[],
  allPlays: Play[],
  minPercent: number,
  now = Date.now(),
): GaveUp | null {
  const periodIds = new Set(plays.map((play) => play.id))
  const movies = groupPlays(ofType(allPlays, 'movie'))
    .filter(
      (group) =>
        group.some((play) => periodIds.has(play.id)) &&
        !group.some((play) => isCountedPlay(play, minPercent)) &&
        now - getNewest(group).startedAt >= GAVE_UP_AFTER_MS &&
        sumBy(group, 'durationMs') >= MIN_GAVE_UP_MS,
    )
    .map((group) => ({
      play: getNewest(group),
      // Only a play with a percent complete can fall short of counting
      percent: Math.max(...group.map((play) => play.percentComplete ?? 0)),
      duration: sumBy(group, 'durationMs'),
    }))
    .filter(
      ({ percent }) =>
        percent >= MIN_GAVE_UP_PERCENT && percent < MAX_GAVE_UP_PERCENT,
    )
  const [top] = orderBy(movies, ['percent', 'duration'], ['desc', 'desc'])

  return top ? { play: top.play, percent: top.percent / 100 } : null
}

// The shows with the most episodes the user watched again in the period. A
// watch is again when the episode was watched before it, in the period or
// before. Takes the plays in the period, and all of them up to its end.
export function getRewatchedShows(
  plays: Play[],
  allPlays: Play[],
  minPercent: number,
): { episodes: number; shows: { play: Play; episodes: number }[] } | null {
  const periodIds = new Set(plays.map((play) => play.id))
  const shows = groupPlays(ofType(allPlays, 'episode')).flatMap((group) => {
    const rewatched = Object.values(
      groupBy(group, getTriedShowEpisodeKey),
    ).flatMap((episodePlays) => {
      const before = episodePlays.filter((play) => !periodIds.has(play.id))
      const watches = getWatchCount(episodePlays, minPercent)
      // The first watch of all isn't one again
      const earlier = Math.max(getWatchCount(before, minPercent), 1)

      return watches > earlier
        ? [episodePlays.filter((play) => periodIds.has(play.id))]
        : []
    })

    return rewatched.length
      ? [
          {
            play: getNewest(rewatched.flat()),
            episodes: rewatched.length,
            durationMs: sumBy(rewatched.flat(), 'durationMs'),
          },
        ]
      : []
  })
  const top = orderBy(
    shows.filter(({ episodes }) => episodes >= MIN_REWATCHED_EPISODES),
    ['episodes', 'durationMs'],
    ['desc', 'desc'],
  ).slice(0, MAX_REWATCHED_SHOWS)

  return top.length
    ? {
        episodes: sumBy(shows, 'episodes'),
        shows: top.map(({ play, episodes }) => ({ play, episodes })),
      }
    : null
}

// A series stays on trial when the user has only watched one or two distinct
// counted episodes, and enough time has passed that they may have moved on.
export function getTriedShows(
  plays: Play[],
  allPlays: Play[],
  minPercent: number,
  now = Date.now(),
): TriedShows | null {
  const periodIds = new Set(plays.map((play) => play.id))
  const isInPeriod = (play: Play) => periodIds.has(play.id)
  const shows = groupPlays(ofType(allPlays, 'episode')).flatMap((group) => {
    const counted = group.filter((play) => isCountedPlay(play, minPercent))
    const first = minBy(counted, 'startedAt')
    const newest = first && getNewest(counted)
    const episodes = new Set(counted.map(getTriedShowEpisodeKey))

    if (
      !first ||
      !newest ||
      !isInPeriod(first) ||
      episodes.size < 1 ||
      episodes.size > 2 ||
      now - newest.startedAt < GAVE_UP_AFTER_MS
    ) {
      return []
    }

    return [
      {
        play: newest,
        episodes: episodes.size,
        durationMs: sumBy(counted, 'durationMs'),
      },
    ]
  })
  const ranked = orderBy(shows, ['episodes', 'durationMs'], ['desc', 'desc'])

  return ranked.length
    ? {
        count: ranked.length,
        shows: ranked,
      }
    : null
}

// A short series watched to its end wasn't left on trial
export function isSeenInFull(
  episodes: number,
  show: { status?: string; number_of_episodes?: number },
): boolean {
  return (
    (show.status === 'Ended' || show.status === 'Canceled') &&
    !!show.number_of_episodes &&
    episodes >= show.number_of_episodes
  )
}

async function dropSeenInFull(
  tried: TriedShows,
  source: StatsSource,
): Promise<TriedShows | null> {
  async function check(show: TriedShows['shows'][number]) {
    try {
      const tmdbId = await source.getShowTmdbId(show.play)
      const details = tmdbId ? await fetchTmdbDetails('tv', tmdbId) : null

      return details && isSeenInFull(show.episodes, details) ? null : show
    } catch (error) {
      // Without its details, it counts as on trial
      console.error("[REWIND] - Couldn't check a tried show!", error)

      return show
    }
  }

  // Only as many as the story shows are checked, as each takes lookups. The
  // ones past them count as on trial.
  const shows: TriedShows['shows'] = []

  let checked = 0

  while (
    shows.length < MAX_TRIED_SHOWS + MAX_TRIED_POSTERS &&
    checked < tried.shows.length
  ) {
    const batch = tried.shows.slice(
      checked,
      checked + MAX_TRIED_SHOWS + MAX_TRIED_POSTERS - shows.length,
    )
    const kept = await mapWithLimit(batch, LOOKUP_CONCURRENCY, check)

    shows.push(...kept.filter((show) => show !== null))
    checked += batch.length
  }

  const count = shows.length + tried.shows.length - checked

  return shows.length ? { count, shows } : null
}

// The title moments as the stories show them. All the user's plays, up to the
// end of the period, are null until the whole history has been read, which the
// discoveries, the movie they gave up on and the tried-series story wait for.
// An edition that's over stays as it was at its end.
export async function getTitleMoments(
  plays: Play[],
  allPlays: Play[] | null,
  until?: string,
  // The titles the stories before the discoveries headline, besides the
  // comfort watch
  topHeadlines: Headline[] = [],
): Promise<TitleMoments> {
  const t = await getTranslations()
  const settings = getSettings()
  const source = getStatsSource(settings)
  const minPercent = settings.general.minPlayPercent
  const { hiddenStories } = settings.rewind
  const comfortWatch = getComfortWatch(plays, minPercent)
  const timeTravel = getTimeTravel(plays, minPercent)
  // The discoveries come after these, so they don't show the same card again
  const headlines = [
    ...topHeadlines,
    ...(comfortWatch && !hiddenStories.includes('comfort_watch')
      ? [getComfortHeadline(comfortWatch)]
      : []),
  ]
  const discoveries =
    allPlays && getDiscoveries(plays, allPlays, minPercent, headlines)
  const gaveUp =
    allPlays &&
    getGaveUp(
      plays,
      allPlays,
      minPercent,
      Math.min(Date.now(), until ? Date.parse(until) : Infinity),
    )
  const rewatched =
    allPlays && !hiddenStories.includes('rewatched_shows')
      ? getRewatchedShows(plays, allPlays, minPercent)
      : null
  const tried =
    allPlays && !hiddenStories.includes('just_one_episode')
      ? getTriedShows(
          plays,
          allPlays,
          minPercent,
          Math.min(Date.now(), until ? Date.parse(until) : Infinity),
        )
      : null
  const triedShows = tried && (await dropSeenInFull(tried, source))

  // The card is looked up from one play, so its watch time and plays are the
  // user's for the item in the period, as in the top lists
  async function getCard(play: Play): Promise<TitleCard> {
    const itemPlays = groupPlays(ofType(plays, play.mediaType)).find((group) =>
      group.some((other) => other.id === play.id),
    ) ?? [play]

    return {
      item: {
        ...(await source.getPlayItem(play)),
        ...getItemTotals(itemPlays, minPercent),
      },
      type: PLAY_LIBRARY_TYPES[play.mediaType],
    }
  }

  // A card that can't be looked up leaves out its story or its row, rather
  // than the whole Rewind
  async function orNothing(card: Promise<TitleCard>) {
    try {
      return await card
    } catch (error) {
      console.error('[REWIND] - Unable to look up a title!', error)

      return null
    }
  }

  async function getShowCards(shows: { play: Play; episodes: number }[]) {
    const cards = await Promise.all(
      shows.map(async ({ play, episodes }) => {
        const card = await orNothing(
          source
            .getPlayItem(play)
            .then((item) => ({ item, type: 'show' as const })),
        )

        return card && { card, episodes }
      }),
    )

    return cards.filter((show) => show !== null)
  }

  const [
    comfortCard,
    oldestCard,
    discoveryCard,
    triedShowCards,
    triedShowRest,
    rewatchedCards,
  ] = await Promise.all([
    comfortWatch &&
      orNothing(getCard(comfortWatch.play)).then(
        (card) =>
          // A movie's plays are its watches, as the story counts them. An
          // episode's card is its show, with all of the show's plays.
          card &&
          (comfortWatch.isEpisode
            ? card
            : {
                ...card,
                item: { ...card.item, total_plays: comfortWatch.watches },
              }),
      ),
    timeTravel && orNothing(getCard(timeTravel.oldest.play)),
    discoveries?.top && orNothing(getCard(discoveries.top.play)),
    triedShows && getShowCards(triedShows.shows.slice(0, MAX_TRIED_SHOWS)),
    triedShows &&
      getShowCards(
        triedShows.shows.slice(
          MAX_TRIED_SHOWS,
          MAX_TRIED_SHOWS + MAX_TRIED_POSTERS,
        ),
      ),
    rewatched && getShowCards(rewatched.shows),
  ])

  return {
    rewatchedShows:
      rewatched && rewatchedCards?.length
        ? { episodes: rewatched.episodes, shows: rewatchedCards }
        : null,
    comfortWatch:
      comfortWatch && comfortCard
        ? {
            ...comfortCard,
            episode: comfortWatch.isEpisode ? comfortWatch.play.title : null,
            watches: comfortWatch.watches,
          }
        : null,
    timeTravel:
      timeTravel && oldestCard
        ? {
            decade: timeTravel.decade,
            share: timeTravel.share,
            oldest: { ...oldestCard, year: timeTravel.oldest.year },
          }
        : null,
    discoveries: discoveries && {
      shows: discoveries.shows,
      artists: discoveries.artists,
      top:
        discoveries.top && discoveryCard
          ? {
              ...discoveryCard,
              duration: secondsToTime(discoveries.top.durationMs / 1000, t),
            }
          : null,
      after: discoveries.after,
    },
    gaveUp: gaveUp && { title: gaveUp.play.title, percent: gaveUp.percent },
    justOneEpisode:
      triedShows && triedShowCards?.length && triedShowRest
        ? {
            count: triedShows.count,
            shows: triedShowCards,
            rest: triedShowRest.map(({ card }) => card),
            more: triedShows.count - triedShowCards.length,
          }
        : null,
  }
}
