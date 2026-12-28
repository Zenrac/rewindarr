import { RewindStory } from '@/types/rewind'
import { ComputerDesktopIcon } from '@heroicons/react/24/outline'
import { useFormatter, useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryPlatform({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Platform')
  const format = useFormatter()
  const [top, ...others] = userRewind.playback.platforms.slice(0, 5)

  if (!top) return null

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('top', {
            platformValue: top.name,
            shareValue: top.share,
            platform: (chunks) => (
              <RewindCat icon={<ComputerDesktopIcon />}>{chunks}</RewindCat>
            ),
            share: (chunks) => <span className='rewind-stat'>{chunks}</span>,
          })}
        </p>
      </RewindStat>
      {others.length > 0 && (
        <RewindStat step={1} noScale>
          <ul className='max-w-md space-y-2'>
            {others.map((platform) => (
              <li key={platform.name} className='flex justify-between gap-4'>
                <span className='truncate text-white'>{platform.name}</span>
                <span className='tabular-nums'>
                  {format.number(platform.share, {
                    style: 'percent',
                    maximumFractionDigits: 0,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </RewindStat>
      )}
    </>
  )
}
