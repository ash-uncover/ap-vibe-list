import { useState, type ClipboardEvent, type FormEvent } from 'react'
import { useAuth } from './AuthContext'
import { REPO_KEY, TOKEN_CREATE_URL, TOKEN_SCOPES } from '../config'

export function LoginScreen() {
  const { login, loginDemo, status, error } = useAuth()
  const [repo, setRepo] = useState(() => localStorage.getItem(REPO_KEY) ?? '')
  const [token, setToken] = useState('')
  const busy = status === 'validating'

  const canSubmit = Boolean(repo.trim() && token.trim())

  function submit(e: FormEvent) {
    e.preventDefault()
    if (canSubmit) login(token.trim(), repo.trim())
  }

  function onPasteToken(e: ClipboardEvent<HTMLInputElement>) {
    if (busy) return
    const pasted = e.clipboardData.getData('text').trim()
    if (!pasted) return
    e.preventDefault()
    setToken(pasted)
    // Only auto-submit when the data repo is already filled (e.g. remembered).
    if (repo.trim()) login(pasted, repo.trim())
  }

  return (
    <div className="login">
      <form className="box login__box" onSubmit={submit}>
        <h1 className="login__title">Sign in</h1>
        <p className="login__subtitle">
          Choose a GitHub repository to hold your shopping data and authenticate with a personal
          access token that can access it.
        </p>

        <label className="field">
          <span className="field__label">Data repository</span>
          <input
            className="input"
            type="text"
            id="repo"
            name="repo"
            autoComplete="off"
            autoFocus={!repo}
            placeholder="owner/name or https://github.com/owner/name"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            disabled={busy}
          />
        </label>

        <label className="field">
          <span className="field__label">Personal access token</span>
          <input
            className="input"
            type="password"
            id="token"
            name="token"
            autoComplete="off"
            autoFocus={Boolean(repo)}
            placeholder="Paste a token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            onPaste={onPasteToken}
            disabled={busy}
          />
        </label>

        {error && <p className="flash flash--error">{error}</p>}

        <button className="btn btn--primary btn--block" disabled={busy || !canSubmit}>
          {busy ? 'Validating…' : 'Sign in'}
        </button>

        {import.meta.env.DEV && (
          <button
            type="button"
            className="btn btn--block"
            onClick={loginDemo}
            disabled={busy}
          >
            Continue in demo mode (local)
          </button>
        )}

        <p className="login__hint">
          The token needs access to the contents of the data repository — a classic token with
          the <code>{TOKEN_SCOPES.join(', ')}</code> scope works for private and public repos
          (public-only users can narrow it to <code>public_repo</code>).{' '}
          <a href={TOKEN_CREATE_URL} target="_blank" rel="noreferrer">
            Create a token ↗
          </a>
        </p>
      </form>
    </div>
  )
}
