import { RewindStory } from '@/types/rewind'
import { getLanguageName } from '@/utils/localeName'
import { LanguageIcon } from '@heroicons/react/24/outline'
import { useLocale, useTranslations } from 'next-intl'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'

export default function StoryLanguages({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Languages')
  const locale = useLocale()
  const audio = userRewind.playback.audioLanguages[0]
  const subtitles = userRewind.playback.subtitleLanguages[0]

  if (!audio && !subtitles) return null

  return (
    <>
      {audio && (
        <RewindStat>
          <p>
            {t.rich('audio', {
              languageValue: getLanguageName(audio.name, locale),
              shareValue: audio.share,
              language: (chunks) => (
                <RewindCat icon={<LanguageIcon />}>{chunks}</RewindCat>
              ),
              share: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            })}
          </p>
        </RewindStat>
      )}
      {subtitles && (
        <RewindStat step={audio ? 1 : 0}>
          <p>
            {t.rich('subtitles', {
              languageValue: getLanguageName(subtitles.name, locale),
              shareValue: subtitles.share,
              language: (chunks) => (
                <RewindCat icon={<LanguageIcon />}>{chunks}</RewindCat>
              ),
              share: (chunks) => <span className='rewind-stat'>{chunks}</span>,
            })}
          </p>
        </RewindStat>
      )}
    </>
  )
}
