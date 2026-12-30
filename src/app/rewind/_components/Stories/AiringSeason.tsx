'use client'

import Rank from '@/components/MediaItem/Rank'
import { RewindStory } from '@/types/rewind'
import { secondsToTime } from '@/utils/formatting'
import { countdownRow } from '@/utils/motion'
import { SunIcon } from '@heroicons/react/24/outline'
import clsx from 'clsx'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import FitList from '../FitList'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import ShareBar from '../ShareBar'
import useCountdown from '../useCountdown'

export default function StoryAiringSeason({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const translations = useTranslations()
  const seasons = userRewind.anime?.seasons ?? []
  const shownFrom = useCountdown(seasons.length)
  const top = seasons[0]
  const server = userRewind.media_server
  const getUrl = (itemId?: string | null) =>
    itemId && server?.type === 'jellyfin'
      ? `${server.url.replace(/\/+$/, '')}/web/#/details?id=${itemId}&serverId=${server.id}`
      : null

  if (!top) return null

  return (
    <RewindStat noScale>
      <p className='mb-2'>
        {t.rich('topSeason', {
          seasonName: top.season,
          // As text, so it isn't written with a thousands separator
          year: String(top.year),
          season: (chunks) => (
            <RewindCat icon={<SunIcon />}>{chunks}</RewindCat>
          ),
        })}
      </p>

      <ol className='mt-2 flex flex-col gap-2 text-base leading-normal font-normal tracking-normal text-white'>
        {seasons
          .map((entry, i) => ({ entry, i, isPlaceholder: i < shownFrom }))
          .sort((a, b) => Number(a.isPlaceholder) - Number(b.isPlaceholder))
          .map(({ entry, i, isPlaceholder }) => (
            <motion.li
              key={isPlaceholder ? `placeholder-${entry.season}` : entry.season}
              // A place not reached yet keeps its room, at the bottom
              className={clsx(
                'flex items-start gap-3 motion-reduce:transform-none! motion-reduce:opacity-100!',
                isPlaceholder && 'invisible',
              )}
              layout={isPlaceholder ? undefined : 'position'}
              variants={countdownRow}
              initial={isPlaceholder ? false : 'hidden'}
              animate='show'
            >
              <div className='relative shrink-0 pt-1 pl-1'>
                <Rank rank={i} />
                <div className='w-6' />
              </div>

              <div className='min-w-0 flex-1'>
                <div className='mb-1 flex flex-wrap items-baseline justify-between gap-x-2'>
                  <h2 className='font-medium sm:text-lg'>
                    {t('seasonLabel', { seasonName: entry.season })}
                  </h2>
                  <p className='text-sm text-neutral-300'>
                    {t('animeCount', { count: entry.count })},{' '}
                    {entry.episodes > 0 && (
                      <>{t('episodes', { count: entry.episodes })}, </>
                    )}
                    {secondsToTime(entry.duration / 1000, translations)}
                  </p>
                </div>
                <ShareBar
                  share={entry.share}
                  delay={0}
                  variant={i === 0 ? 'user' : 'muted'}
                />

                <FitList className='mt-1.5 flex w-full gap-1.5 overflow-hidden'>
                  {entry.titles.map((title) => {
                    const url = getUrl(title.itemId)
                    const card = (
                      <>
                        {title.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={title.image}
                            alt={title.name}
                            loading='lazy'
                            className='aspect-[2/3] w-full rounded-md object-cover'
                          />
                        ) : (
                          <div className='aspect-[2/3] w-full rounded-md bg-white/10' />
                        )}
                      </>
                    )

                    return (
                      <li
                        key={title.name}
                        className='w-9 shrink-0'
                        title={title.name}
                      >
                        {url ? (
                          <a
                            href={url}
                            target='_blank'
                            rel='noreferrer'
                            title={title.name}
                            className='block transition-opacity hover:opacity-70'
                          >
                            {card}
                          </a>
                        ) : (
                          card
                        )}
                      </li>
                    )
                  })}
                </FitList>
              </div>
            </motion.li>
          ))}
      </ol>
    </RewindStat>
  )
}
