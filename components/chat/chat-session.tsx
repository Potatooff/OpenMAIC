'use client';

import { useEffect, useRef, useCallback, memo, type RefCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import type { ChatSession, ChatMessageMetadata } from '@/lib/types/chat';
import type { UIMessage } from '@/lib/ai/core';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/hooks/use-i18n';
import { AvatarDisplay } from '@/components/ui/avatar-display';
import { CircleStop, MessageCircleMore } from 'lucide-react';
import { InlineActionTag } from './inline-action-tag';
import { Message, MessageContent, MessageResponse } from '@/components/ai-elements/message';
import { useUserProfileStore } from '@/lib/store/user-profile';
import { useSoftCloseCountdown } from './use-soft-close-countdown';

/** Extended message part type covering standard + custom action parts */
interface MessagePart {
  type: string;
  text?: string;
  _partId?: string;
  actionName?: string;
  state?: string;
}

interface ChatSessionProps {
  readonly mobile?: boolean;
  readonly revealMessageId?: string | null;
  readonly session: ChatSession;
  readonly isActive: boolean;
  readonly isStreaming?: boolean;
  readonly activeBubbleId?: string | null;
  readonly quickReplyMessageId?: string | null;
  readonly quickReplyHostRef?: RefCallback<HTMLDivElement>;
  readonly onEndSession?: (sessionId: string) => void;
  readonly onContinueSession?: (sessionId: string) => void;
}

const AVATARS = {
  teacher: '/avatars/teacher.png',
  user: '/avatars/user.png',
};

/**
 * An agent's reply is markdown, where a single line break would join two
 * lines. Agents write line breaks meaning them, so each becomes a hard break.
 */
function keepLineBreaks(text: string): string {
  return text.replace(/([^\n])\n(?!\n)/g, '$1  \n');
}

/**
 * MessageBubble — renders one message as a single chat bubble.
 *
 * Text is already paced by the StreamBuffer (30ms / 1 char) before it reaches
 * React state. No UI-layer animation is needed — we render parts directly.
 * Action badges only appear once the buffer's tick loop reaches them (after
 * all preceding text is fully revealed).
 */
const MessageBubble = memo(function MessageBubble({
  message,
  isUser,
  isTeacher,
  isStreaming,
  isLastMessage,
  isActive,
}: {
  message: UIMessage<ChatMessageMetadata>;
  isUser: boolean;
  isTeacher: boolean;
  isStreaming: boolean;
  isLastMessage: boolean;
  isActive: boolean;
}) {
  const parts: MessagePart[] = (message.parts || []) as MessagePart[];
  const isLive = !!(isStreaming && isLastMessage);

  // ── Determine renderable content ──
  const hasContent = parts.some(
    (p: MessagePart) => (p.type === 'text' && p.text) || p.type?.startsWith('action-'),
  );

  // Loading dots (between agent_start and first text_delta)
  if (!hasContent && isActive && message.role === 'assistant') {
    return (
      <div className="flex gap-1 items-center py-2" aria-hidden="true">
        {[0, 200, 400].map((delay) => (
          <span
            key={delay}
            className="size-1.5 rounded-full bg-n-ink-3 animate-pulse"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
    );
  }

  if (!hasContent) return null;

  const lastTextIdx = parts.reduce(
    (acc: number, p: MessagePart, i: number) => (p.type === 'text' && p.text ? i : acc),
    -1,
  );

  return (
    <Message from={isUser ? 'user' : 'assistant'} data-chat-bubble={isUser ? 'user' : 'agent'}>
      <MessageContent className={cn(!isUser && !isTeacher && 'text-n-ink')}>
        {parts.map((part: MessagePart, i: number) => {
          if (part.type === 'text' || part.type === 'step-start') {
            const text = part.type === 'text' ? part.text : '';
            if (!text) return null;
            const isLast = i === lastTextIdx;
            return (
              <div key={`${message.id}-${i}`} className="break-words">
                {isUser ? (
                  // What the learner typed is plain text: keep it as typed.
                  <span className="whitespace-pre-wrap break-words">{text}</span>
                ) : (
                  <MessageResponse isAnimating={isLive && isLast}>
                    {keepLineBreaks(text)}
                  </MessageResponse>
                )}
                {message.metadata?.interrupted && isLast && !isLive && (
                  <span className="inline-block size-1.5 rounded-full bg-n-red ml-1 align-middle" />
                )}
              </div>
            );
          }

          if (part.type?.startsWith('action-')) {
            return (
              <InlineActionTag
                key={`${message.id}-action-${i}`}
                actionName={part.actionName || part.type.replace('action-', '')}
                state={part.state || 'result'}
              />
            );
          }

          return null;
        })}
      </MessageContent>
    </Message>
  );
});

export function ChatSessionComponent({
  mobile = false,
  revealMessageId,
  session,
  isActive,
  isStreaming,
  activeBubbleId,
  quickReplyMessageId,
  quickReplyHostRef,
  onEndSession,
  onContinueSession,
}: ChatSessionProps) {
  const { t } = useI18n();
  const userProfileAvatar = useUserProfileStore((s) => s.avatar);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const activeBubbleRef = useRef<HTMLDivElement>(null);
  const isDiscussion = session.type === 'discussion';
  const isQA = session.type === 'qa';
  const canEnd =
    (isDiscussion || isQA) && (session.status === 'active' || session.status === 'soft-closing');
  const isEnded = session.status === 'completed' && (isDiscussion || isQA);
  const isSoftClosing = session.status === 'soft-closing' && (isDiscussion || isQA);
  const remainingSoftCloseSeconds = useSoftCloseCountdown(session.softCloseDeadline);

  // Track whether user is at the bottom of the scroll container.
  // When user scrolls up to read history, auto-scroll is suppressed.
  const isAtBottomRef = useRef(true);
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }, []);

  // Auto-scroll: smooth scroll when a NEW message arrives — always (new agent bubble should be visible)
  const msgCount = session.messages.length;
  useEffect(() => {
    if (!mobile && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      isAtBottomRef.current = true;
    }
  }, [mobile, msgCount]);

  // Auto-scroll: rAF-throttled instant scroll as text grows — only when user is at bottom
  const scrollRaf = useRef(0);
  useEffect(() => {
    if (mobile || !isAtBottomRef.current) return;
    cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(scrollRaf.current);
  }, [mobile, session.messages]);

  // Scroll to active bubble when it changes
  useEffect(() => {
    if (
      activeBubbleId &&
      activeBubbleRef.current &&
      (!mobile || activeBubbleId === revealMessageId)
    ) {
      activeBubbleRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
      isAtBottomRef.current = true;
    }
  }, [mobile, activeBubbleId, revealMessageId]);

  if (session.messages.length === 0 && !isActive) {
    return (
      <div className="h-20 flex items-center justify-center text-center px-2">
        <p className="text-[13px] text-n-ink-2">{t('chat.noMessages')}</p>
      </div>
    );
  }

  // Button text based on session type
  const endButtonText = isDiscussion ? t('chat.stopDiscussion') : t('chat.endQA');

  return (
    <div className="flex flex-col">
      {/* Messages */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={cn('space-y-1', !mobile && 'overflow-y-auto scrollbar-hide')}
      >
        {session.messages.map((message, msgIdx) => {
          const isUser = message.metadata?.originalRole === 'user';
          const isTeacher = message.metadata?.originalRole === 'teacher';
          const avatar = isUser
            ? userProfileAvatar || AVATARS.user
            : message.metadata?.senderAvatar || AVATARS.teacher;
          const isActiveBubble = activeBubbleId === message.id;
          const isLastMessage = msgIdx === session.messages.length - 1;

          return (
            <motion.div
              key={message.id}
              data-active-message={isActiveBubble || undefined}
              ref={isActiveBubble ? activeBubbleRef : undefined}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className={cn(
                'flex rounded-md transition-colors',
                mobile ? 'gap-2.5 px-2.5 py-2' : 'gap-2 px-2 py-1.5',
                isUser && 'flex-row-reverse',
                isActiveBubble && 'bg-n-sel',
              )}
            >
              {/* Mini Avatar */}
              <div className="size-5 rounded-full overflow-hidden bg-n-gray-bg shrink-0 mt-0.5">
                <AvatarDisplay src={avatar} alt="avatar" className="text-xs" />
              </div>

              {/* Content */}
              <div className={cn('flex-1 min-w-0', isUser && 'text-right')}>
                <span className={cn('text-[13px] font-medium block mb-0.5 text-n-ink-2')}>
                  {(() => {
                    const agentId = message.metadata?.agentId;
                    if (agentId) {
                      const i18nName = t(`settings.agentNames.${agentId}`);
                      if (i18nName !== `settings.agentNames.${agentId}`) return i18nName;
                    }
                    return message.metadata?.senderName || t('chat.unknown');
                  })()}
                </span>

                <MessageBubble
                  message={message}
                  isUser={isUser}
                  isTeacher={isTeacher}
                  isStreaming={!!isStreaming}
                  isLastMessage={isLastMessage}
                  isActive={isActive}
                />
                {quickReplyMessageId === message.id && (
                  <div ref={quickReplyHostRef} className="mt-2 empty:hidden" />
                )}
              </div>
            </motion.div>
          );
        })}

        {/* A whiteboard projection can hand back the turn without a message bubble. */}
        {quickReplyMessageId === null && (
          <div ref={quickReplyHostRef} className="mt-2 px-2.5 empty:hidden" />
        )}

        {/* Session ended indicator */}
        <AnimatePresence>
          {isEnded && (
            <motion.div
              initial={{ opacity: 0, scaleX: 0 }}
              animate={{ opacity: 1, scaleX: 1 }}
              exit={{ opacity: 0, scaleX: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="mx-3 mt-2 mb-1 flex items-center gap-2"
            >
              <div className="flex-1 h-px bg-gradient-to-r from-transparent via-gray-200 dark:via-gray-700 to-transparent" />
              <span className="flex items-center gap-1 text-[12px] text-gray-400 dark:text-gray-500 font-medium">
                <CircleStop className="w-2.5 h-2.5" />
                {t('chat.ended')}
              </span>
              <div className="flex-1 h-px bg-gradient-to-r from-transparent via-gray-200 dark:via-gray-700 to-transparent" />
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={bottomRef} />
      </div>

      {/* Session controls for Q&A and Discussion */}
      <AnimatePresence>
        {canEnd && onEndSession && (
          <motion.div
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 5 }}
            className="mt-2 mx-2 flex flex-wrap items-center justify-center gap-1.5"
          >
            <button
              data-session-end
              onClick={() => onEndSession(session.id)}
              className="h-9 bg-red-50/80 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-200/60 dark:border-red-800/50 px-2.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5 transition-colors hover:bg-red-100 dark:hover:bg-red-900/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <CircleStop className="size-3" />
              {endButtonText}
            </button>
            {isSoftClosing && onContinueSession && (
              <button
                onClick={() => onContinueSession(session.id)}
                className="h-9 bg-white dark:bg-gray-800 text-n-ink border border-gray-200 dark:border-gray-700 px-2.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5 transition-colors hover:bg-n-hover dark:hover:bg-gray-700/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <MessageCircleMore className="size-3" />
                {t('chat.softClosing')}
                {remainingSoftCloseSeconds !== undefined && (
                  <span className="text-[12px] font-medium tabular-nums text-gray-400 dark:text-gray-500">
                    {remainingSoftCloseSeconds}s
                  </span>
                )}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
