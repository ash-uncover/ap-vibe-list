import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/**
 * New request: recipes attached while building a list are preserved on the created list (shown
 * and editable later), and attaching a recipe simply adds its ingredients — quantities sum with
 * the user's items rather than being reconciled by a max().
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
    templates: [], // no templates → the new-list flow goes straight to the build step
    lists: [],
  }
}

test.describe('recipes on a list', () => {
  test('attached recipe is preserved and its ingredients add to the user items', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/new')

    // Add a user item (tomato × 1) and attach the Ratatouille recipe (tomato × 3).
    await page.getByPlaceholder('Search the catalog').fill('Tomato')
    await page.locator('.picker__add', { hasText: 'Tomato' }).click()
    await page.getByRole('combobox', { name: 'Add a recipe' }).selectOption({ label: 'Ratatouille (2)' })

    // The recipe shows as a group in the builder.
    await expect(page.locator('.rgroup__name')).toHaveText('Ratatouille')

    // Review shows the summed quantities: Aubergine 2, Tomato 1 + 3 = 4.
    await page.getByRole('button', { name: 'Review list' }).click()
    await expect(page.locator('.check__name')).toHaveText(['Aubergine', 'Tomato'])
    await expect(page.locator('.check__amount')).toHaveText(['2 pce', '4 pce'])

    await page.getByRole('button', { name: 'Create list' }).click()

    // Consumption view still shows the summed quantities.
    await expect(page.locator('.check__amount')).toHaveText(['2 pce', '4 pce'])

    // The list persisted its user items AND the attached recipe (not a flattened snapshot).
    const lists = await readCollection<{
      items: { ingredientId: string; quantity: number }[]
      recipes: { recipeId: string; items: { ingredientId: string }[] }[]
    }>(page, 'lists')
    expect(lists).toHaveLength(1)
    expect(lists[0].items).toEqual([{ ingredientId: 'tomato', quantity: 1, unit: 'piece' }])
    expect(lists[0].recipes.map((r) => r.recipeId)).toEqual(['rat'])
    expect(lists[0].recipes[0].items.map((i) => i.ingredientId).sort()).toEqual([
      'aubergine',
      'tomato',
    ])
  })

  test('the edit screen still shows the recipe with its ingredients', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/new')

    await page.getByRole('combobox', { name: 'Add a recipe' }).selectOption({ label: 'Ratatouille (2)' })
    await page.getByRole('button', { name: 'Review list' }).click()
    await page.getByRole('button', { name: 'Create list' }).click()

    // From consumption, open the dedicated edit screen and expand the recipe group.
    await page.getByRole('link', { name: 'Edit list' }).click()
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.locator('.rgroup__name')).toHaveText('Ratatouille')

    await page.locator('.rgroup__summary').click()
    await expect(page.locator('.rgroup .rgroup__item-name')).toHaveText(['Aubergine', 'Tomato'])
  })
})
