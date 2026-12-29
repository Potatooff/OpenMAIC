// @vitest-environment jsdom

/**
 * The Models page pieces: role pickers write only their own slot, the
 * classroom role follows the writer by clearing, and provider cards show
 * a configured pill and save keys on blur (no draft/Save state).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hooks/use-i18n', () => ({
  useI18n: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? [key, ...Object.values(options)].join('|') : key,
    locale: 'en-US',
    setLocale: () => {},
  }),
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }),
}));

const testProviderMock = vi.fn(async () => ({}));
vi.mock('@/lib/model-settings/provider-checks', () => ({
  testProvider: (...args: unknown[]) => testProviderMock(...(args as [])),
  listProviderModels: vi.fn(async () => ({ models: [] })),
}));

import { ProviderAccordionCard } from '@/components/settings-page/provider-card';
import { ROLES, RolePickerCard } from '@/components/settings-page/role-picker';
import {
  chatPreset,
  makeView,
  withLlm,
  withSlots,
  workspaceProvider,
} from '../model-settings/fixtures';
import type {
  ApplyResult,
  ModelSettingsChange,
  ModelSettingsView,
} from '@/lib/model-settings/client';
import type { ServiceEntry } from '@/lib/model-settings/services';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= function () {};
});

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  testProviderMock.mockClear();
});

function mount(element: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
}

async function flush() {
  await act(async () => {
    await new Promise((settle) => setTimeout(settle, 0));
  });
}

function click(element: HTMLElement) {
  act(() => element.click());
}

function byText(text: string, selector = 'button'): HTMLElement {
  const found = [...document.body.querySelectorAll<HTMLElement>(selector)].find((element) =>
    element.textContent?.includes(text),
  );
  if (!found) throw new Error(`No ${selector} with ${text}`);
  return found;
}

function recordingApply(view: ModelSettingsView) {
  const changes: ModelSettingsChange[] = [];
  const apply = vi.fn(async (change: ModelSettingsChange): Promise<ApplyResult> => {
    changes.push(change);
    return { ok: true, view };
  });
  return { apply, changes };
}

function type(element: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const view = withLlm(makeView({ presets: [chatPreset], providers: [workspaceProvider('acme')] }));

describe('role pickers', () => {
  it('shows the current model for the course writer and writes only llm', async () => {
    const { apply, changes } = recordingApply(view);
    mount(createElement(RolePickerCard, { view, apply, role: ROLES[0] }));
    expect(document.body.textContent).toContain('Acme Large');
    click(byText('settings.page.models.roles.change'));
    click(byText('Acme Small'));
    await flush();
    expect(changes).toEqual([{ kind: 'slots', set: { llm: 'acme:acme-small' } }]);
  });

  it('follows the writer for the classroom voice by clearing the slot', async () => {
    const withClassroom = withSlots(view, { classroom: { assignment: 'acme:acme-small' } });
    const { apply, changes } = recordingApply(withClassroom);
    mount(createElement(RolePickerCard, { view: withClassroom, apply, role: ROLES[1] }));
    click(byText('settings.page.models.roles.change'));
    click(byText('settings.page.models.roles.sameAsWriter'));
    await flush();
    expect(changes).toEqual([{ kind: 'slots', clear: ['classroom'] }]);
  });

  it('is read-only for a locked slot', () => {
    const locked = withSlots(view, { llm: { locked: true } });
    const { apply } = recordingApply(locked);
    mount(createElement(RolePickerCard, { view: locked, apply, role: ROLES[0] }));
    expect(document.body.textContent).not.toContain('settings.page.models.roles.change');
  });
});

describe('provider accordion cards', () => {
  const workspaceEntry: ServiceEntry = {
    id: 'acme',
    registryId: 'acme',
    state: 'workspace',
    provider: workspaceProvider('acme'),
    preset: chatPreset,
  };

  it('shows Connected for a workspace provider with a key, and the model count', () => {
    const { apply } = recordingApply(view);
    mount(createElement(ProviderAccordionCard, { view, apply, entry: workspaceEntry }));
    expect(document.body.querySelector('[data-status="connected"]')).not.toBeNull();
    expect(document.body.textContent).toContain('settings.page.models.providers.modelCount|2');
  });

  it('shows Not set up for an available entry', () => {
    const { apply } = recordingApply(view);
    mount(
      createElement(ProviderAccordionCard, {
        view,
        apply,
        entry: { id: 'new-one', registryId: 'acme', state: 'available', preset: chatPreset },
      }),
    );
    expect(document.body.querySelector('[data-status="notSetUp"]')).not.toBeNull();
  });

  it('saves the API key on blur, against the stored provider', async () => {
    const { apply, changes } = recordingApply(view);
    mount(
      createElement(ProviderAccordionCard, {
        view,
        apply,
        entry: workspaceEntry,
        defaultOpen: true,
      }),
    );
    const input = document.body.querySelector<HTMLInputElement>(
      'input[name="settings-page-api-key-acme"]',
    )!;
    type(input, 'sk-new-key');
    await act(async () => {
      // React's onBlur listens for focusout.
      input.dispatchEvent(new Event('focusout', { bubbles: true }));
      await new Promise((settle) => setTimeout(settle, 0));
    });
    expect(changes).toContainEqual(
      expect.objectContaining({
        kind: 'provider',
        id: 'acme',
        preset: 'acme',
        apiKey: 'sk-new-key',
      }),
    );
  });

  it('tests against the stored provider with its first model', async () => {
    const { apply } = recordingApply(view);
    mount(
      createElement(ProviderAccordionCard, {
        view,
        apply,
        entry: workspaceEntry,
        defaultOpen: true,
      }),
    );
    await act(async () => {
      byText('settings.testConnection').click();
      await new Promise((settle) => setTimeout(settle, 0));
    });
    expect(testProviderMock).toHaveBeenCalledWith('acme', {
      capability: 'chat',
      model: 'acme-large',
    });
    expect(document.body.textContent).toContain('settings.connectionSuccess');
  });

  it('offers Get model list only for editable providers, not server-managed ones', () => {
    const { apply } = recordingApply(view);
    mount(
      createElement(ProviderAccordionCard, {
        view,
        apply,
        entry: { ...workspaceEntry, state: 'deployment' },
        defaultOpen: true,
      }),
    );
    expect(document.body.textContent).toContain('settings.testConnection');
    expect(document.body.textContent).not.toContain(
      'settings.page.models.providers.getModelList',
    );
  });

  it('shows the server address only when the preset allows a custom endpoint', () => {
    const { apply } = recordingApply(view);
    const noEndpoint: ServiceEntry = {
      ...workspaceEntry,
      preset: { ...chatPreset, customEndpoint: false },
    };
    mount(
      createElement(ProviderAccordionCard, { view, apply, entry: noEndpoint, defaultOpen: true }),
    );
    expect(document.body.querySelector('input[name="settings-page-base-url-acme"]')).toBeNull();
  });
});
