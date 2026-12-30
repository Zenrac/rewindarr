'use client'

import { Children, ReactNode, useLayoutEffect, useRef, useState } from 'react'

// As many cards as the row holds, the last place saying how many are left
export default function FitList({
  children,
  className,
  extra = 0,
}: {
  children: ReactNode
  className: string
  // Items left out before reaching this list
  extra?: number
}) {
  const ref = useRef<HTMLUListElement>(null)
  // Kept for when only the tile is left to show
  const cardWidth = useRef(28)
  // Everything is rendered until measured, so there is a card to measure
  const [fit, setFit] = useState({ max: Infinity, width: 28 })
  const items = Children.toArray(children)

  useLayoutEffect(() => {
    const list = ref.current

    if (!list) return

    const measure = () => {
      const card = list.querySelector<HTMLElement>(
        ':scope > li:not([data-more])',
      )

      if (card?.offsetWidth) cardWidth.current = card.offsetWidth

      if (!list.clientWidth) return

      const width = cardWidth.current
      const gap = parseFloat(getComputedStyle(list).columnGap) || 0
      const max = Math.max(
        1,
        Math.floor((list.clientWidth + gap) / (width + gap)),
      )

      setFit((current) =>
        current.max === max && current.width === width
          ? current
          : { max, width },
      )
    }

    measure()

    const observer = new ResizeObserver(measure)

    observer.observe(list)

    return () => observer.disconnect()
  }, [items.length])

  const needed = items.length + (extra > 0 ? 1 : 0)
  const shown = needed > fit.max ? Math.max(fit.max - 1, 0) : items.length
  const left = items.length - shown + extra

  return (
    <ul ref={ref} className={className}>
      {items.slice(0, shown)}
      {left > 0 && (
        <li
          data-more
          className='flex aspect-[2/3] shrink-0 items-center justify-center rounded bg-white/10 text-xs font-medium'
          style={{ width: fit.width }}
        >
          {`+${left}`}
        </li>
      )}
    </ul>
  )
}
