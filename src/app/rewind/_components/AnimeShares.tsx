'use client'

import { AnimeTitleShare } from '@/types/anime'
import { UserRewind } from '@/types/rewind'
import AnimeMetricsHeading from './AnimeMetricsHeading'
import FitList from './FitList'
import ShareBar from './ShareBar'

type Props = {
  shares: AnimeTitleShare[]
  server: UserRewind['media_server']
}

export default function AnimeShares({ shares, server }: Props) {
  const getUrl = (itemId?: string | null) =>
    itemId && server?.type === 'jellyfin'
      ? `${server.url.replace(/\/+$/, '')}/web/#/details?id=${itemId}&serverId=${server.id}`
      : null

  return (
    <ol className='mt-4 space-y-4 text-xl not-italic sm:text-2xl'>
      {shares.map((share, index) => (
        <li key={share.name}>
          <AnimeMetricsHeading
            label={share.name}
            labelClassName={index === 0 ? 'rewind-cat' : 'font-semibold'}
            count={share.count}
            episodes={share.episodes}
            duration={share.duration}
          />
          <ShareBar
            share={share.share}
            delay={index * 0.15}
            variant={index === 0 ? 'user' : 'muted'}
          />
          <FitList className='mt-1.5 flex w-full gap-1.5 overflow-hidden'>
            {share.titles.map((title, titleIndex) => {
              const url = getUrl(title.itemId)
              const card = title.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={title.image}
                  alt={title.name}
                  loading='lazy'
                  className='aspect-[2/3] w-full rounded-md object-cover'
                />
              ) : (
                <div className='aspect-[2/3] w-full rounded-md bg-white/10' />
              )

              return (
                <li
                  key={`${title.name}-${titleIndex}`}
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
        </li>
      ))}
    </ol>
  )
}
