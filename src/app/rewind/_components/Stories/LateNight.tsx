import { RewindStory } from '@/types/rewind'
import { MoonIcon } from '@heroicons/react/24/outline'
import { useFormatter, useTranslations } from 'next-intl'
import { DAY_FORMAT, formatMomentDate } from '../momentDate'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import { TITLE_STEPS } from '../storyMusic'
import TitleMomentCard from '../TitleMomentCard'

export default function StoryLateNight({ userRewind, settings }: RewindStory) {
  const t = useTranslations('Rewind.LateNight')
  const format = useFormatter()
  const { lateNight } = userRewind.moments

  if (!lateNight) {
    return null
  }

  // A time of day alone, so no time zone moves it
  const time = format.dateTime(
    new Date(Date.UTC(2000, 0, 1, 0, lateNight.endMinutes)),
    { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' },
  )

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('intro', {
            dateValue: formatMomentDate(format, lateNight.date, DAY_FORMAT),
            night: (chunks) => (
              <RewindCat icon={<MoonIcon />}>{chunks}</RewindCat>
            ),
            date: (chunks) => <span className='rewind-cat'>{chunks}</span>,
          })}
        </p>
      </RewindStat>

      <RewindStat step={TITLE_STEPS.lateNight} noScale>
        <p className='mb-2'>
          {t.rich('detail', {
            timeValue: time,
            time: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            titleValue: lateNight.title,
            title: (chunks) => <span className='rewind-cat'>{chunks}</span>,
          })}
        </p>
        {lateNight.item && (
          <TitleMomentCard
            card={{ type: lateNight.type, item: lateNight.item }}
            mediaServer={userRewind.media_server}
            settings={settings}
          />
        )}
      </RewindStat>

      {lateNight.nights > 1 && (
        <RewindStat step={2}>
          <p>
            {t.rich('nights', {
              countValue: lateNight.nights,
              count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            })}
          </p>
        </RewindStat>
      )}
    </>
  )
}
