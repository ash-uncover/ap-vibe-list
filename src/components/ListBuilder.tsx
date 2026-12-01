import { useMemo } from 'react'
import {
  effectiveItems,
  formatAmount,
  type AttachedRecipe,
  type Bundle,
  type Ingredient,
  type Item,
} from '../github/model'
import { IngredientSearch } from './IngredientSearch'
import { SelectedItems } from './SelectedItems'
import { RecipeGroups } from './RecipeGroups'

interface Props {
  name: string
  onNameChange: (name: string) => void
  catalog: Ingredient[]
  items: Item[]
  onItemsChange: (items: Item[]) => void
  /** Start creating a new ingredient in the full editor (see IngredientSearch). */
  onCreateNew: (name: string) => void
  recipes: AttachedRecipe[]
  /** Recipes that can still be attached (already-attached ones filtered out by the parent). */
  availableRecipes: Bundle[]
  onAttachRecipe: (bundle: Bundle | undefined) => void
  onDetachRecipe: (recipeId: string) => void
  namePlaceholder?: string
}

/**
 * The shared list "build / edit" surface, organised into three sections so the add controls
 * (both pickers) stay near the top regardless of how long the list grows:
 *   • Details     — the list name
 *   • Add to the list — the ingredient search and the recipe selector
 *   • In the list  — the chosen items, attached recipes, and the summed final list
 * Used by both the creation wizard (ListAssemble) and the dedicated edit screen (ListEdit).
 */
export function ListBuilder({
  name,
  onNameChange,
  catalog,
  items,
  onItemsChange,
  onCreateNew,
  recipes,
  availableRecipes,
  onAttachRecipe,
  onDetachRecipe,
  namePlaceholder = 'e.g. Saturday shop',
}: Props) {
  const byId = useMemo(() => new Map(catalog.map((i) => [i.id, i] as const)), [catalog])
  const effective = useMemo(
    () =>
      effectiveItems(items, recipes).sort((a, b) =>
        (byId.get(a.ingredientId)?.name ?? '').localeCompare(byId.get(b.ingredientId)?.name ?? ''),
      ),
    [items, recipes, byId],
  )
  const isEmpty = items.length === 0 && recipes.length === 0

  return (
    <>
      <section className="box">
        <div className="box__header">
          <h2 className="box__title">Details</h2>
        </div>
        <div className="box__body">
          <label className="field">
            <span className="field__label">List name</span>
            <input
              className="input"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={namePlaceholder}
            />
          </label>
        </div>
      </section>

      <section className="box">
        <div className="box__header">
          <h2 className="box__title">Add to the list</h2>
        </div>
        <div className="box__body">
          <div className="field">
            <span className="field__label">Items</span>
            <div className="picker">
              <IngredientSearch
                catalog={catalog}
                items={items}
                onChange={onItemsChange}
                onCreateNew={onCreateNew}
              />
            </div>
          </div>

          {availableRecipes.length > 0 && (
            <label className="field">
              <span className="field__label">Add a recipe</span>
              <select
                className="input"
                value=""
                onChange={(e) => {
                  onAttachRecipe(availableRecipes.find((r) => r.id === e.target.value))
                  e.target.value = ''
                }}
              >
                <option value="">Attach a recipe…</option>
                {availableRecipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.items.length})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>

      <section className="box">
        <div className="box__header">
          <h2 className="box__title">In the list</h2>
        </div>
        <div className="box__body">
          {isEmpty ? (
            <p className="muted">Nothing yet — add items or a recipe above.</p>
          ) : (
            <>
              {items.length > 0 && (
                <div className="field">
                  <span className="field__label">Items ({items.length})</span>
                  <SelectedItems catalog={catalog} items={items} onChange={onItemsChange} />
                </div>
              )}

              {recipes.length > 0 && (
                <div className="field">
                  <span className="field__label">Recipes</span>
                  <RecipeGroups recipes={recipes} catalog={catalog} onDetach={onDetachRecipe} />
                </div>
              )}

              {effective.length > 0 && (
                <details className="disclosure">
                  <summary>Final list • {effective.length} items</summary>
                  <ul className="rgroup__items disclosure__body">
                    {effective.map((it) => (
                      <li key={`${it.ingredientId}|${it.unit}`} className="rgroup__item">
                        <span className="rgroup__item-name">
                          {byId.get(it.ingredientId)?.name ?? 'Unknown item'}
                        </span>
                        <span className="rows__meta">{formatAmount(it.quantity, it.unit)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      </section>
    </>
  )
}
