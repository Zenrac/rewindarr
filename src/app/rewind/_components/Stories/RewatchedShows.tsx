import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { ArrowPathIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import { TITLE_STEPS } from '../storyMusic'

export default function StoryRewatchedShows({
  userRewind,
  settings,
}: RewindStory) {
  const t = useTranslations('Rewind.RewatchedShows')
  const { rewatchedShows } = userRewind.titleMoments

  if (!rewatchedShows) {
    return null
  }

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            countValue: rewatchedShows.episodes,
            count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            again: (chunks) => (
              <RewindCat icon={<ArrowPathIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>

      <RewindStat step={TITLE_STEPS.rewatchedShows} noScale>
        <ul className='space-y-2 text-sm leading-normal font-normal tracking-normal'>
          {rewatchedShows.shows.map(({ card, episodes }) => (
            <li
              key={`${card.item.media_id ?? card.item.title}|${card.item.year ?? ''}`}
            >
              <MediaItems
                type='show'
                items={[card.item]}
                mediaServer={userRewind.media_server}
                settings={settings}
                isRanked={false}
                activeStats={[]}
                subtitle={t('episodes', { count: episodes })}
              />
            </li>
          ))}
        </ul>
      </RewindStat>
    </>
  )
}
