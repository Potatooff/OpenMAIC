// @vitest-environment jsdom

/**
 * The full-page Settings shell offers Skills only when the agent runtime
 * can serve it, and Sandbox only when the server's sandbox-settings probe
 * allows it. The panels are stubbed; the shell and the probes are real.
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
vi.mock('@/lib/model-settings/use-model-settings', () => ({
  useModelSettingsView: () => null,
}));

vi.mock('@/components/settings-page/models-page', () => ({
  ModelsPage: () => createElement('div', { 'data-testid': 'panel-models' }),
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
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function stubProbes({
  runtime = false,
  sandboxStatus = 403,
}: {
  runtime?: boolean;
  sandboxStatus?: number;
}) {
  return vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes('/sandbox-settings')
      ? sandboxStatus === 200
        ? Response.json({})
        : Response.json({ error: { code: 'SANDBOX_SETTINGS_DISABLED' } }, { status: sandboxStatus })
      : Response.json({ enabled: runtime, runtimeEnabled: runtime, persistence: true }),
  );
}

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

const skillsNav = () => document.querySelector('[data-testid="settings-nav-skills"]');
const sandboxNav = () => document.querySelector('[data-testid="settings-nav-sandbox"]');
const panel = (id: string) => document.querySelector(`[data-testid="panel-${id}"]`);

describe('the Skills section follows the agent runtime', () => {
  it('hides the Skills item when the runtime is off', async () => {
    const fetchMock = stubProbes({ runtime: false });
    vi.stubGlobal('fetch', fetchMock);
    await mountShell();
    expect(fetchMock).toHaveBeenCalledWith('/api/agent/runtime');
    expect(document.querySelector('[data-testid="settings-nav-models"]')).not.toBeNull();
    expect(skillsNav()).toBeNull();
  });

  it('shows the Skills item when the runtime is on', async () => {
    vi.stubGlobal('fetch', stubProbes({ runtime: true }));
    await mountShell('section=skills');
    expect(skillsNav()).not.toBeNull();
    expect(panel('skills')).not.toBeNull();
  });

  it('keeps the Skills item hidden while the runtime status is unknown', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    await mountShell('section=skills');
    expect(skillsNav()).toBeNull();
    expect(panel('skills')).toBeNull();
    expect(panel('models')).not.toBeNull();
  });

  it('opens on the first section when asked for skills with the runtime off', async () => {
    vi.stubGlobal('fetch', stubProbes({ runtime: false }));
    await mountShell('section=skills');
    expect(panel('skills')).toBeNull();
    expect(panel('models')).not.toBeNull();
  });
});

describe('the Sandbox section follows the deployment and administrator gate', () => {
  it.each([403, 404, 500])('hides the entry and panel when settings return %s', async (status) => {
    vi.stubGlobal('fetch', stubProbes({ runtime: true, sandboxStatus: status }));
    await mountShell('section=sandbox');
    expect(sandboxNav()).toBeNull();
    expect(panel('sandbox')).toBeNull();
    expect(panel('models')).not.toBeNull();
  });

  it('shows the entry and requested panel only after the server allows settings', async () => {
    vi.stubGlobal('fetch', stubProbes({ runtime: true, sandboxStatus: 200 }));
    await mountShell('section=sandbox');
    expect(sandboxNav()).not.toBeNull();
    expect(panel('sandbox')).not.toBeNull();
  });
});
