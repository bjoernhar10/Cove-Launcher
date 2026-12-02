import { expect, test, type Page } from "@playwright/test";
import { LINUX_USER_AGENT, openCove } from "./app.ts";

/**
 * Pixel comparison of the Classic theme: the main pages on Windows and Linux
 * must look exactly like the stored pictures (`visual.e2e.ts-snapshots/`).
 * Only on request, since fonts render differently on other machines:
 * `COVE_VISUAL=1 npx playwright test visual` (add `--update-snapshots` to take new ones).
 */
test.skip(!process.env.COVE_VISUAL, "set COVE_VISUAL=1 for the pixel comparison of the Classic theme");

const ROUTES = [
  "/",
  "/library",
  "/library/game-0",
  "/library/game-0?tab=settings",
  "/catalogue",
  "/catalogue/igdb-1",
  "/downloads",
  "/wishlist",
  "/stats",
  "/year",
  "/storage",
  "/setup",
  "/settings/general",
  "/settings/appearance",
  "/settings/accounts",
  "/tv",
  "/tv/library",
  "/tv/game/game-0",
];

const PLATFORMS = [
  { name: "windows", userAgent: undefined },
  { name: "linux", userAgent: LINUX_USER_AGENT },
] as const;

async function settle(page: Page): Promise<void> {
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete));
  await page.waitForTimeout(500);
}

for (const platform of PLATFORMS) {
  test.describe(`Classic (${platform.name})`, () => {
    if (platform.userAgent) test.use({ userAgent: platform.userAgent });
    for (const route of ROUTES) {
      test(route, async ({ page }) => {
        // A fixed moment: relative dates, the clock and "this year" stay the same.
        await page.clock.setFixedTime(new Date("2026-11-20T15:30:00+01:00"));
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openCove(page, route);
        await settle(page);
        const name = `${platform.name}${route.replace(/[/?=]/g, "_")}.png`;
        await expect(page).toHaveScreenshot(name, { maxDiffPixels: 0, animations: "disabled", caret: "hide" });
      });
    }
  });
}
