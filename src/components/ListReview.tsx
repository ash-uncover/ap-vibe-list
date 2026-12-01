import { useMemo } from 'react'
import { boughtKey, formatAmount, type Ingredient, type Item } from '../github/model'

interface Props {
  /** The summed, pre-sorted effective items to confirm. */
  items: Item[]
  catalog: Ingredient[]
  /** Keys (`boughtKey`) currently ticked as "already have". */
  bought: string[]
  onToggle: (key: string) => void
}

/**
 * The final confirmation list shown before committing a list (creation) or saving edits: the
 * summed items with a checkbox to mark anything already in hand. Shared by ListAssemble and
 * ListEdit so the review looks and behaves identically in both flows.
 */
export function ListReview({ items, catalog, bought, onToggle }: Props) {
  const byId = useMemo(() => new Map(catalog.map((i) => [i.id, i] as const)), [catalog])
  const boughtSet = new Set(bought)

  return (
    <div className="box">
      <div className="box__body">
        {items.length === 0 ? (
          <p className="muted">This list is empty.</p>
        ) : (
          <ul className="checklist">
            {items.map((it) => {
              const key = boughtKey(it.ingredientId, it.unit)
              const ing = byId.get(it.ingredientId)
              const isBought = boughtSet.has(key)
              return (
                <li key={key}>
                  <label className={`check ${isBought ? 'is-bought' : ''}`}>
                    <input type="checkbox" checked={isBought} onChange={() => onToggle(key)} />
                    <span className="check__name">{ing?.name ?? 'Unknown item'}</span>
                    <span className="check__amount">{formatAmount(it.quantity, it.unit)}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
