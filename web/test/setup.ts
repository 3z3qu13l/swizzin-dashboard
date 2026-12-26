import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// jsdom has no layout: no media query matches, as on a phone
window.matchMedia = (media) => Object.assign(new EventTarget(), { matches: false, media, onchange: null, addListener: () => {}, removeListener: () => {} })

afterEach(cleanup)
