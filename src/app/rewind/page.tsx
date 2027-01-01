import HistoryReading from '@/components/HistoryReading'
import { authOptions } from '@/lib/auth'
import type { AnimePick, AnimeTitle } from '@/types/anime'
import {
  RewindPeriod,
  RewindTotals,
  RewindUser,
  TopTrack,
  UserRewind,
} from '@/types/rewind'
import { SocialItem } from '@/types/rewindSocial'
import { HistoryPlay, ItemRow, Library, TopPerson } from '@/types/statsSource'
import { TitleCard } from '@/types/titleMoments'
import { addCharacters, getAnimeStats } from '@/utils/animeStats'
import { PLAY_LIBRARY_TYPES, TIME_ZONE_COOKIE_NAME } from '@/utils/constants'
import {
  formatMonthYear,
  formatTimeSince,
  secondsToTime,
} from '@/utils/formatting'
import {
  getArtistTopTracks,
  getGenres,
  getPlaybackHabits,
  getRequestsTotals,
  getTopMediaItems,
  getTopMediaStats,
  getTopMusicTrack,
  getTopPeople,
  getTopTrack,
  getUserTotalDuration,
  getUsersDurationByType,
  getlibrariesTotalSize,
} from '@/utils/getRewind'
import getRewindSocial from '@/utils/getRewindSocial'
import getSettings from '@/utils/getSettings'
import getUsersTop from '@/utils/getUsersTop'
import {
  canViewFeature,
  getAverage,
  getAverageShares,
  getDifference,
  getOwnOnlyUserId,
  getViewer,
} from '@/utils/helpers'
import { getJellyfinThemeUrl, warmJellyfinThemes } from '@/utils/jellyfinAudio'
import { normalizeJellyfinId } from '@/utils/mediaServer'
import {
  PreviewItem,
  getPreviewUrl,
  toSongItem,
  toSoundtrackItem,
  warmPreviews,
} from '@/utils/musicPreview'
import { getRatingKey } from '@/utils/playStats'
import { getPlexThemeUrl, getPlexTrackUrl } from '@/utils/plexAudio'
import { toPublicSettings } from '@/utils/publicSettings'
import { getRewindMoments } from '@/utils/rewindMoments'
import { getMusicUrl, getThemeSongUrl } from '@/utils/rewindMusic'
import {
  getLatestEditionYear,
  getRewindPeriod,
  parseEditionYear,
} from '@/utils/rewindPeriod'
import {
  getPersonality,
  getPersonalitySignals,
  getPlaySignals,
} from '@/utils/rewindPersonality'
import {
  getMonthlyPlaybackHighlights,
  getPlaybackPreferences,
} from '@/utils/rewindPlayback'
import { canOpenRewindShare, isRewindShareKey } from '@/utils/rewindShare'
import { getTopPercent } from '@/utils/rewindTotal'
import { getRewindUserName } from '@/utils/rewindUser'
import {
  findComeback,
  findMissedTitle,
  findTrendsetterShows,
} from '@/utils/showStories'
import {
  getActiveUsers,
  getHistoryProgress,
  getHistoryStatus,
  getLibraries,
  getMediaServer,
  getStatsSource,
  getUsers,
} from '@/utils/statsSource'
import { toDateKey, toTimeZone } from '@/utils/timeZone'
import { getTitleMoments, getTopHeadlines } from '@/utils/titleMoments'
import { getYearOverYear } from '@/utils/yearOverYear'
import { randomInt } from 'crypto'
import { sumBy, zip } from 'lodash'
import { Metadata } from 'next'
import { getServerSession } from 'next-auth'
import { getLocale, getTranslations } from 'next-intl/server'
import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import RewindStories, {
  RewindData,
  RewindThemes,
} from './_components/RewindStories'
import { getSummaryTops } from './_components/summary'
import Loading from './loading'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Rewind')

  return {
    title: t('title'),
  }
}

async function RewindContent({
  userId,
  shareKey,
  year,
}: {
  userId?: string
  shareKey?: string
  year?: string
}) {
  const session = await getServerSession(authOptions)
  const settings = getSettings()
  // A user's shared link opens their Rewind for anyone, signed in or not,
  // unless the links ask to sign in
  const isShared =
    isRewindShareKey(settings, userId, shareKey) &&
    canOpenRewindShare(settings, !!session)

  if (!isShared && !canViewFeature(settings, 'rewind', getViewer(session))) {
    return notFound()
  }

  let user: RewindUser | undefined

  // Only admins can open another user's rewind, or a link the admin shared
  if ((session?.user.isAdmin || isShared) && userId) {
    const users = await getActiveUsers(settings)
    const queriedUser = users.find((u) => String(u.user_id) === userId)

    if (queriedUser) {
      user = {
        image: queriedUser.thumb,
        name: getRewindUserName(queriedUser),
        id: userId,
        isAdmin: false,
      }
    } else if (isShared) {
      // Not whoever happens to be signed in
      return notFound()
    }
  }

  if (!user && session?.user) {
    let image = session.user.image

    // Jellyfin's sign-in gives no picture, but the stats source has one
    if (!image) {
      const users = await getActiveUsers(settings)

      image = users.find((u) => String(u.user_id) === session.user.id)?.thumb
    }

    user = {
      id: session.user.id,
      name: await getOwnName(session.user.id, session.user.name ?? ''),
      image,
      isAdmin: session.user.isAdmin,
    }
  }

  if (!user) {
    return notFound()
  }

  const timeZone = toTimeZone(
    (await cookies()).get(TIME_ZONE_COOKIE_NAME)?.value,
  )
  const period = getRewindPeriod(settings, {
    year: parseEditionYear(year, getLatestEditionYear(settings, timeZone)),
    timeZone,
  })
  // The user's own, as a shared Rewind opens without anyone signed in. An
  // admin's stay their own, as the years they pick from are read from them.
  const libraries = await getLibraries(
    true,
    session?.user.isAdmin ? undefined : { userId: user.id },
  )
  const progress = await getHistoryProgress(period.since, libraries)

  if (progress) {
    return <HistoryReading progress={progress} isInCard />
  }

  // Ranked once, for both the users' top and the average user
  const viewersRequest = getStatsSource(settings).getTopUsers({
    since: period.since,
    until: period.until,
    libraries,
  })
  // Not waited for, so the welcome shows while they're read. The rest reads
  // the totals too, instead of reading them again.
  const totals = getTotals(user.id, libraries, period, viewersRequest)
  const rewind = getRewind(user, libraries, period, timeZone, {
    viewersRequest,
    totals,
    // A shared Rewind leaves them out as it would for the user, whoever
    // opens it
    isOthersHidden:
      isShared && !session?.user.isAdmin
        ? settings.dashboard.isOwnOnly
        : !!getOwnOnlyUserId(settings, 'dashboard', session),
  })

  return (
    <RewindStories
      user={user}
      period={period}
      settings={toPublicSettings(settings)}
      track={getMusicUrl(settings)}
      totals={totals}
      rewind={rewind}
    />
  )
}

// As the user picker names them. Excluded users are looked up too, as they
// still see their own Rewind, and the account's name stands in when the source
// can't be read.
async function getOwnName(userId: string, accountName: string) {
  try {
    const users = await getUsers()

    return getRewindUserName(
      users.find((u) => String(u.user_id) === userId),
      accountName,
    )
  } catch (error) {
    console.error("[REWIND] - Error reading the user's name!", error)

    return accountName
  }
}

// The total story's, which only need the plays, so they're in long before the
// rest
async function getTotals(
  userId: string,
  libraries: Library[],
  period: RewindPeriod,
  viewersRequest: Promise<ItemRow[] | null>,
): Promise<RewindTotals> {
  const settings = getSettings()
  const [t, userTotalDuration, topMediaStats, usersDurationByType, viewers] =
    await Promise.all([
      getTranslations(),
      getUserTotalDuration(userId, libraries, period),
      getTopMediaStats(userId, libraries, period),
      getUsersDurationByType(libraries, period),
      viewersRequest,
    ])
  const isUserExcluded = settings.general.excludedUsers.includes(userId)
  // The server's totals leave excluded users out, so an excluded user's own
  // time is added back, here and in the average split by type
  const isUserAddedBack = isUserExcluded && userTotalDuration > 0
  // From the ranked users' own time, so plays nobody can be matched to aren't
  // spread over the users who can
  const averageDuration =
    viewers &&
    getAverage(
      sumBy(viewers, 'total_duration') +
        (isUserAddedBack ? userTotalDuration : 0),
      viewers.length + (isUserAddedBack ? 1 : 0),
    )
  // Each user's own split, so heavy users don't outweigh the rest
  const averageShares =
    usersDurationByType &&
    getAverageShares(
      [
        ...usersDurationByType.values(),
        ...(isUserAddedBack
          ? [
              {
                shows: topMediaStats.shows.durationValue ?? 0,
                movies: topMediaStats.movies.durationValue ?? 0,
                audio: topMediaStats.audio.durationValue ?? 0,
              },
            ]
          : []),
      ],
      ['shows', 'movies', 'audio'],
    )

  return {
    duration: {
      user: secondsToTime(userTotalDuration, t),
      average: averageDuration
        ? {
            duration: secondsToTime(averageDuration, t),
            difference: getDifference(userTotalDuration, averageDuration),
          }
        : null,
      topPercent: viewers && getTopPercent(viewers, userId, userTotalDuration),
    },
    shows: {
      count: topMediaStats.shows.count,
      duration: topMediaStats.shows.duration,
      duration_value: topMediaStats.shows.durationValue,
      average_share: averageShares?.shows ?? null,
      percentage: topMediaStats.shows.percentage,
    },
    movies: {
      count: topMediaStats.movies.count,
      duration: topMediaStats.movies.duration,
      duration_value: topMediaStats.movies.durationValue,
      average_share: averageShares?.movies ?? null,
      percentage: topMediaStats.movies.percentage,
    },
    audio: {
      count: topMediaStats.audio.count,
      duration: topMediaStats.audio.duration,
      duration_value: topMediaStats.audio.durationValue,
      average_share: averageShares?.audio ?? null,
      percentage: topMediaStats.audio.percentage,
    },
  }
}

type SharedRequests = {
  viewersRequest: Promise<ItemRow[] | null>
  totals: Promise<RewindTotals>
  // The viewer sees only their own stats on the dashboard, so the stories
  // that name other users are left out too
  isOthersHidden: boolean
}

// What the stories after the total show, with the totals
async function getRewind(
  user: RewindUser,
  libraries: Library[],
  period: RewindPeriod,
  timeZone: string | undefined,
  { viewersRequest, totals: totalsRequest, isOthersHidden }: SharedRequests,
): Promise<RewindData> {
  const settings = getSettings()
  const { since, until } = period
  // Read once, for every stat from the user's own plays
  const userPlaysRequest = getStatsSource(settings).getHistoryPlays({
    since,
    until,
    userId: user.id,
    libraries,
  })
  const playbackAveragePlaysRequest = settings.rewind.hiddenStories.includes(
    'platform',
  )
    ? Promise.resolve(null)
    : getStatsSource(settings).getHistoryPlays({ since, until, libraries })
  // Asked from Seerr while the stats are read
  const requestsRequest =
    settings.connection.seerrUrl && settings.connection.seerrApiKey
      ? userPlaysRequest.then((plays) =>
          getRequestsTotals(user.id, period, plays),
        )
      : null

  // Reported where it's awaited, not as unhandled if something fails first
  requestsRequest?.catch(() => {})

  const [
    locale,
    totals,
    topMediaItems,
    librariesTotalSize,
    mediaServer,
    usersTop,
    habits,
    firstPlay,
    people,
    genres,
    topTrack,
    social,
    moments,
  ] = await Promise.all([
    getLocale(),
    totalsRequest,
    getTopMediaItems(user.id, libraries, period),
    getlibrariesTotalSize(libraries),
    getMediaServer(),
    isOthersHidden
      ? null
      : viewersRequest.then((users) =>
          getUsersTop(user.id, since, { users, until }),
        ),
    getPlaybackHabits(user.id, libraries, period, timeZone),
    // A user who joined after an edition has no first play in it
    getStatsSource(settings)
      .getFirstPlay(user.id)
      .then((play) =>
        play && (!until || Date.parse(play.date) < Date.parse(until))
          ? play
          : null,
      ),
    getTopPeople(user.id, libraries, period),
    getGenres(user.id, libraries, period, !isOthersHidden),
    getTopTrack(user.id, libraries, period),
    getRewindSocial(user.id, libraries, period, isOthersHidden),
    userPlaysRequest.then((plays) =>
      getRewindMoments(plays, {
        since,
        // The chart stops at the edition's last month
        until: until ? Math.min(Date.now(), Date.parse(until) - 1) : undefined,
        minPlayPercent: settings.general.minPlayPercent,
        timeZone,
        getPlayItem: (play) => getStatsSource(settings).getPlayItem(play),
      }),
    ),
  ])
  // The card for the first play needs its poster and ratings looked up. Its
  // all-time watch time and plays, up to an edition's end, wait for the whole
  // history to be read.
  const hasFirstPlayTotals = (await getHistoryStatus()).isComplete
  // The viewer's plays in the period, and all of them up to its end once the
  // whole history has been read, for what was new to them and what they never
  // finished
  const [firstPlayItem, plays, allPlays, playbackAveragePlays] =
    await Promise.all([
      firstPlay?.play
        ? getStatsSource(settings).getPlayItem(
            firstPlay.play,
            hasFirstPlayTotals ? user.id : undefined,
            until,
            libraries,
          )
        : null,
      userPlaysRequest,
      hasFirstPlayTotals
        ? getStatsSource(settings).getHistoryPlays({
            since: new Date(0).toISOString(),
            until,
            userId: user.id,
            libraries,
          })
        : null,
      playbackAveragePlaysRequest,
    ])
  const filteredPlaybackAveragePlays = playbackAveragePlays?.filter(
    (play) =>
      !!play.userId &&
      (!settings.general.excludedUsers.includes(play.userId) ||
        play.userId === user.id),
  )
  const comparisonPlays =
    filteredPlaybackAveragePlays?.some((play) => play.userId === user.id) ||
    !filteredPlaybackAveragePlays
      ? filteredPlaybackAveragePlays
      : [...filteredPlaybackAveragePlays, ...plays]

  let isAnimePending = false

  const readAnime = async () => {
    const anime = await getAnimeStats(plays, period.year, timeZone, () => {
      isAnimePending = true
    })

    if (anime) {
      const itemRequests = new Map<string, Promise<ItemRow | null>>()
      const source = getStatsSource(settings)
      const getPickItem = (pick: AnimePick | null): Promise<ItemRow | null> => {
        if (!pick || !pick.ratingKey) {
          return Promise.resolve(null)
        }

        const pickedRatingKey = pick.ratingKey

        let itemRequest = itemRequests.get(pickedRatingKey)

        if (!itemRequest) {
          const play = plays.find((play) => {
            const ratingKey = getRatingKey(play)

            return (
              ratingKey !== null &&
              normalizeJellyfinId(ratingKey) === pickedRatingKey
            )
          })

          itemRequest = play
            ? source.getPlayItem(play).catch((error) => {
                console.error(
                  '[REWIND] - Could not look up an anime pick!',
                  error,
                )

                return null
              })
            : Promise.resolve(null)
          itemRequests.set(pickedRatingKey, itemRequest)
        }

        return itemRequest.then((item) =>
          item
            ? {
                ...item,
                total_duration: pick.duration / 1000,
                total_plays: pick.plays,
                users_watched: undefined,
              }
            : null,
        )
      }
      const [hiddenItem, worstItem, mostPopularItem, bestRatedItem] =
        await Promise.all([
          settings.rewind.hiddenStories.includes('anime_low')
            ? null
            : getPickItem(anime.hidden),
          settings.rewind.hiddenStories.includes('anime_low')
            ? null
            : getPickItem(anime.worst),
          settings.rewind.hiddenStories.includes('anime_high')
            ? null
            : getPickItem(anime.mostPopular),
          settings.rewind.hiddenStories.includes('anime_high')
            ? null
            : getPickItem(anime.bestRated),
        ])

      if (anime.hidden) {
        anime.hidden.item = hiddenItem
      }

      if (anime.worst) {
        anime.worst.item = worstItem
      }

      if (anime.mostPopular) {
        anime.mostPopular.item = mostPopularItem
      }

      if (anime.bestRated) {
        anime.bestRated.item = bestRatedItem
      }
    }

    return anime
  }
  const readMonthlyHighlights = async () => {
    return Promise.all(
      (settings.rewind.hiddenStories.includes('first_of_month')
        ? []
        : getMonthlyPlaybackHighlights(plays, timeZone)
            .sort((a, b) => b.totalDuration - a.totalDuration)
            .slice(0, 5)
      ).map(async ({ topPlay, otherPlays, ...entry }) => {
        const getItem = (play: typeof topPlay) =>
          getStatsSource(settings)
            .getPlayItem(play)
            .catch((error) => {
              console.error(
                '[REWIND] - Unable to look up a monthly highlight!',
                error,
              )

              return null
            })
        const [item, others] = await Promise.all([
          getItem(topPlay),
          Promise.all(
            otherPlays.map(async ({ play, ...other }) => ({
              ...other,
              item: await getItem(play),
            })),
          ),
        ])

        return { ...entry, item, others }
      }),
    )
  }

  // Everyone's plays up to the period's end, read once for the stories below
  let serverHistory: Promise<HistoryPlay[]> | undefined

  const getServerHistory = () =>
    (serverHistory ??= getStatsSource(settings).getHistoryPlays({
      since: new Date(0).toISOString(),
      until,
      libraries,
    }))
  const readComeback = async () => {
    if (!allPlays || settings.rewind.hiddenStories.includes('comeback')) {
      return null
    }

    const comeback = findComeback(
      allPlays,
      since,
      settings.general.minPlayPercent,
    )

    return (
      comeback && {
        item: await getStatsSource(settings).getPlayItem(comeback.play),
        months: comeback.months,
      }
    )
  }
  // Counts the other users too. Without the whole history, a title the user
  // watched long ago would read as never started.
  const readMissedOut = async () => {
    if (
      isOthersHidden ||
      !allPlays ||
      settings.rewind.hiddenStories.includes('missed_out')
    ) {
      return null
    }

    const missed = findMissedTitle(
      await getServerHistory(),
      allPlays,
      since,
      settings.general.minPlayPercent,
      settings.general.excludedUsers,
    )

    return (
      missed && {
        item: await getStatsSource(settings).getPlayItem(missed.play),
        type:
          missed.play.mediaType === 'movie'
            ? ('movie' as const)
            : ('show' as const),
        viewers: missed.viewers,
      }
    )
  }
  // Names no one, but counts the other users, so it's left out with their stats
  const readTrendsetter = async () => {
    if (
      isOthersHidden ||
      !hasFirstPlayTotals ||
      settings.rewind.hiddenStories.includes('trendsetter')
    ) {
      return null
    }

    const source = getStatsSource(settings)
    const shows = findTrendsetterShows(
      await getServerHistory(),
      user.id,
      since,
      settings.general.minPlayPercent,
      settings.general.excludedUsers,
    )
    const [top, rest] = await Promise.all([
      Promise.all(
        shows.slice(0, 4).map(async ({ play, followers }) => ({
          item: await source.getPlayItem(play),
          followers,
        })),
      ),
      Promise.all(
        shows.slice(4, 20).map(async ({ play, followers }) => {
          try {
            return { item: await source.getPlayItem(play), followers }
          } catch (error) {
            console.error(
              '[REWIND] - Unable to look up an additional trendsetter show!',
              error,
            )

            return null
          }
        }),
      ),
    ])

    return shows.length
      ? {
          count: shows.length,
          top,
          rest: rest.flatMap((show) => (show ? [show] : [])),
        }
      : null
  }
  // A story that fails is left out, rather than the whole Rewind
  const orNothing = <T,>(story: Promise<T>) =>
    story.catch((error) => {
      console.error('[REWIND] - Unable to read a show story!', error)

      return null
    })
  // Each waits on its own lookups, so they're read side by side
  const [
    anime,
    titleMoments,
    yearOverYear,
    monthlyHighlights,
    topPeople,
    trendsetter,
    comeback,
    missedOut,
  ] = await Promise.all([
    readAnime(),
    getTitleMoments(
      plays,
      allPlays,
      until,
      getTopHeadlines(topMediaItems, settings.rewind.hiddenStories, !!topTrack),
    ),
    getYearOverYear(allPlays, period, timeZone, {
      shows: topMediaItems.shows[0],
      movies: topMediaItems.movies[0],
    }),
    readMonthlyHighlights(),
    addCharacters(people, plays),
    orNothing(readTrendsetter()),
    orNothing(readComeback()),
    orNothing(readMissedOut()),
  ])
  const userRewind: UserRewind = {
    monthlyHighlights,
    playback: getPlaybackPreferences(plays, comparisonPlays ?? []),
    duration: totals.duration,
    usersTop: usersTop?.items ?? null,
    shows: { top: topMediaItems.shows, ...totals.shows },
    movies: { top: topMediaItems.movies, ...totals.movies },
    people: topPeople,
    genres,
    anime,
    isAnimePending,
    trendsetter,
    comeback,
    missedOut,
    audio: { top: topMediaItems.audio, ...totals.audio, topTrack },
    titleMoments,
    yearOverYear,
    habits: habits,
    firstPlay: firstPlay && {
      date: formatMonthYear(firstPlay.date, locale, 'long'),
      timeSince: formatTimeSince(firstPlay.date, locale),
      title: firstPlay.title,
      item:
        firstPlay.play && firstPlayItem
          ? {
              data: firstPlayItem,
              type: PLAY_LIBRARY_TYPES[firstPlay.play.mediaType],
              hasTotals: hasFirstPlayTotals,
            }
          : null,
    },
    moments,
    libraries: libraries,
    libraries_total_size: librariesTotalSize.size,
    libraries_size_is_partial: librariesTotalSize.isPartial,
    media_server: mediaServer,
    social: {
      ...social,
      watchBuddy: social.watchBuddy
        ? {
            name: social.watchBuddy.name,
            image: social.watchBuddy.image,
            episodes: social.watchBuddy.episodes,
            isTasteMatch: social.watchBuddy.userId === genres.match?.userId,
          }
        : null,
    },
    user: user,
    period,
  }
  const asOf = Math.min(Date.now(), until ? Date.parse(until) : Infinity)
  const personalityYear =
    period.year ??
    Number(
      toDateKey(
        until ? Math.min(Date.now(), Date.parse(until) - 1) : Date.now(),
        timeZone,
      ).slice(0, 4),
    )

  // Read from the stats above, once they're all in
  userRewind.personality = getPersonality(
    getPersonalitySignals(
      userRewind,
      getPlaySignals(plays, settings.general.minPlayPercent, asOf),
    ),
    personalityYear,
  )

  if (requestsRequest) {
    userRewind.requests = await requestsRequest
  }

  const { isThemeMusicActive } = settings.rewind
  const previewItems: PreviewItem[] = []
  // One per page load, so an item keeps its theme from story to story
  const themeVariant = randomInt(1_000_000)
  // What each track is from, shown while it plays
  const musicLabels: Record<string, string> = {}
  const named = (urls: string[], name: string | null | undefined) => {
    if (name) {
      for (const url of urls) {
        musicLabels[url] ??= name
      }
    }

    return urls
  }
  // What stands in for music the media server can't play: a preview of a
  // title's soundtrack, or of a song
  const getPreview = (item: PreviewItem | null) => {
    if (!item) {
      return null
    }

    previewItems.push(item)

    return getPreviewUrl(item)
  }
  // From the library first, then Plex's own theme songs
  const getShowThemes = (
    show:
      | (Pick<ItemRow, 'rating_key' | 'tvdb_id' | 'tmdb_id'> & {
          title?: string
        })
      | null
      | undefined,
  ) =>
    isThemeMusicActive
      ? named(
          [
            getPlexThemeUrl(settings, show?.rating_key),
            getJellyfinThemeUrl(settings, show?.rating_key, themeVariant),
            getThemeSongUrl(show?.tvdb_id),
            getPreview(toSoundtrackItem('show', show?.tmdb_id)),
          ].filter((url) => url !== null),
          show?.title,
        )
      : []
  // Movies have no theme songs but the library's own
  const getMovieThemes = (
    movie: Pick<ItemRow, 'rating_key' | 'tmdb_id'> & { title?: string },
  ) =>
    isThemeMusicActive
      ? named(
          [
            getPlexThemeUrl(settings, movie.rating_key),
            getJellyfinThemeUrl(settings, movie.rating_key, themeVariant),
            getPreview(toSoundtrackItem('movie', movie.tmdb_id)),
          ].filter((url) => url !== null),
          movie.title,
        )
      : []
  // A person's most watched titles stand in for them, each tried in turn
  const getPersonThemes = (
    people: TopPerson[],
    getThemes: (
      title: Pick<ItemRow, 'rating_key' | 'tvdb_id' | 'tmdb_id'> & {
        title?: string
      },
    ) => string[],
  ) =>
    people.map(({ themeTitles, titles }) =>
      // Both lists are in the same order
      themeTitles.flatMap((title, i) =>
        getThemes({
          rating_key: title.ratingKey,
          title: titles[i],
          tvdb_id: title.tvdbId,
          tmdb_id: title.tmdbId,
        }),
      ),
    )
  // The song itself from Plex, which other media servers don't stream
  const getTrackMusic = (track: TopTrack | null | undefined) =>
    named(
      [
        getPlexTrackUrl(settings, track?.ratingKey),
        getPreview(toSongItem(track)),
      ].filter((url) => url !== null),
      [track?.title, track?.artist].filter(Boolean).join(' · '),
    )
  const getAnimePickThemes = (pick: AnimePick | null | undefined) => {
    const theme =
      isThemeMusicActive && pick?.itemId
        ? getJellyfinThemeUrl(settings, pick.itemId, themeVariant)
        : null

    return theme ? named([theme], pick?.name) : []
  }
  const getAnimeTitleThemes = (
    titles: Pick<AnimeTitle, 'itemId' | 'name'>[] = [],
  ) =>
    isThemeMusicActive
      ? titles.flatMap(({ itemId, name }) => {
          const theme = getJellyfinThemeUrl(settings, itemId, themeVariant)

          return theme ? named([theme], name) : []
        })
      : []
  // Each season's most watched titles, each tried in turn. A title already
  // first for a higher season goes last, so the seasons sound different.
  const getSeasonThemes = (seasons: { titles: AnimeTitle[] }[]) => {
    const used = new Set<string>()

    return seasons.map(({ titles }) => {
      const ordered = [...titles].sort(
        (a, b) => Number(used.has(a.name)) - Number(used.has(b.name)),
      )

      if (ordered[0]) {
        used.add(ordered[0].name)
      }

      const themes = ordered.slice(0, 3).map(({ itemId, name, external }) => {
        const ids = {
          title: name,
          rating_key: itemId ?? '',
          tvdb_id: external?.tvdbId ?? null,
          tmdb_id: external?.tmdbId ?? null,
        }

        return external?.mediaType === 'movie'
          ? getMovieThemes(ids)
          : getShowThemes(ids)
      })

      // Every title's first source before any title's next one, so a theme
      // that ends is followed by another title's
      return zip(...themes)
        .flat()
        .filter((url) => url !== undefined)
    })
  }
  const artistTracks = isThemeMusicActive
    ? getArtistTopTracks(
        plays,
        topMediaItems.audio,
        settings.general.minPlayPercent,
      )
    : []
  // A title card's theme song, or an artist's most played track
  const getCardMusic = (
    card: { type: TitleCard['type']; item: ItemRow } | null | undefined,
    cardPlays = plays,
  ): string[] => {
    if (!card || !isThemeMusicActive) {
      return []
    }

    switch (card.type) {
      case 'show':
        return getShowThemes(card.item)
      case 'movie':
        return getMovieThemes(card.item)
      default:
        return getArtistTopTracks(
          cardPlays,
          [card.item],
          settings.general.minPlayPercent,
        ).flatMap(getTrackMusic)
    }
  }
  const monthlyGemThemes = monthlyHighlights.map((entry) =>
    getCardMusic(
      entry.item && { type: entry.mediaType, item: entry.item },
      plays.filter(
        (play) =>
          toDateKey(play.startedAt, timeZone).slice(0, 7) === entry.month,
      ),
    ),
  )
  const justOneEpisodeThemes = [
    ...(userRewind.titleMoments.justOneEpisode?.shows.map(
      ({ card }) => card.item,
    ) ?? []),
    ...(userRewind.titleMoments.justOneEpisode?.rest.map(({ item }) => item) ??
      []),
  ].flatMap(getShowThemes)
  const summaryThemes = getSummaryTops(userRewind).flatMap(({ type, item }) =>
    getCardMusic({ type, item }),
  )
  const toCard = (social: SocialItem | null | undefined) =>
    social && { type: social.type, item: social.data }
  const { titleMoments: titles, social: socialMoments } = userRewind
  const themes: RewindThemes = {
    showThemes: topMediaItems.shows.map((show) => getShowThemes(show)),
    bingeThemes: getShowThemes(userRewind.moments.binge?.item),
    movieThemes: topMediaItems.movies.map(getMovieThemes),
    showActorThemes: getPersonThemes(people.showActors, getShowThemes),
    movieActorThemes: getPersonThemes(people.movieActors, getMovieThemes),
    directorThemes: getPersonThemes(people.directors, getMovieThemes),
    topTrack: isThemeMusicActive
      ? getTrackMusic(getTopMusicTrack(plays, settings.general.minPlayPercent))
      : [],
    artistTracks: artistTracks.map(getTrackMusic),
    monthlyGemThemes,
    seasonThemes: getSeasonThemes(userRewind.anime?.seasons ?? []),
    animePickThemes: {
      hidden: getAnimePickThemes(userRewind.anime?.hidden),
      worst: getAnimePickThemes(userRewind.anime?.worst),
      mostPopular: getAnimePickThemes(userRewind.anime?.mostPopular),
      bestRated: getAnimePickThemes(userRewind.anime?.bestRated),
    },
    titleThemes: {
      comfortWatch: getCardMusic(titles.comfortWatch),
      rewatchedShows: getCardMusic(titles.rewatchedShows?.shows[0]?.card),
      lateNight: getCardMusic(
        userRewind.moments.lateNight?.item && {
          type: userRewind.moments.lateNight.type,
          item: userRewind.moments.lateNight.item,
        },
      ),
      timeTravel: getCardMusic(titles.timeTravel?.oldest),
      discovery: getCardMusic(titles.discoveries?.top),
      onlyYou: getCardMusic(toCard(socialMoments.onlyYou?.item)),
      requestsReach: getCardMusic(toCard(socialMoments.requestsReach?.item)),
      serverMovie: getCardMusic(toCard(socialMoments.serverYear?.movie)),
      serverShow: getCardMusic(toCard(socialMoments.serverYear?.show)),
      firstPlay: getCardMusic(
        userRewind.firstPlay?.item && {
          type: userRewind.firstPlay.item.type,
          item: userRewind.firstPlay.item.data,
        },
        // The first play can be from before the period
        allPlays ?? plays,
      ),
      comeback: getShowThemes(userRewind.comeback?.item),
      studios: getAnimeTitleThemes(userRewind.anime?.studios[0]?.titles),
      sourceMaterial: getAnimeTitleThemes(userRewind.anime?.sources[0]?.titles),
      simulcast: getAnimeTitleThemes(
        userRewind.anime?.simulcast
          ? userRewind.anime.simulcast.share >= 0.5
            ? userRewind.anime.simulcast.liveTitles
            : userRewind.anime.simulcast.catchUpTitles
          : [],
      ),
      trendsetter: getShowThemes(userRewind.trendsetter?.top[0]?.item),
      missedOut: getCardMusic(
        userRewind.missedOut && {
          type: userRewind.missedOut.type,
          item: userRewind.missedOut.item,
        },
      ),
      justOneEpisode: justOneEpisodeThemes,
      summary: summaryThemes,
    },
  }

  // Searched for from here on, so they're in by the time their stories show
  warmPreviews(previewItems)
  void warmJellyfinThemes(
    settings,
    Object.values(themes).flatMap((group) => Object.values(group).flat()),
  ).catch((error) => {
    console.error('[REWIND] - Unable to look up the themes ahead!', error)
  })

  return { userRewind, themes, musicLabels }
}

type Props = {
  searchParams: Promise<{
    userId?: string
    // Signs a shared link to the user's Rewind
    key?: string
    // A calendar year's edition, the latest without one
    year?: string
  }>
}

export default async function RewindPage({ searchParams }: Props) {
  const { userId, key, year } = await searchParams

  return (
    <Suspense fallback={<Loading />} key={`${userId}|${key}|${year}`}>
      <RewindContent userId={userId} shareKey={key} year={year} />
    </Suspense>
  )
}
