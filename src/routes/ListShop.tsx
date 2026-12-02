import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ConflictError } from '../data/types'
import {
  boughtKey,
  DEFAULT_UNIT,
  effectiveItems,
  formatAmount,
  migrateList,
  type Item,
  type ShoppingList,
} from '../github/model'
import type { GitHubError } from '../github/types'
import { useCollection } from '../hooks/useCollection'
import { useAutosave } from '../hooks/useAutosave'
import { ErrorNote, Loading, PageHead, ReadOnlyBanner } from '../components/ui'

export function ListShop() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { writeAccess } = useAuth()

  const lists = useCollection('lists')
  const ingredients = useCollection('ingredients')
  const labels = useCollection('labels')

  // Shopping shows a live, merged view of the ticked set: the committed `bought` (kept fresh by
  // the DataService cache + the 5s remote-change poll) overlaid with `pending` — the keys THIS
  // user has toggled but that the server hasn't confirmed yet. Writes merge each toggle onto the
  // freshest list (via updateWith), so parallel shoppers never clobber each other's ticks.
  const [pending, setPending] = useState<Map<string, boolean>>(() => new Map())
  const [saving, setSaving] = useState(false)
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

  const list = useMemo(
    () => (rawList && ingredients.data ? migrateList(rawList, unitFor) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawList, ingredients.data],
  )

  const committedBought = useMemo(() => new Set(list?.bought ?? []), [list])

  // The set the user sees: committed overlaid with their unconfirmed toggles.
  const displayed = useMemo(() => {
    const s = new Set(committedBought)
    for (const [k, want] of pending) {
      if (want) s.add(k)
      else s.delete(k)
    }
    return s
  }, [committedBought, pending])

  // As the committed state catches up (our own save, or someone else's via the poll), drop any
  // pending override the server now agrees with — so it converges and stops being re-applied.
  useEffect(() => {
    setPending((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Map(prev)
      for (const [k, want] of prev) {
        if (committedBought.has(k) === want) {
          next.delete(k)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [committedBought])

  /** Merge the user's pending toggles onto a freshly-pulled list's bought set (effective keys
   *  only). Runs inside updateWith's rebase, so it composes with others' concurrent ticks. */
  function mergeBought(fresh: ShoppingList, snap: Map<string, boolean>): string[] {
    const eff = new Set(
      effectiveItems(fresh.items, fresh.recipes).map((it) => boughtKey(it.ingredientId, it.unit)),
    )
    const b = new Set(fresh.bought.filter((k) => eff.has(k)))
    for (const [k, want] of snap) {
      if (!eff.has(k)) continue
      if (want) b.add(k)
      else b.delete(k)
    }
    return [...b]
  }

  async function persist(snap: Map<string, boolean>): Promise<void> {
    if (!list) return
    setSaving(true)
    setSaveError(null)
    try {
      await lists.updateWith(
        list.id,
        (fresh) => ({ ...fresh, bought: mergeBought(fresh, snap) }),
        `Update list: ${list.name}`,
      )
    } catch (e) {
      setSaveError(
        e instanceof ConflictError
          ? 'This list was deleted in the repository.'
          : ((e as GitHubError).message ?? 'Save failed.'),
      )
    } finally {
      setSaving(false)
    }
  }

  const autosave = useAutosave<Map<string, boolean>>(persist)

  function toggle(key: string) {
    const want = !displayed.has(key)
    const next = new Map(pending)
    if (committedBought.has(key) === want) next.delete(key)
    else next.set(key, want)
    setPending(next)
    autosave(next)
  }

  async function setStatus(status: ShoppingList['status'], navigateAfter: boolean) {
    if (!list) return
    setSaving(true)
    setSaveError(null)
    try {
      await lists.updateWith(
        list.id,
        (fresh) => ({
          ...fresh,
          status,
          completedAt: status === 'completed' ? new Date().toISOString() : undefined,
          bought: mergeBought(fresh, pending),
        }),
        `Update list: ${list.name}`,
      )
      if (navigateAfter) navigate('/lists')
    } catch (e) {
      setSaveError(
        e instanceof ConflictError
          ? 'This list was deleted in the repository.'
          : ((e as GitHubError).message ?? 'Save failed.'),
      )
    } finally {
      setSaving(false)
    }
  }

  if (lists.loading || ingredients.loading || labels.loading) return <Loading />
  if (lists.error) return <ErrorNote error={lists.error} onRetry={lists.reload} />
  if (lists.data && !rawList) return <ErrorNote error="This list no longer exists." />
  if (!list) return <Loading />

  const effective = effectiveItems(list.items, list.recipes).sort((a, b) =>
    (byId.get(a.ingredientId)?.name ?? '').localeCompare(byId.get(b.ingredientId)?.name ?? ''),
  )
  const done = effective.filter((e) => displayed.has(boughtKey(e.ingredientId, e.unit))).length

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
          {done}/{effective.length} bought{saving ? ' · saving…' : ''}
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
              displayed.has(boughtKey(it.ingredientId, it.unit)),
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
                    const isBought = displayed.has(key)
                    return (
                      <li key={key}>
                        <label className={`check ${isBought ? 'is-bought' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isBought}
                            onChange={() => toggle(key)}
                            disabled={!writeAccess}
                          />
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
        {list.status === 'completed' ? (
          <button
            className="btn"
            onClick={() => setStatus('active', false)}
            disabled={!writeAccess || saving}
            title={writeAccess ? undefined : 'Read-only token'}
          >
            Reopen
          </button>
        ) : (
          <button
            className="btn btn--primary"
            onClick={() => setStatus('completed', true)}
            disabled={!writeAccess || saving}
            title={writeAccess ? undefined : 'Read-only token'}
          >
            {saving ? 'Saving…' : 'Mark completed'}
          </button>
        )}
      </div>
    </div>
  )
}
