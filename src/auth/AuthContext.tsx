import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { GitHubClient } from '../github/client'
import { DEMO_REPO, MockGitHubClient } from '../github/mockClient'
import type { GitHubError, Repo } from '../github/types'
import { apiBaseFor, parseRepoRef, REPO_KEY, STORAGE_KEY } from '../config'

type Status = 'idle' | 'validating' | 'authenticated' | 'error'

interface AuthState {
  token: string | null
  client: GitHubClient | null
  /** The data repository the app is connected to (null in demo mode / before login). */
  dataRepo: { owner: string; repo: string } | null
  repo: Repo | null
  writeAccess: boolean
  status: Status
  error: string | null
  /** True only during the initial validation of a session restored from storage. */
  initializing: boolean
  /** Connect with a PAT and a data-repository reference (URL or `owner/repo`). */
  login: (token: string, repoInput: string) => Promise<void>
  /** DEV-only: enter the app with a localStorage-backed mock instead of a real PAT. */
  loginDemo: () => void
  logout: () => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)
  const [dataRepo, setDataRepo] = useState<{ owner: string; repo: string } | null>(null)
  const [repo, setRepo] = useState<Repo | null>(null)
  const [demo, setDemo] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [initializing, setInitializing] = useState<boolean>(
    () => Boolean(localStorage.getItem(STORAGE_KEY)),
  )

  async function login(candidate: string, repoInput: string): Promise<void> {
    const ref = parseRepoRef(repoInput)
    if (!ref) {
      setStatus('error')
      setError('Enter a data repository as a GitHub URL or owner/name.')
      return
    }
    setStatus('validating')
    setError(null)
    try {
      const probe = new GitHubClient(candidate, apiBaseFor(ref.owner, ref.repo))
      const info = await probe.request<Repo>('')
      setToken(candidate)
      setDataRepo(ref)
      setRepo(info)
      setStatus('authenticated')
      localStorage.setItem(STORAGE_KEY, candidate)
      localStorage.setItem(REPO_KEY, `${ref.owner}/${ref.repo}`)
    } catch (e) {
      const err = e as GitHubError
      setToken(null)
      setDataRepo(null)
      setRepo(null)
      setStatus('error')
      setError(
        err.status === 401
          ? 'Invalid or expired token.'
          : err.status === 404
            ? 'Repository not found, or the token cannot see it.'
            : (err.message ?? 'Authentication failed.'),
      )
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(REPO_KEY)
    }
  }

  function loginDemo(): void {
    setDemo(true)
    setToken('demo')
    setDataRepo(null)
    setRepo(DEMO_REPO)
    setStatus('authenticated')
    setError(null)
    localStorage.setItem(STORAGE_KEY, 'demo')
  }

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    const savedRepo = localStorage.getItem(REPO_KEY)
    if (saved === 'demo') {
      loginDemo()
      setInitializing(false)
    } else if (saved && savedRepo) {
      login(saved, savedRepo).finally(() => setInitializing(false))
    } else {
      setInitializing(false)
    }
    // Intentionally run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function logout() {
    setToken(null)
    setDataRepo(null)
    setRepo(null)
    setDemo(false)
    setStatus('idle')
    setError(null)
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(REPO_KEY)
  }

  const client = useMemo(() => {
    if (!token) return null
    if (demo) return new MockGitHubClient()
    if (!dataRepo) return null
    return new GitHubClient(token, apiBaseFor(dataRepo.owner, dataRepo.repo))
  }, [token, demo, dataRepo])

  const value: AuthState = {
    token,
    client,
    dataRepo,
    repo,
    writeAccess: repo?.permissions?.push ?? false,
    status,
    error,
    initializing,
    login,
    loginDemo,
    logout,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
