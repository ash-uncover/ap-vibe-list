import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError } from '../data/types'
import { DEFAULT_UNIT, newId, normalizeUnit, UNITS, type Ingredient, type Label, type Unit } from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { ErrorNote, Loading, PageHead, ReadOnlyBanner, CONFLICT_MSG } from '../components/ui'

export function IngredientEdit() {
  const { id } = useParams()
  const isNew = id === undefined
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // When reached from a recipe/list builder: where to go back to, and (optionally) a name
  // typed there to seed the form. On save we return there with the new id so the builder
  // attaches it. Only meaningful while creating a new ingredient.
  const returnTo = isNew ? params.get('returnTo') : null
  const { client, writeAccess } = useAuth()
  const { data, loading, error, reload, create, update, remove: removeIngredient } =
    useCollection('ingredients')
  const labels = useCollection('labels')

  const [name, setName] = useState(isNew ? (params.get('name') ?? '') : '')
  const [labelIds, setLabelIds] = useState<string[]>([])
  // Labels typed here that don't exist yet: staged locally, persisted to labels.json on save.
  const [pendingLabels, setPendingLabels] = useState<Label[]>([])
  const [defaultUnit, setDefaultUnit] = useState<Unit>(DEFAULT_UNIT)
  const [labelInput, setLabelInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const existing = !isNew && data ? data.find((i) => i.id === id) : undefined

  // id → label, across the committed catalog plus labels staged in this edit.
  const labelById = useMemo(() => {
    const m = new Map<string, Label>()
    for (const l of labels.data ?? []) m.set(l.id, l)
    for (const l of pendingLabels) m.set(l.id, l)
    return m
  }, [labels.data, pendingLabels])

  // Autocompletion source: catalog labels not already attached, filtered by what's typed.
  const suggestions = useMemo(() => {
    const attached = new Set(labelIds)
    const q = labelInput.trim().toLowerCase()
    return (labels.data ?? [])
      .filter((l) => !attached.has(l.id))
      .filter((l) => !q || l.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 12)
  }, [labels.data, labelIds, labelInput])

  function addLabelValue(value: string) {
    const label = value.trim()
    setLabelInput('')
    if (!label) return
    // Reuse an existing label (catalog or staged) matched case-insensitively; otherwise stage a new one.
    const match = [...(labels.data ?? []), ...pendingLabels].find(
      (l) => l.name.toLowerCase() === label.toLowerCase(),
    )
    const labelId = match?.id ?? newId()
    if (!match) setPendingLabels((p) => [...p, { id: labelId, name: label }])
    setLabelIds((ids) => (ids.includes(labelId) ? ids : [...ids, labelId]))
  }

  function removeLabel(labelId: string) {
    setLabelIds((ids) => ids.filter((x) => x !== labelId))
    setPendingLabels((p) => p.filter((l) => l.id !== labelId))
  }

  useEffect(() => {
    if (loaded || !data || labels.loading) return
    if (existing) {
      setName(existing.name)
      setDefaultUnit(normalizeUnit(existing.defaultUnit))
      if (existing.labelIds) {
        setLabelIds(existing.labelIds)
      } else {
        // Legacy ingredient stored free-text `labels`: resolve names to catalog ids, staging
        // any not in the catalog so saving migrates this ingredient to the id-based shape.
        const legacy = (existing as { labels?: string[] }).labels ?? []
        const byName = new Map((labels.data ?? []).map((l) => [l.name.toLowerCase(), l] as const))
        const ids: string[] = []
        const staged: Label[] = []
        for (const nm of legacy) {
          const found = byName.get(nm.toLowerCase())
          if (found) {
            ids.push(found.id)
          } else {
            const newLabelId = newId()
            staged.push({ id: newLabelId, name: nm })
            ids.push(newLabelId)
          }
        }
        setLabelIds(ids)
        if (staged.length > 0) setPendingLabels(staged)
      }
    }
    setLoaded(true)
  }, [data, existing, loaded, labels.loading, labels.data])

  function addLabel() {
    addLabelValue(labelInput)
  }

  function onLabelKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addLabel()
    }
  }

  async function save() {
    if (!client || !data) return
    const trimmed = name.trim()
    if (!trimmed) return
    setBusy(true)
    setSaveError(null)
    try {
      // Persist any labels created during this edit before referencing them.
      if (pendingLabels.length > 0) {
        const existingIds = new Set((labels.data ?? []).map((l) => l.id))
        const nextLabels = [
          ...(labels.data ?? []),
          ...pendingLabels.filter((l) => !existingIds.has(l.id)),
        ]
        await labels.replace(
          nextLabels,
          labels.data ?? [],
          `Add label${pendingLabels.length > 1 ? 's' : ''}: ${pendingLabels.map((l) => l.name).join(', ')}`,
        )
        setPendingLabels([])
      }
      const next: Ingredient = {
        id: existing?.id ?? newId(),
        name: trimmed,
        labelIds,
        defaultUnit,
      }
      if (existing) {
        await update(next, existing, `Update ingredient: ${trimmed}`)
      } else {
        await create(next, `Add ingredient: ${trimmed}`)
      }
      // Returning to a builder: hand back the new id so it attaches the item; otherwise go
      // to the ingredients list as usual.
      navigate(returnTo ? `${returnTo}?created=${next.id}` : '/ingredients')
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Save failed.'))
      setBusy(false)
    }
  }

  async function remove() {
    if (!client || !data || !existing) return
    if (!confirm(`Delete “${existing.name}”?`)) return
    setBusy(true)
    setSaveError(null)
    try {
      await removeIngredient(existing.id, existing, `Delete ingredient: ${existing.name}`)
      navigate('/ingredients')
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Delete failed.'))
      setBusy(false)
    }
  }

  if (loading || labels.loading) return <Loading />
  if (error) return <ErrorNote error={error} onRetry={reload} />
  if (!isNew && data && !existing) {
    return <ErrorNote error="This ingredient no longer exists." />
  }

  return (
    <div className="stack">
      <PageHead title={isNew ? 'New ingredient' : 'Edit ingredient'} />
      <ReadOnlyBanner />

      <div className="box">
        <div className="box__body">
          <label className="field">
            <span className="field__label">Name</span>
            <input
              className="input"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Olive oil"
            />
          </label>

          <label className="field">
            <span className="field__label">Default unit</span>
            <select
              className="input"
              value={defaultUnit}
              onChange={(e) => setDefaultUnit(e.target.value as Unit)}
            >
              {UNITS.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>

          <div className="field">
            <span className="field__label">Labels</span>
            {labelIds.length > 0 && (
              <div className="chips">
                {labelIds.map((lid) => (
                  <button
                    key={lid}
                    className="chip chip--removable"
                    onClick={() => removeLabel(lid)}
                  >
                    {labelById.get(lid)?.name ?? '…'} <span aria-hidden>✕</span>
                  </button>
                ))}
              </div>
            )}
            <div className="row">
              <input
                className="input"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                onKeyDown={onLabelKey}
                placeholder="Add a label (e.g. Dairy) and press Enter"
              />
              <button className="btn btn--sm" onClick={addLabel} disabled={!labelInput.trim()}>
                Add
              </button>
            </div>

            {suggestions.length > 0 && (
              <div className="chips chips--suggest">
                {suggestions.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="chip chip--add"
                    onClick={() => addLabelValue(l.name)}
                  >
                    + {l.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {saveError && <p className="flash flash--error">{saveError}</p>}
        </div>
      </div>

      <div className="actions">
        <button
          className="btn btn--primary"
          onClick={save}
          disabled={!writeAccess || busy || !name.trim()}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          className="btn"
          onClick={() => (returnTo ? navigate(`${returnTo}?created=`) : navigate(-1))}
          disabled={busy}
        >
          Cancel
        </button>
        {!isNew && (
          <button
            className="btn btn--danger"
            onClick={remove}
            disabled={!writeAccess || busy}
            title={writeAccess ? undefined : 'Read-only token'}
          >
            Delete
          </button>
        )}
      </div>
    </div>
  )
}
