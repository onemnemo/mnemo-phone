import { afterEach, describe, expect, it, vi } from 'vitest';

import { keyboardInset } from './keyboard-inset';

afterEach(() => vi.unstubAllGlobals());

const stub = (viewport: { height: number; offsetTop: number } | undefined) =>
  vi.stubGlobal('window', { innerHeight: 852, visualViewport: viewport });

describe('keyboardInset', () => {
  it('is the part of the window the keyboard covers', () => {
    stub({ height: 516, offsetTop: 0 });
    expect(keyboardInset()).toBe(336);
  });

  it('allows for a visual viewport scrolled down inside the window', () => {
    stub({ height: 516, offsetTop: 120 });
    expect(keyboardInset()).toBe(216);
  });

  it('is 0 with no keyboard or no visual viewport', () => {
    stub({ height: 852, offsetTop: 0 });
    expect(keyboardInset()).toBe(0);
    stub(undefined);
    expect(keyboardInset()).toBe(0);
  });
});
