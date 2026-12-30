'use client'

import { RewindStory } from '@/types/rewind'
import { TagIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import ShareBar from '../ShareBar'

export default function StoryAnimeTags({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const tags = userRewind.anime?.tags ?? []

  return (
    <RewindStat noScale>
      <p>
        {t.rich('topTags', {
          tag: (chunks) => <RewindCat icon={<TagIcon />}>{chunks}</RewindCat>,
        })}
      </p>
      <ol className='mt-4 space-y-3 text-lg'>
        {tags.map((tag, i) => (
          <li key={tag.name}>
            <p className='mb-1 font-medium'>{tag.name}</p>
            <ShareBar
              share={tag.share}
              delay={0}
              variant={i === 0 ? 'user' : 'muted'}
            />
          </li>
        ))}
      </ol>
    </RewindStat>
  )
}
