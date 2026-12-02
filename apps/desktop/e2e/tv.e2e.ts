import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openCove } from "./app.ts";

async function pad(page: Page, action: string, kind = "xbox"): Promise<void> {
  await page.evaluate(
    ([a, k]) => {
      (window as unknown as { __cove: { emit: (event: string, payload: unknown) => void } }).__cove.emit("gamepad-input", { action: a, kind: k });
    },
    [action, kind],
  );
}

test.describe("TV-Modus", () => {
  test("mit dem Controller durch Cove: Spiel öffnen, zurück, Bereiche wechseln, Tasten passend zum Controller", async ({ page }) => {
    await openCove(page, "/");
    await page.getByRole("link", { name: "TV-Modus" }).click();
    const sections = page.getByRole("navigation", { name: "TV-Bereiche" });
    await expect(sections).toBeVisible();
    await expect(page.getByRole("region", { name: "Weiterspielen" })).toBeVisible();

    // The first press puts the focus on the first game, the next ones move it.
    await pad(page, "down");
    const first = page.getByRole("region", { name: "Weiterspielen" }).getByRole("link").first();
    await expect(first).toBeFocused();
    await pad(page, "right");
    const second = page.getByRole("region", { name: "Weiterspielen" }).getByRole("link").nth(1);
    await expect(second).toBeFocused();
    const title = (await second.locator("p").last().textContent()) ?? "";
    await pad(page, "confirm");
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await pad(page, "back");
    await expect(page.getByRole("region", { name: "Weiterspielen" })).toBeVisible();

    // RB/R1 switches to the library; the labels follow the controller.
    await pad(page, "nextTab", "playstation");
    await expect(sections.getByRole("link", { name: "Bibliothek" })).toHaveAttribute("aria-current", "page");
    const hints = page.getByRole("list", { name: "Controller-Tasten" });
    await expect(hints.getByRole("img", { name: "Taste Kreuz" })).toBeVisible();
    await expect(hints.getByRole("img", { name: "Taste Kreis" })).toBeVisible();
    await pad(page, "prevTab", "switch");
    // Nintendo: the bottom button is B, the right one A.
    await expect(hints.getByRole("img", { name: "Taste B" })).toBeVisible();
    await expect(sections.getByRole("img", { name: "Taste L" })).toBeVisible();

    // Search with the on-screen keyboard.
    await pad(page, "tertiary", "xbox");
    const keyboard = page.getByRole("group", { name: "Bildschirmtastatur" });
    for (const key of ["T", "I", "D"]) await keyboard.getByRole("button", { name: key, exact: true }).click();
    await expect(page.getByRole("link", { name: "Tidewater" })).toBeVisible();

    // Start opens the settings, from there back to the desktop.
    await pad(page, "menu");
    await page.getByRole("button", { name: "Zum Desktop-Modus" }).click();
    await expect(page.getByRole("navigation", { name: "Bereiche" })).toBeVisible();
  });

  test("Handheld: Uhr und Akku, Schnellmenü beendet das laufende Spiel, Größe passt zum Bildschirm", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openCove(page, "/library/game-0");
    await page.evaluate(() => {
      (window as unknown as { __cove: { core: { power: unknown } } }).__cove.core.power = { percent: 76, charging: false };
    });
    const title = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
    await page.getByRole("button", { name: "Spielen", exact: true }).click();
    await expect(page.getByRole("button", { name: "Läuft", exact: true })).toBeVisible();

    await page.getByRole("link", { name: "TV-Modus" }).click();
    await expect(page.getByRole("img", { name: "Akku 76 %" })).toBeVisible();
    await expect(page.locator("header time")).toHaveText(/\d{2}:\d{2}/);
    // Steam Deck size: no extra zoom, so more games fit.
    const root = page.locator("[data-tv] > div");
    await expect(root).toHaveAttribute("style", /zoom: 1;/);

    // View / Select opens the quick menu; quitting the game takes it out of the list.
    await pad(page, "view");
    const menu = page.getByRole("dialog", { name: "Schnellmenü" });
    await expect(menu.getByText(title, { exact: true })).toBeVisible();
    await menu.getByRole("button", { name: "Spiel beenden" }).click();
    await expect(menu.getByText(title, { exact: true })).toHaveCount(0);
    await pad(page, "back");
    await expect(menu).toBeHidden();

    // A TV-sized window draws everything 1.5 times larger.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(root).toHaveAttribute("style", /zoom: 1.5;/);

    // The touch button opens it too, and it leads back to the desktop.
    await page.getByRole("button", { name: "Schnellmenü" }).click();
    await menu.getByRole("button", { name: "Zum Desktop-Modus" }).click();
    await expect(page.getByRole("navigation", { name: "Bereiche" })).toBeVisible();
  });

  test("Status und Sterne auf der TV-Spielseite mit dem Steuerkreuz setzen", async ({ page }) => {
    await openCove(page, "/");
    await page.evaluate(() => {
      window.location.hash = "#/tv/game/game-0";
    });
    const status = page.getByRole("group", { name: "Status" });
    await expect(status).toBeVisible();
    await expect(page.locator("[data-tv-play] button")).toBeFocused();

    // Down leaves the play button for the status row (which button depends on the
    // screen size); left to the first, then right; confirm picks a status.
    await pad(page, "down");
    await expect(status.locator(":focus")).toHaveCount(1);
    for (let i = 0; i < 5; i += 1) await pad(page, "left");
    await expect(status.getByRole("button").first()).toBeFocused();
    await pad(page, "right");
    await pad(page, "right");
    await expect(status.getByRole("button", { name: "Spiele ich gerade" })).toBeFocused();
    await pad(page, "confirm");
    await expect(status.getByRole("button", { name: "Spiele ich gerade" })).toHaveAttribute("aria-pressed", "true");

    // Down reaches the star below; left to the first, right to the fourth.
    await pad(page, "down");
    const stars = page.getByRole("group", { name: "Bewertung" });
    await expect(stars.locator(":focus")).toHaveCount(1);
    for (let i = 0; i < 4; i += 1) await pad(page, "left");
    await expect(stars.getByRole("button").first()).toBeFocused();
    for (let i = 0; i < 3; i += 1) await pad(page, "right");
    await pad(page, "confirm");
    await expect(stars.getByRole("button", { name: "4 Sterne" })).toHaveAttribute("aria-pressed", "true");

    // Both are the same values the desktop game page shows.
    await page.evaluate(() => {
      window.location.hash = "#/library/game-0";
    });
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("playing");
    await expect(page.getByRole("button", { name: "4 Sterne" })).toHaveAttribute("aria-pressed", "true");
  });

  test("der Controller bedient auch den Desktop und schließt Dialoge", async ({ page }) => {
    await openCove(page, "/library");
    await page.getByRole("button", { name: "Spiel hinzufügen" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await pad(page, "back");
    await expect(page.getByRole("dialog")).toBeHidden();
    await pad(page, "home");
    await expect(page.getByRole("navigation", { name: "TV-Bereiche" })).toBeVisible();
  });

  for (const route of ["/tv", "/tv/library", "/tv/search", "/tv/downloads", "/tv/settings", "/tv/game/game-0"]) {
    test(`WCAG 2.1 AA: ${route}`, async ({ page }) => {
      await openCove(page, "/");
      await page.evaluate((r) => {
        window.location.hash = `#${r}`;
      }, route);
      await expect(page.getByRole("navigation", { name: "TV-Bereiche" })).toBeVisible();
      await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const report = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
      expect(report, report.join("\n")).toEqual([]);
    });
  }
});
