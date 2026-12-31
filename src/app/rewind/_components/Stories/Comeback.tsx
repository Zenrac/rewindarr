import MediaItems from '@/components/MediaItem/MediaItems'
import { RewindStory } from '@/types/rewind'
import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryComeback({ userRewind, settings }: RewindStory) {
  const t = useTranslations('Rewind.Comeback')
  const comeback = userRewind.comeback

  if (!comeback) return null

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            titleValue: comeback.item.title,
            title: (chunks) => (
              <RewindCat icon={<ArrowUturnLeftIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <p className='mb-2'>
          {t.rich('detail', {
            monthsValue: comeback.months,
            months: (chunks) => <span className='rewind-stat'>{chunks}</span>,
          })}
        </p>
        <div className='text-base leading-normal font-normal tracking-normal'>
          <MediaItems
            type='show'
            items={[comeback.item]}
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
