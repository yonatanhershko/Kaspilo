/**
 * Chart colors that can be told apart (docs/spec.md "Screens"): the first slice with a color
 * keeps it, each later slice with the same color gets a lighter or darker shade of it that no
 * other slice uses. Display only: the saved color does not change.
 */
const SHADES: [toward: number, amount: number][] = [
  [255, 0.5],
  [0, 0.4],
  [255, 0.7],
  [0, 0.6],
  [255, 0.3],
  [0, 0.2],
  [255, 0.6],
  [0, 0.5],
  [255, 0.4],
  [0, 0.3],
];

function shade(color: string, toward: number, amount: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const channels = [0, 2, 4].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16);
    return Math.round(value + (toward - value) * amount)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`.toUpperCase();
}

/** `colors` are #RRGGBB, in the order the slices are drawn. Same length and order back. */
export function distinctColors(colors: string[]): string[] {
  // Every saved color is taken from the start, so a shade never lands on another slice's color.
  const taken = new Set(colors.map((c) => c.toUpperCase()));
  const seen = new Set<string>();
  return colors.map((color) => {
    const key = color.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      return color;
    }
    const free = SHADES.map(([toward, amount]) => shade(color, toward, amount)).find((c) => !taken.has(c.toUpperCase()));
    if (!free) return color;
    taken.add(free);
    return free;
  });
}
