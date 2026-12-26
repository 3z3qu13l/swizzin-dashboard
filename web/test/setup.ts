import { cleanup } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, vi } from 'vitest'

// jsdom has no layout: no media query matches, as on a phone
window.matchMedia = (media) => Object.assign(new EventTarget(), { matches: false, media, onchange: null, addListener: () => {}, removeListener: () => {} })

afterEach(cleanup)

// a chart needs sizes to draw: its options stand for it, for the tests to read
vi.mock('@/components/charts', () => ({ EChart: ({ option }: { option: object }) => createElement('output', { 'data-chart': JSON.stringify(option) }) }))
