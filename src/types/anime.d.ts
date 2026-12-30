export type AnimeSeason = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL'

// What AniList says about one entry, which is a season or a part of a show, or
// a movie
export type AnimeMedia = {
  // What it was adapted from, in AniList's words
  source: string | null
  season: AnimeSeason | null
  seasonYear: number | null
  // The studios that animated it, the main ones
  studios: { id: number; name: string }[]
}

export type AnimeShare = {
  name: string
  // Of the time on the titles that have this information, from 0 to 1
  share: number
}

// From the user's shows and movies found on AniList
export type AnimeStats = {
  studios: AnimeShare[]
  // AniList's names, translated by the story
  sources: AnimeShare[]
  // The broadcast season the user watched the most from
  season: {
    season: AnimeSeason
    year: number
    share: number
    titles: string[]
  } | null
}
