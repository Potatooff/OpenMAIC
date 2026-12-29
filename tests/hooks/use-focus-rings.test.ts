// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { useFocusRings } from '@/lib/hooks/use-focus-rings';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  localStorage.clear();
  delete document.documentElement.dataset.focusRings;
});

function probe() {
  let current: ReturnType<typeof useFocusRings> | undefined;
  function Probe() {
    current = useFocusRings();
    return null;
  }
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Probe)));
  return () => current!;
}

describe('useFocusRings', () => {
  it('defaults to enabled with no attribute', () => {
    const get = probe();
    expect(get()[0]).toBe(true);
    expect(document.documentElement.dataset.focusRings).toBeUndefined();
  });

  it('reads a stored off choice', () => {
    localStorage.setItem('focus-rings', 'off');
    const get = probe();
    expect(get()[0]).toBe(false);
  });

  it('disabling sets the attribute and persists; enabling clears both', () => {
    const get = probe();
    act(() => get()[1](false));
    expect(document.documentElement.dataset.focusRings).toBe('off');
    expect(localStorage.getItem('focus-rings')).toBe('off');
    act(() => get()[1](true));
    expect(document.documentElement.dataset.focusRings).toBeUndefined();
    expect(localStorage.getItem('focus-rings')).toBe('on');
  });
});
