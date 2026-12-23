import { Suspense, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { Shell } from './components/Shell'
import { ErrorNote, Spinner } from './components/ui'
import { lazyPart } from './lib/lazyPart'
import { useMeta } from './lib/queries'
import { Apps } from './pages/Apps'
import { Home } from './pages/Home'
import { UpdatesPage } from './pages/Updates'

// the charts library is only needed on the System and Downloads pages
const SystemDashboard = lazyPart(() => import('./pages/SystemDashboard').then((m) => m.SystemDashboard))
const Downloads = lazyPart(() => import('./pages/Downloads').then((m) => m.Downloads))

const notFound = (
  <div className="py-20 text-center">
    <h1 className="text-2xl font-bold">This page does not exist</h1>
    <a href="/" className="mt-3 inline-block text-accent hover:underline">
      Back home
    </a>
  </div>
)

export function App() {
  const meta = useMeta()
  // the admin's pages do not exist for another user; while meta loads, the page waits with its queries off
  const adminOnly = (page: ReactNode) => (meta.data && !meta.data.admin ? notFound : page)
  return (
    <BrowserRouter>
      <Shell>
        {/* without it no page knows who is signed in: their queries stay off, so the reason shows here, not as empty cards */}
        {meta.error && !meta.data ? (
          <div className="py-20 text-center">
            <h1 className="text-2xl font-bold">The dashboard could not start</h1>
            <ErrorNote error={meta.error} />
          </div>
        ) : (
          <Suspense fallback={<Spinner />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/system" element={adminOnly(<SystemDashboard />)} />
              <Route path="/apps" element={<Apps />} />
              <Route path="/updates" element={adminOnly(<UpdatesPage />)} />
              <Route path="/downloads" element={<Downloads />} />
              <Route path="*" element={notFound} />
            </Routes>
          </Suspense>
        )}
      </Shell>
    </BrowserRouter>
  )
}
