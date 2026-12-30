/**
 * How Poet reaches a Cohere Transcribe server (services/cohere-asr): declared
 * in openmaic.yml, with the server's key from the environment, it is the
 * operator's endpoint and may sit on another machine of the local network.
 * Typed into a workspace's own settings, a local endpoint is refused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/persistence/server-provider', () => ({
  getServerPersistenceProvider: async () => ({ pool: {} }),
}));
vi.mock('@/lib/persistence/owner-merges', () => ({
  isOwnerRetired: async () => false,
  canonicalizeStoredOwner: async (ownerId: string) => ownerId,
}));

const runtime = await import('@/lib/server/model-config/runtime');
const { WorkspaceEndpointError, resolveMediaSlot } =
  await import('@/lib/server/model-config/media');
const { parseModelConfig } = await import('@/lib/server/model-config/openmaic-yml');

type Config = import('@/lib/server/model-config/openmaic-yml').ModelConfigFile;
const workspaces = new Map<string, Config>();

const YML = `
providers:
  cohere-asr:
    preset: cohere-asr
    baseUrl: http://192.168.1.50:8000/v1
    apiKey: \${COHERE_ASR_API_KEY}
slots:
  asr: cohere-asr
`;

beforeEach(() => {
  vi.stubEnv('DATABASE_URL', 'postgres://test');
  workspaces.clear();
  runtime.setDeploymentConfigForTests({ layer: null, legacy: false, notices: [] });
  runtime.setWorkspaceLayerLoaderForTests(async (ownerId) => {
    const config = workspaces.get(ownerId);
    return config ? { source: 'workspace', config } : null;
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  runtime.setDeploymentConfigForTests();
  runtime.setWorkspaceLayerLoaderForTests();
});

describe('Cohere Transcribe in openmaic.yml', () => {
  it('reads the README example, with the key from the environment', () => {
    const config = parseModelConfig(YML, { env: { COHERE_ASR_API_KEY: 'asr-secret' } });
    expect(config.providers?.['cohere-asr']).toMatchObject({
      preset: 'cohere-asr',
      baseUrl: 'http://192.168.1.50:8000/v1',
      apiKey: 'asr-secret',
    });
    expect(config.slots?.asr).toBe('cohere-asr');
  });

  it('serves the asr slot from a server on the local network, with its key', async () => {
    const config = parseModelConfig(YML, { env: { COHERE_ASR_API_KEY: 'asr-secret' } });
    runtime.setDeploymentConfigForTests({
      layer: { source: 'deployment', config },
      legacy: false,
      notices: [],
    });
    expect(await resolveMediaSlot('asr', { workspaceId: null })).toMatchObject({
      baseUrl: 'http://192.168.1.50:8000/v1',
      apiKey: 'asr-secret',
      managed: true,
    });
  });

  it("refuses the preset's local default from a workspace's own settings", async () => {
    workspaces.set('user:alice', {
      providers: { mine: { preset: 'cohere-asr', apiKey: 'asr-secret' } },
      slots: { asr: 'mine' },
    });
    await expect(resolveMediaSlot('asr', { workspaceId: 'user:alice' })).rejects.toBeInstanceOf(
      WorkspaceEndpointError,
    );
  });
});
