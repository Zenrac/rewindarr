import type { ItemRow } from './statsSource'

export type AnimeSeason = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL'

// What AniList says about one entry, which is a season or a part of a show, or
// a movie
export type AnimeMedia = {
  // What it was adapted from, in AniList's words
  source: string | null
  season: AnimeSeason | null
  seasonYear: number | null
  // When its last episode aired, null while it airs
  endsAt?: number | null
  // The studios that animated it, the main ones
  studios: { id: number; name: string }[]
  image: string | null
  popularity: number | null
  score: number | null
  tags: string[]
}

export type AnimeShare = {
  name: string
  // Of the time on the titles that have this information, from 0 to 1
  share: number
}

export type AnimeTitleShare = AnimeShare & {
  count: number
  episodes: number
  duration: number
  titles: AnimeTitle[]
}

// From the user's shows and movies found on AniList
export type AnimeStats = {
  count: number
  episodes: number
  studios: AnimeTitleShare[]
  // AniList's names, translated by the story
  sources: AnimeTitleShare[]
  tags: AnimeShare[]
  protagonists: { male: number; female: number } | null
  // How much of the time on shows was watched as they aired, null without any
  // with a broadcast season
  simulcast: {
    share: number
    liveDuration: number
    liveEpisodes: number
    catchUpDuration: number
    catchUpEpisodes: number
    liveTitles: {
      name: string
      image: string | null
      itemId?: string | null
    }[]
    catchUpTitles: {
      name: string
      image: string | null
      itemId?: string | null
    }[]
  } | null
  hidden: AnimePick | null
  worst: AnimePick | null
  mostPopular: AnimePick | null
  bestRated: AnimePick | null
  // The broadcast seasons of the rewind's year, most watched first
  seasons: {
    season: AnimeSeason
    year: number
    share: number
    count: number
    duration: number
    episodes: number
    titles: AnimeTitle[]
  }[]
}

export type AnimeTitle = {
  // The Jellyfin item, null once it's gone
  itemId?: string | null
  name: string
  image: string | null
  duration: number
  episodes: number
  // For theme songs found outside the library
  external?: {
    mediaType: 'movie' | 'show'
    tvdbId: number | null
    tmdbId: number | null
  }
}

export type AnimePick = {
  anilistId: number
  mediaType: 'movie' | 'show'
  ratingKey: string | null
  ids: {
    tmdb: number | null
    imdb: string | null
    tvdb: number | null
  }
  // The Jellyfin item, null once it's gone
  itemId?: string | null
  name: string
  image: string | null
  value: number
  duration: number
  plays: number
  item: ItemRow | null
}
