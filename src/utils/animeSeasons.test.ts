import { describe, expect, it } from 'vitest'
import { summarizeAnime } from './animeStats'
import { toKey } from './voiceRoles'

const media = (season: 'FALL' | 'WINTER', seasonYear: number) => ({
  source: null,
  season,
  seasonYear,
  studios: [],
  image: null,
  popularity: null,
  score: null,
  tags: [],
})
const watched = (anilistId: number, duration: number, episodes: string[]) => ({
  anilistId,
  mediaType: 'show' as const,
  ids: {},
  ratingKey: null,
  duration,
  plays: 1,
  name: `Title ${anilistId}`,
  episodes,
})

describe('anime seasons', () => {
  it('keeps the year, ranks by time and counts episodes once', () => {
    const stats = summarizeAnime(
      [
        watched(1, 100, ['1-1']),
        watched(2, 300, ['1-1', '1-2']),
        watched(2, 50, ['1-2']),
        watched(3, 900, ['1-1']),
      ],
      new Map([
        [1, media('FALL', 2026)],
        [2, media('WINTER', 2026)],
        [3, media('FALL', 2020)],
      ]),
      2026,
      0,
    )

    expect(
      stats?.seasons.map(({ season, duration, episodes }) => ({
        season,
        duration,
        episodes,
      })),
    ).toEqual([
      { season: 'WINTER', duration: 350, episodes: 2 },
      { season: 'FALL', duration: 100, episodes: 1 },
    ])
  })
})

describe('toKey', () => {
  it('ignores word order, accents and long vowels', () => {
    expect(toKey('Yūki Kaji')).toBe(toKey('Kaji Yuuki'))
  })

  it('ignores double-o long vowels', () => {
    expect(toKey('Ootsuka')).toBe(toKey('Ōtsuka'))
  })

  it('ignores apostrophes in names', () => {
    expect(toKey("Jun'ichi")).toBe(toKey('Junichi'))
    expect(toKey('Jun’ichi')).toBe(toKey('Junichi'))
  })
})
