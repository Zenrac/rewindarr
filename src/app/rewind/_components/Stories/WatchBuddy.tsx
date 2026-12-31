import Avatar from '@/components/Avatar'
import { RewindStory } from '@/types/rewind'
import { UserIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryWatchBuddy({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.WatchBuddy')
  const watchBuddy = userRewind.social.watchBuddy

  if (!watchBuddy) {
    return null
  }

  return (
    <RewindStat>
      <div className='relative mb-4 size-16 overflow-hidden rounded-full shadow-lg ring-1 shadow-black/40 ring-white/10 sm:size-20'>
        <Avatar
          src={watchBuddy.image}
          name={watchBuddy.name}
          sizes='5rem'
          preload
        />
      </div>
      <p>
        {t.rich(watchBuddy.isTasteMatch ? 'alsoTasteMatch' : 'intro', {
          userValue: watchBuddy.name,
          countValue: watchBuddy.episodes,
          user: (chunks) => <RewindCat icon={<UserIcon />}>{chunks}</RewindCat>,
          count: (chunks) => <span className='rewind-stat'>{chunks}</span>,
        })}
      </p>
    </RewindStat>
  )
}
