import { describe, expect, it } from 'vitest'
import {
  findAnilistId,
  findEpisodeEntry,
  indexAnimeList,
  parseAnimeList,
} from './animeList'

// Attack on Titan's seasons, as the list has them
const list = indexAnimeList(
  parseAnimeList(
    [
      [16498, 1],
      [20958, 2],
      [99147, 3],
      [104578, 3, 12],
      [110277, 4],
      [131681, 4, 16],
    ].map(([anilist_id, tvdb, offset]) => ({
      anilist_id,
      type: 'TV',
      tvdb_id: 267440,
      season: { tvdb },
      ...(offset && { episode_offset: { tvdb: offset } }),
    })),
  ),
)

describe('findEpisodeEntry', () => {
  it.each([
    [1, 5, 16498],
    [2, 1, 20958],
    [3, 12, 99147],
    [3, 13, 104578],
    [4, 16, 110277],
    [4, 17, 131681],
  ])('puts season %i episode %i in its entry', (season, episode, entry) => {
    expect(findEpisodeEntry(list, 16498, season, episode)).toBe(entry)
  })

  it('keeps the show’s entry for specials and unknown seasons', () => {
    expect(findEpisodeEntry(list, 16498, 0, 1)).toBe(16498)
    expect(findEpisodeEntry(list, 16498, null, null)).toBe(16498)
    expect(findEpisodeEntry(list, 16498, 9, 1)).toBe(16498)
    expect(findEpisodeEntry(list, 1, 2, 1)).toBe(1)
  })

  it('keeps a later season the library has as its own show', () => {
    expect(findEpisodeEntry(list, 110277, 1, 3)).toBe(110277)
  })
})

describe('findAnilistId', () => {
  it('takes a show’s first season by its TVDB ID', () => {
    expect(findAnilistId(list, 'show', { tvdb: 267440 })).toBe(16498)
  })

  it('is null for a title the list doesn’t have', () => {
    expect(findAnilistId(list, 'show', { tvdb: 1 })).toBeNull()
    expect(findAnilistId(list, 'movie', { tmdb: 1 })).toBeNull()
  })
})
