// The story about the shows the user started before anyone else on the server
import type { HistoryPlay } from '@/types/statsSource'
import { orderBy, uniqBy } from 'lodash'
import { groupPlays, isCountedPlay } from './playStats'

// A single episode reads as a try, not as having started a show
const MIN_TRENDSETTER_EPISODES = 2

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
