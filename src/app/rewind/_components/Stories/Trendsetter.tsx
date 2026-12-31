import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { getServerName } from '@/utils/mediaServerName'
import { MegaphoneIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import StoryShowFitList from './StoryShowFitList'

export default function StoryTrendsetter({
  userRewind,
  settings,
}: RewindStory) {
  const t = useTranslations('Rewind.Trendsetter')
  const trendsetter = userRewind.trendsetter

  if (!trendsetter) return null

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('count', {
            countValue: trendsetter.count,
            serverName: getServerName(settings),
            count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            first: (chunks) => (
              <RewindCat icon={<MegaphoneIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <ul className='space-y-2 text-sm leading-normal font-normal tracking-normal'>
          {trendsetter.top.map(({ item, followers }) => (
            <li key={item.title}>
              <MediaItems
                type='show'
                items={[item]}
                mediaServer={userRewind.media_server}
                settings={settings}
                isRanked={false}
                activeStats={[]}
                subtitle={t('followers', { count: followers })}
              />
            </li>
          ))}
        </ul>

        {(trendsetter.rest.length > 0 ||
          trendsetter.count > trendsetter.top.length) && (
          <StoryShowFitList
            items={trendsetter.rest.map(({ item }) => item)}
            extra={Math.max(
              trendsetter.count -
                trendsetter.top.length -
                trendsetter.rest.length,
              0,
            )}
            mediaServer={userRewind.media_server}
            settings={settings}
          />
        )}
      </RewindStat>
    </>
  )
}
