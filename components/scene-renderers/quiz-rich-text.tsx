'use client';

import { memo, useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { renderQuizMathText } from '@/lib/quiz/math-text';
import { parseQuizRichText, type QuizBlock, type QuizInline } from '@/lib/quiz/rich-text';

/**
 * Quiz text with the formatting a question needs outside math: paragraphs,
 * line breaks, code blocks, `inline code` and **bold**, plus math. Everything
 * is rendered as React text (math as KaTeX's sanitized output); no HTML from
 * the model is trusted.
 *
 * Only spans are used, so the same text can sit inside an answer button.
 */
export const QuizRichText = memo(function QuizRichText({
  text,
  variant = 'block',
  className,
}: {
  text: string;
  /**
   * `question`: lead-in paragraphs read as normal text and the last paragraph,
   * the actual ask, stands out. `block`: every paragraph alike (explanations).
   * `inline`: compact, for answer options.
   */
  variant?: 'question' | 'block' | 'inline';
  className?: string;
}) {
  const blocks = useMemo(() => parseQuizRichText(text), [text]);
  const lastParagraph = blocks.findLastIndex((b) => b.type === 'paragraph');
  const emphasizeLast = variant === 'question' && blocks.length > 1;

  return (
    <span
      className={cn('flex min-w-0 flex-col', variant === 'inline' ? 'gap-1' : 'gap-3', className)}
    >
      {blocks.map((block, index) => (
        <QuizBlockView
          key={index}
          block={block}
          variant={variant}
          tone={!emphasizeLast ? 'plain' : index === lastParagraph ? 'ask' : 'lead'}
        />
      ))}
    </span>
  );
});

function QuizBlockView({
  block,
  variant,
  tone,
}: {
  block: QuizBlock;
  variant: 'question' | 'block' | 'inline';
  tone: 'plain' | 'lead' | 'ask';
}) {
  if (block.type === 'code') {
    return (
      <span
        data-quiz-code-block=""
        className={cn(
          'block min-w-0 overflow-x-auto rounded-md border border-n-line bg-n-gray-bg/70 font-normal text-n-ink',
          variant === 'inline'
            ? 'px-2 py-1.5 text-[13px] leading-5'
            : 'px-3.5 py-3 text-sm leading-6',
        )}
      >
        {block.language && variant !== 'inline' ? (
          <span className="mb-1 block select-none font-sans text-[11px] font-medium uppercase tracking-wide text-n-ink-3">
            {block.language}
          </span>
        ) : null}
        <code className="block whitespace-pre font-mono [font-variant-ligatures:none]">
          {block.code}
        </code>
      </span>
    );
  }
  return (
    <span
      className={cn(
        'block',
        tone === 'lead' && 'text-base font-normal leading-7 text-n-ink',
        tone === 'ask' && 'font-semibold',
      )}
    >
      {block.inlines.map((inline, index) => (
        <InlineView key={index} inline={inline} />
      ))}
    </span>
  );
}

function InlineView({ inline }: { inline: QuizInline }): ReactNode {
  if (inline.type === 'break') return <br />;
  if (inline.type === 'code') {
    return (
      <code className="rounded-[4px] bg-n-gray-bg px-1.5 py-0.5 font-mono text-[0.88em] [font-variant-ligatures:none] font-normal text-n-red [overflow-wrap:anywhere]">
        {inline.value}
      </code>
    );
  }
  const content = <MathRun text={inline.value} />;
  return inline.bold ? <strong className="font-semibold">{content}</strong> : content;
}

function MathRun({ text }: { text: string }) {
  const segments = useMemo(() => renderQuizMathText(text), [text]);
  if (segments.length === 1 && segments[0].type === 'text') return <>{segments[0].value}</>;
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === 'text' ? (
          <span key={index}>{segment.value}</span>
        ) : (
          <span
            key={index}
            className={cn(
              segment.displayMode
                ? 'my-1 block overflow-x-auto [&_.katex-display]:!my-0'
                : 'inline-block align-baseline [&_.katex-display]:!my-0',
            )}
            dangerouslySetInnerHTML={{ __html: segment.html }}
          />
        ),
      )}
    </>
  );
}
