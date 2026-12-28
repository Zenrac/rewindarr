// The language's name in itself, as "English (UK)" rather than "British
// English"
export function getLocaleName(code: string): string {
  const name = new Intl.DisplayNames(code, {
    type: 'language',
    languageDisplay: 'standard',
    style: 'short',
  }).of(code)

  return name ? name.charAt(0).toLocaleUpperCase(code) + name.slice(1) : code
}

export function getLanguageName(code: string, locale: string): string {
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(code) || /^und$/i.test(code)) {
    return code
  }

  try {
    return (
      new Intl.DisplayNames(locale, {
        type: 'language',
        languageDisplay: 'standard',
      }).of(code) ?? code
    )
  } catch (error) {
    if (error instanceof RangeError) return code

    throw error
  }
}
