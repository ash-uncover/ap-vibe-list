import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection } from './helpers'

/** A list referencing four ingredients across two labels plus one unlabeled item. */
function seed() {
  return {
    labels: [
      { id: 'veg', name: 'Vegetables' },
      { id: 'dairy', name: 'Dairy' },
      { id: 'unused', name: 'Unused' }, // no ingredient uses it — must not appear as a group
    ],
    ingredients: [
      { id: 'carrot', name: 'Carrot', defaultUnit: 'piece', labelIds: ['veg'] },
      { id: 'tomato', name: 'Tomato', defaultUnit: 'piece', labelIds: ['veg'] },
      { id: 'milk', name: 'Milk', defaultUnit: 'piece', labelIds: ['dairy'] },
      { id: 'salt', name: 'Salt', defaultUnit: 'piece', labelIds: [] }, // unlabeled → "Other"
    ],
    lists: [
      {
        id: 'list1',
        name: 'Weekend shop',
        status: 'active',
        createdAt: new Date().toISOString(),
        items: [
          { ingredientId: 'carrot', quantity: 2, unit: 'piece' },
          { ingredientId: 'tomato', quantity: 3, unit: 'piece' },
          { ingredientId: 'milk', quantity: 1, unit: 'piece' },
          { ingredientId: 'salt', quantity: 1, unit: 'piece' },
        ],
        recipes: [],
        bought: [],
      },
    ],
  }
}

test.describe('shopping view — grouped by label', () => {
  test('groups items under label headers, with unlabeled under "Other" and empty labels hidden', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')

    await expect(page.getByRole('heading', { name: 'Weekend shop' })).toBeVisible()

    // Groups follow the label order defined in labels.json (Vegetables before Dairy — i.e. NOT
    // alphabetical), "Other" always last, and the item-less "Unused" label is absent.
    await expect(page.locator('.shop-group__name')).toHaveText(['Vegetables', 'Dairy', 'Other'])

    const veg = page.locator('.shop-group', { hasText: 'Vegetables' })
    await expect(veg.locator('.check__name')).toHaveText(['Carrot', 'Tomato'])

    const other = page.locator('.shop-group', { hasText: 'Other' })
    await expect(other.locator('.check__name')).toHaveText(['Salt'])

    // Items no longer repeat their label inside the row — the group header carries it.
    await expect(page.locator('.check__chips')).toHaveCount(0)

    // Consumption mode is read-only shopping: no inline editor, just an "Edit list" link out.
    await expect(page.getByPlaceholder('Search the catalog')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Edit list' })).toBeVisible()
  })

  test('label groups are collapsible', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')

    const dairy = page.locator('.shop-group', { hasText: 'Dairy' })
    await expect(dairy.locator('.check__name')).toHaveText(['Milk'])

    await dairy.locator('summary').click() // collapse
    await expect(dairy.locator('.check__name')).toBeHidden()

    await dairy.locator('summary').click() // expand again
    await expect(dairy.locator('.check__name')).toBeVisible()
  })

  test('ticking an item updates the group progress and auto-saves immediately', async ({
    page,
  }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')

    const veg = page.locator('.shop-group', { hasText: 'Vegetables' })
    await expect(veg.locator('summary')).toContainText('0/2')
    await veg.getByText('Carrot').click()
    await expect(veg.locator('summary')).toContainText('1/2')

    // No Save button — the tick persists on its own.
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
    await expect
      .poll(async () => {
        const lists = await readCollection<{ id: string; bought: string[] }>(page, 'lists')
        return lists.find((l) => l.id === 'list1')?.bought ?? []
      })
      .toEqual(['carrot|piece'])
  })
})
