import type { AnimePick, AnimeStats } from '@/types/anime'

export type AnimePickCategory = 'hidden' | 'worst' | 'mostPopular' | 'bestRated'

export type AnimePickSide = 'low' | 'high'

export type AnimePickMetric = {
  category: AnimePickCategory
  pick: AnimePick
}

export type AnimePickGroup = {
  pick: AnimePick
  metrics: AnimePickMetric[]
}

type AnimePickVisibility = Record<AnimePickSide, boolean>

const LOW_CATEGORIES: AnimePickCategory[] = ['hidden', 'worst']
const HIGH_CATEGORIES: AnimePickCategory[] = ['mostPopular', 'bestRated']

export function getAnimePickGroups(
  anime:
    | Pick<AnimeStats, 'hidden' | 'worst' | 'mostPopular' | 'bestRated'>
    | null
    | undefined,
  visible: AnimePickVisibility = { low: true, high: true },
): Record<AnimePickSide, AnimePickGroup[]> {
  const metrics: AnimePickMetric[] = []

  if (visible.low) {
    if (anime?.hidden) {
      metrics.push({ category: 'hidden', pick: anime.hidden })
    }

    if (anime?.worst) {
      metrics.push({ category: 'worst', pick: anime.worst })
    }
  }

  if (visible.high) {
    if (anime?.mostPopular) {
      metrics.push({ category: 'mostPopular', pick: anime.mostPopular })
    }

    if (anime?.bestRated) {
      metrics.push({ category: 'bestRated', pick: anime.bestRated })
    }
  }

  const groups: AnimePickGroup[] = []

  for (const metric of metrics) {
    const group = groups.find(({ pick }) => sameAnime(pick, metric.pick))

    if (group) {
      group.metrics.push(metric)
    } else {
      groups.push({ pick: metric.pick, metrics: [metric] })
    }
  }

  return {
    low: groups.filter((group) =>
      group.metrics.some(({ category }) => LOW_CATEGORIES.includes(category)),
    ),
    high: groups.filter(
      (group) =>
        group.metrics.some(({ category }) =>
          HIGH_CATEGORIES.includes(category),
        ) &&
        !group.metrics.some(({ category }) =>
          LOW_CATEGORIES.includes(category),
        ),
    ),
  }
}

function sameAnime(left: AnimePick, right: AnimePick): boolean {
  const leftIds = new Set(getIdentityKeys(left))

  return getIdentityKeys(right).some((id) => leftIds.has(id))
}

function getIdentityKeys(pick: AnimePick): string[] {
  return [
    `anilist:${pick.anilistId}`,
    pick.ratingKey ? `media:${pick.ratingKey.toLowerCase()}` : null,
    pick.itemId ? `media:${pick.itemId.toLowerCase()}` : null,
    pick.ids.tmdb !== null ? `tmdb:${pick.mediaType}:${pick.ids.tmdb}` : null,
    pick.ids.imdb ? `imdb:${pick.ids.imdb.toLowerCase()}` : null,
    pick.ids.tvdb !== null ? `tvdb:${pick.mediaType}:${pick.ids.tvdb}` : null,
  ].filter((id): id is string => id !== null)
}
