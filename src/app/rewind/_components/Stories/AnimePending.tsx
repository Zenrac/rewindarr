import { useTranslations } from 'next-intl'
import RewindStat from '../RewindStat'

export default function StoryAnimePending() {
  const t = useTranslations('Rewind.AnimePending')

  return (
    <>
      <RewindStat>
        <p>{t('preparing')}</p>
      </RewindStat>
      <RewindStat step={1}>
        <p>{t('reload')}</p>
      </RewindStat>
    </>
  )
}
