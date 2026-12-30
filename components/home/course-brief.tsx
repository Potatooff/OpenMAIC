'use client';

import { useState } from 'react';
import { ArrowUp, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { BriefAnswer, BriefQuestion } from '@/lib/course-brief/questions';

export interface CourseBriefProps {
  readonly questions: readonly BriefQuestion[];
  /** Starts the course with the answers given (some may be left out). */
  readonly onStart: (answers: BriefAnswer[]) => void;
  /** Starts the course as asked, without answers. */
  readonly onSkip: () => void;
  readonly busy?: boolean;
}

/**
 * A few quick questions before a course is generated: the learner taps an
 * answer or types their own, and can skip any question or all of them.
 */
export function CourseBrief({ questions, onStart, onSkip, busy }: CourseBriefProps) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});

  const answers = (): BriefAnswer[] =>
    questions.flatMap((q) => {
      const answer = (typed[q.id]?.trim() || picked[q.id] || '').trim();
      return answer ? [{ question: q.question, answer }] : [];
    });

  return (
    <section
      data-testid="course-brief"
      aria-label={t('home.brief.title')}
      className="mt-3 w-full rounded-lg border border-n-line bg-card p-4"
    >
      <h2 className="text-[15px] font-semibold text-n-ink">{t('home.brief.title')}</h2>
      <p className="mt-0.5 text-sm text-n-ink-2">{t('home.brief.subtitle')}</p>
      <ol className="mt-4 flex flex-col gap-4">
        {questions.map((q, index) => (
          <li key={q.id} className="flex flex-col gap-2">
            <p className="text-sm font-medium text-n-ink">
              <span className="mr-1.5 text-n-ink-3">{index + 1}.</span>
              {q.question}
            </p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.question}>
              {q.options.map((option) => {
                const on = picked[q.id] === option && !typed[q.id]?.trim();
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={busy}
                    onClick={() => {
                      setPicked((p) => ({ ...p, [q.id]: p[q.id] === option ? '' : option }));
                      setTyped((p) => ({ ...p, [q.id]: '' }));
                    }}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors',
                      on
                        ? 'border-n-ink bg-n-ink text-white dark:text-black'
                        : 'border-n-line text-n-ink hover:bg-n-hover',
                    )}
                  >
                    {on ? <Check className="size-3.5" /> : null}
                    {option}
                  </button>
                );
              })}
              <input
                type="text"
                value={typed[q.id] ?? ''}
                disabled={busy}
                onChange={(e) => setTyped((p) => ({ ...p, [q.id]: e.target.value }))}
                placeholder={t('home.brief.other')}
                aria-label={t('home.brief.other')}
                maxLength={200}
                className="h-8 min-w-[10rem] flex-1 rounded-full border border-n-line bg-transparent px-3 text-[13px] text-n-ink placeholder:text-n-ink-3 focus:border-n-ink focus:outline-none"
              />
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex items-center justify-end gap-2">
        <button
          type="button"
          data-testid="course-brief-skip"
          disabled={busy}
          onClick={onSkip}
          className="h-8 rounded-full px-3.5 text-[13px] text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink disabled:opacity-50"
        >
          {t('home.brief.skip')}
        </button>
        <button
          type="button"
          data-testid="course-brief-start"
          disabled={busy}
          onClick={() => onStart(answers())}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {t('home.brief.start')}
          <ArrowUp className="size-3.5" />
        </button>
      </div>
    </section>
  );
}
