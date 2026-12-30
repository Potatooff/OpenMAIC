'use client';

import { useState } from 'react';
import { ArrowUp, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import type {
  BriefAnswer,
  BriefQuestion,
  BriefSlideTemplate,
  BriefSlideTemplates,
} from '@/lib/course-brief/questions';

/**
 * How each template looks, for its swatch: page, card, title ink and accent.
 * Mirrors `SLIDE_THEMES` in `@openmaic/generation` (kept here so the home page
 * does not load the generation package).
 */
const SWATCH: Record<
  BriefSlideTemplate,
  { page: string; card: string; ink: string; accent: string }
> = {
  dark: { page: '#1f2433', card: '#283044', ink: '#e8ecf4', accent: '#7cb4ff' },
  light: { page: '#f4f6f5', card: '#e6eaee', ink: '#1d2430', accent: '#2f62c9' },
  notion: { page: '#ffffff', card: '#f1f1ef', ink: '#37352f', accent: '#2383e2' },
  warm: { page: '#f7f3ea', card: '#efe7d7', ink: '#2b2622', accent: '#b4532a' },
};

export interface CourseBriefProps {
  readonly questions: readonly BriefQuestion[];
  /** The slide looks to offer; none when slides aren't made from templates. */
  readonly slideTemplates?: BriefSlideTemplates | null;
  /** Starts the course with the answers given (some may be left out) and the look picked. */
  readonly onStart: (answers: BriefAnswer[], slideTemplate?: BriefSlideTemplate) => void;
  /** Starts the course as asked, without answers. */
  readonly onSkip: () => void;
  readonly busy?: boolean;
}

/**
 * A few quick questions before a course is generated: the learner taps an
 * answer or types their own, and can skip any question or all of them.
 */
export function CourseBrief({
  questions,
  slideTemplates,
  onStart,
  onSkip,
  busy,
}: CourseBriefProps) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [look, setLook] = useState<BriefSlideTemplate | undefined>(slideTemplates?.default);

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
        {slideTemplates ? (
          <li className="flex flex-col gap-2">
            <p className="text-sm font-medium text-n-ink">
              <span className="mr-1.5 text-n-ink-3">{questions.length + 1}.</span>
              {t('home.brief.lookQuestion')}
            </p>
            <div
              className="flex flex-wrap gap-2"
              role="radiogroup"
              aria-label={t('home.brief.lookQuestion')}
            >
              {slideTemplates.names.map((name) => {
                const on = look === name;
                const c = SWATCH[name];
                return (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={busy}
                    data-template={name}
                    onClick={() => setLook(name)}
                    className={cn(
                      'flex w-[7.5rem] flex-col gap-1.5 rounded-lg border p-1.5 text-left transition-colors',
                      on ? 'border-n-ink ring-1 ring-n-ink' : 'border-n-line hover:bg-n-hover',
                    )}
                  >
                    <span
                      aria-hidden
                      className="flex h-14 flex-col gap-1 rounded-md p-2"
                      style={{ background: c.page, boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.06)' }}
                    >
                      <span className="h-1.5 w-12 rounded-full" style={{ background: c.ink }} />
                      <span className="flex flex-1 gap-1">
                        <span className="flex-1 rounded-sm" style={{ background: c.card }} />
                        <span className="flex-1 rounded-sm" style={{ background: c.card }} />
                      </span>
                      <span className="h-1 w-8 rounded-full" style={{ background: c.accent }} />
                    </span>
                    <span className="flex items-center gap-1 px-0.5 text-[12px] text-n-ink">
                      {on ? <Check className="size-3" /> : null}
                      {t(`home.brief.look.${name}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </li>
        ) : null}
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
          onClick={() => onStart(answers(), look)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {t('home.brief.start')}
          <ArrowUp className="size-3.5" />
        </button>
      </div>
    </section>
  );
}
