import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError, DATA_PATHS, removeOp, upsertOp } from '../github/data'
import {
  boughtKey,
  DEFAULT_UNIT,
  effectiveItems,
  migrateList,
  normalizeItem,
  type AttachedRecipe,
  type Bundle,
  type Ingredient,
  type Item,
  type ShoppingList,
} from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { ListBuilder } from '../components/ListBuilder'
import { ListReview } from '../components/ListReview'
import { CONFLICT_MSG, ErrorNote, Loading, PageHead, ReadOnlyBanner } from '../components/ui'
import { clearDraft, draftListEditKey, getDraft, setDraft } from '../storage/drafts'

interface EditDraft {
  name: string
  items: Item[]
  recipes: AttachedRecipe[]
}

export function ListEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { client, writeAccess } = useAuth()

  const lists = useCollection<ShoppingList>(DATA_PATHS.lists)
  const recipes = useCollection<Bundle>(DATA_PATHS.recipes)
  const ingredients = useCollection<Ingredient>(DATA_PATHS.ingredients)

  const selfPath = `/lists/${id}/edit`
  const listPath = `/lists/${id}`
  const draftKey = draftListEditKey(id ?? '')

  // We only arrived back from the item editor if it set `created` (empty on cancel, the new id
  // on save). In that case restore the snapshotted draft instead of the committed copy.
  const cameBack = params.has('created')
  const restored = useMemo(
    () => (cameBack ? getDraft<EditDraft>(draftKey) : null),
    [cameBack, draftKey],
  )

  const [name, setName] = useState(restored?.name ?? '')
  const [items, setItems] = useState<Item[]>(restored?.items ?? [])
  const [attached, setAttached] = useState<AttachedRecipe[]>(restored?.recipes ?? [])
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(restored != null)

  // Editing mirrors creation: a build step, then a review pass before saving.
  const [step, setStep] = useState<'build' | 'review'>('build')
  const [review, setReview] = useState<{ items: Item[]; bought: string[] } | null>(null)

  const rawList = !lists.loading && lists.data ? lists.data.find((l) => l.id === id) : undefined

  const byId = useMemo(
    () => new Map((ingredients.data ?? []).map((i) => [i.id, i] as const)),
    [ingredients.data],
  )
  const unitFor = (ingredientId: string) => byId.get(ingredientId)?.defaultUnit ?? DEFAULT_UNIT

  // Seed the editor from the committed list once it and the catalog load — unless a draft was
  // just restored (don't clobber in-progress work from the item-editor round trip).
  useEffect(() => {
    if (loaded || !lists.data || !ingredients.data) return
    if (rawList) {
      const list = migrateList(rawList, unitFor)
      setName(list.name)
      setItems(list.items)
      setAttached(list.recipes)
    }
    setLoaded(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lists.data, ingredients.data, rawList, loaded])

  // Returning from the item editor: attach the freshly created ingredient (if any), discard the
  // snapshot, and strip the marker from the URL so a refresh starts clean.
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

  function attachRecipe(bundle: Bundle | undefined) {
    if (!bundle) return
    setAttached((cur) => {
      if (cur.some((g) => g.recipeId === bundle.id)) return cur
      const group: AttachedRecipe = {
        recipeId: bundle.id,
        name: bundle.name,
        items: bundle.items.map((r) => normalizeItem(r, unitFor(r.ingredientId))),
      }
      return [...cur, group]
    })
  }

  function detachRecipe(recipeId: string) {
    setAttached((cur) => cur.filter((g) => g.recipeId !== recipeId))
  }

  /** Snapshot the in-progress edit, then open the item editor to create `itemName`. */
  function createItem(itemName: string) {
    setDraft<EditDraft>(draftKey, { name, items, recipes: attached })
    navigate(
      `/ingredients/new?returnTo=${encodeURIComponent(selfPath)}&name=${encodeURIComponent(itemName)}`,
    )
  }

  /** Leave the builder: flatten to the summed list and show it for review, seeding the ticks
   *  from the list's current "bought" state so shopping progress is preserved. */
  function goReview() {
    const base = rawList ? migrateList(rawList, unitFor) : null
    const eff = effectiveItems(items, attached).sort((a, b) =>
      (byId.get(a.ingredientId)?.name ?? '').localeCompare(byId.get(b.ingredientId)?.name ?? ''),
    )
    const keys = new Set(eff.map((it) => boughtKey(it.ingredientId, it.unit)))
    setReview({ items: eff, bought: (base?.bought ?? []).filter((k) => keys.has(k)) })
    setSaveError(null)
    setStep('review')
  }

  function backToBuild() {
    setReview(null)
    setStep('build')
  }

  function toggleReviewBought(key: string) {
    setReview((r) =>
      r
        ? {
            ...r,
            bought: r.bought.includes(key)
              ? r.bought.filter((k) => k !== key)
              : [...r.bought, key],
          }
        : r,
    )
  }

  async function save() {
    if (!client || !lists.data || !rawList || !review) return
    setBusy(true)
    setSaveError(null)
    try {
      const base = migrateList(rawList, unitFor)
      const keys = new Set(
        effectiveItems(items, attached).map((it) => boughtKey(it.ingredientId, it.unit)),
      )
      const updated: ShoppingList = {
        id: base.id,
        name: name.trim() || base.name,
        status: base.status,
        createdAt: base.createdAt,
        completedAt: base.completedAt,
        items,
        recipes: attached,
        bought: review.bought.filter((k) => keys.has(k)),
      }
      await lists.commit(upsertOp(updated, rawList), `Update list: ${updated.name}`)
      clearDraft(draftKey)
      navigate(listPath)
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Save failed.'))
      setBusy(false)
    }
  }

  async function remove() {
    if (!client || !lists.data || !rawList) return
    if (!confirm(`Delete “${rawList.name}”?`)) return
    setBusy(true)
    setSaveError(null)
    try {
      await lists.commit(removeOp(rawList.id, rawList), `Delete list: ${rawList.name}`)
      clearDraft(draftKey)
      navigate('/lists')
    } catch (e) {
      setSaveError(e instanceof ConflictError ? CONFLICT_MSG : ((e as GitHubError).message ?? 'Delete failed.'))
      setBusy(false)
    }
  }

  if (lists.loading || recipes.loading || ingredients.loading) return <Loading />
  if (lists.error) return <ErrorNote error={lists.error} onRetry={lists.reload} />
  if (lists.data && !rawList) return <ErrorNote error="This list no longer exists." />
  if (!loaded || !rawList) return <Loading />

  // Review step — confirm the summed list and ticks before saving.
  if (step === 'review' && review) {
    return (
      <div className="stack">
        <PageHead title="Review list" />
        <ReadOnlyBanner />

        <button type="button" className="btn btn--sm" onClick={backToBuild}>
          ← Back to editing
        </button>

        <p className="muted">
          {name.trim() || 'Shopping list'} — tick anything you already have. Quantities add up
          across your items and any recipes; adjust them back in editing.
        </p>

        <ListReview
          items={review.items}
          catalog={ingredients.data ?? []}
          bought={review.bought}
          onToggle={toggleReviewBought}
        />

        {saveError && <p className="flash flash--error">{saveError}</p>}

        <div className="actions">
          <button
            className="btn btn--primary"
            onClick={save}
            disabled={!writeAccess || busy}
            title={writeAccess ? undefined : 'Read-only token'}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button className="btn" onClick={backToBuild} disabled={busy}>
            Back
          </button>
        </div>
      </div>
    )
  }

  const availableRecipes = (recipes.data ?? []).filter(
    (r) => !attached.some((g) => g.recipeId === r.id),
  )

  return (
    <div className="stack">
      <PageHead title="Edit list" />
      <ReadOnlyBanner />

      <ListBuilder
        name={name}
        onNameChange={setName}
        catalog={ingredients.data ?? []}
        items={items}
        onItemsChange={setItems}
        onCreateNew={createItem}
        recipes={attached}
        availableRecipes={availableRecipes}
        onAttachRecipe={attachRecipe}
        onDetachRecipe={detachRecipe}
      />

      {saveError && <p className="flash flash--error">{saveError}</p>}

      <div className="actions">
        <button
          className="btn btn--primary"
          onClick={goReview}
          disabled={!writeAccess || busy}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          Review list
        </button>
        <button className="btn" onClick={() => navigate(listPath)} disabled={busy}>
          Cancel
        </button>
        <button
          className="btn btn--danger"
          onClick={remove}
          disabled={!writeAccess || busy}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          Delete
        </button>
      </div>
    </div>
  )
}
