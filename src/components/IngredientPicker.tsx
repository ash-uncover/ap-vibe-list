import type { Ingredient, Item } from '../github/model'
import { IngredientSearch } from './IngredientSearch'
import { SelectedItems } from './SelectedItems'

interface Props {
  catalog: Ingredient[]
  items: Item[]
  onChange: (items: Item[]) => void
  /** See IngredientSearch — opens the full editor to create a new ingredient. */
  onCreateNew: (name: string) => void
}

/**
 * Combined picker: the catalog search on top, the editable selected-items list below. Used
 * where the two belong together (e.g. the recipe/template editor). The list builder composes
 * IngredientSearch and SelectedItems separately into its "add" / "in the list" sections.
 */
export function IngredientPicker({ catalog, items, onChange, onCreateNew }: Props) {
  return (
    <div className="picker">
      <IngredientSearch
        catalog={catalog}
        items={items}
        onChange={onChange}
        onCreateNew={onCreateNew}
      />
      {items.length > 0 ? (
        <SelectedItems catalog={catalog} items={items} onChange={onChange} />
      ) : (
        <p className="muted picker__empty">No ingredients yet — search above to add.</p>
      )}
    </div>
  )
}
