// Reads the anime stories' data in the background, as a Rewind only waits a few
// seconds for AniList and leaves the stories out without it
import { hasAnimeStories, readAnimeAhead } from './animeStats'
import getSettings from './getSettings'
import { getRewindPeriod } from './rewindPeriod'
import { getLibraries, getStatsSource } from './statsSource'

// While something is missing, or there's nothing to read for yet
const RETRY_MS = 2 * 60 * 1000
// Once it's all read, for what was played since
const REFRESH_MS = 60 * 60 * 1000
const FIRST_READ_MS = 10 * 1000
const globalForWarmup = globalThis as typeof globalThis & {
  rewindarrAnimeWarmup?: boolean
}

// So it's only logged again when there's more
let loggedCount: number | null = null

// True once everything played in the Rewind's period is read
export async function warmAnime(): Promise<boolean> {
  const settings = getSettings()

  if (!settings.connection.complete || !hasAnimeStories(settings)) {
    return false
  }

  const { since, until } = getRewindPeriod(settings)
  const libraries = await getLibraries()
  // Every user's
  const plays = await getStatsSource(settings).getHistoryPlays({
    since,
    until,
    libraries,
  })
  const count = await readAnimeAhead(plays)

  if (count !== null && count !== loggedCount) {
    loggedCount = count
    console.log(`[ANILIST] - ${count} anime ready for the Rewind.`)
  }

  return count !== null
}

function schedule(delay: number): void {
  // Doesn't keep the process alive on its own
  setTimeout(async () => {
    let isComplete = false

    try {
      isComplete = await warmAnime()
    } catch (error) {
      console.error('[ANILIST] - Unable to read the anime ahead!', error)
    }

    schedule(isComplete ? REFRESH_MS : RETRY_MS)
  }, delay).unref()
}

export function startAnimeWarmup(): void {
  if (globalForWarmup.rewindarrAnimeWarmup) {
    return
  }

  globalForWarmup.rewindarrAnimeWarmup = true
  schedule(FIRST_READ_MS)
}
