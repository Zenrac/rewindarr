import { RewindStory } from '@/types/rewind'
import { BookOpenIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import AnimeShares from '../AnimeShares'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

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

      <AnimeShares
        shares={sources.map((source) => ({
          ...source,
          name: t.has(`sourceNames.${source.name}`)
            ? t(`sourceNames.${source.name}`)
            : t('sourceNames.OTHER'),
        }))}
        server={userRewind.media_server}
      />
    </RewindStat>
  )
}
