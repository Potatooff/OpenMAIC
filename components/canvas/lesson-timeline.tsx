'use client';

import { useMemo, useState } from 'react';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { Action } from '@/lib/types/action';
import {
  buildActionNavigationTargets,
  getActionLineProgress,
  getNextSafeSpeechActionIndex,
  getPreviousSafeSpeechActionIndex,
} from '@/lib/playback/action-navigation';

export interface LessonTimelineProps {
  readonly actions: readonly Action[];
  readonly currentActionIndex: number;
  /** Whether a sentence can be jumped to from where playback is now. */
  readonly canJump: (actionIndex: number) => boolean;
  readonly onJump: (actionIndex: number) => void;
  /** A live question or discussion has the floor: nothing to seek. */
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * The page's narration as a seek bar: one segment per spoken sentence. A
 * click on a segment replays the page from that sentence (the whiteboard and
 * slide state before it are rebuilt), so a learner never restarts a page to
 * hear one part again. The arrows step one sentence back or forward.
 */
export function LessonTimeline({
  actions,
  currentActionIndex,
  canJump,
  onJump,
  disabled,
  className,
}: LessonTimelineProps) {
  const { t } = useI18n();
  const targets = useMemo(() => buildActionNavigationTargets(actions), [actions]);
  const { currentLine, totalLines } = getActionLineProgress(actions, currentActionIndex);
  const [hovered, setHovered] = useState<number | null>(null);

  if (totalLines < 2) return null;

  const previous = getPreviousSafeSpeechActionIndex(actions, currentActionIndex);
  // Replaying the current sentence counts as "back" when it is under way.
  const currentTarget = targets[currentLine - 1];
  const backTarget =
    currentTarget &&
    currentTarget.actionIndex < currentActionIndex &&
    canJump(currentTarget.actionIndex)
      ? currentTarget.actionIndex
      : previous;
  const next = getNextSafeSpeechActionIndex(actions, currentActionIndex);
  const canBack = !disabled && backTarget !== null && canJump(backTarget);
  const canNext = !disabled && next !== null && canJump(next);

  const preview = hovered !== null ? speechText(actions[targets[hovered]?.actionIndex]) : null;

  return (
    <div
      data-testid="lesson-timeline"
      className={cn('relative flex h-7 items-center gap-1.5 px-3', className)}
      role="group"
      aria-label={t('stage.timeline.label')}
    >
      <button
        type="button"
        className="grid size-6 shrink-0 place-items-center rounded-md text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink disabled:pointer-events-none disabled:opacity-35"
        onClick={() => backTarget !== null && onJump(backTarget)}
        disabled={!canBack}
        aria-label={t('stage.timeline.previous')}
        title={t('stage.timeline.previous')}
      >
        <ChevronsLeft className="size-3.5" />
      </button>
      <div className="flex h-full min-w-0 flex-1 items-center gap-[3px]">
        {targets.map((target, i) => {
          const line = i + 1;
          const done = line < currentLine;
          const current = line === currentLine;
          const jumpable = !disabled && canJump(target.actionIndex);
          return (
            <button
              key={target.actionId}
              type="button"
              data-state={current ? 'current' : done ? 'done' : 'todo'}
              disabled={!jumpable}
              onClick={() => onJump(target.actionIndex)}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered((h) => (h === i ? null : h))}
              onFocus={() => setHovered(i)}
              onBlur={() => setHovered((h) => (h === i ? null : h))}
              aria-label={t('stage.timeline.position', { current: line, total: totalLines })}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'group/seg flex h-full min-w-[6px] flex-1 items-center outline-none',
                jumpable ? 'cursor-pointer' : 'cursor-default',
              )}
            >
              <span
                className={cn(
                  'block h-1 w-full rounded-full transition-all duration-150',
                  done && 'bg-n-ink/55',
                  current && 'bg-n-blue',
                  !done && !current && 'bg-n-ink/12',
                  jumpable && 'group-hover/seg:h-1.5 group-focus-visible/seg:h-1.5',
                  jumpable && !current && 'group-hover/seg:bg-n-ink/70',
                  !jumpable && !current && 'opacity-50',
                )}
              />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="grid size-6 shrink-0 place-items-center rounded-md text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink disabled:pointer-events-none disabled:opacity-35"
        onClick={() => next !== null && onJump(next)}
        disabled={!canNext}
        aria-label={t('stage.timeline.next')}
        title={t('stage.timeline.next')}
      >
        <ChevronsRight className="size-3.5" />
      </button>
      <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-n-ink-3">
        {currentLine}/{totalLines}
      </span>
      {preview ? (
        <div
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 max-w-[min(480px,90%)] -translate-x-1/2 rounded-md bg-n-ink px-2.5 py-1.5 text-xs leading-5 text-white shadow-n-pop dark:text-black"
        >
          <span className="mr-1.5 font-medium opacity-70">{(hovered ?? 0) + 1}.</span>
          {preview}
        </div>
      ) : null}
    </div>
  );
}

function speechText(action: Action | undefined): string | null {
  if (!action || action.type !== 'speech') return null;
  const text = action.text.replace(/\s+/g, ' ').trim();
  return text.length > 110 ? `${text.slice(0, 107).trimEnd()}…` : text;
}
