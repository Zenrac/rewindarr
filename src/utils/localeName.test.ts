import { describe, expect, it } from 'vitest'
import { getLanguageName } from './localeName'

describe('getLanguageName', () => {
  it('localizes ISO language codes', () => {
    expect(getLanguageName('jpn', 'fr')).toBe('japonais')
    expect(getLanguageName('fra', 'en-US')).toBe('French')
  })

  it('leaves names and unknown language tags unchanged', () => {
    expect(getLanguageName('Japanese', 'fr')).toBe('Japanese')
    expect(getLanguageName('und', 'fr')).toBe('und')
  })
})
