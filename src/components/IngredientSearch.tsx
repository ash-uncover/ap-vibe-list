import { useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { DEFAULT_UNIT, type Ingredient, type Item } from '../github/model'

interface Props {
  catalog: Ingredient[]
  /** Already-selected items — used to hide catalog entries already on the list. */
  items: Item[]
  onChange: (items: Item[]) => void
  /**
   * Start creating a new ingredient in the full editor, seeded with the typed name. The
   * parent snapshots its in-progress state and navigates to `/ingredients/new`, so the user
   * can set labels and a unit, then returns with the new item attached.
   */
  onCreateNew: (name: string) => void
}

/**
 * The "add an ingredient" control: a catalog search with results and a create-new affordance.
 * Rendered as bare children (no wrapper) so callers place it inside their own `.picker` or
 * section container. The selected-items list is a separate concern (see SelectedItems).
 */
export function IngredientSearch({ catalog, items, onChange, onCreateNew }: Props) {
  const { writeAccess } = useAuth()
  const [query, setQuery] = useState('')

  const byId = useMemo(() => new Map(catalog.map((i) => [i.id, i] as const)), [catalog])
  const selectedIds = useMemo(() => new Set(items.map((i) => i.ingredientId)), [items])

  const q = query.trim().toLowerCase()
  const matches = q
    ? catalog.filter((i) => !selectedIds.has(i.id) && i.name.toLowerCase().includes(q))
    : catalog.filter((i) => !selectedIds.has(i.id))
  const exactExists = catalog.some((i) => i.name.toLowerCase() === q)

  function add(ingredientId: string) {
    const unit = byId.get(ingredientId)?.defaultUnit ?? DEFAULT_UNIT
    onChange([...items, { ingredientId, quantity: 1, unit }])
    setQuery('')
  }

  return (
    <>
      <input
        className="input"
        placeholder="Search the catalog…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {q && !exactExists && writeAccess && (
        <button className="btn btn--primary btn--block" onClick={() => onCreateNew(query.trim())}>
          Create “{query.trim()}” as a new item…
        </button>
      )}

      {q && matches.length > 0 && (
        <ul className="picker__catalog">
          {matches.slice(0, 20).map((i) => (
            <li key={i.id}>
              <button className="picker__add" onClick={() => add(i.id)}>
                <span className="picker__add-name">{i.name}</span>
                <span className="picker__plus" aria-hidden>
                  ＋
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
