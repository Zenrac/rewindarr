import { AnimeMedia } from '@/types/anime'
import { describe, expect, it } from 'vitest'
import { toAnimeMedia } from './anilist'
import { summarizeAnime } from './animeStats'

function media(overrides: Partial<AnimeMedia> = {}): AnimeMedia {
  return {
    source: 'MANGA',
    season: 'FALL',
    seasonYear: 2023,
    studios: [{ id: 1, name: 'MADHOUSE' }],
    ...overrides,
  }
}

function watched(anilistId: number, duration: number, name = 'Frieren') {
  return { anilistId, duration, name }
}

describe('toAnimeMedia', () => {
  const edge = (id: number, isMain: boolean, isAnimationStudio = true) => ({
    isMain,
    node: { id, name: `Studio ${id}`, isAnimationStudio },
  })
  const toStudios = (...edges: ReturnType<typeof edge>[]) =>
    toAnimeMedia({
      id: 1,
      source: null,
      season: null,
      seasonYear: null,
      studios: { edges },
    }).studios.map(({ id }) => id)

  it('keeps the main animation studios, once each', () => {
    expect(
      toStudios(
        edge(1, true),
        edge(1, true),
        edge(2, false),
        edge(3, true, false),
      ),
    ).toEqual([1])
  })

  it('takes the only animation studio without a main one', () => {
    expect(toStudios(edge(2, false), edge(3, true, false))).toEqual([2])
    expect(toStudios(edge(2, false), edge(4, false))).toEqual([])
  })
})

describe('summarizeAnime', () => {
  it('shares the time between studios, sources and seasons', () => {
    const stats = summarizeAnime(
      [watched(1, 300), watched(2, 100, 'Mushoku Tensei')],
      new Map([
        [1, media()],
        [
          2,
          media({
            source: 'LIGHT_NOVEL',
            season: 'WINTER',
            seasonYear: 2021,
            studios: [{ id: 2, name: 'Studio Bind' }],
          }),
        ],
      ]),
    )

    expect(stats).toEqual({
      studios: [
        { name: 'MADHOUSE', share: 0.75 },
        { name: 'Studio Bind', share: 0.25 },
      ],
      sources: [
        { name: 'MANGA', share: 0.75 },
        { name: 'LIGHT_NOVEL', share: 0.25 },
      ],
      season: {
        season: 'FALL',
        year: 2023,
        share: 0.75,
        titles: ['Frieren'],
      },
    })
  })

  it('is null when most of the time is on titles not found', () => {
    expect(
      summarizeAnime(
        [watched(1, 100), watched(0, 200)],
        new Map([[1, media()]]),
      ),
    ).toBeNull()
  })

  it('leaves out what AniList doesn’t say', () => {
    expect(
      summarizeAnime(
        [watched(1, 100)],
        new Map([[1, media({ source: null, season: null, studios: [] })]]),
      ),
    ).toEqual({ studios: [], sources: [], season: null })
  })
})
