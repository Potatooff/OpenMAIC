'use client';

/*
 * Adapted from AI Elements (https://github.com/vercel/ai-elements,
 * packages/elements/src/suggestion.tsx at 3f8282d), Apache License 2.0,
 * Copyright 2023 Vercel, Inc.
 *
 * Changes: a plain scrolling row in place of shadcn's ScrollArea (not part
 * of this app), and quiet text rows in place of outlined pills.
 */

import { CornerDownRight } from 'lucide-react';
import type { ComponentProps, HTMLAttributes } from 'react';
import { useCallback } from 'react';
import { cn } from '@/lib/utils';

export type SuggestionsProps = HTMLAttributes<HTMLDivElement>;

export const Suggestions = ({ className, children, ...props }: SuggestionsProps) => (
  <div className={cn('flex flex-col items-start gap-0.5', className)} {...props}>
    {children}
  </div>
);

export type SuggestionProps = Omit<ComponentProps<'button'>, 'onClick'> & {
  readonly suggestion: string;
  readonly onClick?: (suggestion: string) => void;
};

export const Suggestion = ({
  suggestion,
  onClick,
  className,
  children,
  ...props
}: SuggestionProps) => {
  const handleClick = useCallback(() => {
    onClick?.(suggestion);
  }, [onClick, suggestion]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'flex h-9 max-w-full items-center gap-2 rounded-md px-2 text-left text-sm text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        className,
      )}
      {...props}
    >
      <CornerDownRight className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="truncate">{children || suggestion}</span>
    </button>
  );
};
