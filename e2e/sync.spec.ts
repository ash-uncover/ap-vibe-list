import { test, expect } from '@playwright/test'
import { enterDemoWithData, readCollection, simulateRemoteChange } from './helpers'

/**
 * The data service watches for remote changes (the GitHub backend polls the repo head every few
 * seconds). The shopping screen shows a live, merged view of the ticked set, and ticks from
 * parallel shoppers merge instead of clobbering each other. Driven through demo mode, whose mock
 * tracks a repo head and enforces sha optimistic-concurrency like GitHub.
 */
function seed() {
  return {
    labels: [],
    ingredients: [
      { id: 'carrot', name: 'Carrot', defaultUnit: 'piece', labelIds: [] },
      { id: 'milk', name: 'Milk', defaultUnit: 'piece', labelIds: [] },
    ],
    lists: [
      {
        id: 'list1',
        name: 'Weekend shop',
        status: 'active',
        createdAt: new Date().toISOString(),
        items: [
          { ingredientId: 'carrot', quantity: 1, unit: 'piece' },
          { ingredientId: 'milk', quantity: 1, unit: 'piece' },
        ],
        recipes: [],
        bought: [],
      },
    ],
  }
}

const listWithBought = (bought: string[]) => [
  {
    id: 'list1',
    name: 'Weekend shop',
    status: 'active',
    createdAt: new Date().toISOString(),
    items: [
      { ingredientId: 'carrot', quantity: 1, unit: 'piece' },
      { ingredientId: 'milk', quantity: 1, unit: 'piece' },
    ],
    recipes: [],
    bought,
  },
]

test.describe('remote sync & parallel shopping', () => {
  test('shows a toast when the data changes remotely', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists')
    await expect(page.getByRole('heading', { name: 'Lists' })).toBeVisible()

    await page.waitForTimeout(600) // let the app learn the current head
    await simulateRemoteChange(page, 'lists', listWithBought(['carrot|piece']))

    await expect(page.locator('.toast')).toBeVisible({ timeout: 9000 })
  })

  test('remote ticks appear live on the open shopping screen', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')
    await expect(page.locator('.shop__status')).toContainText('0/2')

    await page.waitForTimeout(600)
    await simulateRemoteChange(page, 'lists', listWithBought(['carrot|piece', 'milk|piece']))

    // The 5s poll refreshes the committed list and the view reflects both ticks.
    await expect(page.locator('.shop__status')).toContainText('2/2', { timeout: 9000 })
  })

  test('a concurrent remote tick is merged, not lost', async ({ page }) => {
    await enterDemoWithData(page, seed())
    await page.goto('lists/list1')
    await expect(page.locator('.shop__status')).toContainText('0/2')

    // Another shopper commits "Milk" (bumping the file sha)...
    await simulateRemoteChange(page, 'lists', listWithBought(['milk|piece']))
    // ...and we tick "Carrot" before our next poll — our write rebases onto theirs and merges.
    await page.getByText('Carrot').click()

    await expect
      .poll(async () => {
        const lists = await readCollection<{ id: string; bought: string[] }>(page, 'lists')
        return [...(lists.find((l) => l.id === 'list1')?.bought ?? [])].sort()
      })
      .toEqual(['carrot|piece', 'milk|piece'])
  })
})
