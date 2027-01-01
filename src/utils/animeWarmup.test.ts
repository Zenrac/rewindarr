import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasAnimeStories, readAnimeAhead } from './animeStats'
import { startAnimeWarmup } from './animeWarmup'

vi.mock('./animeStats', () => ({
  hasAnimeStories: vi.fn(),
  readAnimeAhead: vi.fn(),
}))
vi.mock('./getSettings', () => ({
  default: () => ({ connection: { complete: true } }),
}))
vi.mock('./rewindPeriod', () => ({
  getRewindPeriod: () => ({ since: '2026-01-01T00:00:00.000Z' }),
}))
vi.mock('./statsSource', () => ({
  getLibraries: async () => [],
  getStatsSource: () => ({ getHistoryPlays: async () => [] }),
}))

describe('startAnimeWarmup', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(hasAnimeStories).mockReturnValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('tries again soon while something is missing, then hourly', async () => {
    const read = vi.mocked(readAnimeAhead)

    read.mockResolvedValueOnce(null).mockResolvedValue(3)
    startAnimeWarmup()
    startAnimeWarmup()

    await vi.advanceTimersByTimeAsync(10_000)
    expect(read).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(read).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect(read).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(58 * 60_000)
    expect(read).toHaveBeenCalledTimes(3)
  })
})
