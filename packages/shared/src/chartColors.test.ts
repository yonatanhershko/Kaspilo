import { describe, expect, it } from 'vitest';

import { distinctColors } from './chartColors';

describe('distinctColors', () => {
  it('leaves different colors as they are', () => {
    expect(distinctColors(['#6FB5B0', '#E8A87C'])).toEqual(['#6FB5B0', '#E8A87C']);
  });
  it('gives every repeat its own shade, whatever the letter case', () => {
    const out = distinctColors(['#6FB5B0', '#6fb5b0', '#6FB5B0', '#6FB5B0', '#6FB5B0']);
    expect(out[0]).toBe('#6FB5B0');
    expect(out[1]).toBe('#B7DAD8');
    expect(new Set(out).size).toBe(5);
  });
  it('keeps eleven slices of one color apart', () => {
    expect(new Set(distinctColors(Array(11).fill('#6FB5B0'))).size).toBe(11);
  });
  it('never picks a shade another slice already has', () => {
    // #B7DAD8 is the first shade of #6FB5B0 and also a saved color here.
    const out = distinctColors(['#6FB5B0', '#6FB5B0', '#B7DAD8']);
    expect(out[2]).toBe('#B7DAD8');
    expect(new Set(out).size).toBe(3);
  });
  it('leaves a color it cannot read', () => {
    expect(distinctColors(['red', 'red'])).toEqual(['red', 'red']);
  });
});
