import type { HistoryPlay } from '@/types/statsSource'
import { describe, expect, it } from 'vitest'
import { findTrendsetterShows } from './showStories'

const SINCE = '2026-01-01'

function play(
  userId: string,
  date: string,
  episodeNumber: number,
  showTitle = 'Frieren',
): HistoryPlay {
  return {
    id: `${userId}-${showTitle}-${date}-${episodeNumber}`,
    userId,
    startedAt: Date.parse(date),
    mediaType: 'episode',
    showTitle,
    title: `Episode ${episodeNumber}`,
    seasonNumber: 1,
    episodeNumber,
    durationMs: 1_200_000,
    lengthMs: 1_200_000,
    showMediaId: null,
    mediaId: null,
  } as unknown as HistoryPlay
}

describe('findTrendsetterShows', () => {
  const mine = [play('me', '2026-02-01', 1), play('me', '2026-02-02', 2)]

  it('counts the users who started a show after the viewer', () => {
    const shows = findTrendsetterShows(
      [...mine, play('a', '2026-03-01', 1), play('b', '2026-04-01', 1)],
      'me',
      SINCE,
      50,
    )

    expect(shows.map(({ followers }) => followers)).toEqual([2])
  })

  it('leaves out a show someone else started first, or nobody followed', () => {
    expect(
      findTrendsetterShows(
        [...mine, play('a', '2026-01-15', 1)],
        'me',
        SINCE,
        50,
      ),
    ).toEqual([])
    expect(findTrendsetterShows(mine, 'me', SINCE, 50)).toEqual([])
  })

  it("doesn't count excluded users", () => {
    expect(
      findTrendsetterShows(
        [...mine, play('a', '2026-03-01', 1)],
        'me',
        SINCE,
        50,
        ['a'],
      ),
    ).toEqual([])
  })

  it('does not count the same episode twice', () => {
    const plays = [
      play('me', '2026-02-01', 1),
      play('me', '2026-02-02', 1),
      play('a', '2026-03-01', 1),
    ]

    expect(findTrendsetterShows(plays, 'me', SINCE, 50)).toEqual([])
  })
})
