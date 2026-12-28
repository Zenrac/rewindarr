import { HistoryPlay } from '@/types/statsSource'
import { describe, expect, it } from 'vitest'
import {
  getMonthlyPlaybackHighlights,
  getPlaybackPreferences,
} from './rewindPlayback'

function play(
  startedAt: string,
  overrides: Partial<HistoryPlay> = {},
): HistoryPlay {
  return {
    id: startedAt,
    startedAt: Date.parse(startedAt),
    mediaType: 'movie',
    durationMs: 60 * 60 * 1000,
    lengthMs: null,
    percentComplete: 100,
    title: 'Dune',
    showTitle: null,
    artistName: null,
    year: 2021,
    thumb: '',
    ratingKey: '1',
    grandparentRatingKey: null,
    mediaId: null,
    showMediaId: null,
    imdbId: null,
    tmdbId: null,
    identityId: '1',
    avatar: '',
    seasonNumber: null,
    episodeNumber: null,
    transcodeDecision: 'direct play',
    userId: '1',
    userName: 'Alice',
    ...overrides,
  } as HistoryPlay
}

describe('getMonthlyPlaybackHighlights', () => {
  it('returns the most watched title of each month', () => {
    const plays = [
      play('2026-01-05T20:00:00Z', {
        title: 'Dune',
        ratingKey: 'movie-1',
        durationMs: 60 * 60 * 1000,
      }),
      play('2026-01-10T20:00:00Z', {
        title: 'Arrival',
        ratingKey: 'movie-2',
        durationMs: 2 * 60 * 60 * 1000,
      }),
      play('2026-01-12T20:00:00Z', {
        title: 'Dune',
        ratingKey: 'movie-1',
        durationMs: 30 * 60 * 1000,
      }),
      play('2026-02-20T20:00:00Z', {
        title: 'Se7en',
        ratingKey: 'movie-3',
      }),
    ]

    expect(getMonthlyPlaybackHighlights(plays, 'UTC')).toMatchObject([
      {
        month: '2026-01',
        totalDuration: 12600,
        title: 'Arrival',
        mediaType: 'movie',
      },
      { month: '2026-02', title: 'Se7en', mediaType: 'movie' },
    ])
  })

  it('adds up the episodes of a series', () => {
    const episode = {
      mediaType: 'episode' as const,
      showTitle: 'The Office',
      grandparentRatingKey: 'show-1',
    }
    const plays = [
      play('2026-01-04T20:00:00Z', { durationMs: 150 * 60 * 1000 }),
      play('2026-01-05T20:00:00Z', {
        ...episode,
        ratingKey: 'episode-1',
        durationMs: 2 * 60 * 60 * 1000,
      }),
      play('2026-01-06T20:00:00Z', { ...episode, ratingKey: 'episode-2' }),
    ]

    expect(getMonthlyPlaybackHighlights(plays, 'UTC')[0]).toMatchObject({
      totalDuration: 19800,
      title: 'The Office',
      mediaType: 'show',
    })
  })
})

describe('getPlaybackPreferences', () => {
  it('groups platform, language and subtitle values', () => {
    const playback = getPlaybackPreferences([
      play('2026-01-10T20:00:00Z', {
        product: 'Plex for Android TV',
        audioLanguage: 'French',
        subtitleLanguage: 'English',
      }),
      play('2026-01-11T20:00:00Z', {
        product: 'Plex for Android TV',
        audioLanguage: 'fre',
        subtitleLanguage: 'en',
      }),
      play('2026-01-12T20:00:00Z', {
        product: 'Plex Web',
        audioLanguage: 'English',
        subtitleLanguage: null,
      }),
    ])

    expect(playback.platforms).toMatchObject([
      { name: 'Plex for Android TV', count: 2, share: 2 / 3 },
      { name: 'Plex Web', count: 1, share: 1 / 3 },
    ])
    expect(playback.audioLanguages[0]).toMatchObject({ name: 'fr', count: 2 })
    expect(playback.subtitleLanguages[0]).toMatchObject({
      name: 'en',
      count: 2,
    })
  })
})
