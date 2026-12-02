import { expect, test } from "@playwright/test";
import { openCove, toasts } from "./app.ts";

test("a first start asks for the look; Liquid Glass applies at once and stays", async ({ page }) => {
  await openCove(page, "/setup", { games: "0", design: "none" });
  await expect(page.getByRole("heading", { name: "Wähle deinen Look" })).toBeVisible();
  const classic = page.getByRole("radio", { name: /Classic/ });
  await expect(classic).toBeChecked();
  // A radio group: the arrow key picks Liquid Glass.
  await classic.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: /Liquid Glass/ })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-design", "glass");
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("heading", { name: "Wähle deinen Look" })).toHaveCount(0);
  // Kept over a restart (stored locally for the first paint, and in the core).
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-design", "glass");
  // The sidebar is a glass panel.
  const glass = await page.locator("aside[data-sidebar]").evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(glass).toContain("linear-gradient");
});

test("after the update, existing users get one hint that leads to Settings → Design", async ({ page }) => {
  await openCove(page, "/", { design: "none" });
  await expect(toasts(page).filter({ hasText: "Neu: Liquid Glass" })).toBeVisible();
  await page.getByRole("link", { name: "Ausprobieren" }).click();
  await expect(page.getByRole("heading", { name: "Design", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /Liquid Glass/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-design", "glass");
  await page.getByRole("switch", { name: "Transparenz reduzieren" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-transparency", "reduced");
  // Solid panels instead of glass.
  const sidebar = await page.locator("aside[data-sidebar]").evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(sidebar).toBe("none");
});

test("Liquid Glass shows the hero on Home and the glass game page", async ({ page }) => {
  await openCove(page, "/", { design: "glass" });
  const hero = page.locator("[data-glass-hero]");
  await expect(hero).toBeVisible();
  await expect(hero.getByRole("heading", { level: 2 })).toBeVisible();
  // Glass over artwork blurs what lies behind it.
  const blur = await hero.locator("[data-glass=panel]").evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(blur).toContain("blur");
  await page.getByRole("button", { name: "Was soll ich spielen?" }).click();
  await expect(page.getByRole("dialog", { name: "Was soll ich spielen?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto(page.url().replace(/#.*/, "#/library/game-0"));
  await expect(page.locator("dl[data-stats] > div")).toHaveCount(4);
  await expect(page.getByRole("tablist", { name: "Spielbereiche" })).toBeVisible();
});
