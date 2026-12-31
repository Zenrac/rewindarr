'use client'

import { secondsToTime } from '@/utils/formatting'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { ReactNode } from 'react'

type Props = {
  label: ReactNode
  count: number
  episodes: number
  duration: number
  countLabel?: string
  labelClassName?: string
}

export default function AnimeMetricsHeading({
  label,
  count,
  episodes,
  duration,
  countLabel,
  labelClassName,
}: Props) {
  const t = useTranslations('Rewind.Anime')
  const translations = useTranslations()

  return (
    <div className='mb-1 flex flex-wrap items-baseline justify-between gap-x-2'>
      <h2 className={clsx('font-medium sm:text-lg', labelClassName)}>
        {label}
      </h2>
      <p className='text-sm text-neutral-300'>
        {countLabel ?? t('animeCount', { count })}
        {episodes > 0 && <>, {t('episodes', { count: episodes })}</>},{' '}
        {secondsToTime(duration / 1000, translations)}
      </p>
    </div>
  )
}
