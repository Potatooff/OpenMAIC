'use client';

/**
 * A provider accordion card on the Models page. Keys and server addresses
 * save as you go (blur-commit, via `saveServiceProvider`); Test runs
 * against the stored provider and Get model list asks the provider with
 * its stored key. There is no draft/Save state: the pill says whether the
 * provider is configured, never whether the last test passed.
 */
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CheckCircle2, ChevronDown, Download, Loader2, Trash2, XCircle, Zap } from 'lucide-react';

import { useI18n } from '@/lib/hooks/use-i18n';
import { listProviderModels, testProvider } from '@/lib/model-settings/provider-checks';
import type { ApplyChange, ModelSettingsView } from '@/lib/model-settings/client';
import type { ServiceEntry } from '@/lib/model-settings/services';
import { cn } from '@/lib/utils';
import {
  ApiKeyField,
  ProviderFailure,
  ServerConfiguredNotice,
  ServerOnlyNotice,
  removeServiceProvider,
  saveServiceProvider,
} from '@/components/settings/server-settings';
import { entryName, registryInfoFor } from '@/components/settings/service-display';
import { PROVIDER_STATUS_KEYS, providerStatus, type ProviderStatusKind } from './status';

const PILL_CLASSES: Record<ProviderStatusKind, string> = {
  setByServer: 'bg-n-gray-bg text-n-ink-2',
  connected: 'bg-n-green-bg text-n-green',
  needsKey: 'bg-n-yellow-bg text-n-yellow',
  notSetUp: 'bg-n-gray-bg text-n-ink-2',
  serverOnly: 'bg-n-gray-bg text-n-ink-2',
  needsAttention: 'bg-n-red-bg text-n-red',
};

export function StatusPill({
  entry,
  requiresApiKey,
}: {
  entry: ServiceEntry;
  requiresApiKey?: boolean;
}) {
  const { t } = useI18n();
  const kind = providerStatus(entry, requiresApiKey);
  return (
    <span
      data-testid={`provider-status-${entry.id}`}
      data-status={kind}
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-[13px] font-medium',
        PILL_CLASSES[kind],
      )}
    >
      {t(PROVIDER_STATUS_KEYS[kind])}
    </span>
  );
}

export function ProviderAccordionCard({
  view,
  apply,
  entry,
  defaultOpen = false,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  entry: ServiceEntry;
  defaultOpen?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  // A just-added provider opens its card (derived state pattern).
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  if (defaultOpen !== prevDefaultOpen) {
    setPrevDefaultOpen(defaultOpen);
    if (defaultOpen) setOpen(true);
  }
  const [baseUrl, setBaseUrl] = useState(entry.provider?.baseUrl ?? '');
  const [testState, setTestState] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState<React.ReactNode>('');
  const [fetchState, setFetchState] = useState<'idle' | 'fetching' | 'success' | 'error'>('idle');
  const [fetchMessage, setFetchMessage] = useState<React.ReactNode>('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const provider = entry.provider;
  const editable = entry.state === 'workspace' || entry.state === 'available';
  const models =
    provider?.capabilities.chat?.models ?? entry.preset?.capabilities.chat?.models ?? [];
  // An OpenAI-compatible endpoint usually takes no key; other chat services
  // follow their registry entry's rule.
  const requiresApiKey =
    provider?.preset === 'openai-compatible' || entry.preset?.id === 'openai-compatible'
      ? false
      : registryInfoFor(view, 'chat').requiresApiKey(entry.registryId);
  const showServerAddress = editable && !!entry.preset?.customEndpoint;

  const save = (fields: Parameters<typeof saveServiceProvider>[3]) =>
    saveServiceProvider(view, apply, entry, fields, t);

  const handleTest = async () => {
    if (!provider || models.length === 0) {
      setTestState('error');
      setTestMessage(t('settings.noModelsAvailable'));
      return;
    }
    setTestState('testing');
    setTestMessage('');
    try {
      await testProvider(entry.id, { capability: 'chat', model: models[0].id });
      setTestState('success');
      setTestMessage(t('settings.connectionSuccess'));
    } catch (error) {
      setTestState('error');
      setTestMessage(<ProviderFailure error={error} />);
    }
  };

  const handleFetchModels = async () => {
    if (!provider) return;
    setFetchState('fetching');
    setFetchMessage('');
    try {
      const listed = await listProviderModels(entry.id);
      const ids = listed.models.map((model) => model.id);
      const current = models.map((model) => model.id);
      const additions = ids.filter((id) => !current.includes(id));
      if (additions.length && !(await save({ models: [...current, ...additions] }))) {
        setFetchState('error');
        setFetchMessage(t('settings.serverConfig.fetchNotSaved'));
        return;
      }
      setFetchState('success');
      setFetchMessage(
        t('settings.fetchModelsResult')
          .replace('{added}', String(additions.length))
          .replace('{total}', String(ids.length)),
      );
    } catch (error) {
      setFetchState('error');
      setFetchMessage(<ProviderFailure error={error} fallback="settings.fetchModelsFailed" />);
    }
  };

  const commitBaseUrl = (value: string) => {
    const next = value.trim();
    if (next === (provider?.baseUrl ?? '')) return;
    if (!provider && !next) return;
    void save({ baseUrl: next || null });
  };

  return (
    <article
      data-testid={`provider-card-${entry.id}`}
      className="rounded-lg border border-n-line bg-background"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 p-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-n-ink">
            {entryName(entry, 'chat', t)}
          </span>
          <span className="block text-[13px] text-n-ink-2">
            {models.length
              ? t('settings.page.models.providers.modelCount', { count: models.length })
              : t('settings.page.models.providers.noModels')}
          </span>
        </span>
        <StatusPill entry={entry} requiresApiKey={requiresApiKey} />
        <ChevronDown
          className={cn('size-4 shrink-0 text-n-ink-2 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="space-y-4 border-t border-n-line p-4">
          {entry.state === 'deployment' && <ServerConfiguredNotice view={view} capability="chat" />}
          {entry.state === 'server-only' && <ServerOnlyNotice noUserKeys={!view.allowUserKeys} />}

          {editable && (
            <>
              <div className="space-y-2">
                <Label>{t('settings.apiSecret')}</Label>
                <ApiKeyField
                  name={`settings-page-api-key-${entry.id}`}
                  provider={provider}
                  placeholder="sk-..."
                  onSave={(apiKey) => save({ apiKey })}
                  onRemove={() => save({ apiKey: '' })}
                />
              </div>
              {showServerAddress && (
                <div className="space-y-2">
                  <Label htmlFor={`settings-page-base-url-${entry.id}`}>
                    {t('settings.page.models.providers.serverAddress')}
                  </Label>
                  <Input
                    id={`settings-page-base-url-${entry.id}`}
                    name={`settings-page-base-url-${entry.id}`}
                    type="url"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="https://api.example.com/v1"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    onBlur={() => commitBaseUrl(baseUrl)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitBaseUrl(baseUrl);
                    }}
                    className="h-9"
                  />
                </div>
              )}
            </>
          )}

          <div>
            <p className="text-sm font-medium text-n-ink">{t('settings.models')}</p>
            {models.length ? (
              <p className="mt-1 text-[13px] leading-relaxed text-n-ink-2">
                {models
                  .slice(0, 6)
                  .map((model) => model.name)
                  .join(', ')}
                {models.length > 6 ? ` …` : ''}
              </p>
            ) : (
              <p className="mt-1 text-[13px] text-n-ink-2">
                {t('settings.page.models.providers.noModels')}
              </p>
            )}
          </div>

          {(editable || provider) && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleTest()}
                disabled={testState === 'testing' || !provider}
              >
                {testState === 'testing' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Zap className="size-3.5" />
                )}
                {t('settings.testConnection')}
              </Button>
              {/* Model listing is workspace-only on the server (deployment
                  providers are read-only, their models come from the
                  server's own config), so only editable entries get it. */}
              {editable && provider && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleFetchModels()}
                  disabled={fetchState === 'fetching'}
                >
                  {fetchState === 'fetching' ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  {t('settings.page.models.providers.getModelList')}
                </Button>
              )}
              {entry.state === 'workspace' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                  {t('settings.deleteProvider')}
                </Button>
              )}
            </div>
          )}

          {testMessage && (
            <div
              role="status"
              className={cn(
                'flex items-start gap-2 rounded-lg border p-3 text-sm',
                testState === 'success' && 'border-n-green bg-n-green-bg text-n-ink',
                testState === 'error' && 'border-n-red bg-n-red-bg text-n-ink',
              )}
            >
              {testState === 'success' ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 size-4 shrink-0" />
              )}
              <div className="min-w-0 break-words">{testMessage}</div>
            </div>
          )}
          {fetchMessage && (
            <div role="status" className="rounded-lg bg-n-gray-bg px-3 py-2 text-[13px] text-n-ink">
              {fetchMessage}
            </div>
          )}
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.deleteProvider')}</AlertDialogTitle>
            <AlertDialogDescription>{t('settings.deleteProviderConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('settings.cancelEdit')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (provider) void removeServiceProvider(view, apply, entry.id, t);
                setConfirmDelete(false);
              }}
            >
              {t('settings.deleteProvider')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
