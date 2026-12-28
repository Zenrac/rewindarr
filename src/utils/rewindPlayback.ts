import {
  MonthlyPlaybackHighlight,
  PlaybackComparison,
  PlaybackPlatform,
  PlaybackPreferences,
  PlaybackShare,
} from '@/types/rewind'
import { HistoryPlay } from '@/types/statsSource'
import { toDateKey } from './timeZone'

function normalize(value: string | null | undefined): string | null {
  const normalized = value?.trim()

  return normalized ? normalized : null
}

function getPlatformName(play: HistoryPlay): string | null {
  return (
    normalize(play.product) ??
    normalize(play.player) ??
    normalize(play.platform)
  )
}

function getTranscodingName(play: HistoryPlay): string | null {
  const decision = normalize(play.transcodeDecision)?.toLowerCase()

  if (!decision) return null

  if (decision.includes('direct')) return 'Direct Play'

  if (decision === 'copy') return 'Copy'

  return 'Transcode'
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

type ShareTotal = { duration: number; count: number }
type UserPlaybackTotals = {
  platforms: Map<string, ShareTotal>
  transcoding: Map<string, Map<string, ShareTotal>>
}

function addShareTotal(
  totals: Map<string, ShareTotal>,
  name: string,
  play: HistoryPlay,
) {
  const current = totals.get(name) ?? { duration: 0, count: 0 }

  current.duration += Math.max(0, play.durationMs)
  current.count++
  totals.set(name, current)
}

function getShare(value: ShareTotal | undefined, total: ShareTotal): number {
  if (total.duration > 0) return (value?.duration ?? 0) / total.duration

  return total.count > 0 ? (value?.count ?? 0) / total.count : 0
}

function sumShares(totals: Map<string, ShareTotal>): ShareTotal {
  return [...totals.values()].reduce(
    (total, value) => ({
      duration: total.duration + value.duration,
      count: total.count + value.count,
    }),
    { duration: 0, count: 0 },
  )
}

function getAveragePlaybackShares(plays: HistoryPlay[]): {
  platforms: Map<string, number>
  transcoding: Map<string, Map<string, number>>
} {
  const users = new Map<string, UserPlaybackTotals>()

  for (const play of plays) {
    const userId = normalize(play.userId)
    const platform = getPlatformName(play)

    if (!userId || !platform) continue

    const user = users.get(userId) ?? {
      platforms: new Map<string, ShareTotal>(),
      transcoding: new Map<string, Map<string, ShareTotal>>(),
    }

    addShareTotal(user.platforms, platform, play)

    const decision = getTranscodingName(play)

    if (decision) {
      const platformDecisions =
        user.transcoding.get(platform) ?? new Map<string, ShareTotal>()

      addShareTotal(platformDecisions, decision, play)
      user.transcoding.set(platform, platformDecisions)
    }

    users.set(userId, user)
  }

  const activeUsers = [...users.values()].filter(
    ({ platforms }) => sumShares(platforms).count > 0,
  )
  const platformNames = new Set(
    activeUsers.flatMap(({ platforms }) => [...platforms.keys()]),
  )
  const averagePlatforms = new Map<string, number>()

  if (activeUsers.length >= 2) {
    for (const name of platformNames) {
      averagePlatforms.set(
        name,
        activeUsers.reduce(
          (sum, user) =>
            sum + getShare(user.platforms.get(name), sumShares(user.platforms)),
          0,
        ) / activeUsers.length,
      )
    }
  }

  const averageTranscoding = new Map<string, Map<string, number>>()

  for (const platform of platformNames) {
    const usersOfPlatform = activeUsers.flatMap((user) => {
      const decisions = user.transcoding.get(platform)

      return decisions && sumShares(decisions).count > 0 ? [decisions] : []
    })

    if (usersOfPlatform.length < 2) continue

    const decisionNames = new Set(
      usersOfPlatform.flatMap((decisions) => [...decisions.keys()]),
    )
    const platformAverages = new Map<string, number>()

    for (const name of decisionNames) {
      platformAverages.set(
        name,
        usersOfPlatform.reduce(
          (sum, decisions) =>
            sum + getShare(decisions.get(name), sumShares(decisions)),
          0,
        ) / usersOfPlatform.length,
      )
    }

    averageTranscoding.set(platform, platformAverages)
  }

  return { platforms: averagePlatforms, transcoding: averageTranscoding }
}

export function getPlaybackPreferences(
  plays: HistoryPlay[],
  averagePlays: HistoryPlay[] = [],
): PlaybackPreferences {
  const averages = getAveragePlaybackShares(averagePlays)
  const platforms: PlaybackPlatform[] = getShares(plays, getPlatformName).map(
    (platform) => {
      const ownTranscoding = getShares(
        plays.filter((play) => getPlatformName(play) === platform.name),
        getTranscodingName,
      )
      const averageTranscoding = averages.transcoding.get(platform.name)
      const decisionNames = new Set([
        ...ownTranscoding.map(({ name }) => name),
        ...(averageTranscoding?.keys() ?? []),
      ])
      const transcoding: PlaybackComparison[] = [...decisionNames]
        .map((name) => ({
          name,
          share:
            ownTranscoding.find((decision) => decision.name === name)?.share ??
            0,
          averageShare: averageTranscoding?.get(name) ?? null,
        }))
        .sort(
          (a, b) =>
            b.share - a.share ||
            (b.averageShare ?? 0) - (a.averageShare ?? 0) ||
            a.name.localeCompare(b.name),
        )

      return {
        ...platform,
        averageShare: averages.platforms.get(platform.name) ?? null,
        transcoding: ownTranscoding.length ? transcoding : [],
      }
    },
  )
  const audioLanguages = getShares(plays, (play) =>
    normalize(play.audioLanguage),
  )
  const subtitleLanguages = getShares(plays, (play) =>
    normalize(play.subtitleLanguage),
  )

  return {
    platforms,
    audioLanguages,
    subtitleLanguages,
  }
}

export type MonthlyPlaybackData = Omit<MonthlyPlaybackHighlight, 'item'> & {
  topPlay: HistoryPlay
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
      const contents = new Set<string>()
      const gems = new Map<
        string,
        {
          play: HistoryPlay
          duration: number
          contentKeys: Set<string>
        }
      >()

      for (const play of monthlyPlays) {
        const contentKey = getContentKey(play)

        contents.add(contentKey)

        const gemKey = getPlaybackGroupKey(play, contentKey)
        const gem = gems.get(gemKey) ?? {
          play,
          duration: 0,
          contentKeys: new Set<string>(),
        }

        if (play.startedAt > gem.play.startedAt) gem.play = play

        gem.duration += Math.max(0, play.durationMs)
        gem.contentKeys.add(contentKey)
        gems.set(gemKey, gem)
      }

      const top = [...gems.values()].sort(
        (a, b) =>
          b.duration - a.duration || a.play.title.localeCompare(b.play.title),
      )[0]
      const topPlay = top!.play
      const title =
        topPlay.mediaType === 'episode'
          ? topPlay.showTitle || topPlay.title
          : topPlay.mediaType === 'track'
            ? topPlay.artistName || topPlay.title
            : topPlay.title
      const monthDuration = monthlyPlays.reduce(
        (total, play) => total + Math.max(0, play.durationMs),
        0,
      )

      return {
        month,
        totalDuration: Math.round(monthDuration / 1000),
        itemCount: contents.size,
        highlightDuration: Math.round(top!.duration / 1000),
        highlightItemCount: top!.contentKeys.size,
        highlightShare: monthDuration > 0 ? top!.duration / monthDuration : 0,
        title,
        context: topPlay.mediaType === 'track' ? topPlay.title : null,
        mediaType:
          topPlay.mediaType === 'episode'
            ? 'show'
            : topPlay.mediaType === 'movie'
              ? 'movie'
              : 'artist',
        topPlay,
      }
    })
}
