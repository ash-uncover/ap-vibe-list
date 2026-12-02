import { test, expect } from '@playwright/test'
import { enterDemoWithData } from './helpers'

/**
 * The header exposes a Settings screen (replacing the old Sign out button). Full data-repo
 * management (add / switch / update token) needs the real GitHub API; in demo mode there is no
 * repository or token to manage, so the screen offers a "Leave demo mode" exit. These specs
 * cover what demo mode can reach.
 */
test.describe('settings', () => {
  test('the header links to Settings, not a bare Sign out button', async ({ page }) => {
    await enterDemoWithData(page)
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0)
  })

  test('settings in demo mode shows the demo notice and can leave demo', async ({ page }) => {
    await enterDemoWithData(page)

    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByText(/data lives in this browser/i)).toBeVisible()

    await page.getByRole('button', { name: 'Leave demo mode' }).click()
    // Back to the login screen.
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Data repository' })).toBeVisible()
  })
})
