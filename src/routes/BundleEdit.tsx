import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError, DATA_PATHS, removeOp, upsertOp } from '../github/data'
import { DEFAULT_UNIT, newId, normalizeItem, type Bundle, type BundleKind, type Ingredient, type Item } from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { IngredientPicker } from '../components/IngredientPicker'
import { ErrorNote, Loading, PageHead, ReadOnlyBanner, CONFLICT_MSG } from '../components/ui'
import { clearDraft, draftBundleKey, getDraft, setDraft } from '../storage/drafts'

interface Props {
  kind: BundleKind
}

interface BundleDraft {
  name: string
  items: Item[]
}

const COPY = {
  recipe: { path: DATA_PATHS.recipes, base: '/recipes', one: 'recipe' },
  template: { path: DATA_PATHS.templates, base: '/templates', one: 'template' },
} as const

export function BundleEdit({ kind }: Props) {
  const copy = COPY[kind]
  const { id } = useParams()
  const isNew = id === undefined
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { client, writeAccess } = useAuth()

  const bundles = useCollection<Bundle>(copy.path)
  const ingredients = useCollection<Ingredient>(DATA_PATHS.ingredients)

  // The route the item editor returns to when creating an ingredient from the picker.
  const selfPath = isNew ? `${copy.base}/new` : `${copy.base}/${id}`
  const draftKey = draftBundleKey(kind, id ?? 'new')
  // We only arrived back from the item editor if it set `created` (empty on cancel, the new
  // id on save). In that case restore the snapshotted draft instead of the server copy.
  const cameBack = params.has('created')
  const restored = cameBack ? getDraft<BundleDraft>(draftKey) : null

  const [name, setName] = useState(restored?.name ?? '')
  const [items, setItems] = useState<Item[]>(restored?.items ?? [])
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // When restored from a draft, don't overwrite it with the server copy.
  const [loaded, setLoaded] = useState(restored != null)

  const existing = !isNew && bundles.data ? bundles.data.find((b) => b.id === id) : undefined

  useEffect(() => {
    if (loaded || !bundles.data || !ingredients.data) return
    if (existing) {
      setName(existing.name)
      const defaults = new Map(ingredients.data.map((i) => [i.id, i.defaultUnit] as const))
      setItems(
        existing.items.map((r) => normalizeItem(r, defaults.get(r.ingredientId) ?? DEFAULT_UNIT)),
      )
    }
    setLoaded(true)
  }, [bundles.data, ingredients.data, existing, loaded])

  // Returning from the item editor: attach the freshly created ingredient (if any), discard
  // the snapshot, and strip the marker from the URL so a refresh starts clean.
  const returnHandled = useRef(false)
  useEffect(() => {
    if (!cameBack || returnHandled.current || !ingredients.data) return
    returnHandled.current = true
    const createdId = params.get('created')
    if (createdId) {
      const ing = ingredients.data.find((i) => i.id === createdId)
      if (ing) {
        setItems((cur) =>
          cur.some((it) => it.ingredientId === ing.id)
            ? cur
            : [...cur, { ingredientId: ing.id, quantity: 1, unit: ing.defaultUnit }],
        )
      }
    }
    clearDraft(draftKey)
    navigate(selfPath, { replace: true })
  }, [cameBack, ingredients.data, params, draftKey, selfPath, navigate])

  /** Snapshot the in-progress bundle, then open the item editor to create `name`. */
  function createItem(itemName: string) {
    setDraft<BundleDraft>(draftKey, { name, items })
    navigate(
      `/ingredients/new?returnTo=${encodeURIComponent(selfPath)}&name=${encodeURIComponent(itemName)}`,
    )
  }

  async function save() {
    if (!client || !bundles.data) return
    const trimmed = name.trim()
    if (!trimmed) return
    setBusy(true)
    setSaveError(null)
    try {
      const next: Bundle = { id: existing?.id ?? newId(), name: trimmed, kind, items }
      await bundles.commit(
        upsertOp(next, existing ?? null),
        `${existing ? 'Update' : 'Add'} ${copy.one}: ${trimmed}`,
      )
      clearDraft(draftKey)
      navigate(copy.base)
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Save failed.'))
      setBusy(false)
    }
  }

  async function remove() {
    if (!client || !bundles.data || !existing) return
    if (!confirm(`Delete “${existing.name}”?`)) return
    setBusy(true)
    setSaveError(null)
    try {
      await bundles.commit(removeOp(existing.id, existing), `Delete ${copy.one}: ${existing.name}`)
      clearDraft(draftKey)
      navigate(copy.base)
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Delete failed.'))
      setBusy(false)
    }
  }

  if (bundles.loading || ingredients.loading) return <Loading />
  if (bundles.error) return <ErrorNote error={bundles.error} onRetry={bundles.reload} />
  if (ingredients.error) return <ErrorNote error={ingredients.error} onRetry={ingredients.reload} />
  if (!isNew && bundles.data && !existing) {
    return <ErrorNote error={`This ${copy.one} no longer exists.`} />
  }

  return (
    <div className="stack">
      <PageHead title={isNew ? `New ${copy.one}` : `Edit ${copy.one}`} />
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
              placeholder={kind === 'recipe' ? 'e.g. Spaghetti bolognese' : 'e.g. Weekly Grocery'}
            />
          </label>

          <div className="field">
            <span className="field__label">Ingredients</span>
            <IngredientPicker
              catalog={ingredients.data ?? []}
              items={items}
              onChange={setItems}
              onCreateNew={createItem}
            />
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
        <button className="btn" onClick={() => navigate(-1)} disabled={busy}>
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
