import type { AnimePick } from '@/types/anime'
import { describe, expect, it } from 'vitest'
import { getAnimePickGroups } from './animePicks'

function pick(anilistId: number, ratingKey: string): AnimePick {
  return {
    anilistId,
    mediaType: 'show',
    ratingKey,
    ids: { tmdb: null, imdb: null, tvdb: null },
    itemId: ratingKey,
    name: `Anime ${anilistId}`,
    image: null,
    value: anilistId,
    duration: 1000,
    plays: 1,
    item: null,
  }
}

describe('getAnimePickGroups', () => {
  it('merges matching anime across both groups without losing their metrics', () => {
    const groups = getAnimePickGroups({
      hidden: pick(1, 'shared'),
      worst: pick(2, 'shared'),
      mostPopular: pick(3, 'shared'),
      bestRated: pick(4, 'different'),
    })

    expect(groups.low).toMatchObject([
      {
        metrics: [
          { category: 'hidden' },
          { category: 'worst' },
          { category: 'mostPopular' },
        ],
      },
    ])
    expect(groups.high).toMatchObject([
      { metrics: [{ category: 'bestRated' }] },
    ])
  })

  it('keeps only visible categories when a story is hidden', () => {
    const groups = getAnimePickGroups(
      {
        hidden: pick(1, 'shared'),
        worst: pick(2, 'shared'),
        mostPopular: pick(3, 'shared'),
        bestRated: pick(4, 'shared'),
      },
      { low: false, high: true },
    )

    expect(groups.low).toEqual([])
    expect(groups.high).toMatchObject([
      {
        metrics: [{ category: 'mostPopular' }, { category: 'bestRated' }],
      },
    ])
  })

  it('shows an anime that is every extreme only once', () => {
    const sameAnime = () => pick(1, 'same')
    const groups = getAnimePickGroups({
      hidden: sameAnime(),
      worst: sameAnime(),
      mostPopular: sameAnime(),
      bestRated: sameAnime(),
    })

    expect(groups.low).toMatchObject([
      {
        metrics: [
          { category: 'hidden' },
          { category: 'worst' },
          { category: 'mostPopular' },
          { category: 'bestRated' },
        ],
      },
    ])
    expect(groups.high).toEqual([])
  })
})
