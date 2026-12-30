import { RewindStory } from '@/types/rewind'
import { SunIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryAiringSeason({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const top = userRewind.anime?.season

  if (!top) return null

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('season', {
            seasonName: top.season,
            // As text, so it isn't written with a thousands separator
            year: String(top.year),
            season: (chunks) => (
              <RewindCat icon={<SunIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1}>
        <p>
          {t.rich('seasonShare', {
            shareValue: top.share,
            share: (chunks) => <span className='rewind-stat'>{chunks}</span>,
          })}
        </p>
        <ul className='mt-4 space-y-2 text-xl sm:text-2xl'>
          {top.titles.map((title) => (
            <li key={title} className='font-semibold'>
              {title}
            </li>
          ))}
        </ul>
      </RewindStat>
    </>
  )
}
