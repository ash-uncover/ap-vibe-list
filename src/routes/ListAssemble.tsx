import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import {
  DEFAULT_UNIT,
  effectiveItems,
  migrateList,
  newId,
  normalizeItem,
  type Item,
  type ShoppingList,
} from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { ErrorNote, Loading, PageHead, ReadOnlyBanner } from '../components/ui'

/**
 * Create a new list: pick a name and a starting point (blank, a template, or a clone of a past
 * list), then "Create" brings the list into existence and drops you into the live, auto-saving
 * editor. All further editing happens there — there is no local draft here.
 */
export function ListAssemble() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const fromId = params.get('from')
  const { writeAccess } = useAuth()

  const lists = useCollection('lists')
  const templates = useCollection('templates')
  const ingredients = useCollection('ingredients')

  const byId = useMemo(
    () => new Map((ingredients.data ?? []).map((i) => [i.id, i] as const)),
    [ingredients.data],
  )
  const unitFor = (id: string) => byId.get(id)?.defaultUnit ?? DEFAULT_UNIT

  const defaultListName = () => `List - ${new Date().toLocaleDateString()}`

  const [name, setName] = useState(defaultListName())
  const [nameTouched, setNameTouched] = useState(false)
  const [choice, setChoice] = useState<'blank' | string>('blank') // 'blank' or a template id
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Clone source (when ?from=<id>): its still-unbought effective items.
  const clone = useMemo(() => {
    if (!fromId || !lists.data || !ingredients.data) return null
    const raw = lists.data.find((l) => l.id === fromId)
    if (!raw) return null
    const src = migrateList(raw, unitFor)
    const bought = new Set(src.bought)
    const items = effectiveItems(src.items, src.recipes).filter(
      (e) => !bought.has(`${e.ingredientId}|${e.unit}`),
    )
    return { name: `${src.name} (copy)`, items }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromId, lists.data, ingredients.data])

  // Prefill the name from the clone source once it resolves (unless the user typed one).
  const clonePrefilled = useRef(false)
  useEffect(() => {
    if (clone && !clonePrefilled.current && !nameTouched) {
      clonePrefilled.current = true
      setName(clone.name)
    }
  }, [clone, nameTouched])

  const templateList = templates.data ?? []

  function pickChoice(value: string) {
    setChoice(value)
    if (!nameTouched) {
      const t = templateList.find((x) => x.id === value)
      setName(t ? `${t.name} - ${new Date().toLocaleDateString()}` : defaultListName())
    }
  }

  async function createList() {
    if (!lists.data) return
    setBusy(true)
    setError(null)
    try {
      let items: Item[] = []
      if (fromId && clone) {
        items = clone.items
      } else if (choice !== 'blank') {
        const t = templateList.find((x) => x.id === choice)
        items = (t?.items ?? []).map((r) => normalizeItem(r, unitFor(r.ingredientId)))
      }
      const list: ShoppingList = {
        id: newId(),
        name: name.trim() || defaultListName(),
        status: 'active',
        createdAt: new Date().toISOString(),
        items,
        recipes: [],
        bought: [],
      }
      await lists.create(list, `Create list: ${list.name}`)
      navigate(`/lists/${list.id}/edit`)
    } catch (e) {
      setError((e as GitHubError).message ?? 'Could not create the list.')
      setBusy(false)
    }
  }

  const anyLoading = lists.loading || templates.loading || ingredients.loading
  const anyError = lists.error || templates.error || ingredients.error
  if (anyLoading) return <Loading />
  if (anyError) {
    return (
      <ErrorNote
        error={anyError}
        onRetry={() => {
          lists.reload()
          templates.reload()
          ingredients.reload()
        }}
      />
    )
  }

  return (
    <div className="stack">
      <PageHead title="New list" />
      <ReadOnlyBanner />

      <div className="box">
        <div className="box__body">
          <label className="field">
            <span className="field__label">List name</span>
            <input
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setNameTouched(true)
              }}
              placeholder="e.g. Saturday shop"
            />
          </label>

          {fromId ? (
            <p className="muted">
              Copying the unbought items from{' '}
              <strong>{clone ? clone.name.replace(/ \(copy\)$/, '') : 'another list'}</strong>.
            </p>
          ) : (
            templateList.length > 0 && (
              <label className="field">
                <span className="field__label">Start from</span>
                <select
                  className="input"
                  value={choice}
                  onChange={(e) => pickChoice(e.target.value)}
                >
                  <option value="blank">Blank list</option>
                  {templateList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.items.length} items)
                    </option>
                  ))}
                </select>
              </label>
            )
          )}

          {error && <p className="flash flash--error">{error}</p>}
        </div>
      </div>

      <div className="actions">
        <button
          className="btn btn--primary"
          onClick={createList}
          disabled={!writeAccess || busy}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          {busy ? 'Creating…' : 'Create list'}
        </button>
        <button className="btn" onClick={() => navigate('/lists')} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}
