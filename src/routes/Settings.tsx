import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PageHead } from '../components/ui'

export function Settings() {
  const {
    dataRepo,
    repos,
    writeAccess,
    addRepo,
    switchRepo,
    removeRepo,
    updateToken,
    logout,
  } = useAuth()

  const [newRepo, setNewRepo] = useState('')
  const [repoBusy, setRepoBusy] = useState<string | null>(null) // repo name or '__add__'
  const [repoError, setRepoError] = useState<string | null>(null)

  const [tokenValue, setTokenValue] = useState('')
  const [tokenBusy, setTokenBusy] = useState(false)
  const [tokenMsg, setTokenMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const activeName = dataRepo ? `${dataRepo.owner}/${dataRepo.repo}` : null

  async function onAdd() {
    const input = newRepo.trim()
    if (!input) return
    setRepoBusy('__add__')
    setRepoError(null)
    const res = await addRepo(input)
    setRepoBusy(null)
    if (res.ok) setNewRepo('')
    else setRepoError(res.error ?? 'Could not add the repository.')
  }

  async function onSwitch(name: string) {
    setRepoBusy(name)
    setRepoError(null)
    const res = await switchRepo(name)
    setRepoBusy(null)
    if (!res.ok) setRepoError(res.error ?? 'Could not switch repository.')
  }

  function onRemove(name: string) {
    const active = name === activeName
    const msg = active
      ? `Remove “${name}”? It is the active dataset — you'll switch to another saved repo (or be signed out if none remain).`
      : `Remove “${name}” from your saved repositories?`
    if (confirm(msg)) removeRepo(name)
  }

  async function onUpdateToken() {
    const input = tokenValue.trim()
    if (!input) return
    setTokenBusy(true)
    setTokenMsg(null)
    const res = await updateToken(input)
    setTokenBusy(false)
    if (res.ok) {
      setTokenValue('')
      setTokenMsg({ ok: true, text: 'Token updated.' })
    } else {
      setTokenMsg({ ok: false, text: res.error ?? 'Could not update the token.' })
    }
  }

  // Demo mode has no real repo/token to manage.
  if (!dataRepo) {
    return (
      <div className="stack">
        <PageHead title="Settings" />
        <div className="box">
          <div className="box__body">
            <p className="muted">
              You're in <strong>demo mode</strong> — data lives in this browser only, so there's
              no repository or token to manage.
            </p>
          </div>
        </div>
        <div className="actions">
          <button className="btn btn--danger" onClick={logout}>
            Leave demo mode
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <PageHead title="Settings" />

      <section className="box">
        <div className="box__header">
          <h2 className="box__title">Data repositories</h2>
        </div>
        <div className="box__body">
          <p className="muted">
            Switch which GitHub repository the app reads and writes. The active dataset is{' '}
            <strong>{activeName}</strong> ({writeAccess ? 'read / write' : 'read-only'}).
          </p>

          <ul className="rows">
            {repos.map((name) => {
              const active = name === activeName
              const busy = repoBusy === name
              return (
                <li key={name}>
                  <div className="label-row">
                    <div className="label-row__top">
                      <span className="label-row__name">{name}</span>
                      {active && <span className="badge badge--green">Active</span>}
                    </div>
                    <div className="label-row__actions">
                      {!active && (
                        <button
                          className="btn btn--sm btn--primary"
                          onClick={() => onSwitch(name)}
                          disabled={busy || repoBusy !== null}
                        >
                          {busy ? 'Switching…' : 'Switch'}
                        </button>
                      )}
                      <button
                        className="btn btn--sm btn--danger-ghost"
                        onClick={() => onRemove(name)}
                        disabled={repoBusy !== null}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>

          <label className="field">
            <span className="field__label">Add a repository</span>
            <input
              className="input"
              type="text"
              placeholder="owner/name or https://github.com/owner/name"
              value={newRepo}
              onChange={(e) => setNewRepo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAdd()
                }
              }}
              disabled={repoBusy !== null}
            />
          </label>
          <button
            className="btn btn--primary"
            onClick={onAdd}
            disabled={repoBusy !== null || !newRepo.trim()}
          >
            {repoBusy === '__add__' ? 'Adding…' : 'Add & switch'}
          </button>

          {repoError && <p className="flash flash--error">{repoError}</p>}
        </div>
      </section>

      <section className="box">
        <div className="box__header">
          <h2 className="box__title">Access token</h2>
        </div>
        <div className="box__body">
          <p className="muted">
            Replace the personal access token used for GitHub. It's validated against the active
            repository before being saved.
          </p>
          <label className="field">
            <span className="field__label">New personal access token</span>
            <input
              className="input"
              type="password"
              autoComplete="off"
              placeholder="Paste a new token"
              value={tokenValue}
              onChange={(e) => setTokenValue(e.target.value)}
              disabled={tokenBusy}
            />
          </label>
          <button
            className="btn btn--primary"
            onClick={onUpdateToken}
            disabled={tokenBusy || !tokenValue.trim()}
          >
            {tokenBusy ? 'Validating…' : 'Update token'}
          </button>
          {tokenMsg && (
            <p className={`flash ${tokenMsg.ok ? 'flash--success' : 'flash--error'}`}>{tokenMsg.text}</p>
          )}
        </div>
      </section>

      <div className="actions">
        <button className="btn btn--danger" onClick={logout}>
          Sign out
        </button>
      </div>
    </div>
  )
}
