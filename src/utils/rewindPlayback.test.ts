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
  it('returns the monthly gem and totals', () => {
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
        itemCount: 2,
        highlightDuration: 7200,
        highlightItemCount: 1,
        highlightShare: 4 / 7,
        title: 'Arrival',
        mediaType: 'movie',
      },
      {
        month: '2026-02',
        totalDuration: 3600,
        itemCount: 1,
        title: 'Se7en',
        mediaType: 'movie',
      },
    ])
  })

  it('groups a series as the gem and counts its unique episodes', () => {
    const plays = [
      play('2026-01-05T20:00:00Z', {
        mediaType: 'episode',
        title: 'Pilot',
        showTitle: 'The Office',
        grandparentRatingKey: 'show-1',
        ratingKey: 'episode-1',
        durationMs: 2 * 60 * 60 * 1000,
      }),
      play('2026-01-06T20:00:00Z', {
        mediaType: 'episode',
        title: 'Diversity Day',
        showTitle: 'The Office',
        grandparentRatingKey: 'show-1',
        ratingKey: 'episode-2',
        durationMs: 60 * 60 * 1000,
      }),
    ]

    expect(getMonthlyPlaybackHighlights(plays, 'UTC')[0]).toMatchObject({
      itemCount: 2,
      highlightDuration: 10800,
      highlightItemCount: 2,
      highlightShare: 1,
      title: 'The Office',
      context: null,
      mediaType: 'show',
    })
  })
})

describe('getPlaybackPreferences', () => {
  it('groups platform, language and subtitle values', () => {
    const plays = [
      play('2026-01-10T20:00:00Z', {
        product: 'Plex for Android TV',
        audioLanguage: 'French',
        subtitleLanguage: 'English',
      }),
      play('2026-01-11T20:00:00Z', {
        product: 'Plex for Android TV',
        audioLanguage: 'French',
        subtitleLanguage: 'English',
      }),
      play('2026-01-12T20:00:00Z', {
        product: 'Plex Web',
        audioLanguage: 'English',
        subtitleLanguage: null,
        transcodeDecision: 'transcode',
      }),
    ]
    const averagePlays = [
      play('2026-01-10T20:00:00Z', {
        product: 'Plex for Android TV',
        transcodeDecision: 'direct play',
        durationMs: 60 * 60 * 1000,
      }),
      play('2026-01-11T20:00:00Z', {
        product: 'Plex Web',
        transcodeDecision: 'transcode',
        durationMs: 60 * 60 * 1000,
      }),
      play('2026-01-10T20:00:00Z', {
        userId: '2',
        product: 'Plex for Android TV',
        transcodeDecision: 'transcode',
        durationMs: 60 * 60 * 1000,
      }),
      play('2026-01-11T20:00:00Z', {
        userId: '2',
        product: 'Plex for Android TV',
        transcodeDecision: 'direct play',
        durationMs: 60 * 60 * 1000,
      }),
    ]
    const playback = getPlaybackPreferences(plays, averagePlays)

    expect(playback.platforms[0]).toMatchObject({
      name: 'Plex for Android TV',
      count: 2,
    })
    expect(playback.audioLanguages[0]).toMatchObject({
      name: 'French',
      count: 2,
    })
    expect(playback.subtitleLanguages[0]).toMatchObject({
      name: 'English',
      count: 2,
    })
    expect(playback.platforms[0]).toMatchObject({
      name: 'Plex for Android TV',
      share: 2 / 3,
      averageShare: 0.75,
      transcoding: [
        { name: 'Direct Play', share: 1, averageShare: 0.75 },
        { name: 'Transcode', share: 0, averageShare: 0.25 },
      ],
    })
    expect(playback.platforms[1]).toMatchObject({
      name: 'Plex Web',
      share: 1 / 3,
      averageShare: 0.25,
    })
    expect(getPlaybackPreferences(plays).platforms[0].averageShare).toBeNull()
  })
})
