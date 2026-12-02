import { test, expect } from '@playwright/test'
import { enterDemoWithData, simulateRemoteChange } from './helpers'

/**
 * The data service watches for remote changes (the GitHub backend polls the repo head every few
 * seconds) and surfaces a notification when data was changed elsewhere. Driven here through demo
 * mode, whose mock tracks a repo head that advances on every write.
 */
test.describe('remote change notification', () => {
  test('shows a toast when the data changes remotely', async ({ page }) => {
    await enterDemoWithData(page, {
      labels: [],
      ingredients: [{ id: 'carrot', name: 'Carrot', defaultUnit: 'piece', labelIds: [] }],
      lists: [
        {
          id: 'list1',
          name: 'Weekend shop',
          status: 'active',
          createdAt: new Date().toISOString(),
          items: [{ ingredientId: 'carrot', quantity: 1, unit: 'piece' }],
          recipes: [],
          bought: [],
        },
      ],
    })
    await page.goto('lists')
    await expect(page.getByRole('heading', { name: 'Lists' })).toBeVisible()

    // Let the app learn the current head, then simulate another session committing a change.
    await page.waitForTimeout(600)
    await simulateRemoteChange(page, 'lists', [
      {
        id: 'list1',
        name: 'Weekend shop (edited elsewhere)',
        status: 'active',
        createdAt: new Date().toISOString(),
        items: [{ ingredientId: 'carrot', quantity: 5, unit: 'piece' }],
        recipes: [],
        bought: [],
      },
    ])

    // The 5s poll detects the moved head and notifies.
    await expect(page.locator('.toast')).toBeVisible({ timeout: 9000 })
  })
})
