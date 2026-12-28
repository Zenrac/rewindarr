import PosterImage from '@/components/PosterImage'
import { RewindStory } from '@/types/rewind'
import { secondsToTime } from '@/utils/formatting'
import { getImageProxyUrl } from '@/utils/imageProxy'
import { useLocale, useTranslations } from 'next-intl'
import RewindStat from '../RewindStat'

export default function StoryFirstOfMonth({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.FirstOfMonth')
  const tRoot = useTranslations()
  const locale = useLocale()
  const entries = userRewind.monthlyHighlights.slice(-12)

  if (entries.length < 2) return null

  const isMultiYear = new Set(entries.map((e) => e.month.slice(0, 4))).size > 1
  const formatter = new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: isMultiYear ? '2-digit' : undefined,
    timeZone: 'UTC',
  })

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            count: entries.length,
            countText: (chunks) => (
              <span className='rewind-stat'>{chunks}</span>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <ul className='grid max-w-xl grid-cols-4 gap-2 text-xs leading-tight font-normal tracking-normal sm:grid-cols-6'>
          {entries.map((entry) => (
            <li key={entry.month} className='min-w-0'>
              <p className='mb-1 text-neutral-400'>
                {formatter.format(new Date(`${entry.month}-01T00:00:00Z`))}
              </p>
              <div className='relative aspect-2/3 overflow-hidden rounded-md bg-white/10'>
                {entry.item && (
                  <PosterImage
                    srcs={[entry.item.thumb, entry.item.fallback_poster].map(
                      (src) => (src ? getImageProxyUrl(src) : null),
                    )}
                    type={entry.mediaType}
                    alt={entry.title}
                    sizes='6rem'
                  />
                )}
              </div>
              <p className='mt-1 truncate text-white'>{entry.title}</p>
              <p className='text-plex truncate tabular-nums'>
                {secondsToTime(entry.highlightDuration, tRoot)}
              </p>
            </li>
          ))}
        </ul>
      </RewindStat>
    </>
  )
}
