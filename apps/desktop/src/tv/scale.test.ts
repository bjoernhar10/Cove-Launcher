import { describe, expect, it } from "vitest";
import { tvScale } from "./scale.ts";

describe("tvScale", () => {
  it("keeps handhelds at their own size and makes TVs larger", () => {
    expect(tvScale(1280, 800)).toBe(1);
    expect(tvScale(1920, 1200)).toBe(1.5);
    expect(tvScale(1920, 1080)).toBe(1.5);
    expect(tvScale(3840, 2160)).toBe(1.5);
    expect(tvScale(1600, 900)).toBe(1.25);
    expect(tvScale(1920, 720)).toBe(1);
  });
});
