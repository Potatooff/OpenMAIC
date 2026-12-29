'use client';

/*
 * Adapted from React Bits "Blur Text" (https://reactbits.dev/text-animations)
 * — words start blurred and rise into place one by one.
 *
 * Adaptations for this project:
 * - Built on the already-installed `motion` package (no new dependency).
 * - No colour treatment: the heading keeps the caller's ink class; the
 *   effect is only opacity / blur / a small rise.
 * - `prefers-reduced-motion` renders the plain heading (no filter, no
 *   transform), and the words are aria-hidden behind an aria-label so
 *   screen readers get the whole question as one string.
 * - The text always comes from the i18n layer; nothing is hardcoded.
 */

import { motion, useReducedMotion } from 'motion/react';

export function BlurTextHeading({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const words = text.split(/\s+/).filter(Boolean);

  if (reduceMotion) {
    return (
      <h1 className={className} aria-label={text}>
        {text}
      </h1>
    );
  }

  return (
    <h1 className={className} aria-label={text}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`} aria-hidden="true">
          <motion.span
            className="inline-block"
            initial={{ opacity: 0, filter: 'blur(6px)', y: 8 }}
            animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
            transition={{ delay: i * 0.06, duration: 0.45, ease: 'easeOut' }}
          >
            {word}
          </motion.span>
          {i < words.length - 1 ? ' ' : null}
        </span>
      ))}
    </h1>
  );
}
