import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/**
 * Issue #14: editing an existing list happens on a dedicated screen (reached via "Edit list"
 * from the consumption view), not inline — and uses the same builder as list creation.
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

test.describe('dedicated list edit', () => {
  test('edit an existing list from the consumption view', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')

    // Consumption view → dedicated edit screen.
    await page.getByRole('link', { name: 'Edit list' }).click()
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'List name' })).toHaveValue('Weekend shop')

    // Add an existing catalog item, then review and save.
    await page.getByPlaceholder('Search the catalog').fill('Bread')
    await page.locator('.picker__add', { hasText: 'Bread' }).click()
    await page.getByRole('button', { name: 'Review list' }).click()
    await expect(page.getByRole('heading', { name: 'Review list' })).toBeVisible()
    await page.getByRole('button', { name: 'Save' }).click()

    // Back on the consumption view, grouped by label — the new item now shows.
    await expect(page.getByRole('heading', { name: 'Weekend shop' })).toBeVisible()
    await expect(page.locator('.check__name')).toHaveText(['Carrot', 'Bread'])

    // The edit was committed.
    const lists = await readCollection<{ id: string; items: { ingredientId: string }[] }>(page, 'lists')
    const list = lists.find((l) => l.id === 'list1')!
    expect(list.items.map((it) => it.ingredientId).sort()).toEqual(['bread', 'carrot'])
  })

  test('the item search box stays above the selected items (mobile-friendly)', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    // The search box must sit above the (growing) selected-items list so adding stays within
    // reach on mobile instead of being pushed to the bottom of a long list.
    const searchTop = await page
      .getByPlaceholder('Search the catalog')
      .evaluate((el) => el.getBoundingClientRect().top)
    const firstItemTop = await page
      .locator('.picker__name')
      .first()
      .evaluate((el) => el.getBoundingClientRect().top)
    expect(searchTop).toBeLessThan(firstItemTop)
  })

  test('create a new item mid-edit returns to the edit screen with work intact', async ({
    page,
  }) => {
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

    // Back on the edit screen: the list name is preserved and the new item is attached.
    await expect(page.getByRole('heading', { name: 'Edit list' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'List name' })).toHaveValue('Weekend shop')
    await expect(page.locator('.picker__name')).toContainText(['Carrot', 'Yogurt'])

    // Review and save, then confirm the item persisted on the list.
    await page.getByRole('button', { name: 'Review list' }).click()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: 'Weekend shop' })).toBeVisible()

    const ingredients = await readCollection<{ id: string; name: string }>(page, 'ingredients')
    const yogurt = ingredients.find((i) => i.name === 'Yogurt')!
    const lists = await readCollection<{ id: string; items: { ingredientId: string }[] }>(page, 'lists')
    const list = lists.find((l) => l.id === 'list1')!
    expect(list.items.map((it) => it.ingredientId)).toContain(yogurt.id)
  })

  test('editing goes through a review pass whose ticks persist as bought', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1/edit')

    // Build → Review (same pass as creation).
    await page.getByRole('button', { name: 'Review list' }).click()
    await expect(page.getByRole('heading', { name: 'Review list' })).toBeVisible()

    // Tick "already have" for Carrot, then save.
    await page.getByText('Carrot').click()
    await page.getByRole('button', { name: 'Save' }).click()

    // Back on the consumption view, Carrot shows as already bought (1/1).
    await expect(page.getByRole('heading', { name: 'Weekend shop' })).toBeVisible()
    await expect(page.locator('.shop__status')).toContainText('1/1 bought')

    const lists = await readCollection<{ id: string; bought: string[] }>(page, 'lists')
    expect(lists.find((l) => l.id === 'list1')!.bought).toEqual(['carrot|piece'])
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
