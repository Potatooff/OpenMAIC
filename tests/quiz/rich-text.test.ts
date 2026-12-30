import { describe, expect, it } from 'vitest';
import { parseQuizRichText } from '@/lib/quiz/rich-text';

describe('parseQuizRichText', () => {
  it('splits a code question into lead-in, code block and ask', () => {
    const text =
      'An `if` statement takes one path.\n\n```python\nscore = 75\nif score >= 60:\n    print("Pass")\nelse:\n    print("Try again")\n```\n\nWhat does this print?';
    expect(parseQuizRichText(text)).toEqual([
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', value: 'An ' },
          { type: 'code', value: 'if' },
          { type: 'text', value: ' statement takes one path.' },
        ],
      },
      {
        type: 'code',
        language: 'python',
        code: 'score = 75\nif score >= 60:\n    print("Pass")\nelse:\n    print("Try again")',
      },
      { type: 'paragraph', inlines: [{ type: 'text', value: 'What does this print?' }] },
    ]);
  });

  it('keeps single line breaks inside a paragraph', () => {
    expect(parseQuizRichText('line one\nline two')).toEqual([
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', value: 'line one' },
          { type: 'break' },
          { type: 'text', value: 'line two' },
        ],
      },
    ]);
  });

  it('leaves math in the text runs and never reads code as math', () => {
    expect(parseQuizRichText('Is $x^2$ equal to `x * x`?')).toEqual([
      {
        type: 'paragraph',
        inlines: [
          { type: 'text', value: 'Is $x^2$ equal to ' },
          { type: 'code', value: 'x * x' },
          { type: 'text', value: '?' },
        ],
      },
    ]);
  });

  it('reads bold, double-backtick code and an unclosed fence', () => {
    expect(parseQuizRichText('Which is **not** a call: `` `a` ``?')[0]).toEqual({
      type: 'paragraph',
      inlines: [
        { type: 'text', value: 'Which is ' },
        { type: 'text', value: 'not', bold: true },
        { type: 'text', value: ' a call: ' },
        { type: 'code', value: '`a`' },
        { type: 'text', value: '?' },
      ],
    });
    expect(parseQuizRichText('```js\nlet a = 1;')).toEqual([
      { type: 'code', language: 'js', code: 'let a = 1;' },
    ]);
  });

  it('treats a lone backtick as text', () => {
    expect(parseQuizRichText('price in `dollars')).toEqual([
      { type: 'paragraph', inlines: [{ type: 'text', value: 'price in `dollars' }] },
    ]);
  });
});
