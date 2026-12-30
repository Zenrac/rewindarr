'use client'

import { RewindStory } from '@/types/rewind'
import { UserIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import ShareBar from '../ShareBar'

export default function StoryAnimeProtagonists({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const protagonists = userRewind.anime?.protagonists

  if (!protagonists) {
    return null
  }

  const shares = [
    { key: 'maleProtagonist', share: protagonists.male },
    { key: 'femaleProtagonist', share: protagonists.female },
  ] as const
  const leadingProtagonist =
    protagonists.male >= protagonists.female
      ? 'maleProtagonist'
      : 'femaleProtagonist'

  return (
    <>
      <RewindStat>
        <p>
          {t.rich('protagonists', {
            lead: (chunks) => (
              <RewindCat icon={<UserIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <ol className='mt-4 space-y-3 text-lg'>
          {shares.map(({ key, share }, i) => (
            <li key={key}>
              <p className='mb-1 font-medium'>{t(key)}</p>
              <ShareBar
                share={share}
                delay={i * 0.15}
                variant={key === leadingProtagonist ? 'user' : 'muted'}
              />
            </li>
          ))}
        </ol>
      </RewindStat>
    </>
  )
}
