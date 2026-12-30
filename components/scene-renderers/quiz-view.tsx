'use client';

import { emitQuizReviewed } from '@/lib/classroom/quiz-reviewed';
import { useState, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { answerIncludesOption } from '@/lib/quiz/grading';
import { CheckCircle2, XCircle, RotateCcw, ChevronRight, Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { QuizQuestion } from '@/lib/types/stage';
import type { QuizAnswerFormat } from '@openmaic/dsl';
import { answerFormatOf } from '@/lib/quiz/answer-format';
import {
  PlanAnswerInput,
  PlanReview,
  SpokenAnswerInput,
  SpokenTranscript,
} from '@/components/scene-renderers/quiz-answer-formats';
import { SpeechButton } from '@/components/audio/speech-button';
import type { QuizResult } from '@/lib/quiz/attempts';
import { quizScore } from '@/lib/quiz/attempts';
import { QuizRichText } from '@/components/scene-renderers/quiz-rich-text';
import { answersFor, QuizSession } from '@/lib/quiz/session';
import { errorText } from '@/lib/i18n/error-text';
import { MAX_ANSWER_CHARS } from '@/lib/quiz/limits';

// ─── Types ──────────────────────────────────────────────────────────────────

interface QuizViewProps {
  readonly questions: QuizQuestion[];
  readonly sceneId: string;
  readonly stageId: string;
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function QuizCover({
  questionCount,
  totalPoints,
  onStart,
}: {
  questionCount: number;
  totalPoints: number;
  onStart: () => void;
}) {
  const { t } = useI18n();

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-5 px-6">
      <div className="flex max-w-md flex-col items-center gap-1.5 text-center">
        <h3 className="text-2xl font-semibold text-n-ink">{t('quiz.title')}</h3>
        <p className="text-base text-n-ink-2">{t('quiz.subtitle')}</p>
        <p className="text-sm text-n-ink-2">
          {questionCount} {t('quiz.questionsCount')} · {t('quiz.totalPrefix')} {totalPoints}{' '}
          {t('quiz.pointsSuffix')}
        </p>
      </div>
      <button
        type="button"
        onClick={onStart}
        className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
      >
        {t('quiz.startQuiz')}
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

type OptionState = 'idle' | 'selected' | 'right' | 'wrong' | 'missed' | 'neutral';

/** One answer row; color only after grading: green right, red wrong. */
function optionRowClass(state: OptionState, disabled?: boolean) {
  return cn(
    'flex min-h-10 w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-[15px] text-n-ink transition-colors',
    state === 'idle' && 'border-n-line hover:bg-n-hover',
    state === 'selected' && 'border-n-blue bg-n-blue-bg',
    state === 'right' && 'border-transparent bg-n-green-bg',
    state === 'wrong' && 'border-transparent bg-n-red-bg',
    state === 'missed' && 'border-n-green',
    state === 'neutral' && 'border-n-line text-n-ink-2',
    disabled && state !== 'idle' && 'cursor-default',
  );
}

function OptionMark({ state }: { state: OptionState }) {
  if (state === 'right' || state === 'missed')
    return <CheckCircle2 className="size-4 shrink-0 text-n-green" />;
  if (state === 'wrong') return <XCircle className="size-4 shrink-0 text-n-red" />;
  return null;
}

function SingleChoiceQuestion({
  question,
  index,
  value,
  onChange,
  disabled,
  result,
}: {
  question: QuizQuestion;
  index: number;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  result?: QuizResult;
}) {
  const isReview = !!result;

  return (
    <QuestionCard question={question} index={index} result={result}>
      <div className="grid gap-1.5">
        {question.options?.map((opt) => {
          const selected = value === opt.value;
          const isCorrectOpt = isReview && answerIncludesOption(question, opt.value);
          const isWrong = isReview && selected && result?.status === 'incorrect';

          const state: OptionState = !isReview
            ? selected
              ? 'selected'
              : 'idle'
            : isCorrectOpt
              ? 'right'
              : isWrong
                ? 'wrong'
                : 'neutral';

          return (
            <button
              key={opt.value}
              disabled={disabled}
              onClick={() => !disabled && onChange(opt.value)}
              className={optionRowClass(state, disabled)}
            >
              <span className="w-4 shrink-0 text-xs text-n-ink-2">{opt.value}</span>
              <span className="flex-1">
                <QuizRichText text={opt.label} variant="inline" />
              </span>
              <OptionMark state={state} />
            </button>
          );
        })}
      </div>
    </QuestionCard>
  );
}

function MultipleChoiceQuestion({
  question,
  index,
  value,
  onChange,
  disabled,
  result,
}: {
  question: QuizQuestion;
  index: number;
  value?: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  result?: QuizResult;
}) {
  const isReview = !!result;
  const selected = value ?? [];

  const toggle = (optValue: string) => {
    if (disabled) return;
    if (selected.includes(optValue)) {
      onChange(selected.filter((v) => v !== optValue));
    } else {
      onChange([...selected, optValue]);
    }
  };

  const { t } = useI18n();

  return (
    <QuestionCard question={question} index={index} result={result}>
      {!isReview && <p className="text-xs text-n-ink-2">{t('quiz.multipleChoiceHint')}</p>}
      <div className="grid gap-1.5">
        {question.options?.map((opt) => {
          const isSelected = selected.includes(opt.value);
          const isCorrectOpt = isReview && answerIncludesOption(question, opt.value);
          const isWrong = isReview && isSelected && !isCorrectOpt;

          const state: OptionState = !isReview
            ? isSelected
              ? 'selected'
              : 'idle'
            : isCorrectOpt
              ? isSelected
                ? 'right'
                : 'missed'
              : isWrong
                ? 'wrong'
                : 'neutral';

          return (
            <button
              key={opt.value}
              disabled={disabled}
              onClick={() => toggle(opt.value)}
              className={optionRowClass(state, disabled)}
            >
              <span className="flex w-4 shrink-0 justify-center text-xs text-n-ink-2">
                {!isReview && isSelected ? <Check className="size-3.5 text-n-blue" /> : opt.value}
              </span>
              <span className="flex-1">
                <QuizRichText text={opt.label} variant="inline" />
              </span>
              <OptionMark state={state} />
            </button>
          );
        })}
      </div>
    </QuestionCard>
  );
}

function ShortAnswerQuestion({
  question,
  index,
  value,
  onChange,
  disabled,
  result,
}: {
  question: QuizQuestion;
  index: number;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  result?: QuizResult;
}) {
  const isReview = !!result;
  const { t } = useI18n();
  const format = answerFormatOf(question);
  // Ref to track latest value for voice transcription append
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  return (
    <QuestionCard question={question} index={index} result={result}>
      {!isReview ? (
        format === 'spoken' ? (
          <SpokenAnswerInput value={value} onChange={onChange} disabled={disabled} />
        ) : format === 'plan' ? (
          <PlanAnswerInput value={value} onChange={onChange} disabled={disabled} />
        ) : (
          <div className="relative">
            <textarea
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
              maxLength={MAX_ANSWER_CHARS}
              disabled={disabled}
              placeholder={t('quiz.inputPlaceholder')}
              className="w-full min-h-[120px] rounded-lg border border-n-line bg-background p-3 pb-10 text-base leading-7 text-n-ink resize-none placeholder:text-n-ink-3 focus:outline-none focus:border-n-blue focus:ring-2 focus:ring-n-blue/15 disabled:text-n-ink-2"
            />
            <SpeechButton
              inCourse
              size="sm"
              disabled={disabled}
              className="absolute bottom-3 left-3"
              onTranscription={(text) => {
                const cur = valueRef.current ?? '';
                onChange((cur + (cur ? ' ' : '') + text).slice(0, MAX_ANSWER_CHARS));
              }}
            />
            <span className="absolute bottom-3 right-3 text-xs text-n-ink-3">
              {(value ?? '').length} {t('quiz.charCount')}
            </span>
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg border border-n-line p-3 text-base leading-7 text-n-ink">
            <p className="mb-1 text-xs font-medium text-n-ink-2">
              {format === 'plan' ? t('quiz.yourPlan') : t('quiz.yourAnswer')}
            </p>
            {value && format === 'spoken' ? (
              <SpokenTranscript answer={value} />
            ) : value && format === 'plan' ? (
              <PlanReview answer={value} />
            ) : value ? (
              <QuizRichText text={value} />
            ) : (
              <span className="text-n-ink-2">{t('quiz.notAnswered')}</span>
            )}
          </div>
          {result.comment && (
            <div className="flex items-start gap-3 rounded-md border border-n-line px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="mb-0.5 text-xs font-medium text-n-ink-2">
                  {format === 'plan' ? t('quiz.wherePlanLeads') : t('quiz.aiComment')}
                </p>
                <p className="text-sm leading-6 text-n-ink">
                  <QuizRichText text={result.comment} />
                </p>
              </div>
              <span className="ml-auto shrink-0 text-xs font-medium text-n-ink-2">
                {result.earned}/{question.points ?? 1}
                {t('quiz.pointsSuffix')}
              </span>
            </div>
          )}
        </div>
      )}
    </QuestionCard>
  );
}

/** A text question's label by its format (one with no format is an open question). */
const FORMAT_LABEL: Record<QuizAnswerFormat, (t: (key: string) => string) => string> = {
  written: (t) => t('quiz.openQuestion'),
  spoken: (t) => t('quiz.spokenAnswer'),
  plan: (t) => t('quiz.planAnswer'),
};

const FORMAT_HINT: Record<QuizAnswerFormat, (t: (key: string) => string) => string> = {
  written: (t) => t('quiz.writtenHint'),
  spoken: (t) => t('quiz.spokenHint'),
  plan: (t) => t('quiz.planHint'),
};

function QuestionCard({
  question,
  index,
  result,
  children,
}: {
  question: QuizQuestion;
  index: number;
  result?: QuizResult;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const isReview = !!result;
  const pts = question.points ?? 1;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-n-ink-2">
          {t('edit.quiz.questionLabel')} {index + 1} ·{' '}
          {question.type === 'single'
            ? t('quiz.singleChoice')
            : question.type === 'multiple'
              ? t('quiz.multipleChoice')
              : FORMAT_LABEL[answerFormatOf(question)](t)}
          {' · '}
          {pts} {t('quiz.pointsSuffix')}
        </p>
        {isReview && (
          <span className="shrink-0 text-xs font-medium">
            {result.status === 'correct' && (
              <span className="text-n-green">{t('quiz.correct')}</span>
            )}
            {result.status === 'incorrect' && (
              <span className="text-n-red">{t('quiz.incorrect')}</span>
            )}
            {result.status === 'ungraded' && (
              <span className="text-n-ink-2">{t('quiz.ungraded')}</span>
            )}
          </span>
        )}
      </div>
      {question.type === 'short_answer' && !isReview && question.answerFormat && (
        <p className="-mb-1 text-sm text-n-ink-2">{FORMAT_HINT[question.answerFormat](t)}</p>
      )}
      <div className="text-lg font-semibold leading-7 text-n-ink">
        <QuizRichText text={question.question} variant="question" />
      </div>

      {children}

      {isReview && question.analysis && (
        <div className="flex gap-2.5 rounded-md bg-n-gray-bg px-3 py-2.5 text-sm leading-6 text-n-ink">
          <span className="shrink-0 font-semibold">{t('quiz.analysis')}</span>
          <span className="min-w-0">
            <QuizRichText text={question.analysis} />
          </span>
        </div>
      )}
    </section>
  );
}

function ScoreBanner({
  score,
  total,
  results,
}: {
  score: number;
  total: number;
  results: readonly QuizResult[];
}) {
  const { t } = useI18n();
  // Nothing was graded: there is no score to show, only what is left to grade.
  if (total === 0) return null;
  const pct = Math.round((score / total) * 100);
  const correctCount = results.filter((r) => r.status === 'correct').length;
  const incorrectCount = results.filter((r) => r.status === 'incorrect').length;

  const label =
    pct >= 80 ? t('quiz.excellent') : pct >= 60 ? t('quiz.keepGoing') : t('quiz.needsReview');

  return (
    <div className="flex flex-col gap-2 border-b border-n-line pb-5">
      <div className="flex items-baseline gap-3">
        <span className="text-3xl font-bold text-n-ink">
          {score}
          <span className="text-lg font-normal text-n-ink-2"> / {total}</span>
        </span>
        <span className="text-sm text-n-ink-2">{label}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-n-gray-bg">
        <div className="h-full rounded-full bg-n-green" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex gap-4 text-xs text-n-ink-2">
        <span>
          {correctCount} {t('quiz.correct')}
        </span>
        <span>
          {incorrectCount} {t('quiz.incorrect')}
        </span>
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────

/** The model did not grade everything: how much is left, why, and another try. */
function UngradedNotice({
  results,
  failure,
  onGradeAgain,
}: {
  results: readonly QuizResult[];
  failure: string | null;
  onGradeAgain: () => void;
}) {
  const { t } = useI18n();
  const ungraded = results.filter((result) => result.status === 'ungraded');
  if (ungraded.length === 0) return null;
  const code = failure || ungraded.find((result) => result.errorCode)?.errorCode;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-n-yellow-bg p-3 text-sm">
      <div role="status" className="min-w-0 flex-1 basis-56">
        <p className="font-medium text-gray-800 dark:text-gray-100">
          {t('quiz.ungradedCount', { count: ungraded.length })}
        </p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          {errorText(t, code, 'quiz.gradingFailed')}
        </p>
      </div>
      <button
        type="button"
        onClick={onGradeAgain}
        className="shrink-0 rounded-md bg-primary px-3 h-8 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
      >
        {t('quiz.gradeAgain')}
      </button>
    </div>
  );
}

/** The quiz of one page. The page is keyed by its course and scene, so a session serves one quiz. */
function useQuizSession({ sceneId, stageId }: QuizViewProps) {
  const [session] = useState(
    () =>
      new QuizSession({
        stageId,
        sceneId,
        onReviewed: () => emitQuizReviewed(sceneId),
      }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  useEffect(() => {
    const reload = () => void session.load();
    reload();
    const leave = () => void session.sendDraft({ leaving: true });
    const back = () => void session.refresh();
    const change = () => (document.visibilityState === 'hidden' ? leave() : back());
    window.addEventListener('pagehide', leave);
    window.addEventListener('online', back);
    window.addEventListener('auth-change', reload);
    document.addEventListener('visibilitychange', change);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('online', back);
      window.removeEventListener('auth-change', reload);
      document.removeEventListener('visibilitychange', change);
      session.close();
    };
  }, [session]);

  return [session, state] as const;
}

export function QuizView(props: QuizViewProps) {
  return <QuizPage key={`${props.stageId}:${props.sceneId}`} {...props} />;
}

function QuizPage(props: QuizViewProps) {
  const { t, locale } = useI18n();
  const [session, state] = useQuizSession(props);
  const { phase, results, failure } = state;
  // The report shows the questions as they were answered; the page may have been edited since.
  const questions =
    phase === 'reviewing' && state.questions.length > 0 ? state.questions : props.questions;
  const answers = useMemo(
    () => (phase === 'answering' ? answersFor(questions, state.answers) : state.answers),
    [phase, questions, state.answers],
  );

  const totalPoints = useMemo(
    () => questions.reduce((sum, q) => sum + (q.points ?? 1), 0),
    [questions],
  );
  const answered = useMemo(
    () =>
      questions.filter((q) => {
        const answer = answers[q.id];
        return Array.isArray(answer) ? answer.length > 0 : !!answer?.trim();
      }).length,
    [questions, answers],
  );
  const allAnswered = answered === questions.length;
  const score = useMemo(() => quizScore(questions, results), [questions, results]);
  const resultMap = useMemo(
    () => Object.fromEntries(results.map((result) => [result.questionId, result])),
    [results],
  );

  if (state.status === 'error') {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gray-50 dark:bg-gray-900">
        <button
          type="button"
          onClick={() => void session.load()}
          className="flex items-center gap-2 rounded-md bg-primary px-3 h-8 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          <RotateCcw className="h-4 w-4" />
          {t('common.retry')}
        </button>
      </div>
    );
  }

  if (state.status === 'loading') {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-background overflow-hidden flex flex-col">
      <AnimatePresence mode="wait">
        {phase === 'not_started' && (
          <motion.div
            key="cover"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, x: -20 }}
            className="flex-1"
          >
            <QuizCover
              questionCount={questions.length}
              totalPoints={totalPoints}
              onStart={() => session.start()}
            />
          </motion.div>
        )}

        {phase === 'answering' && (
          <motion.div
            key="answering"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="flex-1 flex flex-col min-h-0"
          >
            {/* Header bar */}
            <div className="flex items-center justify-between px-6 py-2.5 border-b border-n-line bg-background shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-n-ink">{t('quiz.answering')}</span>
                <span className="text-xs text-n-ink-2 ml-1">
                  {answered} / {questions.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void session.submit(locale, questions)}
                disabled={!allAnswered}
                className={cn(
                  'h-8 px-3 rounded-md text-sm font-medium transition-opacity',
                  allAnswered
                    ? 'bg-primary text-primary-foreground hover:opacity-90'
                    : 'bg-n-gray-bg text-n-ink-3 cursor-not-allowed',
                )}
              >
                {t('quiz.submitAnswers')}
              </button>
            </div>

            {failure !== null && (
              <p
                role="alert"
                className="shrink-0 border-b border-red-100 bg-red-50 px-6 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300"
              >
                {failure === 'QUIZ_CHANGED'
                  ? t('quiz.changed')
                  : errorText(t, failure, 'quiz.submitFailed')}
              </p>
            )}

            {/* Questions */}
            <div className="flex-1 overflow-y-auto px-6 py-8">
              <div className="mx-auto flex max-w-2xl flex-col gap-9">
                {questions.map((q, i) => {
                  if (q.type === 'single') {
                    return (
                      <SingleChoiceQuestion
                        key={q.id}
                        question={q}
                        index={i}
                        value={answers[q.id] as string | undefined}
                        onChange={(v) => session.setAnswer(q.id, v)}
                      />
                    );
                  }
                  if (q.type === 'multiple') {
                    return (
                      <MultipleChoiceQuestion
                        key={q.id}
                        question={q}
                        index={i}
                        value={answers[q.id] as string[] | undefined}
                        onChange={(v) => session.setAnswer(q.id, v)}
                      />
                    );
                  }
                  return (
                    <ShortAnswerQuestion
                      key={q.id}
                      question={q}
                      index={i}
                      value={answers[q.id] as string | undefined}
                      onChange={(v) => session.setAnswer(q.id, v)}
                    />
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}

        {(phase === 'submitting' || phase === 'grading') && (
          <motion.div
            key="grading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col items-center justify-center gap-5"
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1.5, ease: 'linear' }}
            >
              <Loader2 className="size-6 text-n-ink-2" />
            </motion.div>
            <div className="text-center">
              <p className="text-base font-medium text-n-ink">{t('quiz.aiGrading')}</p>
              <p className="text-sm text-n-ink-2 mt-1">{t('quiz.aiGradingWait')}</p>
            </div>
          </motion.div>
        )}

        {phase === 'reviewing' && (
          <motion.div
            key="reviewing"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex-1 flex flex-col min-h-0"
          >
            {/* Header bar */}
            <div className="flex items-center justify-between px-6 py-2.5 border-b border-n-line bg-background shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-n-ink">{t('quiz.quizReport')}</span>
              </div>
              <button
                type="button"
                onClick={() => session.startOver()}
                className="flex h-8 items-center gap-1.5 rounded-md border border-n-line px-3 text-sm font-medium text-n-ink transition-colors hover:bg-n-hover"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('quiz.retry')}
              </button>
            </div>

            {/* Results */}
            <div className="flex-1 overflow-y-auto px-6 py-8">
              <div className="mx-auto flex max-w-2xl flex-col gap-9">
                <ScoreBanner score={score.earned} total={score.total} results={results} />
                <UngradedNotice
                  results={results}
                  failure={failure}
                  onGradeAgain={() => void session.gradeAgain()}
                />

                {questions.map((q, i) => {
                  const r = resultMap[q.id];
                  if (q.type === 'single') {
                    return (
                      <SingleChoiceQuestion
                        key={q.id}
                        question={q}
                        index={i}
                        value={answers[q.id] as string | undefined}
                        onChange={() => {}}
                        disabled
                        result={r}
                      />
                    );
                  }
                  if (q.type === 'multiple') {
                    return (
                      <MultipleChoiceQuestion
                        key={q.id}
                        question={q}
                        index={i}
                        value={answers[q.id] as string[] | undefined}
                        onChange={() => {}}
                        disabled
                        result={r}
                      />
                    );
                  }
                  return (
                    <ShortAnswerQuestion
                      key={q.id}
                      question={q}
                      index={i}
                      value={answers[q.id] as string | undefined}
                      onChange={() => {}}
                      disabled
                      result={r}
                    />
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
