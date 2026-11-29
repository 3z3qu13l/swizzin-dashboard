// This browser's saved choices (theme, glass, layout), read back by web/public/theme.js before the first paint.

/** Saves `value` under `key`, or removes the key for null. In a private window the choice lasts until the page closes. */
export function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // storage refused: nothing to keep
  }
}
