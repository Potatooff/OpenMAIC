'use client';

/*
 * Adapted from AI Elements (https://github.com/vercel/ai-elements,
 * packages/elements/src/message.tsx at 3f8282d), Apache License 2.0,
 * Copyright 2023 Vercel, Inc.
 *
 * Changes: no AI SDK types (Poet's chat is moving to pi-ai), so `from` is
 * a plain role; restyled to the Notion rules (user turns on a gray block,
 * assistant turns as plain text); Streamdown gets Poet's hardened math
 * plugin and code highlighting only; the branch and toolbar parts are left out.
 */

import { code } from '@streamdown/code';
import type { ComponentProps, HTMLAttributes } from 'react';
import { memo } from 'react';
import { Streamdown } from 'streamdown';
import { cn } from '@/lib/utils';
import { createSafeMathPlugin } from '@/lib/markdown/safe-math-plugin';

export type MessageRole = 'user' | 'assistant' | 'system';

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  readonly from: MessageRole;
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      'group flex w-full flex-col gap-1',
      from === 'user' ? 'is-user items-end' : 'is-assistant items-start',
      className,
    )}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({ children, className, ...props }: MessageContentProps) => (
  <div
    className={cn(
      'flex w-fit min-w-0 max-w-full flex-col gap-1 overflow-hidden text-sm leading-6 text-n-ink',
      'group-[.is-user]:rounded-lg group-[.is-user]:bg-n-gray-bg group-[.is-user]:px-3 group-[.is-user]:py-2',
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

const streamdownPlugins = { code, math: createSafeMathPlugin() };

/** Streaming-safe markdown with math and code, for a message's text. */
export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Streamdown
      className={cn(
        'size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-1.5',
        className,
      )}
      plugins={streamdownPlugins}
      {...props}
    />
  ),
  (prev, next) => prev.children === next.children && prev.isAnimating === next.isAnimating,
);

MessageResponse.displayName = 'MessageResponse';
