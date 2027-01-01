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
    image: null,
    popularity: null,
    score: null,
    tags: [],
    ...overrides,
  }
}

function watched(
  anilistId: number,
  duration: number,
  name = 'Frieren',
  itemId?: string,
  ids: {
    tmdb?: number | null
    imdb?: string | null
    tvdb?: number | null
  } = {},
) {
  return {
    anilistId,
    mediaType: 'show' as const,
    ids,
    ratingKey: itemId ?? null,
    duration,
    plays: 1,
    name,
    episodes: [],
    itemId,
  }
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
  it('leaves out the excluded tags, however they are written', () => {
    const stats = summarizeAnime(
      [watched(1, 100)],
      new Map([[1, media({ tags: ['Magic', 'Iyashikei'] })]]),
      2023,
      0,
      [' magic '],
    )

    expect(stats?.tags).toEqual([{ name: 'Iyashikei', share: 1 }])
  })

  it('counts unique anime and episodes across repeated play entries', () => {
    const stats = summarizeAnime(
      [
        { ...watched(1, 100), episodes: ['1', '2'] },
        { ...watched(1, 100), episodes: ['2', '3'] },
        { ...watched(2, 100, 'Another anime'), episodes: ['1'] },
      ],
      new Map([
        [1, media()],
        [2, media()],
      ]),
      2023,
      0,
    )

    expect(stats).toMatchObject({ count: 2, episodes: 4 })
  })

  it('keeps every studio and source title for FitList to fit', () => {
    const entries = Array.from({ length: 6 }, (_, index) =>
      watched(index + 1, 100, `Anime ${index + 1}`),
    )
    const mediaById = new Map(
      entries.map((entry) => [entry.anilistId, media()]),
    )
    const stats = summarizeAnime(entries, mediaById, 2023, 0)

    expect(stats?.studios[0].titles).toHaveLength(6)
    expect(stats?.sources[0].titles).toHaveLength(6)
  })

  it('shares the time between studios, sources and seasons', () => {
    const stats = summarizeAnime(
      [watched(1, 300), watched(2, 100, 'Mushoku Tensei')],
      new Map([
        [1, media({ image: 'frieren.jpg' })],
        [
          2,
          media({
            source: 'LIGHT_NOVEL',
            season: 'WINTER',
            seasonYear: 2021,
            image: 'mushoku.jpg',
            studios: [{ id: 2, name: 'Studio Bind' }],
          }),
        ],
      ]),
      2023,
      0,
    )

    expect(stats).toEqual({
      count: 2,
      episodes: 0,
      studios: [
        {
          name: 'MADHOUSE',
          share: 0.75,
          count: 1,
          episodes: 0,
          duration: 300,
          titles: [
            {
              name: 'Frieren',
              image: 'frieren.jpg',
              duration: 300,
              episodes: 0,
            },
          ],
        },
        {
          name: 'Studio Bind',
          share: 0.25,
          count: 1,
          episodes: 0,
          duration: 100,
          titles: [
            {
              name: 'Mushoku Tensei',
              image: 'mushoku.jpg',
              duration: 100,
              episodes: 0,
            },
          ],
        },
      ],
      sources: [
        {
          name: 'MANGA',
          share: 0.75,
          count: 1,
          episodes: 0,
          duration: 300,
          titles: [
            {
              name: 'Frieren',
              image: 'frieren.jpg',
              duration: 300,
              episodes: 0,
            },
          ],
        },
        {
          name: 'LIGHT_NOVEL',
          share: 0.25,
          count: 1,
          episodes: 0,
          duration: 100,
          titles: [
            {
              name: 'Mushoku Tensei',
              image: 'mushoku.jpg',
              duration: 100,
              episodes: 0,
            },
          ],
        },
      ],
      tags: [],
      protagonists: null,
      simulcast: null,
      hidden: null,
      worst: null,
      mostPopular: null,
      bestRated: null,
      seasons: [
        {
          season: 'FALL',
          year: 2023,
          share: 1,
          count: 1,
          duration: 300,
          episodes: 0,
          titles: [
            {
              name: 'Frieren',
              image: 'frieren.jpg',
              duration: 300,
              episodes: 0,
            },
          ],
        },
      ],
    })
  })

  it('takes ten hours of anime, however much else was watched', () => {
    const hour = 60 * 60 * 1000
    const summarize = (anime: number) =>
      summarizeAnime(
        [watched(1, anime), watched(0, 100 * hour)],
        new Map([[1, media()]]),
        2023,
      )

    expect(summarize(10 * hour)).not.toBeNull()
    expect(summarize(9 * hour)).toBeNull()
  })

  it('splits time and unique episodes between live and catch-up viewing', () => {
    const entry = {
      ...watched(1, 450, 'Frieren', 'item-1'),
      dates: [
        { at: Date.UTC(2023, 9, 20), duration: 100, episode: '1-1' },
        { at: Date.UTC(2024, 5, 1), duration: 300, episode: '1-2' },
        { at: Date.UTC(2023, 9, 21), duration: 50, episode: '1-1' },
      ],
    }

    expect(
      summarizeAnime([entry], new Map([[1, media()]]), 2023, 0)?.simulcast,
    ).toEqual({
      share: 1 / 3,
      liveDuration: 150,
      liveEpisodes: 1,
      catchUpDuration: 300,
      catchUpEpisodes: 1,
      liveTitles: [{ name: 'Frieren', image: null, itemId: 'item-1' }],
      catchUpTitles: [{ name: 'Frieren', image: null, itemId: 'item-1' }],
    })
  })

  it('keeps every title in the live list instead of capping it at six', () => {
    const entries = Array.from({ length: 8 }, (_, index) => ({
      ...watched(index + 1, 100, `Anime ${index + 1}`, `item-${index + 1}`),
      dates: [{ at: Date.UTC(2023, 9, 20), duration: 100, episode: '1-1' }],
    }))
    const mediaEntries = new Map(
      entries.map(({ anilistId }) => [anilistId, media()]),
    )
    const simulcast = summarizeAnime(entries, mediaEntries, 2023, 0)?.simulcast

    expect(simulcast?.liveTitles).toHaveLength(8)
    expect(simulcast?.catchUpTitles).toEqual([])
  })

  it('leaves out what AniList doesn’t say', () => {
    expect(
      summarizeAnime(
        [watched(1, 100)],
        new Map([[1, media({ source: null, season: null, studios: [] })]]),
        2023,
        0,
      ),
    ).toEqual({
      count: 1,
      episodes: 0,
      studios: [],
      sources: [],
      seasons: [],
      tags: [],
      protagonists: null,
      simulcast: null,
      hidden: null,
      worst: null,
      mostPopular: null,
      bestRated: null,
    })
  })

  it('keeps eight tags and the external link IDs for the revealed picks', () => {
    const watchedEntries = Array.from({ length: 12 }, (_, i) =>
      watched(i + 1, 20 * 60 * 1000, `Anime ${i + 1}`, `item-${i + 1}`, {
        tmdb: i + 1,
        imdb: `tt${i + 1}`,
        tvdb: i + 100,
      }),
    )
    const mediaEntries = new Map(
      watchedEntries.map(
        ({ anilistId }) =>
          [
            anilistId,
            media({
              popularity: 12 - anilistId,
              score: anilistId,
              tags: [`Tag ${anilistId}`],
            }),
          ] as const,
      ),
    )
    const stats = summarizeAnime(watchedEntries, mediaEntries, 2023, 0)

    expect(stats?.tags).toHaveLength(8)
    expect(stats?.hidden).toMatchObject({
      anilistId: 12,
      mediaType: 'show',
      ratingKey: 'item-12',
      ids: { tmdb: 12, imdb: 'tt12', tvdb: 111 },
      itemId: 'item-12',
      duration: 20 * 60 * 1000,
      plays: 1,
    })
    expect(stats?.worst).toMatchObject({
      anilistId: 1,
      mediaType: 'show',
      ratingKey: 'item-1',
      ids: { tmdb: 1, imdb: 'tt1', tvdb: 100 },
      itemId: 'item-1',
      duration: 20 * 60 * 1000,
      plays: 1,
    })
    expect(stats?.mostPopular).toMatchObject({
      anilistId: 1,
      ratingKey: 'item-1',
      value: 11,
    })
    expect(stats?.bestRated).toMatchObject({
      anilistId: 12,
      ratingKey: 'item-12',
      value: 12,
    })
  })

  it('moves protagonist tags into a watch-time split', () => {
    const stats = summarizeAnime(
      [watched(1, 100), watched(2, 300)],
      new Map([
        [
          1,
          media({
            tags: ['Male Protagonist', 'Shounen'],
          }),
        ],
        [
          2,
          media({
            tags: ['Female Protagonist', 'School'],
          }),
        ],
      ]),
      2023,
      0,
    )

    expect(stats?.tags.map(({ name }) => name)).toEqual(['School', 'Shounen'])
    expect(stats?.protagonists).toEqual({ male: 0.25, female: 0.75 })
  })
})
