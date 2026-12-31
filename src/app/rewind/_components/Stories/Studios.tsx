import { RewindStory } from '@/types/rewind'
import { BuildingOffice2Icon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import AnimeShares from '../AnimeShares'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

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

      <AnimeShares shares={studios} server={userRewind.media_server} />
    </RewindStat>
  )
}
