import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { useTranslations } from 'next-intl'
import RewindStat from '../RewindStat'
import StoryShowFitList from './StoryShowFitList'

export default function StoryJustOneEpisode({
  userRewind,
  settings,
}: RewindStory) {
  const t = useTranslations('Rewind.JustOneEpisode')
  const triedShows = userRewind.titleMoments.justOneEpisode

  if (!triedShows) {
    return null
  }

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            countValue: triedShows.count,
            count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
          })}
        </p>
      </RewindStat>

      <RewindStat step={1} noScale>
        <ul className='space-y-2 text-sm leading-normal font-normal tracking-normal'>
          {triedShows.shows.map(({ card, episodes }) => (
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

        {(triedShows.rest.length > 0 || triedShows.more > 0) && (
          <StoryShowFitList
            items={triedShows.rest.map(({ item }) => item)}
            extra={Math.max(triedShows.more - triedShows.rest.length, 0)}
            mediaServer={userRewind.media_server}
            settings={settings}
          />
        )}
      </RewindStat>
    </>
  )
}
