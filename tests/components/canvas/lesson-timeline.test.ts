// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LessonTimeline } from '@/components/canvas/lesson-timeline';
import type { Action } from '@/lib/types/action';

vi.mock('@/lib/hooks/use-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(() => {
  if (root) act(() => root!.unmount());
  root = undefined;
  document.body.replaceChildren();
});

const actions = [
  { id: 's1', type: 'speech', text: 'First sentence.' },
  { id: 'sp', type: 'spotlight', elementId: 'e1' },
  { id: 's2', type: 'speech', text: 'Second sentence.' },
  { id: 's3', type: 'speech', text: 'Third sentence.' },
] as unknown as Action[];

async function render(
  currentActionIndex: number,
  onJump = vi.fn(),
  canJump: (actionIndex: number) => boolean = () => true,
) {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(createElement(LessonTimeline, { actions, currentActionIndex, canJump, onJump })),
  );
  return { container, onJump };
}

describe('LessonTimeline', () => {
  it('shows one segment per sentence and marks where playback is', async () => {
    const { container } = await render(2);
    const segments = container.querySelectorAll('[data-state]');
    expect([...segments].map((s) => s.getAttribute('data-state'))).toEqual([
      'done',
      'current',
      'todo',
    ]);
    expect(container.textContent).toContain('2/3');
  });

  it('jumps to a clicked sentence, and steps back and forward', async () => {
    const { container, onJump } = await render(2);
    const segments = container.querySelectorAll<HTMLButtonElement>('[data-state]');
    await act(async () => segments[2].click());
    expect(onJump).toHaveBeenLastCalledWith(3);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="stage.timeline.previous"]')!.click(),
    );
    expect(onJump).toHaveBeenLastCalledWith(0);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="stage.timeline.next"]')!.click(),
    );
    expect(onJump).toHaveBeenLastCalledWith(3);
  });

  it('turns segments off that cannot be reached', async () => {
    const { container } = await render(0, vi.fn(), (i: number) => i === 0);
    const segments = container.querySelectorAll<HTMLButtonElement>('[data-state]');
    expect([...segments].map((s) => s.disabled)).toEqual([false, true, true]);
  });
});
