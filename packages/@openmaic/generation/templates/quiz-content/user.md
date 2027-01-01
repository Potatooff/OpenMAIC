Title: {{title}}
Description: {{description}}
Test Points: {{keyPoints}}
Question Count: {{questionCount}}, Difficulty: {{difficulty}}, Question Types: {{questionTypes}}{{#if skills}}
Skills checked: {{skills}}
Give every question a `"skill"` field: the one skill above it checks, copied exactly. Spread the questions across the skills. Prefer questions that make the learner predict, explain why, spot the flaw in a wrong claim or apply the idea to a new case, over recalling a definition.{{/if}}

## Language Directive
{{languageDirective}}

Output a JSON array directly (no explanation, and don't wrap the array in a code block). Inside `question`, `label` and `analysis`, format code and math as the system prompt says: code blocks with real line breaks, backticks for short code, `$...$` for math. Each choice option MUST be `{ "label": "<content text>", "value": "<one ASCII uppercase letter A-Z>" }`. `value` is an enum A-Z and is never the option content; `label` is the content text and is never just the letter. Never reverse them (invalid: `{ "value": "(6, 2)", "label": "A" }`). `answer` MUST be an array of those `value` letters, never the content text:
[{"id":"q1","type":"single","question":"Question text","options":[{"label":"Option A content","value":"A"},{"label":"Option B content","value":"B"},{"label":"Option C content","value":"C"},{"label":"Option D content","value":"D"}],"answer":["A"]}]
