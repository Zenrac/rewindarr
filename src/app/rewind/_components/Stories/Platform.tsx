import { RewindStory } from '@/types/rewind'
import { ComputerDesktopIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import ShareBar from '../ShareBar'

export default function StoryPlatform({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Platform')
  const platforms = userRewind.playback.platforms.slice(0, 5)
  const [top] = platforms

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
      <RewindStat step={1} noScale>
        <ul className='w-full space-y-3'>
          {platforms.map((platform, index) => (
            <li key={platform.name}>
              <p className='truncate text-base font-medium text-white'>
                {platform.name}
              </p>
              <ShareBar
                share={platform.share}
                delay={index * 0.1}
                variant={index === 0 ? 'user' : 'muted'}
              />
            </li>
          ))}
        </ul>
      </RewindStat>
    </>
  )
}
