import type { HistoryPlay } from '@/types/statsSource'
import { describe, expect, it } from 'vitest'
import {
  findComeback,
  findMissedTitle,
  findTrendsetterShows,
} from './showStories'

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

describe('findComeback', () => {
  const before = [play('me', '2025-01-01', 1), play('me', '2025-01-02', 2)]

  it('counts the months of a pause the user came back from', () => {
    const comeback = findComeback(
      [...before, play('me', '2026-03-05', 3), play('me', '2026-03-06', 4)],
      SINCE,
      50,
    )

    expect(comeback?.months).toBe(14)
  })

  it('leaves out earlier episodes the history has no first watch of', () => {
    expect(
      findComeback(
        [
          play('me', '2025-01-01', 13),
          play('me', '2025-01-02', 14),
          play('me', '2026-03-05', 1),
          play('me', '2026-03-06', 2),
        ],
        SINCE,
        50,
      ),
    ).toBeNull()
  })

  it('leaves out watching episodes again', () => {
    expect(
      findComeback(
        [...before, play('me', '2026-03-05', 1), play('me', '2026-03-06', 2)],
        SINCE,
        50,
      ),
    ).toBeNull()
  })

  it('leaves out the wait for a new season, and a single episode', () => {
    expect(
      findComeback(
        [
          ...before,
          { ...play('me', '2026-03-05', 1), seasonNumber: 2 },
          { ...play('me', '2026-03-06', 2), seasonNumber: 2 },
        ],
        SINCE,
        50,
      ),
    ).toBeNull()
    expect(
      findComeback([...before, play('me', '2026-03-05', 3)], SINCE, 50),
    ).toBeNull()
  })
})

describe('findMissedTitle', () => {
  const others = [play('a', '2026-02-01', 1), play('b', '2026-02-02', 1)]
  const own = play('me', '2024-01-01', 1)

  it('takes a title others watched and the user never started', () => {
    expect(findMissedTitle(others, [], SINCE, 50)?.viewers).toBe(2)
  })

  it('leaves out a title the user ever played, or one viewer watched', () => {
    expect(findMissedTitle([...others, own], [own], SINCE, 50)).toBeNull()
    expect(findMissedTitle(others, [], SINCE, 50, ['a'])).toBeNull()
  })

  it("leaves out what an excluded user played, which the server's plays lack", () => {
    expect(findMissedTitle(others, [own], SINCE, 50, ['me'])).toBeNull()
  })
})
