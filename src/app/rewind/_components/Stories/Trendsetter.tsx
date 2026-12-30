import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { getServerName } from '@/utils/mediaServerName'
import { MegaphoneIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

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
        <ul className='space-y-3 text-base leading-normal font-normal tracking-normal'>
          {trendsetter.top.map(({ item, followers }) => (
            <li key={item.title}>
              <MediaItems
                type='show'
                items={[item]}
                mediaServer={userRewind.media_server}
                settings={settings}
                isRanked={false}
                activeStats={[]}
              />
              <p className='mt-1 text-sm text-neutral-300'>
                {t('followers', { count: followers })}
              </p>
            </li>
          ))}
        </ul>
      </RewindStat>
    </>
  )
}
