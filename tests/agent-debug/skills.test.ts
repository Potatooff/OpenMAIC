/**
 * Debug suite: skills. The loader follows Pi 1.12's rules for the Agent Skills
 * format, the two skills adapted from Anthropic's collection load as shipped
 * skills, and a workbench agent finds, reads and follows one through its `read`
 * tool, driven by a scripted model.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { afterEach, describe, expect, it } from 'vitest';

import { buildAgent } from '@/lib/agent/runtime/build-agent';
import { assistantMessage, scriptedStreamFn } from '@/lib/agent/debug/replay';
import { createMemoryTraceSink, traceStreamFn, type ModelCallEvent } from '@/lib/agent/debug/trace';
import { formatSkillsForPrompt, loadSkills } from '@/lib/pi-harness';
import { NodeExecutionEnv } from '@/lib/pi-harness/node';
import {
  availableSkillsPromptBlock,
  createNativeSkillReadTool,
  listSkills,
} from '@/lib/server/agent-runtime/skills';

const ADAPTED = ['frontend-design', 'theme-factory'] as const;

describe('skill loader (Pi 1.12 rules)', () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  async function tree(files: Record<string, string>) {
    root = await mkdtemp(join(tmpdir(), 'skills-'));
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
    return loadSkills(new NodeExecutionEnv({ cwd: root }), root);
  }

  it('keeps a frontmatter name that differs from its folder, without a warning', async () => {
    const { skills, diagnostics } = await tree({
      'folder/SKILL.md': '---\nname: other-name\ndescription: Does a thing.\n---\nBody',
    });
    expect(skills.map((skill) => skill.name)).toEqual(['other-name']);
    expect(diagnostics).toEqual([]);
  });

  it('skips a plain markdown file with no description quietly, and warns for SKILL.md', async () => {
    const { skills, diagnostics } = await tree({
      'notes.md': '# Just notes',
      'broken/SKILL.md': '---\nname: broken\n---\nNo description',
    });
    expect(skills).toEqual([]);
    expect(diagnostics.map((d) => d.path.replace(/\\/g, '/').endsWith('broken/SKILL.md'))).toEqual([true]);
  });

  it('reads the spec fields license, compatibility and metadata', async () => {
    const { skills } = await tree({
      'tool/SKILL.md': [
        '---',
        'name: tool',
        'description: Runs a script.',
        'license: Apache-2.0',
        'compatibility: Needs Python 3 and a sandbox',
        'metadata:',
        '  author: someone',
        '---',
        'Run scripts/go.py',
      ].join('\n'),
    });
    expect(skills[0]).toMatchObject({
      license: 'Apache-2.0',
      compatibility: 'Needs Python 3 and a sandbox',
      metadata: { author: 'someone' },
      content: 'Run scripts/go.py',
    });
    expect(skills[0]!.baseDir).toBe(join(root!, 'tool'));
  });

  it('lists skills in the Agent Skills XML block, escaped, without hidden ones', () => {
    const block = formatSkillsForPrompt([
      { name: 'a', description: 'Use <b> & more', content: '', filePath: '/s/a/SKILL.md' },
      {
        name: 'hidden',
        description: 'x',
        content: '',
        filePath: '/s/h/SKILL.md',
        disableModelInvocation: true,
      },
    ]);
    expect(block).toContain('Use the read tool to load');
    expect(block).toContain('<description>Use &lt;b&gt; &amp; more</description>');
    expect(block).not.toContain('hidden');
  });
});

describe('skills adapted from Anthropic', () => {
  it('ship with a title, their Apache 2.0 license and a note of the changes', async () => {
    const loaded = await listSkills();
    for (const id of ADAPTED) {
      const skill = loaded.find((candidate) => candidate.id === id);
      expect(skill, id).toMatchObject({
        source: 'builtin',
        license: 'Complete terms in LICENSE.txt',
      });
      expect(skill!.title).toBeTruthy();
      expect(skill!.content).toContain('Adapted for Poet from Anthropic');
      expect(skill!.content).toContain('## In Poet');
      const license = await readFile(join(dirname(skill!.filePath), 'LICENSE.txt'), 'utf8');
      expect(license).toContain('Apache License');
      expect(license).toContain('Version 2.0, January 2004');
    }
  });

  it('keep OpenMAIC rules the originals do not have', async () => {
    const loaded = await listSkills();
    const design = loaded.find((skill) => skill.id === 'frontend-design')!;
    expect(design.content).toContain('No third-party scripts or remote fonts');
    const theme = loaded.find((skill) => skill.id === 'theme-factory')!;
    expect(theme.content).not.toContain('theme-showcase.pdf` file');
    expect(theme.content).toContain('DejaVu Sans → Inter');
  });
});

describe('workbench agent with skills (scripted model)', () => {
  it('finds theme-factory in its prompt, reads it and a theme file, then answers', async () => {
    const skills = await listSkills();
    const theme = skills.find((skill) => skill.id === 'theme-factory')!;
    const themeFile = join(dirname(theme.filePath), 'themes', 'ocean-depths.md');
    const activated: string[] = [];
    const read = createNativeSkillReadTool(skills, (skill) => activated.push(skill.id));
    const system = `You build courses.\n\n${availableSkillsPromptBlock(skills)}`;

    const sink = createMemoryTraceSink();
    const agent = buildAgent({
      streamFn: traceStreamFn(
        scriptedStreamFn([
          assistantMessage({
            toolCalls: [{ id: 'r1', name: 'read', arguments: { path: theme.filePath } }],
          }),
          assistantMessage({
            toolCalls: [{ id: 'r2', name: 'read', arguments: { path: themeFile } }],
          }),
          assistantMessage({ text: 'Ocean Depths: navy #1a2332 with teal #2d8b8b.' }),
        ]),
        { source: 'agent-runtime', sink },
      ),
      systemPrompt: system,
      tools: [read as unknown as AgentTool],
      allowedToolNames: new Set(['read']),
    });
    await agent.prompt('Give my physics deck a calm ocean theme.');
    await agent.waitForIdle();

    expect(system).toContain('<name>theme-factory</name>');
    expect(system).toContain('<name>frontend-design</name>');
    expect(activated).toContain('theme-factory');
    const calls = sink.events.filter((e): e is ModelCallEvent => e.type === 'model_call');
    expect(calls).toHaveLength(3);
    expect(calls[1]!.request.toolResults).toMatchObject([{ toolName: 'read', isError: false }]);
    expect(calls[1]!.request.toolResults[0]!.preview).toContain('name: theme-factory');
    expect(calls[2]!.request.toolResults[0]!.preview).toContain('Ocean Depths');
  });

  it('refuses a read outside the installed skill folders', async () => {
    const skills = await listSkills();
    const read = createNativeSkillReadTool(skills, () => {});
    await expect(
      read.execute('r', { path: join(process.cwd(), 'package.json') }, undefined),
    ).rejects.toThrow('limited to installed skill resources');
  });
});
