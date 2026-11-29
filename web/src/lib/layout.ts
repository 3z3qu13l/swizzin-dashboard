// The page layout, picked in the theme menu and saved in this browser: Atelier (menu on the left)
// or Mosaïque (menu on top, each page a board of widgets in columns). theme.js applies it before paint.

import { useSyncExternalStore } from 'react'
import { save } from './storage'

export type Layout = 'atelier' | 'mosaique'

const root = () => document.documentElement

function subscribe(cb: () => void) {
  const o = new MutationObserver(cb)
  o.observe(root(), { attributes: true, attributeFilter: ['data-layout'] })
  return () => o.disconnect()
}

const read = (): Layout => (root().dataset.layout === 'mosaique' ? 'mosaique' : 'atelier')

/** The layout in use, updated when the theme menu changes it. */
export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, read)
}

/** Switches the layout and saves it for the next visit. */
export function setLayout(l: Layout) {
  root().dataset.layout = l
  save('swizdash-layout', l)
}
