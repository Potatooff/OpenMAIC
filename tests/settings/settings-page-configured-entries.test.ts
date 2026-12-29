/**
 * Voice, Documents and Web research show only providers that exist
 * (deployment/workspace) plus keyless templates a user can use without a
 * key. Keyed preset templates stay reachable through a single Add
 * affordance (their panels are the add-key flow), and server-only
 * entries are hidden.
 */
import { describe, expect, it } from 'vitest';

import {
  addableEntries,
  configuredEntries,
} from '@/components/settings-page/configured-entries';
import {
  addableResearchGroups,
  configuredResearchGroups,
} from '@/components/settings-page/web-research-page';
import type { PresetView, ProviderView } from '@/lib/model-settings/client';
import type { WebFetchProviderInfo } from '@/lib/web-fetch/types';
import { makeView } from '../model-settings/fixtures';

function preset(
  id: string,
  capabilities: PresetView['capabilities'],
): PresetView {
  return {
    id,
    name: id,
    kind: 'single',
    capabilities,
    requiresBaseUrl: false,
    customEndpoint: true,
    recommended: {},
  };
}

function provider(
  id: string,
  preset: PresetView,
  source: 'workspace' | 'deployment' = 'workspace',
): ProviderView {
  return {
    id,
    preset: preset.id,
    presetName: preset.name,
    presetKind: preset.kind,
    source,
    capabilities: preset.capabilities,
    key: { set: true, mask: '…abcd' },
  };
}

const ids = (entries: { id: string }[]) => entries.map((entry) => entry.id);

describe('configuredEntries / addableEntries', () => {
  it('tts: shows a workspace provider and a keyless template, keeps a keyed template addable', () => {
    const minimax = preset('minimax-tts', { tts: { models: [] } });
    const view = makeView({
      presets: [
        minimax,
        preset('openai-tts', { tts: { models: [] } }),
        preset('browser-native-tts', { tts: { models: [] } }),
      ],
      providers: [provider('minimax-tts', minimax)],
    });
    expect(ids(configuredEntries(view, 'tts'))).toEqual(['minimax-tts', 'browser-native-tts']);
    expect(ids(addableEntries(view, 'tts'))).toEqual(['openai-tts']);
  });

  it('tts: a deployment provider is shown and nothing is addable without presets', () => {
    const qwen = preset('qwen-tts', { tts: { models: [] } });
    const view = makeView({
      presets: [qwen],
      providers: [provider('qwen-tts', qwen, 'deployment')],
    });
    expect(ids(configuredEntries(view, 'tts'))).toEqual(['qwen-tts']);
    expect(addableEntries(view, 'tts')).toEqual([]);
  });

  it('asr: keyless browser speech is shown, a keyed template is only addable', () => {
    const view = makeView({
      presets: [
        preset('openai-whisper', { asr: { models: [] } }),
        preset('browser-native', { asr: { models: [] } }),
      ],
      providers: [],
    });
    expect(ids(configuredEntries(view, 'asr'))).toEqual(['browser-native']);
    expect(ids(addableEntries(view, 'asr'))).toEqual(['openai-whisper']);
  });

  it('document: keyless built-in parsers are shown, a keyed cloud parser is only addable', () => {
    const view = makeView({
      presets: [
        preset('unpdf', { document: { models: [] } }),
        preset('mineru-cloud', { document: { models: [] } }),
      ],
      providers: [],
    });
    expect(ids(configuredEntries(view, 'document'))).toEqual(['unpdf']);
    expect(ids(addableEntries(view, 'document'))).toEqual(['mineru-cloud']);
  });

  it('document: a saved provider joins the keyless built-in parser', () => {
    const mineruCloud = preset('mineru-cloud', { document: { models: [] } });
    const view = makeView({
      presets: [preset('unpdf', { document: { models: [] } }), mineruCloud],
      providers: [provider('mineru-cloud', mineruCloud)],
    });
    expect(ids(configuredEntries(view, 'document'))).toEqual(['unpdf', 'mineru-cloud']);
    expect(addableEntries(view, 'document')).toEqual([]);
  });

  it('is empty with no presets or providers', () => {
    const view = makeView({ presets: [], providers: [] });
    expect(configuredEntries(view, 'tts')).toEqual([]);
    expect(addableEntries(view, 'tts')).toEqual([]);
    expect(configuredEntries(view, 'document')).toEqual([]);
  });

  it('webSearch: a keyless template is shown, a keyed one is only addable', () => {
    const view = makeView({
      presets: [
        preset('tavily', { webSearch: { models: [] } }),
        preset('brave', { webSearch: { models: [] } }),
      ],
      providers: [],
    });
    expect(ids(configuredEntries(view, 'webSearch'))).toEqual(['brave']);
    expect(ids(addableEntries(view, 'webSearch'))).toEqual(['tavily']);
  });
});

describe('web research grouping', () => {
  const webFetchProviders: WebFetchProviderInfo[] = [
    { id: 'firecrawl', name: 'Firecrawl', requiresApiKey: true },
    { id: 'jina', name: 'Jina AI', requiresApiKey: true },
    { id: 'builtin', name: 'Built-in', requiresApiKey: false },
  ];

  function researchView() {
    const firecrawl = preset('firecrawl', {
      webSearch: { models: [] },
      webFetch: { models: [] },
    });
    return makeView({
      presets: [
        firecrawl,
        preset('jina', { webSearch: { models: [] }, webFetch: { models: [] } }),
        preset('builtin', { webFetch: { models: [] } }),
      ],
      providers: [provider('firecrawl', firecrawl)],
      webFetchProviders,
    });
  }

  it('keeps a shared-account provider as one group with both rows', () => {
    const groups = configuredResearchGroups(researchView());
    expect(groups.map((group) => group.key)).toEqual(['firecrawl', 'builtin']);
    expect(groups[0]?.search?.id).toBe('firecrawl');
    expect(groups[0]?.fetch?.id).toBe('firecrawl');
    expect(groups[1]?.search).toBeUndefined();
    expect(groups[1]?.fetch?.id).toBe('builtin');
  });

  it('keeps an unconfigured shared-account preset as one addable group', () => {
    const groups = addableResearchGroups(researchView());
    expect(groups.map((group) => group.key)).toEqual(['jina']);
    expect(groups[0]?.search?.state).toBe('available');
    expect(groups[0]?.fetch?.state).toBe('available');
  });
});
