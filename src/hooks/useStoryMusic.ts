import { clearNowPlaying, showAppInNowPlaying } from '@/utils/mediaSession'
import { useCallback, useEffect, useRef, useState } from 'react'

type Player = {
  audio: HTMLAudioElement
  url: string | null
  fade: ReturnType<typeof setInterval> | null
  fadeTarget: number | null
  listeners: AbortController
  loadListeners: AbortController | null
  handoffListeners: AbortController | null
  handoffTimer: ReturnType<typeof setTimeout> | null
  isUnlocked: boolean
  lastUsed: number
  playAttempt: number
}

type Options = {
  // What the current story plays, in order of preference
  sources: string[]
  // Played until a story brings its own, like on the first ones
  fallbackSources?: string[]
  // What plays after this, in turn, so the next track can be loaded ahead
  upcoming?: string[][]
  volume?: number
  isPlaying: boolean
  // When the browser won't play before the visitor interacts with the page
  onBlocked: () => void
}

export type StoryMusicControllerOptions = {
  createAudio?: () => HTMLAudioElement
  onBlocked: () => void
  onFailed: (url: string) => void
  onEnded?: (url: string) => void
  onPlay?: () => void
  onDispose?: () => void
}

export type StoryMusicController = {
  sync: (current: string | null, isPlaying: boolean) => void
  unlock: (current: string | null) => void
  preload: (next: string | null) => void
  dispose: () => void
  setVolume: (volume: number) => void
  getSlots: () => Player[]
}

const VOLUME = 0.7
const FADE_DURATION = 800
// Timers keep running in a hidden tab, where animation frames would stop
// before the music fades out
const FADE_STEP = 50
// Two slots are enough to crossfade between tracks without keeping dozens of
// audio pipelines alive on iOS
const SLOT_COUNT = 2

// How long the outgoing track keeps playing while waiting for a cold switch to
// buffer before handing over
export const HANDOFF_TIMEOUT_MS = 1500

const MAX_SEEK_ATTEMPTS = 8
// MediaError.MEDIA_ERR_NETWORK
const NETWORK_ERROR = 2
// A 46-byte silent WAV lets Safari unlock the idle slot inside the user tap
// without fetching another track up front
const SILENT_AUDIO =
  'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA=='

// The first that loads, or the one after the track that just ended, back to
// the start once through the list
export function getNextMusicSource(
  sources: string[],
  failed: string[],
  lastEnded: string | null,
): string | null {
  const start = lastEnded ? sources.indexOf(lastEnded) + 1 : 0
  const ordered = [...sources.slice(start), ...sources.slice(0, start)]

  return (
    ordered.find((url) => !failed.includes(url) && url !== lastEnded) ?? null
  )
}

// What a story goes through, as its tracks end or are skipped: its own music,
// then what earlier stories played, then the rest of the Rewind's. A story
// without music of its own carries on with the previous one's.
export function getMusicQueue(
  sources: string[],
  recent: string[][],
  fallbackSources: string[],
): string[] {
  return [...new Set([...sources, ...recent.flat(), ...fallbackSources])]
}

function canSeekTo(audio: HTMLAudioElement, target: number): boolean {
  const { seekable } = audio

  if (!seekable) {
    return audio.readyState >= 1
  }

  for (let i = 0; i < seekable.length; i++) {
    if (seekable.start(i) <= target && target <= seekable.end(i)) {
      return true
    }
  }

  return false
}

export function createStoryMusicController({
  createAudio = () => new Audio(),
  onBlocked,
  onFailed,
  onEnded = () => {},
  onPlay = showAppInNowPlaying,
  onDispose = clearNowPlaying,
}: StoryMusicControllerOptions): StoryMusicController {
  const slots: Player[] = []
  const positions = new Map<string, number>()

  let useOrder = 0
  let desiredUrl: string | null = null
  let desiredPlaying = false
  let volume = VOLUME
  // The track to have ready in the slot that isn't playing
  let nextUrl: string | null = null

  function setVolume(next: number) {
    volume = Math.min(Math.max(next, 0), 1)

    for (const slot of slots) {
      if (desiredPlaying && slot.url === desiredUrl && !slot.handoffListeners) {
        if (slot.fade) {
          clearInterval(slot.fade)
          slot.fade = null
          slot.fadeTarget = null
        }

        slot.audio.volume = volume
      }
    }
  }

  function savePosition(player: Player) {
    if (
      player.url &&
      Number.isFinite(player.audio.currentTime) &&
      player.audio.currentTime > 0
    ) {
      positions.set(player.url, player.audio.currentTime)
    }
  }

  function cancelHandoff(player: Player) {
    player.handoffListeners?.abort()
    player.handoffListeners = null

    if (player.handoffTimer) {
      clearTimeout(player.handoffTimer)
      player.handoffTimer = null
    }
  }

  function ensureSlots(): Player[] {
    if (slots.length > 0) {
      return slots
    }

    for (let i = 0; i < SLOT_COUNT; i++) {
      const audio = createAudio()
      const listeners = new AbortController()
      const player: Player = {
        audio,
        url: null,
        fade: null,
        fadeTarget: null,
        listeners,
        loadListeners: null,
        handoffListeners: null,
        handoffTimer: null,
        isUnlocked: false,
        lastUsed: 0,
        playAttempt: 0,
      }

      audio.loop = false
      audio.preload = 'auto'
      audio.volume = 0
      // A missing theme song falls back to the next source
      audio.addEventListener(
        'error',
        () => {
          const failedUrl = player.url

          if (!failedUrl) {
            return
          }

          // A network hiccup while loading ahead says nothing about the
          // track, so it's tried again when its story shows
          if (failedUrl !== desiredUrl && audio.error?.code === NETWORK_ERROR) {
            player.url = null
            player.loadListeners?.abort()
            player.loadListeners = null

            return
          }

          if (player.fade) {
            clearInterval(player.fade)
            player.fade = null
            player.fadeTarget = null
          }

          cancelHandoff(player)
          player.playAttempt++
          player.url = null
          player.loadListeners?.abort()
          player.loadListeners = null
          onFailed(failedUrl)
        },
        { signal: listeners.signal },
      )
      audio.addEventListener(
        'ended',
        () => {
          if (player.url && player.url === desiredUrl && desiredPlaying) {
            onEnded(player.url)
          }
        },
        { signal: listeners.signal },
      )
      slots.push(player)
    }

    return slots
  }

  function loadTrack(player: Player, url: string) {
    savePosition(player)
    cancelHandoff(player)
    player.playAttempt++

    if (player.fade) {
      clearInterval(player.fade)
      player.fade = null
      player.fadeTarget = null
    }

    player.loadListeners?.abort()
    player.loadListeners = null

    if (!player.audio.paused) {
      player.audio.pause()
    }

    player.audio.volume = 0
    player.url = url
    player.audio.src = url

    const resumeAt = positions.get(url) ?? 0

    if (resumeAt > 0) {
      const loadListeners = new AbortController()

      let attempts = 0

      const clearSeekListeners = () => {
        loadListeners.abort()

        if (player.loadListeners === loadListeners) {
          player.loadListeners = null
        }
      }
      const trySeek = () => {
        if (player.url !== url) {
          clearSeekListeners()

          return
        }

        const duration = player.audio.duration

        if (Number.isFinite(duration) && resumeAt >= duration - 0.5) {
          clearSeekListeners()

          return
        }

        if (!player.audio.paused && player.audio.currentTime > 2) {
          clearSeekListeners()

          return
        }

        if (!canSeekTo(player.audio, resumeAt)) {
          attempts++

          if (attempts >= MAX_SEEK_ATTEMPTS) {
            clearSeekListeners()
          }

          return
        }

        try {
          player.audio.currentTime = resumeAt
        } catch {}

        if (Math.abs(player.audio.currentTime - resumeAt) <= 1) {
          clearSeekListeners()

          return
        }

        attempts++

        if (attempts >= MAX_SEEK_ATTEMPTS) {
          clearSeekListeners()
        }
      }

      player.loadListeners = loadListeners

      for (const event of [
        'loadedmetadata',
        'durationchange',
        'canplay',
        'progress',
      ]) {
        player.audio.addEventListener(event, trySeek, {
          signal: loadListeners.signal,
        })
      }

      if (player.audio.readyState >= 1) {
        trySeek()
      }
    }
  }

  function stopOtherSlots(keep: Player | null) {
    for (const slot of slots) {
      if (slot === keep) {
        continue
      }

      cancelHandoff(slot)

      if (shouldFadeOut(slot)) {
        slot.playAttempt++
        fadeTo(slot, 0, () => {
          savePosition(slot)
          slot.audio.pause()
          loadNext()
        })
      }
    }
  }

  // Never takes the playing slot, nor one still fading out or about to start
  function loadNext() {
    if (
      !desiredPlaying ||
      !nextUrl ||
      slots.some((slot) => slot.url === nextUrl)
    ) {
      return
    }

    const spare = slots.find(
      (slot) =>
        (slot.url === null || slot.url !== desiredUrl) &&
        slot.audio.paused &&
        !slot.fade &&
        !slot.handoffListeners,
    )

    if (spare) {
      loadTrack(spare, nextUrl)
    }
  }

  function preload(next: string | null) {
    nextUrl = next
    loadNext()
  }

  function startSlotPlay(
    player: Player,
    url: string,
    { forcePlay = false }: { forcePlay?: boolean } = {},
  ) {
    cancelHandoff(player)
    player.lastUsed = ++useOrder

    if (player.url !== url) {
      loadTrack(player, url)
    }

    onPlay()

    if (forcePlay || player.audio.paused) {
      const attempt = ++player.playAttempt

      Promise.resolve(player.audio.play()).catch((error: unknown) => {
        if (
          desiredPlaying &&
          desiredUrl === url &&
          player.url === url &&
          player.playAttempt === attempt &&
          error instanceof DOMException &&
          error.name === 'NotAllowedError'
        ) {
          onBlocked()
        }
      })
    }

    if (!(
      !player.audio.paused &&
      player.fade !== null &&
      player.fadeTarget === volume
    )) {
      fadeTo(player, volume)
    }
  }

  function sync(current: string | null, isPlaying: boolean) {
    desiredUrl = current
    desiredPlaying = isPlaying

    if (!isPlaying || !current) {
      stopOtherSlots(null)

      return
    }

    const allSlots = ensureSlots()
    const existing = allSlots.find((slot) => slot.url === current)
    const hasOutgoing = allSlots.some(
      (slot) => slot.url !== current && !slot.audio.paused,
    )

    if (
      !hasOutgoing ||
      (existing && (!existing.audio.paused || existing.audio.readyState >= 2))
    ) {
      const player = pickPlayerSlot(allSlots, current)

      stopOtherSlots(player)
      startSlotPlay(player, current)

      return
    }

    const player = pickPlayerSlot(allSlots, current)

    for (const slot of allSlots) {
      if (slot !== player) {
        cancelHandoff(slot)
      }
    }

    if (player.url !== current) {
      cancelHandoff(player)
      loadTrack(player, current)
    }

    if (!player.handoffListeners) {
      const handoffListeners = new AbortController()
      const commit = () => {
        if (handoffListeners.signal.aborted) {
          return
        }

        cancelHandoff(player)

        if (
          desiredPlaying &&
          desiredUrl === current &&
          player.url === current
        ) {
          stopOtherSlots(player)
          startSlotPlay(player, current)
        }
      }

      player.handoffListeners = handoffListeners
      player.audio.addEventListener('canplay', commit, {
        once: true,
        signal: handoffListeners.signal,
      })
      player.handoffTimer = setTimeout(commit, HANDOFF_TIMEOUT_MS)

      if (player.audio.readyState >= 2) {
        commit()
      }
    }
  }

  function unlock(current: string | null) {
    const allSlots = ensureSlots()
    const active = current ? pickPlayerSlot(allSlots, current) : null
    const hasOtherPlaying = allSlots.some(
      (slot) => slot !== active && !slot.audio.paused,
    )

    for (const slot of allSlots) {
      if (slot === active && current) {
        slot.isUnlocked = true

        if (hasOtherPlaying && slot.handoffListeners) {
          Promise.resolve(slot.audio.play()).catch(() => {})
          slot.audio.pause()
        } else {
          desiredUrl = current
          desiredPlaying = true
          startSlotPlay(slot, current, { forcePlay: true })
        }
      } else if (!slot.isUnlocked) {
        slot.isUnlocked = true

        if (!slot.url) {
          slot.audio.src = SILENT_AUDIO
        }

        Promise.resolve(slot.audio.play()).catch(() => {})
        slot.audio.pause()
      }
    }
  }

  function dispose() {
    desiredUrl = null
    desiredPlaying = false
    nextUrl = null

    for (const player of slots) {
      const { audio, fade, listeners, loadListeners } = player

      cancelHandoff(player)
      player.playAttempt++

      if (fade) {
        clearInterval(fade)
      }

      loadListeners?.abort()
      // Emptying the source isn't the track failing
      listeners.abort()
      audio.pause()
      // Stops the download too
      audio.removeAttribute('src')
      audio.load()
    }

    slots.length = 0
    positions.clear()
    onDispose()
  }

  return {
    sync,
    unlock,
    preload,
    dispose,
    setVolume,
    getSlots: () => slots,
  }
}

// Plays the first of the story's sources that loads, fading between tracks
// across a small pool of elements. Each track picks up where it left off. A
// story without any keeps the last track playing.
export default function useStoryMusic({
  sources,
  fallbackSources = [],
  upcoming = [],
  volume = VOLUME,
  isPlaying,
  onBlocked,
}: Options) {
  const controllerRef = useRef<StoryMusicController | null>(null)
  const onBlockedRef = useRef(onBlocked)
  const [failed, setFailed] = useState<string[]>([])
  const [lastEnded, setLastEnded] = useState<string | null>(null)
  // What the stories with music played, latest first
  const [recent, setRecent] = useState<string[][]>([])
  const key = sources.join()
  // The list that `lastEnded` is a place in
  const [placeKey, setPlaceKey] = useState(key)

  // A story with other music starts on its own first track
  if (sources.length && placeKey !== key) {
    setPlaceKey(key)
    setLastEnded(null)
  }

  if (
    sources.some((url) => !failed.includes(url)) &&
    recent[0]?.join() !== key
  ) {
    setRecent([sources, ...recent.filter((list) => list.join() !== key)])
  }

  const track = getNextMusicSource(
    getMusicQueue(sources, recent, fallbackSources),
    failed,
    lastEnded,
  )
  const next =
    upcoming
      .map((list) => getNextMusicSource(list, failed, null))
      .find((url) => url !== null && url !== track) ?? null

  useEffect(() => {
    onBlockedRef.current = onBlocked
  }, [onBlocked])

  const getController = useCallback(() => {
    controllerRef.current ??= createStoryMusicController({
      onBlocked: () => onBlockedRef.current(),
      onFailed: (failedUrl) =>
        setFailed((prev) =>
          prev.includes(failedUrl) ? prev : [...prev, failedUrl],
        ),
      onEnded: setLastEnded,
    })

    return controllerRef.current
  }, [])
  // Called from the click that turns the sound on. Browsers only let audio
  // start on a click, and Safari remembers it per element, so every pool slot
  // is started here without fetching every track up front.
  const unlock = useCallback(() => {
    getController().unlock(track)
  }, [track, getController])

  useEffect(() => {
    getController().setVolume(volume)
  }, [volume, getController])

  useEffect(() => {
    getController().sync(track, isPlaying)
  }, [track, isPlaying, getController])

  // After the sync, so the playing track has its slot first
  useEffect(() => {
    getController().preload(next)
  }, [next, track, isPlaying, getController])

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose()
      controllerRef.current = null
    }
  }, [])

  // On to the next source, as when the track ends
  const skip = useCallback(() => setLastEnded(track), [track])

  return { unlock, track, skip }
}

export function pickPlayerSlot<
  T extends Pick<Player, 'url' | 'audio' | 'fade' | 'lastUsed'>,
>(slots: T[], url: string): T {
  const existing = slots.find((slot) => slot.url === url)

  if (existing) {
    return existing
  }

  const unused = slots.find((slot) => slot.url === null)

  if (unused) {
    return unused
  }

  const idle = slots.filter((slot) => slot.audio.paused && !slot.fade)
  const candidates = idle.length ? idle : slots

  return candidates.reduce((best, slot) => {
    if (slot.lastUsed !== best.lastUsed) {
      return slot.lastUsed < best.lastUsed ? slot : best
    }

    return slot.audio.volume < best.audio.volume ? slot : best
  })
}

export function shouldFadeOut(player: Pick<Player, 'audio' | 'fade'>): boolean {
  return (
    !player.audio.paused ||
    !!player.fade ||
    (player.audio.volume > 0 && canControlVolume(player.audio))
  )
}

// iOS ignores writes to `audio.volume`, leaving it at 1
function canControlVolume(audio: HTMLAudioElement): boolean {
  const before = audio.volume
  const probe = before > 0.5 ? before - 0.01 : before + 0.01

  audio.volume = probe

  const changed = Math.abs(audio.volume - before) > 0.001

  audio.volume = before

  return changed
}

export function fadeTo(
  player: Pick<Player, 'audio' | 'fade'> & { fadeTarget?: number | null },
  target: number,
  onDone?: () => void,
) {
  if (player.fade) {
    clearInterval(player.fade)
    player.fade = null
    player.fadeTarget = null
  }

  const from = player.audio.volume

  if (Math.abs(from - target) < 0.001 || !canControlVolume(player.audio)) {
    player.audio.volume = target
    player.fadeTarget = null
    onDone?.()

    return
  }

  const start = performance.now()
  const fade = setInterval(() => {
    const progress = Math.min((performance.now() - start) / FADE_DURATION, 1)

    player.audio.volume = from + (target - from) * progress

    if (progress === 1) {
      clearInterval(fade)
      player.fade = null
      player.fadeTarget = null
      onDone?.()
    }
  }, FADE_STEP)

  player.fade = fade
  player.fadeTarget = target
}
