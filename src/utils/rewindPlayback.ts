import {
  MonthlyPlaybackHighlight,
  PlaybackPreferences,
  PlaybackShare,
} from '@/types/rewind'
import { HistoryPlay } from '@/types/statsSource'
import { toDateKey } from './timeZone'

function normalize(value: string | null | undefined): string | null {
  const normalized = value?.trim()

  return normalized ? normalized : null
}

const LANGUAGE_CODES =
  'ar bg ca cs da de el en es et fa fi fr he hi hr hu id is it ja ko lt lv ms nb nl no pl pt ro ru sk sl sr sv ta te th tl tr uk vi zh'.split(
    ' ',
  )
const englishNames = new Intl.DisplayNames('en', { type: 'language' })
const CODES_BY_NAME = new Map(
  LANGUAGE_CODES.map((code) => [englishNames.of(code)?.toLowerCase(), code]),
)

function normalizeLanguage(value: string | null | undefined): string | null {
  const language = normalize(value)

  if (!language || language.toLowerCase() === 'und') return null

  const code = CODES_BY_NAME.get(language.toLowerCase())

  if (code) return code

  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language)
    ? Intl.getCanonicalLocales(language)[0]
    : language
}

function getPlatformName(play: HistoryPlay): string | null {
  return (
    normalize(play.product) ??
    normalize(play.player) ??
    normalize(play.platform)
  )
}

function getShares(
  plays: HistoryPlay[],
  getName: (play: HistoryPlay) => string | null,
): PlaybackShare[] {
  const totals = new Map<string, { duration: number; count: number }>()

  for (const play of plays) {
    const name = getName(play)

    if (!name) continue

    const current = totals.get(name) ?? { duration: 0, count: 0 }

    current.duration += Math.max(0, play.durationMs)
    current.count++
    totals.set(name, current)
  }

  const totalDuration = [...totals.values()].reduce(
    (total, value) => total + value.duration,
    0,
  )
  const totalCount = [...totals.values()].reduce(
    (total, value) => total + value.count,
    0,
  )

  return [...totals.entries()]
    .map(([name, value]) => ({
      name,
      share:
        totalDuration > 0
          ? value.duration / totalDuration
          : totalCount > 0
            ? value.count / totalCount
            : 0,
      duration: value.duration,
      count: value.count,
    }))
    .sort(
      (a, b) =>
        b.share - a.share ||
        b.duration - a.duration ||
        a.name.localeCompare(b.name),
    )
}

export function getPlaybackPreferences(
  plays: HistoryPlay[],
  comparisonPlays: HistoryPlay[] = [],
): PlaybackPreferences {
  const platformShares = getShares(plays, getPlatformName)
  const comparisonShares = getShares(comparisonPlays, getPlatformName)
  const comparisonByName = new Map(
    comparisonShares.map((platform) => [platform.name, platform.share]),
  )

  return {
    platforms: platformShares.map((platform) => {
      const platformPlays = plays.filter(
        (play) => getPlatformName(play) === platform.name,
      )
      const decisionTotals = new Map<
        'Direct Play' | 'Copy' | 'Transcode',
        number
      >()

      for (const play of platformPlays) {
        const decision =
          play.transcodeDecision?.toLowerCase() === 'directplay'
            ? 'Direct Play'
            : play.transcodeDecision?.toLowerCase() === 'copy'
              ? 'Copy'
              : play.transcodeDecision?.toLowerCase() === 'transcode'
                ? 'Transcode'
                : null

        if (decision) {
          decisionTotals.set(
            decision,
            (decisionTotals.get(decision) ?? 0) + Math.max(0, play.durationMs),
          )
        }
      }

      const decisionDuration = [...decisionTotals.values()].reduce(
        (total, duration) => total + duration,
        0,
      )

      return {
        ...platform,
        averageShare: comparisonPlays.length
          ? (comparisonByName.get(platform.name) ?? null)
          : null,
        transcoding: [...decisionTotals.entries()].map(([name, duration]) => ({
          name,
          share: decisionDuration > 0 ? duration / decisionDuration : 0,
        })),
      }
    }),
    audioLanguages: getShares(plays, (play) =>
      normalizeLanguage(play.audioLanguage),
    ),
    subtitleLanguages: getShares(plays, (play) =>
      normalizeLanguage(play.subtitleLanguage),
    ),
  }
}

export type MonthlyPlaybackData = Omit<
  MonthlyPlaybackHighlight,
  'item' | 'others'
> & {
  topPlay: HistoryPlay
  otherPlays: (ReturnType<typeof describePlay> & { play: HistoryPlay })[]
}

function getContentKey(play: HistoryPlay): string {
  const mediaId =
    play.mediaType === 'episode'
      ? (play.ratingKey ??
        `${play.grandparentRatingKey ?? play.showTitle ?? 'show'}|${play.seasonNumber ?? ''}|${play.episodeNumber ?? play.title}`)
      : (play.mediaId ?? play.ratingKey)

  if (mediaId) return `${play.mediaType}:${mediaId}`

  if (play.mediaType === 'episode') {
    return `episode:${play.showTitle ?? ''}|${play.seasonNumber ?? ''}|${play.episodeNumber ?? play.title}`
  }

  return `${play.mediaType}:${play.title.trim().toLowerCase()}|${play.year ?? ''}|${play.artistName ?? ''}`
}

function getPlaybackGroupKey(play: HistoryPlay, contentKey: string): string {
  if (play.mediaType === 'episode') {
    return `show:${play.showMediaId ?? play.grandparentRatingKey ?? play.showTitle ?? contentKey}`
  }

  if (play.mediaType === 'track') {
    return `artist:${play.artistName ?? contentKey}`
  }

  return `movie:${contentKey}`
}

export function getMonthlyPlaybackHighlights(
  plays: HistoryPlay[],
  timeZone?: string,
): MonthlyPlaybackData[] {
  const months = new Map<string, HistoryPlay[]>()

  for (const play of plays) {
    const month = toDateKey(play.startedAt, timeZone).slice(0, 7)
    const monthlyPlays = months.get(month) ?? []

    monthlyPlays.push(play)
    months.set(month, monthlyPlays)
  }

  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, monthlyPlays]) => {
      const gems = new Map<string, { play: HistoryPlay; duration: number }>()

      for (const play of monthlyPlays) {
        const gemKey = getPlaybackGroupKey(play, getContentKey(play))
        const gem = gems.get(gemKey) ?? { play, duration: 0 }

        if (play.startedAt > gem.play.startedAt) gem.play = play

        gem.duration += Math.max(0, play.durationMs)
        gems.set(gemKey, gem)
      }

      const [top, ...rest] = [...gems.values()].sort(
        (a, b) =>
          b.duration - a.duration || a.play.title.localeCompare(b.play.title),
      )

      return {
        month,
        totalDuration: Math.round(
          monthlyPlays.reduce(
            (total, play) => total + Math.max(0, play.durationMs),
            0,
          ) / 1000,
        ),
        ...describePlay(top!.play),
        topDuration: Math.round(top!.duration / 1000),
        topPlay: top!.play,
        otherPlays: rest
          .slice(0, 12)
          .map(({ play }) => ({ ...describePlay(play), play })),
        moreCount: Math.max(0, rest.length - 12),
      }
    })
}

// The title a play counts towards: its show, its artist or the movie itself
function describePlay(play: HistoryPlay) {
  if (play.mediaType === 'episode') {
    return { title: play.showTitle || play.title, mediaType: 'show' as const }
  }

  if (play.mediaType === 'track') {
    return {
      title: play.artistName || play.title,
      mediaType: 'artist' as const,
    }
  }

  return { title: play.title, mediaType: 'movie' as const }
}
