import { useMemo } from 'react'
import { UNITS, type Ingredient, type Item, type Unit } from '../github/model'

interface Props {
  catalog: Ingredient[]
  items: Item[]
  onChange: (items: Item[]) => void
}

/** The editable list of chosen items (quantity, unit, remove). Renders nothing when empty. */
export function SelectedItems({ catalog, items, onChange }: Props) {
  const byId = useMemo(() => new Map(catalog.map((i) => [i.id, i] as const)), [catalog])

  function remove(ingredientId: string) {
    onChange(items.filter((i) => i.ingredientId !== ingredientId))
  }

  function patch(ingredientId: string, patch: Partial<Item>) {
    onChange(items.map((i) => (i.ingredientId === ingredientId ? { ...i, ...patch } : i)))
  }

  if (items.length === 0) return null

  return (
    <ul className="picker__selected">
      {items.map((it) => (
        <li key={it.ingredientId} className="picker__row">
          <span className="picker__name">
            {byId.get(it.ingredientId)?.name ?? 'Unknown item'}
          </span>
          <input
            className="input input--qty"
            type="number"
            min="0"
            step="any"
            value={Number.isFinite(it.quantity) ? it.quantity : ''}
            onChange={(e) => patch(it.ingredientId, { quantity: Number(e.target.value) || 0 })}
            aria-label="Quantity"
          />
          <select
            className="input input--unit"
            value={it.unit}
            onChange={(e) => patch(it.ingredientId, { unit: e.target.value as Unit })}
            aria-label="Unit"
          >
            {UNITS.map((u) => (
              <option key={u.code} value={u.code}>
                {u.label}
              </option>
            ))}
          </select>
          <button
            className="btn btn--sm btn--danger-ghost"
            onClick={() => remove(it.ingredientId)}
            aria-label="Remove"
          >
            ✕
          </button>
        </li>
      ))}
    </ul>
  )
}
