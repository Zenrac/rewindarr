'use client'

import MediaCard from '@/components/MediaCard'
import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { type AnimePickCategory, getAnimePickGroups } from '@/utils/animePicks'
import { secondsToTime } from '@/utils/formatting'
import { SparklesIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

type AnimePickStoryProps = RewindStory & { type: 'low' | 'high' }

const PICK_MESSAGES: Record<
  AnimePickCategory,
  {
    label: 'hiddenLabel' | 'worstLabel' | 'popularLabel' | 'bestLabel'
    value: 'hiddenValue' | 'worstValue' | 'popularValue' | 'bestValue'
  }
> = {
  hidden: { label: 'hiddenLabel', value: 'hiddenValue' },
  worst: { label: 'worstLabel', value: 'worstValue' },
  mostPopular: { label: 'popularLabel', value: 'popularValue' },
  bestRated: { label: 'bestLabel', value: 'bestValue' },
}

function AnimePickStory({ userRewind, settings, type }: AnimePickStoryProps) {
  const t = useTranslations('Rewind.Anime')
  const translations = useTranslations()
  const groups = getAnimePickGroups(userRewind.anime, {
    low: !settings.rewind.hiddenStories.includes('anime_low'),
    high: !settings.rewind.hiddenStories.includes('anime_high'),
  })
  const cards = groups[type]

  if (!cards.length) {
    return null
  }

  const hasHighMetrics =
    type === 'low' &&
    cards.some((card) =>
      card.metrics.some(
        ({ category }) =>
          category === 'mostPopular' || category === 'bestRated',
      ),
    )
  const titleKey =
    type === 'low'
      ? hasHighMetrics
        ? 'mixedStoryTitle'
        : 'lowStoryTitle'
      : 'highStoryTitle'

  return (
    <>
      <RewindStat>
        <p>
          {t.rich(titleKey, {
            highlight: (chunks) => (
              <RewindCat icon={<SparklesIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      {cards.map(({ pick, metrics }, index) => {
        const deeplink =
          pick.itemId && userRewind.media_server
            ? {
                mediaServer: userRewind.media_server,
                ratingKey: pick.itemId,
              }
            : null
        const cardKey = metrics.map(({ category }) => category).join('-')

        return (
          <RewindStat key={cardKey} step={index + 1} noScale>
            <ul className='mb-2 flex flex-wrap gap-x-3 text-base font-semibold text-orange-400'>
              {metrics.map(({ category }) => (
                <li key={category}>{t(PICK_MESSAGES[category].label)}</li>
              ))}
            </ul>
            {pick.item ? (
              <MediaItems
                type={pick.mediaType}
                items={[pick.item]}
                mediaServer={userRewind.media_server}
                rows
                settings={settings}
                isRanked={false}
              />
            ) : (
              <ul className='text-base leading-normal font-normal tracking-normal'>
                <MediaCard
                  type={pick.mediaType}
                  mediaType={pick.mediaType === 'movie' ? 'movie' : 'tv'}
                  item={{
                    title: pick.name,
                    year: null,
                    rating: null,
                    imdb_rating: null,
                    rotten_tomatoes_rating: null,
                    rotten_tomatoes_audience_rating: null,
                    rotten_tomatoes_url: null,
                    tmdb_id: pick.ids.tmdb,
                    imdb_id: pick.ids.imdb,
                    tvdb_id: pick.ids.tvdb,
                  }}
                  name={pick.name}
                  detail={null}
                  fullTitle={pick.name}
                  posters={[pick.image]}
                  deeplink={deeplink}
                  settings={settings}
                />
              </ul>
            )}
            <ul className='mt-3 space-y-1 text-base leading-normal font-normal tracking-normal'>
              {metrics.map(({ category, pick: metricPick }) => (
                <li key={category}>
                  {t(PICK_MESSAGES[category].value, {
                    value: metricPick.value,
                    time: secondsToTime(
                      metricPick.duration / 1000,
                      translations,
                    ),
                  })}
                </li>
              ))}
            </ul>
          </RewindStat>
        )
      })}
    </>
  )
}

export const StoryAnimeLow = (props: RewindStory) => (
  <AnimePickStory {...props} type='low' />
)

export const StoryAnimeHigh = (props: RewindStory) => (
  <AnimePickStory {...props} type='high' />
)
