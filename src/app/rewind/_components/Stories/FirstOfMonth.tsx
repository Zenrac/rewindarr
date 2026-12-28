import MediaLink, { MediaLinkIcon } from '@/components/MediaItem/MediaLink'
import Rank from '@/components/MediaItem/Rank'
import PosterImage from '@/components/PosterImage'
import { MonthlyPlaybackHighlight, RewindStory } from '@/types/rewind'
import { PublicSettings } from '@/types/settings'
import { MediaServer } from '@/types/statsSource'
import { getRowDeeplink, getSeerrUrl } from '@/utils/deeplink'
import { secondsToTime } from '@/utils/formatting'
import { getImageProxyUrl } from '@/utils/imageProxy'
import { countdownRow } from '@/utils/motion'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import RewindStat from '../RewindStat'
import useCountdown from '../useCountdown'

type LinkProps = {
  settings: PublicSettings
  mediaServer: MediaServer | null
}

type RowProps = LinkProps & {
  entry: MonthlyPlaybackHighlight
  i: number
  month: string
  // A place not reached yet, which keeps its room so the story doesn't move
  isPlaceholder?: boolean
}

type PosterProps = LinkProps &
  Pick<MonthlyPlaybackHighlight, 'title' | 'mediaType' | 'item'> & {
    isSmall?: boolean
  }

// Opens the title in the media server, or once it's gone, its request
function Poster({
  title,
  mediaType,
  item,
  settings,
  mediaServer,
  isSmall,
}: PosterProps) {
  const link = item
    ? getRowDeeplink(item, mediaType, mediaServer, getSeerrUrl(settings))
    : null
  const src = !item?.thumb
    ? null
    : item.thumb.startsWith('https://image.tmdb.org')
      ? item.thumb
      : getImageProxyUrl(item.thumb)
  const poster = (
    <div
      className={
        isSmall
          ? 'relative aspect-2/3 w-7 overflow-hidden rounded bg-white/10'
          : 'poster relative max-sm:w-12'
      }
    >
      {item && (
        <PosterImage
          srcs={[src, item.fallback_poster]}
          type={mediaType}
          alt={title}
          sizes={isSmall ? '2rem' : '10rem'}
        />
      )}
      {/* The icon is too big for a thumbnail */}
      {!isSmall && link && <MediaLinkIcon link={link} />}
    </div>
  )

  return link ? (
    <MediaLink
      title={title}
      link={link}
      className={clsx(
        'block shrink-0',
        isSmall && 'transition-opacity hover:opacity-70',
      )}
    >
      {poster}
    </MediaLink>
  ) : (
    poster
  )
}

function MonthRow({ entry, i, month, isPlaceholder, ...linkProps }: RowProps) {
  const translations = useTranslations()

  return (
    <motion.li
      className={clsx(
        'flex items-center gap-3 py-2.5 not-first:border-t not-first:border-white/10 first:pt-0 last:pb-0 motion-reduce:transform-none! motion-reduce:opacity-100! sm:gap-4',
        isPlaceholder && 'invisible',
      )}
      variants={countdownRow}
      initial={isPlaceholder ? false : 'hidden'}
      animate='show'
      exit='exit'
      layout={isPlaceholder ? undefined : 'position'}
    >
      <div className='relative flex shrink-0 items-center gap-3 max-sm:pt-1 max-sm:pl-1 sm:gap-4'>
        <Rank rank={i} />
        <Poster
          title={entry.title}
          mediaType={entry.mediaType}
          item={entry.item}
          {...linkProps}
        />
      </div>
      <div className='min-w-0 flex-1'>
        <div className='flex items-baseline justify-between gap-2'>
          <h2 className='truncate leading-snug font-medium first-letter:uppercase sm:text-lg'>
            {month}
          </h2>
          <span className='text-plex shrink-0 text-sm tabular-nums'>
            {secondsToTime(entry.totalDuration, translations)}
          </span>
        </div>
        <p className='truncate text-sm text-neutral-300'>
          {entry.title}{' '}
          <span className='text-neutral-400'>
            ({secondsToTime(entry.topDuration, translations)})
          </span>
        </p>
        {entry.others.length > 0 && (
          <ul className='mt-1.5 flex items-center gap-1.5'>
            {entry.others.map((other, index) => (
              <li key={other.title + index}>
                <Poster {...other} {...linkProps} isSmall />
              </li>
            ))}
            {entry.moreCount > 0 && (
              <li className='text-xs text-neutral-400'>+{entry.moreCount}</li>
            )}
          </ul>
        )}
      </div>
    </motion.li>
  )
}

export default function StoryFirstOfMonth({
  userRewind,
  settings,
}: RewindStory) {
  const t = useTranslations('Rewind.FirstOfMonth')
  const locale = useLocale()
  const entries = userRewind.monthlyHighlights
  const shownFrom = useCountdown(entries.length)

  if (entries.length < 2) return null

  const isMultiYear = new Set(entries.map((e) => e.month.slice(0, 4))).size > 1
  const formatter = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: isMultiYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
  const getProps = (entry: MonthlyPlaybackHighlight, i: number) => ({
    entry,
    i,
    month: formatter.format(new Date(`${entry.month}-01T00:00:00Z`)),
    settings,
    mediaServer: userRewind.media_server,
  })

  return (
    <RewindStat noScale>
      <p className='mb-2'>
        {t.rich('intro', {
          count: entries.length,
          countText: (chunks) => <span className='rewind-stat'>{chunks}</span>,
        })}
      </p>

      <div className='text-base leading-normal font-normal tracking-normal'>
        <ol className='relative mt-4 flex flex-col overflow-hidden text-white sm:mt-5'>
          <AnimatePresence mode='popLayout'>
            {entries.map((entry, i) =>
              i < shownFrom ? null : (
                <MonthRow key={entry.month} {...getProps(entry, i)} />
              ),
            )}
          </AnimatePresence>
          {entries.map((entry, i) =>
            i < shownFrom ? (
              <MonthRow
                key={`placeholder-${entry.month}`}
                {...getProps(entry, i)}
                isPlaceholder
              />
            ) : null,
          )}
        </ol>
      </div>
    </RewindStat>
  )
}
