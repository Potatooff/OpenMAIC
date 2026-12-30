'use client';

import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { Check, FlaskConical } from 'lucide-react';
import { cn } from '@/lib/utils';

type DataAttributes = {
  [key: `data-${string}`]: string | number | boolean | undefined;
};

type InteractiveModeButtonProps = Omit<
  ComponentPropsWithoutRef<'button'>,
  'aria-pressed' | 'children'
> &
  DataAttributes & {
    pressed: boolean;
    label: string;
    onPressedChange: (pressed: boolean) => void;
    /** Icon only (no text label); the label becomes the accessible name. */
    iconOnly?: boolean;
  };

export const InteractiveModeButton = forwardRef<HTMLButtonElement, InteractiveModeButtonProps>(
  function InteractiveModeButton(
    { pressed, label, onPressedChange, className, onClick, iconOnly, ...buttonProps },
    ref,
  ) {
    return (
      <button
        {...buttonProps}
        ref={ref}
        type="button"
        aria-pressed={pressed}
        aria-label={iconOnly ? label : undefined}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) onPressedChange(!pressed);
        }}
        className={cn(
          'relative inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-n-ink',
          pressed
            ? 'bg-n-purple-bg text-n-ink'
            : 'bg-transparent text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
          className,
        )}
      >
        {pressed ? (
          <Check aria-hidden="true" className="relative z-10 size-4" strokeWidth={1.75} />
        ) : (
          <FlaskConical aria-hidden="true" className="relative z-10 size-4" strokeWidth={1.75} />
        )}
        {!iconOnly && <span className="relative z-10">{label}</span>}
      </button>
    );
  },
);
