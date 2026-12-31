'use client';

/**
 * The answer boxes of the text question formats that can't be guessed: an
 * open question answered in writing, an answer said aloud, and the plan of an
 * answer, written as steps.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Plus, RotateCcw, Square, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useAudioRecorder } from '@/lib/hooks/use-audio-recorder';
import { useI18n } from '@/lib/hooks/use-i18n';
import { usePauseMeter, type PauseMeasure } from '@/lib/hooks/use-pause-meter';
import { markPauses, spokenCounts, spokenPieces } from '@/lib/quiz/answer-format';
import { MAX_ANSWER_CHARS } from '@/lib/quiz/limits';

// ─── Spoken ─────────────────────────────────────────────────────────────────

function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The transcript with its hesitations in gray and its pauses in yellow. */
export function SpokenTranscript({ answer }: { answer: string }) {
  const { t } = useI18n();
  const counts = spokenCounts(answer);
  return (
    <div className="space-y-2">
      <p className="text-base leading-8 text-n-ink" data-testid="spoken-transcript">
        {spokenPieces(answer).map((piece, i) =>
          piece.kind === 'text' ? (
            <span key={i}>{piece.text}</span>
          ) : piece.kind === 'filler' ? (
            <span key={i} className="text-n-ink-3">
              {piece.text}
            </span>
          ) : (
            <span
              key={i}
              className="mx-0.5 rounded-sm bg-n-yellow-bg px-1.5 py-0.5 text-xs font-medium text-n-yellow"
            >
              {t('quiz.pauseSeconds', { seconds: piece.seconds })}
            </span>
          ),
        )}
      </p>
      <p className="text-xs text-n-ink-2">
        {t('quiz.spokenCounts', { pauses: counts.pauses, fillers: counts.fillers })}
      </p>
    </div>
  );
}

/**
 * Record the answer aloud. The recognizer writes it down, and the pauses the
 * meter heard are marked in the transcript. The learner can say it again, or
 * type the answer instead.
 */
export function SpokenAnswerInput({
  value,
  onChange,
  disabled,
}: {
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [typing, setTyping] = useState(false);
  const meter = usePauseMeter();
  const measure = useRef<PauseMeasure | null>(null);
  const finishMeter = meter.finish;

  const onTranscription = useCallback(
    (text: string) => {
      const heard = measure.current ?? finishMeter();
      measure.current = null;
      onChange(markPauses(text, heard.pauses, heard.speechMs).slice(0, MAX_ANSWER_CHARS));
    },
    [finishMeter, onChange],
  );
  const { isStarting, isRecording, isProcessing, liveWords, startRecording, stopRecording } =
    useAudioRecorder({ onTranscription, onError: () => finishMeter(), inCourse: true });

  const recording = isStarting || isRecording;
  const start = () => {
    measure.current = null;
    void meter.start();
    void startRecording();
  };
  const stop = () => {
    measure.current = finishMeter();
    stopRecording();
  };

  if (typing) {
    return (
      <div className="space-y-2">
        <textarea
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          maxLength={MAX_ANSWER_CHARS}
          disabled={disabled}
          placeholder={t('quiz.inputPlaceholder')}
          className="w-full min-h-[120px] rounded-lg border border-n-line bg-background p-3 text-base leading-7 text-n-ink resize-none placeholder:text-n-ink-3 focus:outline-none focus:border-n-blue focus:ring-2 focus:ring-n-blue/15"
        />
        <button
          type="button"
          onClick={() => setTyping(false)}
          className="text-sm text-n-ink-2 underline-offset-2 hover:text-n-ink hover:underline"
        >
          {t('quiz.speakInstead')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg border border-n-line px-4 py-3">
        {recording ? (
          <Button
            type="button"
            size="icon"
            onClick={stop}
            aria-label={t('quiz.stopRecording')}
            className="size-11 rounded-full bg-n-red text-white hover:bg-n-red/90"
          >
            <Square className="size-4 fill-current" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon"
            onClick={start}
            disabled={disabled || isProcessing}
            aria-label={value ? t('quiz.sayItAgain') : t('quiz.recordAnswer')}
            data-testid="spoken-record"
            className="size-11 rounded-full"
          >
            {isProcessing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : value ? (
              <RotateCcw className="size-4" />
            ) : (
              <Mic className="size-4" />
            )}
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-n-ink">
            {recording
              ? clock(meter.elapsedMs)
              : isProcessing
                ? t('quiz.transcribing')
                : value
                  ? t('quiz.sayItAgain')
                  : t('quiz.recordAnswer')}
          </p>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-n-line">
            <div
              className="h-full rounded-full bg-n-blue transition-[width] duration-100"
              style={{ width: `${recording ? Math.round(meter.level * 100) : 0}%` }}
            />
          </div>
        </div>
        {!recording && !isProcessing && (
          <button
            type="button"
            onClick={() => setTyping(true)}
            disabled={disabled}
            className="shrink-0 text-sm text-n-ink-2 underline-offset-2 hover:text-n-ink hover:underline"
          >
            {t('quiz.typeInstead')}
          </button>
        )}
      </div>
      {liveWords && (recording || isProcessing) && (
        <p aria-live="polite" className="text-sm leading-6 text-n-ink-2">
          {liveWords}
        </p>
      )}
      {value && !recording && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-n-ink-2">{t('quiz.whatYouSaid')}</p>
          <p className="text-xs text-n-ink-3">{t('quiz.spokenLegend')}</p>
          <SpokenTranscript answer={value} />
        </div>
      )}
    </div>
  );
}

// ─── Plan ───────────────────────────────────────────────────────────────────

/** The steps of a plan answer, kept as numbered lines. */
export function planSteps(answer: string | undefined): string[] {
  if (!answer) return [];
  return answer.split('\n').map((line) => line.replace(/^\s*\d+[.)]\s?/, ''));
}

function planAnswer(steps: string[]): string {
  return steps.map((step, i) => `${i + 1}. ${step}`).join('\n');
}

/** The plan as a list of steps: Enter adds the next one. */
export function PlanAnswerInput({
  value,
  onChange,
  disabled,
}: {
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const steps = planSteps(value);
  const shown = steps.length > 0 ? steps : [''];
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  // The step to focus once the list has rendered it.
  const pendingFocus = useRef<number | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    inputs.current[pendingFocus.current]?.focus();
    pendingFocus.current = null;
  });

  const set = (next: string[]) => {
    const text = planAnswer(next);
    onChange(next.every((step) => step.trim() === '') ? '' : text.slice(0, MAX_ANSWER_CHARS));
  };

  return (
    <div className="rounded-lg border border-n-line py-1.5" data-testid="plan-steps">
      {shown.map((step, i) => (
        <div key={i} className="group flex items-center gap-2 px-3">
          <span className="w-5 shrink-0 text-right text-sm text-n-ink-3">{i + 1}.</span>
          <input
            ref={(el) => {
              inputs.current[i] = el;
            }}
            value={step}
            disabled={disabled}
            placeholder={t('quiz.planStepPlaceholder', { n: i + 1 })}
            onChange={(e) => set(shown.map((s, j) => (j === i ? e.target.value : s)))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                set([...shown.slice(0, i + 1), '', ...shown.slice(i + 1)]);
                pendingFocus.current = i + 1;
              } else if (e.key === 'Backspace' && step === '' && shown.length > 1) {
                e.preventDefault();
                set(shown.filter((_, j) => j !== i));
                pendingFocus.current = Math.max(0, i - 1);
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-1.5 text-base text-n-ink placeholder:text-n-ink-3 focus:outline-none"
          />
          {shown.length > 1 && !disabled && (
            <button
              type="button"
              aria-label={t('quiz.removeStep')}
              onClick={() => set(shown.filter((_, j) => j !== i))}
              className="rounded-sm p-1 text-n-ink-3 opacity-0 hover:bg-n-hover hover:text-n-ink group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => {
            set([...shown, '']);
            pendingFocus.current = shown.length;
          }}
          className="mx-1.5 mt-0.5 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-n-ink-3 hover:bg-n-hover hover:text-n-ink-2"
        >
          <Plus className="size-3.5" />
          {t('quiz.addStep')}
        </button>
      )}
    </div>
  );
}

/** A handed-in plan, read back as its numbered steps. */
export function PlanReview({ answer }: { answer: string }) {
  return (
    <ol className="space-y-1">
      {planSteps(answer)
        .filter((step) => step.trim())
        .map((step, i) => (
          <li key={i} className="flex gap-2 text-base leading-7 text-n-ink">
            <span className="w-5 shrink-0 text-right text-n-ink-3">{i + 1}.</span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
    </ol>
  );
}
