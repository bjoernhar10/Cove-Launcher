import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { App } from "../App.tsx";
import { installFakeCore } from "../test/fakeCore.ts";

beforeEach(() => {
  window.location.hash = "#/settings/general";
});

it("previews a Playnite library and applies it", async () => {
  const core = installFakeCore();
  core.launcherImport = {
    kind: "playnite",
    path: "/home/user/Playnite/library",
    found: 10,
    updated: 2,
    added: 1,
    skipped: 3,
  };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Playnite" }));
  expect(await screen.findByRole("dialog", { name: "Übernehmen" })).toBeDefined();
  expect(screen.getByText("10")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
  expect(await screen.findByText("2 aktualisiert, 1 neu, 3 unverändert.")).toBeDefined();
  expect(core.launcherImports).toEqual([{ path: "/home/user/Playnite/library", kind: "playnite" }]);
});
