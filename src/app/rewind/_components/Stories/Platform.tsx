import { RewindStory } from '@/types/rewind'
import { ComputerDesktopIcon } from '@heroicons/react/24/outline'
import clsx from 'clsx'
import { useFormatter, useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

const DECISION_COLORS: Record<string, string> = {
  'Direct Play': 'bg-plex',
  Copy: 'bg-plex/50',
  Transcode: 'bg-white/40',
}

function CompareBar({
  value,
  label,
  text,
  color,
}: {
  value: number
  label: string
  text: string
  color: string
}) {
  return (
    <div className='flex items-center gap-2 text-xs'>
      <span className='w-28 shrink-0 truncate text-neutral-400'>{label}</span>
      <div
        className='h-2 flex-1 overflow-hidden rounded-full bg-white/10'
        aria-hidden='true'
      >
        <div
          className={clsx('h-full rounded-full', color)}
          style={{ width: `${Math.round(value * 100)}%` }}
        />
      </div>
      <span className='w-10 text-right tabular-nums'>{text}</span>
    </div>
  )
}

export default function StoryPlatform({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Platform')
  const tMonth = useTranslations('Rewind.FirstOfMonth')
  const format = useFormatter()
  const platforms = userRewind.playback.platforms.slice(0, 3)

  if (!platforms.length) return null

  const top = platforms[0]
  const decisions = top.transcoding.filter((decision) => decision.share > 0)
  const percent = (value: number) =>
    format.number(value, { style: 'percent', maximumFractionDigits: 0 })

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
        <div className='max-w-md space-y-3 text-sm font-normal tracking-normal'>
          {platforms.map((platform) => (
            <div key={platform.name} className='space-y-1'>
              <p className='truncate text-white'>{platform.name}</p>
              <CompareBar
                value={platform.share}
                label={t('yourLegend')}
                text={percent(platform.share)}
                color='bg-plex'
              />
              {platform.averageShare !== null && (
                <CompareBar
                  value={platform.averageShare}
                  label={tMonth('averageUser')}
                  text={percent(platform.averageShare)}
                  color='bg-cyan-400/70'
                />
              )}
            </div>
          ))}
          {decisions.length > 0 && (
            <div className='border-t border-white/10 pt-3'>
              <p className='mb-1 truncate text-neutral-300'>
                {t('transcodingTitle')} {top.name}
              </p>
              <div
                className='flex h-3 overflow-hidden rounded-full bg-white/10'
                aria-hidden='true'
              >
                {decisions.map((decision) => (
                  <div
                    key={decision.name}
                    className={DECISION_COLORS[decision.name]}
                    style={{ width: `${decision.share * 100}%` }}
                  />
                ))}
              </div>
              <div className='mt-1 flex flex-wrap gap-3 text-xs'>
                {decisions.map((decision) => (
                  <span key={decision.name} className='flex items-center gap-1'>
                    <span
                      className={clsx(
                        'size-2 rounded-sm',
                        DECISION_COLORS[decision.name],
                      )}
                    />
                    {decision.name} {percent(decision.share)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </RewindStat>
    </>
  )
}
