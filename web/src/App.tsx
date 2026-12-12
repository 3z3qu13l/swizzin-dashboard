import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { Shell } from './components/Shell'
import { Spinner } from './components/ui'
import { useMeta } from './lib/queries'
import { Apps } from './pages/Apps'
import { Home } from './pages/Home'
import { UpdatesPage } from './pages/Updates'

// the charts library is only needed on the System and Downloads pages
const SystemDashboard = lazy(() => import('./pages/SystemDashboard').then((m) => ({ default: m.SystemDashboard })))
const Downloads = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.Downloads })))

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
      </Shell>
    </BrowserRouter>
  )
}
