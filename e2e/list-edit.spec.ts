import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/**
 * Editing a list happens on a dedicated screen (reached via "Edit list" from the consumption
 * view) and auto-saves every change immediately — no Review/Save step.
 */
function seed() {
  return {
    labels: [{ id: 'veg', name: 'Vegetables' }],
    ingredients: [
      { id: 'carrot', name: 'Carrot', defaultUnit: 'piece', labelIds: ['veg'] },
      { id: 'bread', name: 'Bread', defaultUnit: 'piece', labelIds: [] }, // in catalog, not on the list
    ],
    lists: [
      {
        id: 'list1',
        name: 'Weekend shop',
        status: 'active',
        createdAt: new Date().toISOString(),
        items: [{ ingredientId: 'carrot', quantity: 2, unit: 'piece' }],
        recipes: [],
        bought: [],
      },
    ],
  }
}

/** Poll the persisted list until a predicate holds (auto-save is asynchronous). */
async function listItems(page: import('@playwright/test').Page) {
  const lists = await readCollection<{ id: string; items: { ingredientId: string }[] }>(page, 'lists')
  return lists.find((l) => l.id === 'list1')?.items.map((it) => it.ingredientId).sort() ?? []
}

test.describe('dedicated list edit (auto-save)', () => {
  test('adding an item from the consumption view auto-saves, no Save/Review buttons', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')

    await page.getByRole('link', { name: 'Edit list' }).click()
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'List name' })).toHaveValue('Weekend shop')

    // Auto-save means there is no Review step and no Save button.
    await expect(page.getByRole('button', { name: 'Review list' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)

    // Add an existing catalog item — it persists on its own.
    await page.getByPlaceholder('Search the catalog').fill('Bread')
    await page.locator('.picker__add', { hasText: 'Bread' }).click()
    await expect.poll(() => listItems(page)).toEqual(['bread', 'carrot'])

    // Done just navigates; the data is already saved and shows in consumption.
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('heading', { name: 'Weekend shop' })).toBeVisible()
    await expect(page.locator('.check__name')).toHaveText(['Carrot', 'Bread'])
  })

  test('renaming the list auto-saves', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    await page.getByRole('textbox', { name: 'List name' }).fill('Groceries')
    await expect
      .poll(async () => {
        const lists = await readCollection<{ id: string; name: string }>(page, 'lists')
        return lists.find((l) => l.id === 'list1')?.name
      })
      .toBe('Groceries')
  })

  test('the item search box stays above the selected items (mobile-friendly)', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    const searchTop = await page
      .getByPlaceholder('Search the catalog')
      .evaluate((el) => el.getBoundingClientRect().top)
    const firstItemTop = await page
      .locator('.picker__name')
      .first()
      .evaluate((el) => el.getBoundingClientRect().top)
    expect(searchTop).toBeLessThan(firstItemTop)
  })

  test('creating a new item mid-edit attaches and auto-saves it', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()

    // Type an item that isn't in the catalog and launch the full ingredient editor.
    await page.getByPlaceholder('Search the catalog').fill('Yogurt')
    await page.getByRole('button', { name: /Create .*Yogurt.* as a new item/ }).click()

    await expect(page.getByRole('heading', { name: 'New ingredient' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Yogurt')
    const labelInput = page.getByRole('textbox', { name: /Add a label/ })
    await labelInput.fill('Dairy')
    await labelInput.press('Enter')
    await page.getByRole('button', { name: 'Save' }).click()

    // Back on the edit screen: name preserved, new item attached and persisted on its own.
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'List name' })).toHaveValue('Weekend shop')
    await expect(page.locator('.picker__name')).toContainText(['Carrot', 'Yogurt'])

    const ingredients = await readCollection<{ id: string; name: string }>(page, 'ingredients')
    const yogurt = ingredients.find((i) => i.name === 'Yogurt')!
    await expect.poll(() => listItems(page)).toContain(yogurt.id)
  })

  test('delete a list from the edit screen', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    page.on('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'Delete' }).click()

    await expect(page.getByRole('heading', { name: 'Lists' })).toBeVisible()
    const lists = await readCollection<{ id: string }>(page, 'lists')
    expect(lists.find((l) => l.id === 'list1')).toBeUndefined()
  })
})
