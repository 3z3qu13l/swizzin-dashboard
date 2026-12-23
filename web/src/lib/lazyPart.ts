// Pages and cards loaded on demand, from files whose names change at each release.

import { lazy, type ComponentType } from 'react'
import { LoadFailed } from '@/components/ui'

/** React's lazy; a file that does not load leaves a message in place of that part, not a blank page. */
export const lazyPart = (load: () => Promise<ComponentType>) =>
  lazy(() =>
    load().then(
      (part) => ({ default: part }),
      () => ({ default: LoadFailed }),
    ),
  )
