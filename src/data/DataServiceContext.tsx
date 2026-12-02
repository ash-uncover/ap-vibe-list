import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { GithubDataService } from './GithubDataService'
import type { DataService } from './types'

const DataServiceContext = createContext<DataService | null>(null)

/**
 * Provides the app-wide `DataService`. Today it is the GitHub-backed implementation, built
 * from the authenticated client (the real `GitHubClient`, or the `MockGitHubClient` in demo
 * mode). Swapping to another backend (e.g. REST) means constructing a different implementation
 * here — nothing else in the app changes.
 *
 * A fresh service (and therefore a fresh cache) is created whenever the client changes, so
 * logging out / switching tokens never serves stale data.
 */
export function DataServiceProvider({ children }: { children: ReactNode }) {
  const { client } = useAuth()
  const service = useMemo(() => (client ? new GithubDataService(client) : null), [client])
  return <DataServiceContext.Provider value={service}>{children}</DataServiceContext.Provider>
}

export function useData(): DataService {
  const ctx = useContext(DataServiceContext)
  if (!ctx) throw new Error('useData must be used within a DataServiceProvider (and after login)')
  return ctx
}
