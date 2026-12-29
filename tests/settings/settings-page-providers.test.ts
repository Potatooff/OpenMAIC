/**
 * The Models page lists only providers that exist. Unconfigured preset
 * templates (OpenAI, OpenRouter, Ollama, Lemonade before a key is added)
 * are reachable through Add a server and must not render as cards.
 */
import { describe, expect, it } from 'vitest';

import { configuredChatEntries } from '@/components/settings-page/models-page';
import { chatPreset, makeView, workspaceProvider } from '../model-settings/fixtures';

describe('configuredChatEntries', () => {
  it('shows a workspace provider and hides unconfigured preset templates', () => {
    const view = makeView({ presets: [chatPreset], providers: [workspaceProvider('acme')] });
    const entries = configuredChatEntries(view);
    expect(entries.map((entry) => entry.id)).toEqual(['acme']);
    expect(entries[0]?.state).toBe('workspace');
  });

  it('is empty when no provider has been configured', () => {
    const view = makeView({ presets: [chatPreset], providers: [] });
    expect(configuredChatEntries(view)).toEqual([]);
  });
});
