import MediaLink from '@/components/MediaItem/MediaLink'
import { RewindStory } from '@/types/rewind'
import { secondsToTime } from '@/utils/formatting'
import { SignalIcon } from '@heroicons/react/24/outline'
import { useTranslations } from 'next-intl'
import FitList from '../FitList'
import RewindCat from '../RewindCat'
import RewindStat from '../RewindStat'
import ShareBar from '../ShareBar'

export default function StorySimulcast({ userRewind }: RewindStory) {
  const t = useTranslations('Rewind.Anime')
  const translations = useTranslations()
  const simulcast = userRewind.anime?.simulcast

  if (!simulcast) return null

  const isMostlyLive = simulcast.share >= 0.5
  const shares = [
    {
      key: 'live',
      share: simulcast.share,
      isTop: isMostlyLive,
      titles: simulcast.liveTitles,
      episodes: simulcast.liveEpisodes,
      duration: simulcast.liveDuration,
    },
    {
      key: 'catchUp',
      share: 1 - simulcast.share,
      isTop: !isMostlyLive,
      titles: simulcast.catchUpTitles,
      episodes: simulcast.catchUpEpisodes,
      duration: simulcast.catchUpDuration,
    },
  ] as const

  return (
    <>
      <RewindStat>
        <p>
          {t.rich(isMostlyLive ? 'mostlyLive' : 'mostlyCatchUp', {
            highlight: (chunks) => (
              <RewindCat icon={<SignalIcon />}>{chunks}</RewindCat>
            ),
          })}
        </p>
      </RewindStat>
      <RewindStat step={1} noScale>
        <ol className='mt-4 space-y-3 text-lg'>
          {shares.map(
            ({ key, share, isTop, titles, episodes, duration }, i) => (
              <li key={key}>
                <p className='mb-1 font-medium'>{t(key)}</p>
                <ShareBar
                  share={share}
                  delay={i * 0.15}
                  variant={isTop ? 'user' : 'muted'}
                />
                {titles.length > 0 && (
                  <>
                    <p className='mt-4 mb-2 text-base font-normal tracking-normal'>
                      {key === 'live'
                        ? t('liveCount', { count: titles.length })
                        : t('animeCount', { count: titles.length })}
                      , {t('episodes', { count: episodes })},{' '}
                      {secondsToTime(duration / 1000, translations)}
                    </p>
                    <FitList className='mt-1.5 flex w-full gap-1.5 overflow-hidden'>
                      {titles.map(({ name, image, itemId }) => {
                        const link =
                          itemId && userRewind.media_server
                            ? {
                                mediaServer: userRewind.media_server,
                                ratingKey: itemId,
                              }
                            : null
                        const poster = image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={image}
                            alt={name}
                            loading='lazy'
                            className='aspect-[2/3] w-full rounded-md object-cover'
                          />
                        ) : (
                          <div className='aspect-[2/3] w-full rounded-md bg-white/10' />
                        )

                        return (
                          <li key={name} className='w-12 shrink-0' title={name}>
                            {link ? (
                              <MediaLink
                                title={name}
                                link={link}
                                className='block rounded-md transition-opacity hover:opacity-70'
                              >
                                {poster}
                              </MediaLink>
                            ) : (
                              poster
                            )}
                          </li>
                        )
                      })}
                    </FitList>
                  </>
                )}
              </li>
            ),
          )}
        </ol>
      </RewindStat>
    </>
  )
}
