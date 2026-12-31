'use client'

import MediaLink from '@/components/MediaItem/MediaLink'
import PosterImage from '@/components/PosterImage'
import { PublicSettings } from '@/types/settings'
import { ItemRow, MediaServer } from '@/types/statsSource'
import { getRowDeeplink, getSeerrUrl } from '@/utils/deeplink'
import { getImageProxyUrl } from '@/utils/imageProxy'
import FitList from '../FitList'

type Props = {
  items: ItemRow[]
  extra: number
  mediaServer: MediaServer | null
  settings: PublicSettings
}

export default function StoryShowFitList({
  items,
  extra,
  mediaServer,
  settings,
}: Props) {
  const seerrUrl = getSeerrUrl(settings)

  return (
    <FitList
      className='mt-1.5 flex w-full gap-1.5 overflow-hidden'
      extra={extra}
    >
      {items.map((item) => {
        const posterSrc = !item.thumb
          ? null
          : item.thumb.startsWith('https://image.tmdb.org')
            ? item.thumb
            : getImageProxyUrl(item.thumb)
        const deeplink = getRowDeeplink(item, 'show', mediaServer, seerrUrl)
        const card = (
          <div className='relative aspect-[2/3] overflow-hidden rounded-md bg-white/10'>
            <PosterImage
              srcs={[posterSrc, item.fallback_poster]}
              type='show'
              alt={item.title}
              sizes='3rem'
            />
          </div>
        )

        return (
          <li
            key={`${item.media_id ?? item.title}|${item.year ?? ''}`}
            className='w-12 shrink-0'
            title={item.title}
          >
            {deeplink ? (
              <MediaLink
                title={item.title}
                link={deeplink}
                className='block rounded-md transition-opacity hover:opacity-70'
              >
                {card}
              </MediaLink>
            ) : (
              card
            )}
          </li>
        )
      })}
    </FitList>
  )
}
