// The stories that compare the user's plays over time, or with the server's
import type { HistoryPlay } from '@/types/statsSource'
import { orderBy, sumBy, uniqBy } from 'lodash'
import { groupPlays, isCountedPlay } from './playStats'

// A single episode reads as a try, not as having started a show
const MIN_TRENDSETTER_EPISODES = 2
// A shorter pause is just a busy stretch
const MIN_COMEBACK_PAUSE_MS = 180 * 24 * 60 * 60 * 1000
// Both before the pause and after it, so a single click isn't a comeback
const MIN_COMEBACK_EPISODES = 2
// One other viewer isn't something everyone watched
const MIN_MISSED_VIEWERS = 2
const SEASON_SPAN = 100_000
const MONTH_MS = (365.25 / 12) * 24 * 60 * 60 * 1000

export type Trendsetter = {
  // The user's newest play of the show, for its card
  play: HistoryPlay
  // The other users who started it after them
  followers: number
}

function getTime(play: HistoryPlay): number {
  return new Date(play.startedAt).getTime()
}

function groupShows(plays: HistoryPlay[], minPercent: number) {
  return groupPlays(
    plays.filter(
      (play) => play.mediaType === 'episode' && isCountedPlay(play, minPercent),
    ),
  )
}

// Shows the user started in the period before anyone else on the server did,
// the most followed first
export function findTrendsetterShows(
  serverPlays: HistoryPlay[],
  userId: string,
  since: string,
  minPercent: number,
  excludedUserIds: string[] = [],
): Trendsetter[] {
  const periodStart = new Date(since).getTime()
  const shows = groupShows(
    serverPlays.filter(
      (play) =>
        !!play.userId &&
        (play.userId === userId || !excludedUserIds.includes(play.userId)),
    ),
    minPercent,
  ).flatMap((group) => {
    const oldestFirst = orderBy(group, getTime)
    const mine = oldestFirst.filter((play) => play.userId === userId)
    const others = oldestFirst.filter((play) => play.userId !== userId)

    if (
      uniqBy(
        mine,
        (play) => `${play.seasonNumber}-${play.episodeNumber ?? play.title}`,
      ).length < MIN_TRENDSETTER_EPISODES ||
      !others.length ||
      getTime(mine[0]) < periodStart ||
      getTime(mine[0]) >= getTime(others[0])
    ) {
      return []
    }

    return [
      {
        play: mine.at(-1)!,
        followers: uniqBy(others, 'userId').length,
        startedAt: getTime(mine[0]),
      },
    ]
  })

  return orderBy(shows, ['followers', 'startedAt'], ['desc', 'asc']).map(
    ({ play, followers }) => ({ play, followers }),
  )
}

function getEpisode(play: HistoryPlay): string {
  return `${play.seasonNumber}-${play.episodeNumber ?? play.title}`
}

// Where an episode comes in its show, 0 for a special or an unnumbered one
function getPosition({ seasonNumber, episodeNumber }: HistoryPlay): number {
  return seasonNumber && episodeNumber != null
    ? seasonNumber * SEASON_SPAN + episodeNumber
    : 0
}

function countEpisodes(plays: HistoryPlay[]): number {
  return uniqBy(plays, getEpisode).length
}

// The show the user went back to in the period after the longest pause. Takes
// all of the user's plays. Only going further than before counts, as the history
// may miss the first watch of an episode seen again. Waiting for a new season
// isn't a pause.
export function findComeback(
  userPlays: HistoryPlay[],
  since: string,
  minPercent: number,
): { play: HistoryPlay; months: number } | null {
  const periodStart = new Date(since).getTime()
  const comebacks = groupShows(userPlays, minPercent).flatMap((group) => {
    const oldestFirst = orderBy(group, getTime)

    return oldestFirst.flatMap((play, i) => {
      const previous = oldestFirst[i - 1]

      if (!previous || getTime(play) < periodStart) {
        return []
      }

      const pause = getTime(play) - getTime(previous)
      const before = oldestFirst.slice(0, i)
      const furthest = Math.max(...before.map(getPosition))
      const further = oldestFirst
        .slice(i)
        .filter((other) => getPosition(other) > furthest)
      const isNewSeason =
        further[0]?.episodeNumber === 1 &&
        (further[0].seasonNumber ?? 0) > Math.floor(furthest / SEASON_SPAN)

      return pause >= MIN_COMEBACK_PAUSE_MS &&
        !isNewSeason &&
        countEpisodes(before) >= MIN_COMEBACK_EPISODES &&
        countEpisodes(further) >= MIN_COMEBACK_EPISODES
        ? [{ play: oldestFirst.at(-1)!, pause }]
        : []
    })
  })
  const [longest] = orderBy(comebacks, 'pause', 'desc')

  return longest
    ? { play: longest.play, months: Math.round(longest.pause / MONTH_MS) }
    : null
}

// The movie or show the most other users watched in the period, among those
// the user never started. Takes all of the server's plays and all of the
// user's, as an excluded user's plays aren't among the server's.
export function findMissedTitle(
  serverPlays: HistoryPlay[],
  userPlays: HistoryPlay[],
  since: string,
  minPercent: number,
  excludedUserIds: string[] = [],
): { play: HistoryPlay; viewers: number } | null {
  const periodStart = new Date(since).getTime()
  const ownIds = new Set(userPlays.map((play) => play.id))
  const titles = groupPlays(
    uniqBy([...userPlays, ...serverPlays], 'id').filter(
      (play) => play.mediaType === 'movie' || play.mediaType === 'episode',
    ),
  ).flatMap((group) => {
    if (group.some((play) => ownIds.has(play.id))) {
      return []
    }

    const counted = group.filter(
      (play) =>
        !!play.userId &&
        !excludedUserIds.includes(play.userId) &&
        getTime(play) >= periodStart &&
        isCountedPlay(play, minPercent),
    )
    const viewers = uniqBy(counted, 'userId').length

    return viewers >= MIN_MISSED_VIEWERS
      ? [
          {
            play: orderBy(counted, getTime, 'desc')[0],
            viewers,
            duration: sumBy(counted, 'durationMs'),
          },
        ]
      : []
  })
  const [top] = orderBy(titles, ['viewers', 'duration'], ['desc', 'desc'])

  return top ? { play: top.play, viewers: top.viewers } : null
}
