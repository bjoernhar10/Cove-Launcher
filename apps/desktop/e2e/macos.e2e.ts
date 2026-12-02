import { expect, test, type Page } from "@playwright/test";
import { MAC_USER_AGENT, openCove } from "./app.ts";

/** The macOS look and the menu bar's actions (the core sends them as `menu-action`). */
test.use({ userAgent: MAC_USER_AGENT });

async function menu(page: Page, action: string): Promise<void> {
  await page.evaluate((a) => {
    (window as unknown as { __cove: { emit: (event: string, payload: unknown) => void } }).__cove.emit("menu-action", a);
  }, action);
}

test("macOS uses the system title bar and the menu bar navigates", async ({ page }) => {
  await openCove(page, "/");
  await expect(page.locator("html")).toHaveAttribute("data-platform", "macos");
  // The traffic lights replace Cove's own window buttons.
  await expect(page.getByRole("button", { name: "Schließen" })).toHaveCount(0);
  await expect(page.locator("[aria-keyshortcuts]")).toHaveAttribute("aria-keyshortcuts", "Meta+K");

  await menu(page, "nav-downloads");
  await expect(page).toHaveURL(/#\/downloads$/);
  await menu(page, "settings");
  await expect(page).toHaveURL(/#\/settings\/general$/);
  await menu(page, "add-game");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("quit asks while a download runs", async ({ page }) => {
  await openCove(page, "/downloads");
  const quit = () => page.evaluate(() => (window as unknown as { __cove: { core: { quit: boolean } } }).__cove.core.quit);
  const running = await page.evaluate(() => {
    const items = (window as unknown as { __cove: { core: { downloads: { status: string }[] } } }).__cove.core.downloads;
    return items.some((d) => d.status === "downloading");
  });
  await menu(page, "quit");
  if (running) {
    const dialog = page.getByRole("dialog", { name: "Cove beenden?" });
    await expect(dialog).toBeVisible();
    expect(await quit()).toBe(false);
    await dialog.getByRole("button", { name: "Beenden" }).click();
  }
  await expect.poll(quit).toBe(true);
});

test("the system accent follows macOS", async ({ page }) => {
  await openCove(page, "/settings/appearance");
  await page.evaluate(() => {
    (window as unknown as { __cove: { core: { systemAccent: string } } }).__cove.core.systemAccent = "sage";
  });
  await page.getByRole("radio", { name: "System" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("html")).toHaveAttribute("data-accent", "sage");
});
