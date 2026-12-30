import { RewindStory } from '@/types/rewind'
import { BuildingOffice2Icon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import TopGenres from '../TopGenres'

export default function StoryStudios({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const studios = userRewind.anime?.studios ?? []

  return (
    <RewindStat noScale>
      <p>
        {t.rich('studios', {
          top: (chunks) => (
            <RewindCat icon={<BuildingOffice2Icon />}>{chunks}</RewindCat>
          ),
          count: studios.length,
        })}
      </p>

      <TopGenres genres={studios} />
    </RewindStat>
  )
}
