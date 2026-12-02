import { expect, test, type Page } from "@playwright/test";
import { openCove } from "./app.ts";

/** Scrolls through the whole library and returns the 95th percentile frame time in ms. */
async function scrollP95(page: Page): Promise<{ p95: number; count: number }> {
  const frames = await page.evaluate(async () => {
    const main = document.getElementById("main");
    if (!main) throw new Error("no #main");
    const times: number[] = [];
    let last = performance.now();
    while (main.scrollTop + main.clientHeight < main.scrollHeight - 2) {
      main.scrollBy(0, 200);
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      times.push(now - last);
      last = now;
    }
    return times.sort((a, b) => a - b);
  });
  return { p95: frames[Math.floor(frames.length * 0.95)] ?? 0, count: frames.length };
}

// Frame times mean something only on an idle machine: this file is its own
// Playwright project ("performance") that runs after every other test.
test.describe("Leistung", () => {
  test("2500 Spiele: nur sichtbare Karten im DOM, flüssiges Scrollen", async ({ page }) => {
    await openCove(page, "/library", { games: "2500" });
    const list = page.getByRole("list", { name: "Spiele" });
    await expect(list.getByRole("listitem").first()).toBeVisible();
    expect(await list.getByRole("listitem").count()).toBeLessThan(150);
    await expect(list.getByRole("listitem").first()).toHaveAttribute("aria-setsize", "2500");

    // Scroll through the whole library and record frame times.
    const { p95, count } = await scrollP95(page);
    console.log(`Raster: ${String(count)} Frames, p95 ${p95.toFixed(1)} ms`);
    // 60 fps = 16.7 ms per frame; allow one dropped frame on slow CI machines.
    expect(p95).toBeLessThan(34);
    // The last of the 2500 games is reachable.
    await expect(list.getByRole("listitem").filter({ hasText: "Quiet Harbor 105" })).toBeVisible();

    await page.getByRole("radio", { name: "Liste" }).click();
    const rows = page.getByRole("table").getByRole("row");
    expect(await rows.count()).toBeLessThan(100);
    await page.evaluate(() => document.getElementById("main")?.scrollTo({ top: 0 }));
    await expect(page.getByRole("table").getByText("Tidewater", { exact: true })).toBeVisible();
  });

  test("Liquid Glass with 2500 games scrolls about as smoothly as Classic", async ({ page }) => {
    test.setTimeout(90_000);
    // Compared with Classic in the same run: absolute frame times depend on the machine, and the
    // test browser renders without a GPU, where every translucent layer costs.
    const measure = async (design: string) => {
      await openCove(page, "/library", { games: "2500", design });
      await expect(page.getByRole("list", { name: "Spiele" }).getByRole("listitem").first()).toBeVisible();
      return (await scrollP95(page)).p95;
    };
    const classic = await measure("classic");
    const glass = await measure("glass");
    await expect(page.locator("html")).toHaveAttribute("data-design", "glass");
    console.log(`Liquid Glass: p95 ${glass.toFixed(1)} ms (Classic ${classic.toFixed(1)} ms)`);
    expect(glass).toBeLessThan(classic * 1.3);
  });
});
