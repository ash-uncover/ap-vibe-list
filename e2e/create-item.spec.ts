import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/**
 * Issue #12: creating an item from a recipe or a list must route through the full ingredient
 * editor (so labels and a unit can be set), then return to the builder with the item attached
 * and the in-progress work preserved.
 */
test.describe('create item from a builder', () => {
  test('recipe builder → item editor → back with the item attached', async ({ page }) => {
    await enterDemoWithData(page, { ingredients: [], labels: [], recipes: [] })

    // Start a recipe and give it a name.
    await page.goto('recipes/new')
    await page.getByRole('textbox', { name: 'Name' }).fill('Ratatouille')

    // Type an item that doesn't exist and launch the full editor.
    await page.getByPlaceholder('Search the catalog').fill('Aubergine')
    await page.getByRole('button', { name: /Create .*Aubergine.* as a new item/ }).click()

    // The dedicated editor opens, seeded with the typed name — set a label and unit here.
    await expect(page.getByRole('heading', { name: 'New ingredient' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Aubergine')
    const labelInput = page.getByRole('textbox', { name: /Add a label/ })
    await labelInput.fill('Vegetables')
    await labelInput.press('Enter')
    await page.getByRole('button', { name: 'Save' }).click()

    // Back on the recipe builder: the name is preserved and the new item is attached.
    await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Ratatouille')
    await expect(page.locator('.picker__name')).toContainText('Aubergine')

    // The ingredient and its label were persisted to the catalog.
    const ingredients = await readCollection<{ name: string; labelIds: string[] }>(page, 'ingredients')
    expect(ingredients.map((i) => i.name)).toContain('Aubergine')
    const labels = await readCollection<{ id: string; name: string }>(page, 'labels')
    expect(labels.map((l) => l.name)).toContain('Vegetables')

    // Saving the recipe keeps the attached item.
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: 'Recipes' })).toBeVisible()
    const recipes = await readCollection<{ name: string; items: { ingredientId: string }[] }>(page, 'recipes')
    const ratatouille = recipes.find((r) => r.name === 'Ratatouille')
    const aubergine = ingredients.find((i) => i.name === 'Aubergine')!
    expect(ratatouille?.items.map((it) => it.ingredientId)).toContain(aubergine.id)
  })

  test('cancelling in the editor returns to the builder without adding, keeping work', async ({
    page,
  }) => {
    await enterDemoWithData(page, { ingredients: [], labels: [], recipes: [] })

    await page.goto('recipes/new')
    await page.getByRole('textbox', { name: 'Name' }).fill('Soup')
    await page.getByPlaceholder('Search the catalog').fill('Leek')
    await page.getByRole('button', { name: /Create .*Leek.* as a new item/ }).click()

    await expect(page.getByRole('heading', { name: 'New ingredient' })).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Back on the builder with the name intact and no item added.
    await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Soup')
    await expect(page.locator('.picker__name')).toHaveCount(0)
  })

  test('list editor → item editor → back with the item attached', async ({ page }) => {
    await enterDemoWithData(page, { ingredients: [], labels: [], templates: [], lists: [] })

    // Create a list, then add a brand-new item from its live (auto-saving) editor.
    await page.goto('lists/new')
    await page.getByRole('button', { name: 'Create list' }).click()
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()

    await page.getByPlaceholder('Search the catalog').fill('Yogurt')
    await page.getByRole('button', { name: /Create .*Yogurt.* as a new item/ }).click()

    await expect(page.getByRole('heading', { name: 'New ingredient' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Yogurt')
    const labelInput = page.getByRole('textbox', { name: /Add a label/ })
    await labelInput.fill('Dairy')
    await labelInput.press('Enter')
    await page.getByRole('button', { name: 'Save' }).click()

    // Back on the list editor with the item attached.
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.locator('.picker__name')).toContainText('Yogurt')

    const ingredients = await readCollection<{ name: string }>(page, 'ingredients')
    expect(ingredients.map((i) => i.name)).toContain('Yogurt')
  })
})
