# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .playwright/tests/signin-approve-e2e.test.ts >> sign-in flow is available
- Location: .playwright/tests/signin-approve-e2e.test.ts:12:1

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: page.waitForLoadState: Test timeout of 30000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - banner [ref=e2]:
    - generic [ref=e3]:
      - link "LendLoop" [ref=e4] [cursor=pointer]:
        - /url: ""
        - generic [aria-hidden] [ref=e5]: L
        - text: LendLoop
      - navigation [ref=e6]:
        - link "Board" [ref=e7] [cursor=pointer]:
          - /url: ""
        - button "Sign in" [ref=e8] [cursor=pointer]
  - main [ref=e9]:
    - generic [ref=e10]:
      - generic [ref=e11]: Neighbourhood tool lending
      - heading "Borrow the drill. Return the ladder. Skip the group chat." [level=1] [ref=e12]
      - paragraph [ref=e13]: "LendLoop is one board for the tools on your street: what exists, whether it is free on the dates you need, and who is borrowing what. Owners get a signed webhook when a request arrives; overdue borrowers get reminded without anyone sending an awkward text."
    - region "Public tool board" [ref=e15]:
      - generic [ref=e16]:
        - button "All tools" [pressed] [ref=e17] [cursor=pointer]
        - button "Power tools" [ref=e18] [cursor=pointer]
        - button "Garden" [ref=e19] [cursor=pointer]
        - button "Camping" [ref=e20] [cursor=pointer]
        - button "Kitchen" [ref=e21] [cursor=pointer]
        - button "Sports" [ref=e22] [cursor=pointer]
        - button "Other" [ref=e23] [cursor=pointer]
      - generic [ref=e24]:
        - article [ref=e25]:
          - generic [ref=e26]:
            - heading "4-person dome tent" [level=3] [ref=e27]
            - generic [ref=e28]:
              - generic [aria-hidden] [ref=e29]: ●
              - text: Available now
          - paragraph [ref=e30]: "Camping · Condition: good"
          - paragraph [ref=e31]: Sleeps four, two seasons. Includes groundsheet and pegs.
          - generic [ref=e32]:
            - generic [ref=e33]: Ready to borrow
            - button "Sign in to request" [ref=e34] [cursor=pointer]
        - article [ref=e35]:
          - generic [ref=e36]:
            - heading "6m aluminium ladder" [level=3] [ref=e37]
            - generic [ref=e38]:
              - generic [aria-hidden] [ref=e39]: ●
              - text: Available now
          - paragraph [ref=e40]: "Garden · Condition: fair"
          - paragraph [ref=e41]: Extension ladder, stable but heavy. Two people to move it.
          - generic [ref=e42]:
            - generic [ref=e43]: Ready to borrow
            - button "Sign in to request" [ref=e44] [cursor=pointer]
        - article [ref=e45]:
          - generic [ref=e46]:
            - heading "KitchenAid stand mixer" [level=3] [ref=e47]
            - generic [ref=e48]:
              - generic [aria-hidden] [ref=e49]: ●
              - text: Available now
          - paragraph [ref=e50]: "Kitchen · Condition: new"
          - paragraph [ref=e51]: Bowl, whisk and dough hook. Please hand-wash the bowl.
          - generic [ref=e52]:
            - generic [ref=e53]: Ready to borrow
            - button "Sign in to request" [ref=e54] [cursor=pointer]
        - article [ref=e55]:
          - generic [ref=e56]:
            - heading "Bosch hammer drill" [level=3] [ref=e57]
            - generic [ref=e58]:
              - generic [aria-hidden] [ref=e59]: ●
              - text: Available now
          - paragraph [ref=e60]: "Power tools · Condition: good"
          - paragraph [ref=e61]: Corded hammer drill with a full bit set. Great for masonry.
          - generic [ref=e62]:
            - generic [ref=e63]: Ready to borrow
            - button "Sign in to request" [ref=e64] [cursor=pointer]
        - article [ref=e65]:
          - generic [ref=e66]:
            - heading "Badminton set" [level=3] [ref=e67]
            - generic [ref=e68]:
              - generic [aria-hidden] [ref=e69]: ●
              - text: Available now
          - paragraph [ref=e70]: "Sports · Condition: worn"
          - paragraph [ref=e71]: Two rackets, net and four shuttles. Net has one repaired spot.
          - generic [ref=e72]:
            - generic [ref=e73]: Ready to borrow
            - button "Sign in to request" [ref=e74] [cursor=pointer]
    - generic [ref=e75]:
      - paragraph [ref=e76]: Public board shows tools and availability only — never owner names, emails or addresses. Owners and borrowers are the only people who can see a loan.
      - paragraph [ref=e77]: Every notification leaves Convex signed with HMAC-SHA256 over the raw request body, and every write-back is idempotent.
  - generic [ref=e80]:
    - generic [ref=e81]: Drag to move the badge to another corner. To move it with a keyboard, open Preferences and choose Position.
    - button "Open Next.js Dev Tools" [ref=e84]
  - alert [ref=e88]
  - dialog [active] [ref=e91]:
    - generic [ref=e93]:
      - generic [ref=e94]:
        - button "Close modal" [ref=e95] [cursor=pointer]
        - generic [ref=e99]:
          - heading "Sign in to My Application" [level=1] [ref=e100]
          - paragraph [ref=e101]: Welcome back! Please sign in to continue
        - generic [ref=e102]:
          - button "Continue with Google" [ref=e105] [cursor=pointer]
          - paragraph [ref=e112]: or
          - generic [ref=e114]:
            - generic [ref=e115]:
              - generic [ref=e118]:
                - generic [ref=e119]: Email address
                - textbox "Email address" [required] [ref=e121]:
                  - /placeholder: Enter your email address
              - generic:
                - generic: Password
                - generic:
                  - textbox:
                    - /placeholder: Enter your password
                  - button
            - button "Continue" [ref=e124] [cursor=pointer]
      - generic [ref=e128]:
        - generic [ref=e129]:
          - generic [ref=e130]: Don’t have an account?
          - link "Sign up" [ref=e131] [cursor=pointer]:
            - /url: CLERK-ROUTER/VIRTUAL/sign-up
        - generic [ref=e133]:
          - generic [ref=e135]:
            - paragraph [ref=e136]: Secured by
            - link "Clerk logo" [ref=e137] [cursor=pointer]:
              - /url: https://go.clerk.com/components
          - paragraph [ref=e143]: Development mode
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | 
  3  | const BASE = 'http://localhost:3000';
  4  | 
  5  | test('app loads successfully', async ({ page }) => {
  6  |   await page.goto(BASE);
  7  |   // Use getByRole instead of text= to avoid ambiguity with multiple elements
  8  |   await expect(page.getByRole('link', { name: 'LendLoop' })).toBeVisible({ timeout: 10000 });
  9  |   await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible({ timeout: 10000 });
  10 | });
  11 | 
  12 | test('sign-in flow is available', async ({ page }) => {
  13 |   await page.goto(BASE);
  14 |   await page.getByRole('button', { name: 'Sign in' }).click();
> 15 |   await page.waitForLoadState('networkidle');
     |              ^ Error: page.waitForLoadState: Test timeout of 30000ms exceeded.
  16 |   // Should end up on a sign-in page or back home
  17 |   await expect(page).toHaveURL(/.*\//);
  18 | });
  19 | 
  20 | test('board displays tools', async ({ page }) => {
  21 |   await page.goto(BASE);
  22 |   await expect(page.getByRole('link', { name: 'LendLoop' })).toBeVisible();
  23 |   // Cards should be present (they may be skeleton cards on first load)
  24 |   const cardCount = await page.locator('.card').count();
  25 |   // At minimum the page should load without error
  26 |   await expect(page).toHaveTitle(/LendLoop/);
  27 | });
  28 | 
```