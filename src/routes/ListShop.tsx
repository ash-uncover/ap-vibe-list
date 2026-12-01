import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError, DATA_PATHS, upsertOp } from '../github/data'
import {
  boughtKey,
  DEFAULT_UNIT,
  effectiveItems,
  formatAmount,
  migrateList,
  type Ingredient,
  type Item,
  type Label,
  type ShoppingList,
} from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { CONFLICT_MSG, ErrorNote, Loading, PageHead, ReadOnlyBanner } from '../components/ui'
import { clearDraft, draftShopKey, getDraft, setDraft } from '../storage/drafts'

export function ListShop() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { client, writeAccess } = useAuth()

  const lists = useCollection<ShoppingList>(DATA_PATHS.lists)
  const ingredients = useCollection<Ingredient>(DATA_PATHS.ingredients)
  const labels = useCollection<Label>(DATA_PATHS.labels)

  // In consumption mode the only working state is which lines are ticked — items and recipes
  // are read straight from the committed list (edits happen on the dedicated edit screen).
  const initialBought = useMemo<string[] | null>(() => {
    if (!id) return null
    const d = getDraft<{ bought?: unknown }>(draftShopKey(id))
    return d && Array.isArray(d.bought) ? (d.bought as string[]) : null
  }, [id])
  const [bought, setBought] = useState<string[] | null>(initialBought)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const rawList = lists.data?.find((l) => l.id === id)

  const byId = useMemo(
    () => new Map((ingredients.data ?? []).map((i) => [i.id, i] as const)),
    [ingredients.data],
  )
  const labelsById = useMemo(
    () => new Map((labels.data ?? []).map((l) => [l.id, l] as const)),
    [labels.data],
  )
  const unitFor = (ingredientId: string) => byId.get(ingredientId)?.defaultUnit ?? DEFAULT_UNIT

  // The committed list, migrated to the current shape.
  const list = useMemo(
    () => (rawList && ingredients.data ? migrateList(rawList, unitFor) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawList, ingredients.data],
  )

  // Seed the ticked set from the committed list once it loads (unless a draft already has it).
  useEffect(() => {
    if (bought !== null || !list) return
    setBought(list.bought)
  }, [list, bought])

  // Persist in-progress ticks so a refresh is safe — this is NOT a commit.
  useEffect(() => {
    if (bought && id) setDraft(draftShopKey(id), { bought })
  }, [bought, id])

  function toggle(key: string) {
    setBought((b) =>
      b ? (b.includes(key) ? b.filter((k) => k !== key) : [...b, key]) : b,
    )
  }

  /** A write collided with a concurrent change: show the latest list and explain. */
  function applyLatestConflict(e: ConflictError) {
    const freshRaw = (e.latest.items as ShoppingList[]).find((l) => l.id === id)
    if (freshRaw) {
      setBought(migrateList(freshRaw, unitFor).bought)
      setSaveError(CONFLICT_MSG)
    } else {
      setSaveError('This list was deleted in the repository.')
    }
  }

  async function commit(status: ShoppingList['status'], verb: string) {
    if (!client || !lists.data || !rawList || !list || !bought) return
    setBusy(true)
    setSaveError(null)
    try {
      const keys = new Set(
        effectiveItems(list.items, list.recipes).map((it) => boughtKey(it.ingredientId, it.unit)),
      )
      const updated: ShoppingList = {
        id: list.id,
        name: list.name,
        createdAt: list.createdAt,
        status,
        completedAt: status === 'completed' ? new Date().toISOString() : undefined,
        items: list.items,
        recipes: list.recipes,
        bought: bought.filter((k) => keys.has(k)),
      }
      await lists.commit(upsertOp(updated, rawList), `${verb}: ${list.name}`)
      if (status === 'completed') {
        if (id) clearDraft(draftShopKey(id))
        navigate('/lists')
      }
      // Otherwise the shared cache already holds `updated` — nothing to reload.
    } catch (e) {
      if (e instanceof ConflictError) applyLatestConflict(e)
      else setSaveError((e as GitHubError).message ?? 'Save failed.')
    } finally {
      setBusy(false)
    }
  }

  if (lists.loading || ingredients.loading || labels.loading) return <Loading />
  if (lists.error) return <ErrorNote error={lists.error} onRetry={lists.reload} />
  if (lists.data && !rawList) return <ErrorNote error="This list no longer exists." />
  if (!list || bought === null) return <Loading />

  const boughtSet = new Set(bought)
  const effective = effectiveItems(list.items, list.recipes).sort((a, b) =>
    (byId.get(a.ingredientId)?.name ?? '').localeCompare(byId.get(b.ingredientId)?.name ?? ''),
  )
  const done = effective.filter((e) => boughtSet.has(boughtKey(e.ingredientId, e.unit))).length

  // Shopping view: group items by label, honoring the user-defined label order (the order of
  // entries in labels.json). Each item goes under its primary label — the one earliest in that
  // order among the labels it carries — with an "Other" bucket (always last) for unlabeled
  // items. Only labels that actually have items appear; ingredients stay alphabetical within a
  // group (effective is pre-sorted by name).
  const labelOrder = new Map((labels.data ?? []).map((l, i) => [l.id, i] as const))
  const OTHER_KEY = '￿-other'
  const OTHER_RANK = Number.MAX_SAFE_INTEGER
  const groupMap = new Map<string, { key: string; label: string; rank: number; items: Item[] }>()
  for (const it of effective) {
    const ing = byId.get(it.ingredientId)
    const validIds = (ing?.labelIds ?? []).filter((lid) => labelsById.has(lid))
    let key = OTHER_KEY
    let label = 'Other'
    let rank = OTHER_RANK
    if (validIds.length > 0) {
      const primaryId = validIds.reduce((a, b) =>
        (labelOrder.get(a) ?? OTHER_RANK) <= (labelOrder.get(b) ?? OTHER_RANK) ? a : b,
      )
      key = primaryId
      label = labelsById.get(primaryId)!.name
      rank = labelOrder.get(primaryId) ?? OTHER_RANK
    }
    const bucket = groupMap.get(key) ?? { key, label, rank, items: [] }
    bucket.items.push(it)
    groupMap.set(key, bucket)
  }
  const groups = [...groupMap.values()].sort(
    (a, b) => a.rank - b.rank || a.label.localeCompare(b.label),
  )

  return (
    <div className="stack">
      <PageHead
        title={list.name}
        action={
          <Link to={`/lists/${id}/edit`} className="btn btn--sm">
            Edit list
          </Link>
        }
      />
      <ReadOnlyBanner />

      <div className="shop__status">
        <span className="rows__meta">
          {done}/{effective.length} bought
        </span>
        <span
          className={`badge ${list.status === 'completed' ? 'badge--green' : 'badge--gray'}`}
        >
          {list.status}
        </span>
      </div>

      {effective.length === 0 ? (
        <p className="muted">This list is empty. Use “Edit list” to add items or a recipe.</p>
      ) : (
        <div className="shop-groups">
          {groups.map((g) => {
            const groupDone = g.items.filter((it) =>
              boughtSet.has(boughtKey(it.ingredientId, it.unit)),
            ).length
            return (
              <details key={g.key} className="shop-group" open>
                <summary className="shop-group__head">
                  <span className="shop-group__name">{g.label}</span>
                  <span className="rows__meta">
                    {groupDone}/{g.items.length}
                  </span>
                </summary>
                <ul className="checklist shop-group__items">
                  {g.items.map((it) => {
                    const key = boughtKey(it.ingredientId, it.unit)
                    const ing = byId.get(it.ingredientId)
                    const isBought = boughtSet.has(key)
                    return (
                      <li key={key}>
                        <label className={`check ${isBought ? 'is-bought' : ''}`}>
                          <input type="checkbox" checked={isBought} onChange={() => toggle(key)} />
                          <span className="check__name">{ing?.name ?? 'Unknown item'}</span>
                          <span className="check__amount">{formatAmount(it.quantity, it.unit)}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </details>
            )
          })}
        </div>
      )}

      {saveError && <p className="flash flash--error">{saveError}</p>}

      <div className="actions">
        <button
          className="btn btn--primary"
          onClick={() => commit('completed', 'Complete shopping')}
          disabled={!writeAccess || busy}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          {busy ? 'Saving…' : 'Mark completed'}
        </button>
        <button
          className="btn"
          onClick={() => commit(list.status, 'Save list')}
          disabled={!writeAccess || busy}
          title={writeAccess ? undefined : 'Read-only token'}
        >
          Save
        </button>
        {list.status === 'completed' && (
          <button
            className="btn"
            onClick={() => commit('active', 'Reopen list')}
            disabled={!writeAccess || busy}
          >
            Reopen
          </button>
        )}
      </div>
    </div>
  )
}
