import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError } from '../data/types'
import {
  boughtKey,
  DEFAULT_UNIT,
  effectiveItems,
  migrateList,
  normalizeItem,
  type AttachedRecipe,
  type Bundle,
  type Item,
  type ShoppingList,
} from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { useAutosave } from '../hooks/useAutosave'
import { ListBuilder } from '../components/ListBuilder'
import { CONFLICT_MSG, ErrorNote, Loading, PageHead, ReadOnlyBanner } from '../components/ui'

interface Working {
  name: string
  items: Item[]
  recipes: AttachedRecipe[]
}

export function ListEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { writeAccess } = useAuth()

  const lists = useCollection('lists')
  const recipes = useCollection('recipes')
  const ingredients = useCollection('ingredients')

  const selfPath = `/lists/${id}/edit`
  const listPath = `/lists/${id}`

  const [name, setName] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [attached, setAttached] = useState<AttachedRecipe[]>([])
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const rawList = !lists.loading && lists.data ? lists.data.find((l) => l.id === id) : undefined

  const byId = useMemo(
    () => new Map((ingredients.data ?? []).map((i) => [i.id, i] as const)),
    [ingredients.data],
  )
  const unitFor = (ingredientId: string) => byId.get(ingredientId)?.defaultUnit ?? DEFAULT_UNIT

  // Seed the editor from the committed list once it and the catalog load.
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

  /** Persist the full list immediately. Preserves status/createdAt/bought from the committed
   *  copy; on a concurrent-change conflict, resync the editor from the latest and notify. */
  async function persist(w: Working): Promise<void> {
    if (!lists.data || !rawList) return
    setSaving(true)
    setSaveError(null)
    try {
      const base = migrateList(rawList, unitFor)
      const keys = new Set(
        effectiveItems(w.items, w.recipes).map((it) => boughtKey(it.ingredientId, it.unit)),
      )
      const updated: ShoppingList = {
        id: base.id,
        name: w.name.trim() || base.name,
        status: base.status,
        createdAt: base.createdAt,
        completedAt: base.completedAt,
        items: w.items,
        recipes: w.recipes,
        bought: base.bought.filter((k) => keys.has(k)),
      }
      await lists.update(updated, rawList, `Update list: ${updated.name}`)
    } catch (e) {
      if (e instanceof ConflictError) {
        const freshRaw = (e.latest.items as ShoppingList[]).find((l) => l.id === id)
        if (freshRaw) {
          const fresh = migrateList(freshRaw, unitFor)
          setName(fresh.name)
          setItems(fresh.items)
          setAttached(fresh.recipes)
          setSaveError(CONFLICT_MSG)
        } else {
          setSaveError('This list was deleted in the repository.')
        }
      } else {
        setSaveError((e as GitHubError).message ?? 'Save failed.')
      }
    } finally {
      setSaving(false)
    }
  }

  const autosave = useAutosave<Working>(persist)

  function changeName(next: string) {
    setName(next)
    autosave({ name: next, items, recipes: attached })
  }

  function changeItems(next: Item[]) {
    setItems(next)
    autosave({ name, items: next, recipes: attached })
  }

  function attachRecipe(bundle: Bundle | undefined) {
    if (!bundle || attached.some((g) => g.recipeId === bundle.id)) return
    const group: AttachedRecipe = {
      recipeId: bundle.id,
      name: bundle.name,
      items: bundle.items.map((r) => normalizeItem(r, unitFor(r.ingredientId))),
    }
    const next = [...attached, group]
    setAttached(next)
    autosave({ name, items, recipes: next })
  }

  function detachRecipe(recipeId: string) {
    const next = attached.filter((g) => g.recipeId !== recipeId)
    setAttached(next)
    autosave({ name, items, recipes: next })
  }

  /** Open the item editor to create `itemName`; in-progress work is already persisted. */
  function createItem(itemName: string) {
    navigate(
      `/ingredients/new?returnTo=${encodeURIComponent(selfPath)}&name=${encodeURIComponent(itemName)}`,
    )
  }

  // Returning from the item editor (?created=<id|empty>): attach the new ingredient and strip
  // the marker. The list is already persisted, so the editor simply re-seeds from the committed
  // copy on mount; here we only add the freshly created item.
  const returnHandled = useRef(false)
  useEffect(() => {
    if (!params.has('created') || returnHandled.current || !loaded || !ingredients.data) return
    returnHandled.current = true
    const createdId = params.get('created')
    if (createdId) {
      const ing = ingredients.data.find((i) => i.id === createdId)
      if (ing && !items.some((it) => it.ingredientId === ing.id)) {
        const next = [...items, { ingredientId: ing.id, quantity: 1, unit: ing.defaultUnit }]
        setItems(next)
        autosave({ name, items: next, recipes: attached })
      }
    }
    navigate(selfPath, { replace: true })
  }, [params, loaded, ingredients.data, items, name, attached, selfPath, navigate, autosave])

  async function remove() {
    if (!lists.data || !rawList) return
    if (!confirm(`Delete “${rawList.name}”?`)) return
    setBusy(true)
    setSaveError(null)
    try {
      await lists.remove(rawList.id, rawList, `Delete list: ${rawList.name}`)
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

  const availableRecipes = (recipes.data ?? []).filter(
    (r) => !attached.some((g) => g.recipeId === r.id),
  )

  return (
    <div className="stack">
      <PageHead
        title="Edit list"
        action={<span className="rows__meta">{saving ? 'Saving…' : 'Saved'}</span>}
      />
      <ReadOnlyBanner />

      <ListBuilder
        name={name}
        onNameChange={changeName}
        catalog={ingredients.data ?? []}
        items={items}
        onItemsChange={changeItems}
        onCreateNew={createItem}
        recipes={attached}
        availableRecipes={availableRecipes}
        onAttachRecipe={attachRecipe}
        onDetachRecipe={detachRecipe}
      />

      {saveError && <p className="flash flash--error">{saveError}</p>}

      <div className="actions">
        <button className="btn btn--primary" onClick={() => navigate(listPath)} disabled={busy}>
          Done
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
