'use client';

import { useEffect, useRef } from 'react';
import {
  MessageSquare,
  Flashlight,
  MousePointer2,
  Play,
  Highlighter,
  SlidersHorizontal,
  StickyNote,
  Eye,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { LectureNoteEntry } from '@/lib/types/chat';
import { InlineActionIcon } from './inline-action-icon';

const ACTION_ICON_ONLY: Record<string, { Icon: typeof Flashlight; style: string }> = {
  spotlight: {
    Icon: Flashlight,
    style:
      'bg-yellow-50 dark:bg-yellow-500/15 border-yellow-300/40 dark:border-yellow-500/30 text-yellow-700 dark:text-yellow-300',
  },
  laser: {
    Icon: MousePointer2,
    style:
      'bg-red-50 dark:bg-red-500/15 border-red-300/40 dark:border-red-500/30 text-red-600 dark:text-red-300',
  },
  play_video: {
    Icon: Play,
    style:
      'bg-yellow-50 dark:bg-yellow-500/15 border-yellow-300/40 dark:border-yellow-500/30 text-yellow-700 dark:text-yellow-300',
  },
  widget_highlight: {
    Icon: Highlighter,
    style:
      'bg-amber-50 dark:bg-amber-500/15 border-amber-300/40 dark:border-amber-500/30 text-amber-700 dark:text-amber-300',
  },
  widget_setState: {
    Icon: SlidersHorizontal,
    style:
      'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300/40 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300',
  },
  widget_annotation: {
    Icon: StickyNote,
    style:
      'bg-sky-50 dark:bg-sky-500/15 border-sky-300/40 dark:border-sky-500/30 text-sky-700 dark:text-sky-300',
  },
  widget_reveal: {
    Icon: Eye,
    style:
      'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300/40 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
  },
};

interface LectureNotesViewProps {
  mobile?: boolean;
  notes: LectureNoteEntry[];
  target?: { sceneId: string; actionIndex: number } | null;
  currentSceneId?: string | null;
  currentActionIndex?: number | null;
  canJumpToAction?: (sceneId: string, actionIndex: number) => boolean;
  onJumpToAction?: (sceneId: string, actionIndex: number) => void;
}

export function LectureNotesView({
  mobile = false,
  notes,
  target,
  currentSceneId,
  currentActionIndex,
  canJumpToAction,
  onJumpToAction,
}: LectureNotesViewProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the current scene note
  useEffect(() => {
    if (!currentSceneId || !containerRef.current) return;
    const el = containerRef.current.querySelector(`[data-scene-id="${currentSceneId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [currentSceneId]);

  useEffect(() => {
    if (target?.sceneId !== currentSceneId || !target) return;
    const frame = requestAnimationFrame(() =>
      containerRef.current
        ?.querySelector('[data-speech-target]')
        ?.scrollIntoView({ block: 'center' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [target, currentSceneId]);

  // Empty state
  if (notes.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-6">
        <p className="text-sm font-medium text-n-ink">{t('chat.lectureNotes.empty')}</p>
        <p className="text-[13px] text-n-ink-2 mt-1">{t('chat.lectureNotes.emptyHint')}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-mobile-notes={mobile || undefined}
      className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-5 scrollbar-hide"
    >
      {notes.map((note, index) => {
        const isCurrent = note.sceneId === currentSceneId;
        const pageNum = index + 1;
        const pageLabel = t('chat.lectureNotes.pageLabel', { n: pageNum });

        return (
          <div
            key={note.sceneId}
            data-scene-id={note.sceneId}
            className={cn(
              'relative mb-6 last:mb-0 border-b border-n-line pb-6 last:border-b-0',
              !isCurrent && 'opacity-80',
            )}
          >
            {/* Page label row */}
            <div className="flex items-center gap-2 mb-1.5">
              <span
                className={cn('text-[13px] font-medium', isCurrent ? 'text-n-blue' : 'text-n-ink-2')}
              >
                {pageLabel}
              </span>
              {isCurrent && (
                <span className="text-[13px] px-1.5 rounded bg-n-blue-bg text-n-ink">
                  {t('chat.lectureNotes.currentPage')}
                </span>
              )}
            </div>

            {/* Scene title */}
            <h4 className="text-lg font-semibold text-n-ink mb-2 leading-7">{note.sceneTitle}</h4>

            {/* Ordered items: spotlight/laser inline at sentence start, discussion as card */}
            <div className="space-y-1">
              {(() => {
                // Build render rows: group inline actions (spotlight/laser) with next speech,
                // but render discussion as its own block
                type Row =
                  | {
                      kind: 'speech';
                      inlineActions: string[];
                      text: string;
                      actionIndex: number;
                      actionId: string;
                    }
                  | { kind: 'discussion'; label?: string; actionIndex: number; actionId: string }
                  | { kind: 'trailing'; inlineActions: string[] };
                const rows: Row[] = [];
                let pendingInline: string[] = [];
                for (const item of note.items) {
                  if (item.kind === 'action' && item.type === 'discussion') {
                    // Flush pending inline actions as trailing if any
                    if (pendingInline.length > 0) {
                      rows.push({
                        kind: 'trailing',
                        inlineActions: pendingInline,
                      });
                      pendingInline = [];
                    }
                    rows.push({
                      kind: 'discussion',
                      label: item.label,
                      actionIndex: item.actionIndex,
                      actionId: item.actionId,
                    });
                  } else if (item.kind === 'action') {
                    pendingInline.push(item.type);
                  } else {
                    rows.push({
                      kind: 'speech',
                      inlineActions: pendingInline,
                      text: item.text,
                      actionIndex: item.actionIndex,
                      actionId: item.actionId,
                    });
                    pendingInline = [];
                  }
                }
                if (pendingInline.length > 0) {
                  rows.push({ kind: 'trailing', inlineActions: pendingInline });
                }
                return rows.map((row, i) => {
                  if (row.kind === 'discussion') {
                    return (
                      <div
                        key={i}
                        className="my-2 flex items-start gap-2 rounded-md bg-n-pink-bg px-3 py-2"
                      >
                        <MessageSquare
                          className="size-4 text-n-ink-2 shrink-0 mt-0.5"
                          strokeWidth={1.75}
                        />
                        <span className="text-sm leading-6 text-n-ink">{row.label}</span>
                      </div>
                    );
                  }
                  const actions = row.kind === 'trailing' ? row.inlineActions : row.inlineActions;
                  const isSpeech = row.kind === 'speech';
                  const isActiveSpeech =
                    isCurrent &&
                    isSpeech &&
                    row.actionIndex ===
                      (target?.sceneId === note.sceneId ? target.actionIndex : currentActionIndex);
                  const canJump =
                    isCurrent &&
                    isSpeech &&
                    !!onJumpToAction &&
                    (canJumpToAction?.(note.sceneId, row.actionIndex) ?? false);
                  const jumpTitle = canJump
                    ? t('chat.lectureNotes.jumpToLine')
                    : t('chat.lectureNotes.jumpUnavailable');
                  const content = (
                    <>
                      {actions.map((a, j) => {
                        const cfg = ACTION_ICON_ONLY[a];
                        if (!cfg) return null;
                        return <InlineActionIcon key={j} icon={cfg.Icon} style={cfg.style} />;
                      })}
                      {isSpeech ? row.text : null}
                    </>
                  );
                  if (isSpeech) {
                    return (
                      <button
                        key={row.actionId}
                        type="button"
                        data-speech-target={
                          (isActiveSpeech && target?.sceneId === note.sceneId) || undefined
                        }
                        data-active={isActiveSpeech || undefined}
                        disabled={!canJump}
                        title={jumpTitle}
                        onClick={() => onJumpToAction?.(note.sceneId, row.actionIndex)}
                        className={cn(
                          'block w-full text-left rounded px-1.5 -mx-1.5 py-0.5 text-[15px] leading-6 text-n-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                          isActiveSpeech && 'bg-n-sel',
                          canJump ? 'cursor-pointer hover:bg-n-hover' : 'cursor-default',
                        )}
                        aria-label={jumpTitle}
                      >
                        {content}
                      </button>
                    );
                  }
                  return (
                    <p key={i} className="text-[15px] leading-6 text-n-ink">
                      {content}
                    </p>
                  );
                });
              })()}
            </div>
          </div>
        );
      })}
    </div>
  );
}
