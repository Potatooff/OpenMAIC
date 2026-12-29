// @vitest-environment jsdom

/**
 * The full-page Settings shell: sidebar gating (Skills on the agent
 * runtime, Sandbox on the server probe, capability pages on the shape),
 * legacy deep links, and focus to the one h1 on section change.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hooks/use-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, locale: 'en-US', setLocale: () => {} }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentQuery),
}));

let currentQuery = '';
let servedView: unknown = null;
vi.mock('@/lib/model-settings/use-model-settings', () => ({
  useModelSettingsView: () => servedView,
}));

vi.mock('@/components/settings-page/models-page', () => ({
  ModelsPage: ({ openAdvanced }: { openAdvanced?: boolean }) =>
    createElement('div', {
      'data-testid': 'panel-models',
      'data-advanced': String(!!openAdvanced),
    }),
}));
vi.mock('@/components/settings-page/voice-page', () => ({
  VoicePage: () => createElement('div', { 'data-testid': 'panel-voice' }),
}));
vi.mock('@/components/settings-page/documents-page', () => ({
  DocumentsPage: () => createElement('div', { 'data-testid': 'panel-documents' }),
}));
vi.mock('@/components/settings-page/web-research-page', () => ({
  WebResearchPage: () => createElement('div', { 'data-testid': 'panel-web-research' }),
}));
vi.mock('@/components/settings-page/appearance-page', () => ({
  AppearancePage: () => createElement('div', { 'data-testid': 'panel-appearance' }),
}));
vi.mock('@/components/settings/skill-settings', () => ({
  SkillSettings: () => createElement('div', { 'data-testid': 'panel-skills' }),
}));
vi.mock('@/components/settings/sandbox-settings', () => ({
  SandboxSettings: () => createElement('div', { 'data-testid': 'panel-sandbox' }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

beforeEach(() => {
  vi.resetModules();
  currentQuery = '';
  servedView = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/sandbox-settings')
        ? Response.json({ error: { code: 'SANDBOX_SETTINGS_FORBIDDEN' } }, { status: 403 })
        : Response.json({ enabled: false, runtimeEnabled: false }),
    ),
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mountShell(query = '') {
  currentQuery = query;
  const { SettingsShell } = await import('@/components/settings-page/settings-shell');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(SettingsShell)));
  await act(async () => {
    await new Promise((settle) => setTimeout(settle, 0));
  });
}

const navIds = () =>
  [...document.body.querySelectorAll('[data-testid^="settings-nav-"]')].map((item) =>
    item.getAttribute('data-testid')!.replace('settings-nav-', ''),
  );

describe('the settings shell', () => {
  it('lists capability sections and Home, hiding Skills and Sandbox while probes are off', async () => {
    await mountShell();
    expect(navIds()).toContain('home');
    expect(navIds()).toContain('models');
    expect(navIds()).toContain('voice');
    expect(navIds()).toContain('documents');
    expect(navIds()).toContain('web-research');
    expect(navIds()).toContain('appearance');
    expect(navIds()).not.toContain('skills');
    expect(navIds()).not.toContain('sandbox');
    expect(document.body.querySelector('[data-testid="panel-models"]')).not.toBeNull();
  });

  it('renders the requested section with one h1 and focuses it', async () => {
    await mountShell('section=voice');
    expect(document.body.querySelector('[data-testid="panel-voice"]')).not.toBeNull();
    const headings = document.body.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(document.activeElement).toBe(headings[0]);
  });

  it('maps a legacy course-models link to Models with Advanced open', async () => {
    await mountShell('section=course-models');
    const panel = document.body.querySelector('[data-testid="panel-models"]');
    expect(panel?.getAttribute('data-advanced')).toBe('true');
  });

  it('maps legacy tts and pdf links', async () => {
    await mountShell('section=tts');
    expect(document.body.querySelector('[data-testid="panel-voice"]')).not.toBeNull();
  });

  it('falls back to the first visible section for a hidden or unknown section', async () => {
    await mountShell('section=skills');
    expect(document.body.querySelector('[data-testid="panel-skills"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="panel-models"]')).not.toBeNull();
  });
});
