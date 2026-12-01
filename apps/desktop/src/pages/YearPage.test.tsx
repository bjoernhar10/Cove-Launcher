import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { App } from "../App.tsx";
import { fakeItem, installFakeCore } from "../test/fakeCore.ts";

beforeEach(() => {
  installFakeCore([fakeItem("tidewater", "Tidewater", { playStatus: "finished" })]);
  window.location.hash = "#/year";
});

it("shows the year, the playtime and a finished game", async () => {
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Dein Jahr 2026" })).toBeDefined();
  expect(await screen.findByRole("heading", { name: "Durchgespielt" })).toBeDefined();
  expect(screen.getAllByRole("link", { name: "Tidewater" }).length).toBeGreaterThan(0);
}, 15_000);
