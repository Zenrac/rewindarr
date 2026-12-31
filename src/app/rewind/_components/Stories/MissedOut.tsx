import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { EyeSlashIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryMissedOut({ userRewind, settings }: RewindStory) {
  const t = useTranslations('Rewind.MissedOut')
  const missedOut = userRewind.missedOut

  if (!missedOut) return null

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            titleValue: missedOut.item.title,
            title: (chunks) => (
              <RewindCat icon={<EyeSlashIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <p className='mb-2'>
          {t.rich('detail', {
            countValue: missedOut.viewers,
            count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
          })}
        </p>
        <div className='text-base leading-normal font-normal tracking-normal'>
          <MediaItems
            type={missedOut.type}
            items={[missedOut.item]}
            mediaServer={userRewind.media_server}
            rows
            settings={settings}
            isRanked={false}
            activeStats={[]}
          />
        </div>
      </RewindStat>
    </>
  )
}
