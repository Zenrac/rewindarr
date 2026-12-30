import { RewindStory } from '@/types/rewind'
import { BookOpenIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import TopGenres from '../TopGenres'

export default function StorySourceMaterial({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const sources = userRewind.anime?.sources ?? []

  return (
    <RewindStat noScale>
      <p>
        {t.rich('sources', {
          top: (chunks) => (
            <RewindCat icon={<BookOpenIcon />}>{chunks}</RewindCat>
          ),
        })}
      </p>

      <TopGenres
        genres={sources.map(({ name, share }) => ({
          name: t.has(`sourceNames.${name}`)
            ? t(`sourceNames.${name}`)
            : t('sourceNames.OTHER'),
          share,
        }))}
      />
    </RewindStat>
  )
}
