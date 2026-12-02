import { expect, test } from "@playwright/test";
import { openCove, toasts } from "./app.ts";

test("Erster Start: Einrichtung findet Spiele, verbindet Stores und endet in der Bibliothek", async ({ page }) => {
  await openCove(page, "/", { games: "0" });
  await expect(page).toHaveURL(/#\/setup$/);
  await expect(page.getByRole("heading", { level: 1, name: "Cove einrichten" })).toBeVisible();

  const found = page.getByRole("group", { name: "Gefundene Spiele" });
  await expect(found.getByText("Steam", { exact: true })).toBeVisible();
  await expect(found.getByText("Lutris", { exact: true })).toBeVisible();
  await expect(found.getByText("Playnite", { exact: true })).toBeVisible();
  await expect(found.getByText("1 Spiel: Terraria")).toBeVisible();

  // Playnite left out: only the two games come in.
  await found.getByRole("checkbox").nth(2).uncheck();
  await page.getByRole("button", { name: "2 Spiele hinzufügen" }).click();
  await expect(toasts(page)).toContainText("2 Spiele hinzugefügt.");

  await expect(page.getByRole("list", { name: "Schritte der Einrichtung" }).locator('[aria-current="step"]')).toContainText("Stores verbinden");
  await expect(page.getByText("Cove sieht und speichert keine Passwörter", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Weiter" }).click();

  await expect(page.getByRole("heading", { name: "Alles bereit" })).toBeVisible();
  await expect(page.getByText("2 Spiele sind in deiner Bibliothek.")).toBeVisible();
  await page.getByRole("link", { name: "Zur Bibliothek" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(page.getByRole("main").getByText("Terraria", { exact: true }).first()).toBeVisible();

  // Seen once: the next start goes to Home, even without games.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Bereiche" })).toBeVisible();
  await expect(page).not.toHaveURL(/#\/setup$/);
});

test("Mit Spielen in der Bibliothek öffnet sich die Einrichtung nicht von selbst", async ({ page }) => {
  await openCove(page, "/");
  await expect(page.getByRole("heading", { name: "Weiterspielen" })).toBeVisible();
  await expect(page).not.toHaveURL(/#\/setup$/);
});
