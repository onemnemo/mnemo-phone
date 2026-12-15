import { useEffect, useState } from 'react';

/** How far the on-screen keyboard reaches up from the bottom of the layout viewport. */
export function keyboardInset(): number {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
}

// Android resizes the window around the keyboard, so there the inset stays 0.
// iOS keeps the window and shrinks the visual viewport instead.
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(keyboardInset);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setInset(keyboardInset());
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}

/**
 * Keeps `--keyboard-inset` on the root element current, so sheets can end above the keyboard.
 * It writes the style directly, since a state change here would re-render the whole page on every frame of the keyboard animation.
 */
export function trackKeyboardInset(): () => void {
  const viewport = window.visualViewport;
  const root = document.documentElement;
  const update = () => root.style.setProperty('--keyboard-inset', `${keyboardInset()}px`);
  update();
  if (!viewport) return () => root.style.removeProperty('--keyboard-inset');
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
    root.style.removeProperty('--keyboard-inset');
  };
}
