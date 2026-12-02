/**
 * Two distinct repository identities:
 *
 *  • The **app repo** — where this app is deployed from. Resolved automatically (below), it
 *    drives hosting only: the router basename, Vite `base`, and the localStorage namespace. A
 *    repo copied from this template needs no edits here.
 *  • The **data repo** — where the app's collections live. Chosen by the user on the login
 *    screen and remembered in localStorage, so different users can work on different datasets.
 *    Its GitHub API base is built at runtime (see `apiBaseFor`); it is never hardcoded.
 *
 * App-repo resolution order:
 *   1. Build time: `__APP_REPO__` is baked in from GITHUB_REPOSITORY (GitHub Actions) or
 *      the git remote (local dev) — see vite.config.ts.
 *   2. Runtime fallback: parse https://<owner>.github.io/<repo>/ from the URL.
 */
function resolveRepo(): { owner: string; repo: string } {
  if (typeof __APP_REPO__ === 'string' && __APP_REPO__.includes('/')) {
    const [owner, repo] = __APP_REPO__.split('/')
    return { owner, repo }
  }
  const host = location.hostname
  const segment = location.pathname.split('/').filter(Boolean)[0]
  if (host.endsWith('.github.io') && segment) {
    return { owner: host.slice(0, -'.github.io'.length), repo: segment }
  }
  throw new Error('Unable to resolve the GitHub repository for this app.')
}

export const REPO = resolveRepo()

/** Router basename / asset base — comes from Vite `base`, which is also app-repo-derived. */
export const BASE_PATH = import.meta.env.BASE_URL

/** Repo-scoped GitHub REST API root for an arbitrary (data) repo. */
export function apiBaseFor(owner: string, repo: string): string {
  return `https://api.github.com/repos/${owner}/${repo}`
}

/**
 * localStorage keys, namespaced by the **app** repo (Pages deployments share one origin).
 * STORAGE_KEY holds the PAT (or the `demo` sentinel); REPO_KEY holds the selected data repo
 * as `owner/name`. STORAGE_KEY keeps its `:pat` suffix so the demo mock and drafts can derive a
 * stable namespace from it.
 */
export const STORAGE_KEY = `${REPO.owner}/${REPO.repo}:pat`
export const REPO_KEY = `${REPO.owner}/${REPO.repo}:repo`
/** JSON array of saved data repos (`owner/name`) the user can switch between. */
export const REPOS_KEY = `${REPO.owner}/${REPO.repo}:repos`

/**
 * Parse a user-entered data-repository reference into `{ owner, repo }`. Accepts a bare
 * `owner/repo`, a `https://github.com/owner/repo(.git)(/…)` URL, or `git@github.com:owner/repo`.
 * Returns null when it can't find an owner and repo.
 */
export function parseRepoRef(input: string): { owner: string; repo: string } | null {
  let s = input.trim()
  if (!s) return null
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, '')
  s = s.replace(/^git@github\.com:/i, '')
  s = s.replace(/\.git$/i, '')
  const parts = s.split('/').filter(Boolean)
  if (parts.length < 2) return null
  const [owner, repo] = parts
  return owner && repo ? { owner, repo } : null
}

/**
 * Classic-token scopes for the contents read/write this app does. The data repo is chosen at
 * runtime, so its visibility isn't known here — default to `repo`, which covers both public and
 * private repositories. (A user who only ever points at public data repos can narrow this to
 * `public_repo`.)
 */
export const TOKEN_SCOPES: readonly string[] = ['repo']

/** GitHub classic-token creation URL, with the required scopes and a description preselected. */
export const TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new' +
  `?description=${encodeURIComponent(REPO.repo)}` +
  `&scopes=${TOKEN_SCOPES.join(',')}`
