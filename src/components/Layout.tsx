import { useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { useData } from '../data/DataServiceContext'
import { BottomNav } from './BottomNav'
import { RemoteChangeToast } from './RemoteChangeToast'

export function Layout() {
  const { client, writeAccess, dataRepo } = useAuth()
  const data = useData()
  const { pathname } = useLocation()

  // On every navigation, let the data service cheaply revalidate (it checks the repo head and
  // refreshes any cached collection that moved; an unchanged head is a no-op served from cache).
  useEffect(() => {
    if (!client) return
    data.revalidate()
  }, [client, pathname, data])

  // On connecting to a (real) data repo with write access, create any missing collection files
  // as empty lists so a brand-new repo is set up. Re-runs when the repo or token changes.
  useEffect(() => {
    if (!client || !dataRepo) return
    data.initialize(writeAccess)
  }, [client, dataRepo, writeAccess, data])

  return (
    <>
      <header className="app-header">
        <div className="app-header__inner">
          <Link to="/" className="app-header__brand">
            <span className="app-header__mark" aria-hidden>
              🛒
            </span>
            <span className="app-header__name">Shopping</span>
          </Link>

          <div className="app-header__right">
            <Link to="/settings" className="btn btn--default btn--sm" aria-label="Settings">
              ⚙ Settings
            </Link>
          </div>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>

      <RemoteChangeToast />
      <BottomNav />
    </>
  )
}
