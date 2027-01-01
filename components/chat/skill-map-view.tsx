'use client';

/**
 * The Skills tab of the classroom panel: the course's skills, how far the
 * learner has shown each (0 to 5), and the final check. The levels come from
 * the Runtime (`getSkillMap`), read again whenever a chat turn or a quiz may
 * have moved them.
 */
import { useEffect, useState } from 'react';
import { Target } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import {
  createRuntimeClient,
  RuntimeApiError,
  type SkillMap,
} from '@/runtime/contract/generated/sdk';

const runtime = createRuntimeClient({
  baseUrl: '/api',
  fetch: (url, init) => fetch(url, { ...init, credentials: 'include', cache: 'no-store' }),
});

const LEVEL_KEYS = [
  'unaware',
  'heardOf',
  'follow',
  'withHelp',
  'alone',
  'teach',
] as const satisfies readonly string[];

interface SkillMapViewProps {
  stageId: string | undefined;
  /** Changes whenever the levels may have moved: after a chat turn, a quiz, a page. */
  refreshKey: unknown;
  /** Opens the final check in the chat. */
  onFinalCheck?: () => void;
  /** Whether a chat is running, so the final check can't start over it. */
  busy?: boolean;
  mobile?: boolean;
}

export function SkillMapView({
  stageId,
  refreshKey,
  onFinalCheck,
  busy,
  mobile,
}: SkillMapViewProps) {
  const { t } = useI18n();
  const [map, setMap] = useState<SkillMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!stageId) return;
    const controller = new AbortController();
    runtime
      .getSkillMap({ id: stageId }, { signal: controller.signal })
      .then((next) => {
        if (controller.signal.aborted) return;
        setMap(next);
        setFailed(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof RuntimeApiError && error.status === 404) {
          setMap({ skills: [], target: 4 });
          return;
        }
        setFailed(true);
      });
    return () => controller.abort();
  }, [stageId, refreshKey]);

  // A course not saved yet has no skill map to read.
  const shown = stageId ? map : { skills: [], target: 4 };

  if (failed && !shown) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-n-ink-2">
        {t('chat.skillMap.failed')}
      </div>
    );
  }
  if (!shown) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-[13px] text-n-ink-3">
        {t('chat.skillMap.loading')}
      </div>
    );
  }
  if (shown.skills.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-6">
        <Target className="w-5 h-5 text-n-ink-3 mb-2" aria-hidden />
        <p className="text-sm font-medium text-n-ink">{t('chat.skillMap.empty')}</p>
        <p className="text-[13px] text-n-ink-2 mt-1">{t('chat.skillMap.emptyHint')}</p>
      </div>
    );
  }

  const atTarget = shown.skills.filter((skill) => skill.level >= shown.target).length;
  return (
    <div className={cn('flex-1 overflow-y-auto p-3 space-y-3', mobile && 'overscroll-contain')}>
      <div className="px-1">
        <p className="text-sm font-medium text-n-ink">{t('chat.skillMap.title')}</p>
        <p className="text-[13px] text-n-ink-2 mt-0.5">
          {t('chat.skillMap.summary', { done: atTarget, total: shown.skills.length })}
        </p>
      </div>
      <ul className="space-y-2" aria-label={t('chat.skillMap.title')}>
        {shown.skills.map((skill) => (
          <li key={skill.name} className="rounded-md border border-n-line px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] text-n-ink min-w-0 break-words">{skill.name}</span>
              <span className="text-[12px] text-n-ink-2 shrink-0">
                {t(`chat.skillMap.level.${LEVEL_KEYS[skill.level] ?? 'unaware'}`)}
              </span>
            </div>
            <div
              className="mt-1.5 flex gap-1"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={5}
              aria-valuenow={skill.level}
              aria-label={t('chat.skillMap.levelOf', { name: skill.name, level: skill.level })}
            >
              {[1, 2, 3, 4, 5].map((step) => (
                <span
                  key={step}
                  className={cn(
                    'h-1.5 flex-1 rounded-full',
                    step <= skill.level
                      ? skill.level >= shown.target
                        ? 'bg-n-ink'
                        : 'bg-n-blue'
                      : 'bg-n-line',
                    step === shown.target && step > skill.level && 'ring-1 ring-n-ink-3/40',
                  )}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
      {onFinalCheck && (
        <div className="px-1 pt-1">
          <button
            type="button"
            onClick={onFinalCheck}
            disabled={busy}
            className="w-full h-9 rounded-md bg-n-ink text-n-bg text-[13px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {t('chat.skillMap.finalCheck')}
          </button>
          <p className="text-[12px] text-n-ink-3 mt-1.5">{t('chat.skillMap.finalCheckHint')}</p>
        </div>
      )}
    </div>
  );
}
