import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/**
 * Recipes attached to a list are preserved (shown and editable later) and their ingredients add
 * to the user's items (summed). Under auto-save, a new list is created first (name → Create),
 * then items/recipes are added in the live editor and persist immediately.
 */
function seed() {
  return {
    labels: [{ id: 'veg', name: 'Vegetables' }],
    ingredients: [
      { id: 'aubergine', name: 'Aubergine', defaultUnit: 'piece', labelIds: ['veg'] },
      { id: 'tomato', name: 'Tomato', defaultUnit: 'piece', labelIds: ['veg'] },
    ],
    recipes: [
      {
        id: 'rat',
        name: 'Ratatouille',
        kind: 'recipe',
        items: [
          { ingredientId: 'aubergine', quantity: 2, unit: 'piece' },
          { ingredientId: 'tomato', quantity: 3, unit: 'piece' },
        ],
      },
    ],
    templates: [],
    lists: [],
  }
}

/** Create a blank list and land in the live editor. */
async function createListAndEdit(page: import('@playwright/test').Page) {
  await page.goto('lists/new')
  await page.getByRole('button', { name: 'Create list' }).click()
  await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
}

test.describe('recipes on a list', () => {
  test('attached recipe is preserved and its ingredients add to the user items', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await createListAndEdit(page)

    // Add a user item (tomato × 1) and attach the Ratatouille recipe (tomato × 3).
    await page.getByPlaceholder('Search the catalog').fill('Tomato')
    await page.locator('.picker__add', { hasText: 'Tomato' }).click()
    await page.getByRole('combobox', { name: 'Add a recipe' }).selectOption({ label: 'Ratatouille (2)' })
    await expect(page.locator('.rgroup__name')).toHaveText('Ratatouille')

    // Both changes auto-saved: the list keeps the user item AND the attached recipe.
    await expect
      .poll(async () => {
        const lists = await readCollection<{
          items: { ingredientId: string }[]
          recipes: { recipeId: string }[]
        }>(page, 'lists')
        const l = lists[0]
        return l ? `${l.items.map((i) => i.ingredientId).join(',')}|${l.recipes.map((r) => r.recipeId).join(',')}` : ''
      })
      .toBe('tomato|rat')

    // Consumption shows the summed quantities: Aubergine 2, Tomato 1 + 3 = 4.
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.check__name')).toHaveText(['Aubergine', 'Tomato'])
    await expect(page.locator('.check__amount')).toHaveText(['2 pce', '4 pce'])
  })

  test('the edit screen shows the recipe with its ingredients', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await createListAndEdit(page)

    await page.getByRole('combobox', { name: 'Add a recipe' }).selectOption({ label: 'Ratatouille (2)' })
    await expect(page.locator('.rgroup__name')).toHaveText('Ratatouille')

    await page.locator('.rgroup__summary').click()
    await expect(page.locator('.rgroup .rgroup__item-name')).toHaveText(['Aubergine', 'Tomato'])
  })
})
