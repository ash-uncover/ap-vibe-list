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
import { apiBaseFor, parseRepoRef, REPO_KEY, REPOS_KEY, STORAGE_KEY } from '../config'

type Status = 'idle' | 'validating' | 'authenticated' | 'error'

/** Outcome of a settings action, so each screen can show its own inline feedback. */
export interface ActionResult {
  ok: boolean
  error?: string
}

interface AuthState {
  token: string | null
  client: GitHubClient | null
  /** The data repository the app is connected to (null in demo mode / before login). */
  dataRepo: { owner: string; repo: string } | null
  /** Saved data repos (`owner/name`) the user can switch between. */
  repos: string[]
  repo: Repo | null
  writeAccess: boolean
  status: Status
  error: string | null
  /** True only during the initial validation of a session restored from storage. */
  initializing: boolean
  /** Connect with a PAT and a data-repository reference (URL or `owner/repo`). */
  login: (token: string, repoInput: string) => Promise<void>
  /** Add a data repo to the saved list and switch to it (validates with the current token). */
  addRepo: (repoInput: string) => Promise<ActionResult>
  /** Make a saved repo the active one (re-validates with the current token). */
  switchRepo: (ownerName: string) => Promise<ActionResult>
  /** Forget a saved repo; if it was active, switch to another (or sign out if none remain). */
  removeRepo: (ownerName: string) => void
  /** Replace the PAT, validating it against the active repo first. */
  updateToken: (token: string) => Promise<ActionResult>
  /** DEV-only: enter the app with a localStorage-backed mock instead of a real PAT. */
  loginDemo: () => void
  logout: () => void
}

const AuthContext = createContext<AuthState | null>(null)

function readRepos(): string[] {
  try {
    const raw = localStorage.getItem(REPOS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const refName = (ref: { owner: string; repo: string }) => `${ref.owner}/${ref.repo}`

/** Probe a repo with a token; resolves to its metadata or throws a GitHubError. */
function probeRepo(token: string, ref: { owner: string; repo: string }): Promise<Repo> {
  return new GitHubClient(token, apiBaseFor(ref.owner, ref.repo)).request<Repo>('')
}

function messageFor(e: unknown): string {
  const err = e as GitHubError
  return err.status === 401
    ? 'Invalid or expired token.'
    : err.status === 404
      ? 'Repository not found, or the token cannot see it.'
      : (err.message ?? 'Request failed.')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)
  const [dataRepo, setDataRepo] = useState<{ owner: string; repo: string } | null>(null)
  const [repos, setRepos] = useState<string[]>([])
  const [repo, setRepo] = useState<Repo | null>(null)
  const [demo, setDemo] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [initializing, setInitializing] = useState<boolean>(
    () => Boolean(localStorage.getItem(STORAGE_KEY)),
  )

  function persistRepos(list: string[]): void {
    setRepos(list)
    localStorage.setItem(REPOS_KEY, JSON.stringify(list))
  }

  /** Mark `ref` active in state + storage, adding it to the saved list if new. */
  function activate(nextToken: string, ref: { owner: string; repo: string }, info: Repo): void {
    setToken(nextToken)
    setDataRepo(ref)
    setRepo(info)
    setStatus('authenticated')
    localStorage.setItem(STORAGE_KEY, nextToken)
    localStorage.setItem(REPO_KEY, refName(ref))
    const name = refName(ref)
    const existing = readRepos()
    persistRepos(existing.includes(name) ? existing : [...existing, name])
  }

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
      activate(candidate, ref, await probeRepo(candidate, ref))
    } catch (e) {
      setToken(null)
      setDataRepo(null)
      setRepo(null)
      setStatus('error')
      setError(messageFor(e))
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(REPO_KEY)
    }
  }

  async function addRepo(repoInput: string): Promise<ActionResult> {
    if (!token) return { ok: false, error: 'Not signed in.' }
    const ref = parseRepoRef(repoInput)
    if (!ref) return { ok: false, error: 'Enter a GitHub URL or owner/name.' }
    try {
      activate(token, ref, await probeRepo(token, ref))
      return { ok: true }
    } catch (e) {
      return { ok: false, error: messageFor(e) }
    }
  }

  async function switchRepo(ownerName: string): Promise<ActionResult> {
    if (!token) return { ok: false, error: 'Not signed in.' }
    const ref = parseRepoRef(ownerName)
    if (!ref) return { ok: false, error: 'Invalid repository.' }
    try {
      activate(token, ref, await probeRepo(token, ref))
      return { ok: true }
    } catch (e) {
      return { ok: false, error: messageFor(e) }
    }
  }

  function removeRepo(ownerName: string): void {
    const next = readRepos().filter((r) => r !== ownerName)
    persistRepos(next)
    if (dataRepo && refName(dataRepo) === ownerName) {
      if (next.length > 0) {
        void switchRepo(next[0])
      } else {
        logout()
      }
    }
  }

  async function updateToken(candidate: string): Promise<ActionResult> {
    const trimmed = candidate.trim()
    if (!trimmed) return { ok: false, error: 'Enter a token.' }
    if (!dataRepo) return { ok: false, error: 'No active repository to validate against.' }
    try {
      const info = await probeRepo(trimmed, dataRepo)
      setToken(trimmed)
      setRepo(info)
      localStorage.setItem(STORAGE_KEY, trimmed)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: messageFor(e) }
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
    setRepos(readRepos())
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
    // The saved repo list is kept so a later sign-in offers the same datasets.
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
    repos,
    repo,
    writeAccess: repo?.permissions?.push ?? false,
    status,
    error,
    initializing,
    login,
    addRepo,
    switchRepo,
    removeRepo,
    updateToken,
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
