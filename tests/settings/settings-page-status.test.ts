import { describe, expect, it } from 'vitest';

import { llmChildrenDiverge, providerStatus } from '@/components/settings-page/status';
import {
  chatPreset,
  compatiblePreset,
  makeView,
  withSlots,
  workspaceProvider,
} from '../model-settings/fixtures';
import type { ServiceEntry } from '@/lib/model-settings/services';

function entry(overrides: Partial<ServiceEntry> & { id?: string } = {}): ServiceEntry {
  return { id: 'acme', registryId: 'acme', state: 'workspace', ...overrides };
}

describe('providerStatus', () => {
  it('says deployment providers are set by this server', () => {
    expect(providerStatus(entry({ state: 'deployment' }))).toBe('setByServer');
  });

  it('says a workspace provider with a readable key is connected', () => {
    expect(
      providerStatus(
        entry({ provider: { ...workspaceProvider('acme'), key: { set: true, mask: '…abcd' } } }),
      ),
    ).toBe('connected');
  });

  it('says a workspace provider without a key needs a key', () => {
    expect(
      providerStatus(entry({ provider: { ...workspaceProvider('acme'), key: { set: false } } })),
    ).toBe('needsKey');
  });

  it('says an unreadable key needs attention', () => {
    expect(
      providerStatus(
        entry({
          provider: {
            ...workspaceProvider('acme'),
            key: { set: true, mask: '…abcd', unreadable: true },
          },
        }),
      ),
    ).toBe('needsAttention');
  });

  it('says a keyless workspace provider is connected', () => {
    expect(
      providerStatus(
        entry({ provider: { ...workspaceProvider('acme'), key: { set: false } } }),
        false,
      ),
    ).toBe('connected');
  });

  it('says available and server-only entries plainly', () => {
    expect(providerStatus(entry({ state: 'available', preset: chatPreset }))).toBe('notSetUp');
    expect(providerStatus(entry({ state: 'server-only' }))).toBe('serverOnly');
  });

  it('uses the compatible preset for available entries', () => {
    expect(providerStatus(entry({ state: 'available', preset: compatiblePreset }))).toBe(
      'notSetUp',
    );
  });
});

describe('llmChildrenDiverge', () => {
  const view = makeView({ presets: [chatPreset], providers: [workspaceProvider('acme')] });

  it('is false when no child has its own assignment', () => {
    expect(llmChildrenDiverge(view)).toBe(false);
  });

  it('is true when a pipeline child has its own assignment', () => {
    const next = withSlots(view, { 'course.outline': { assignment: 'acme:acme-small' } });
    expect(llmChildrenDiverge(next)).toBe(true);
  });

  it('ignores the classroom and quick-helper roles (they have their own cards)', () => {
    const next = withSlots(view, {
      classroom: { assignment: 'acme:acme-small' },
      'course.research': { assignment: 'acme:acme-small' },
    });
    expect(llmChildrenDiverge(next)).toBe(false);
  });
});
