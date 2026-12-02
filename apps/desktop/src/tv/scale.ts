/**
 * How much larger the TV mode draws: the same type scale, readable from the sofa,
 * but not so large that a handheld's screen (Steam Deck: 1280 × 800) shows only a few games.
 */
export function tvScale(width: number, height: number): number {
  if (width >= 1900 && height >= 1000) return 1.5;
  if (width >= 1500 && height >= 900) return 1.25;
  return 1;
}
