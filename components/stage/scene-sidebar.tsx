'use client';

import { useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStageStore } from '@/lib/store';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { SceneType } from '@/lib/types/stage';
import { PENDING_SCENE_ID } from '@/lib/store/stage';
import { PageRail } from './page-rail';

interface SceneSidebarProps {
  readonly collapsed: boolean;
  readonly onCollapseChange: (collapsed: boolean) => void;
  readonly onSceneSelect?: (sceneId: string) => void;
  readonly onRetryOutline?: (outlineId: string) => Promise<void>;
  /** What the failed page says, in place of "failed". */
  readonly failureMessage?: string;
}

export function SceneSidebar({
  collapsed,
  onCollapseChange,
  onSceneSelect,
  onRetryOutline,
  failureMessage,
}: SceneSidebarProps) {
  const { t } = useI18n();
  const { scenes, currentSceneId, setCurrentSceneId, generatingOutlines, generationStatus } =
    useStageStore();
  const failedOutlines = useStageStore.use.failedOutlines();
  const generationInterrupted = useStageStore.use.generationInterrupted();

  const courseName = useStageStore((s) => s.stage?.name);
  const currentIndex = Math.max(
    0,
    scenes.findIndex((scene) => scene.id === currentSceneId),
  );

  const [retryingOutlineId, setRetryingOutlineId] = useState<string | null>(null);

  const handleRetryOutline = async (outlineId: string) => {
    if (!onRetryOutline) return;
    setRetryingOutlineId(outlineId);
    try {
      await onRetryOutline(outlineId);
    } finally {
      setRetryingOutlineId(null);
    }
  };

  const sceneTypeLabel = (type: SceneType) => {
    const keys: Record<string, string> = {
      slide: 'generation.sceneTypeSlide',
      quiz: 'generation.sceneTypeQuiz',
      interactive: 'generation.sceneTypeInteractive',
      pbl: 'generation.sceneTypePbl',
    };
    return keys[type] ? t(keys[type]) : type;
  };

  return (
    <PageRail collapsed={collapsed} onCollapseChange={onCollapseChange}>
      {courseName ? (
        <div className="shrink-0 px-4 pb-3 pt-1">
          <div className="truncate text-sm font-semibold text-n-ink">{courseName}</div>
          <div
            className="mt-2 h-1 overflow-hidden rounded-full bg-n-gray-bg"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={scenes.length}
            aria-valuenow={currentIndex + 1}
          >
            <div
              className="h-full rounded-full bg-n-blue transition-[width]"
              style={{
                width: `${scenes.length ? ((currentIndex + 1) / scenes.length) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
      ) : null}
      {/* Scenes List: one quiet row per scene (number, title, kind). */}
      <div
        data-testid="scene-list"
        className="flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 pt-1 space-y-px scrollbar-hide"
      >
        {scenes.map((scene, index) => {
          const isActive = currentSceneId === scene.id;
          return (
            <button
              type="button"
              key={scene.id}
              data-testid="scene-item"
              data-active={isActive}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => {
                if (onSceneSelect) {
                  onSceneSelect(scene.id);
                } else {
                  setCurrentSceneId(scene.id);
                }
              }}
              className={cn(
                'group flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors',
                isActive ? 'bg-n-sel text-n-ink' : 'text-n-ink hover:bg-n-hover',
              )}
            >
              <span className="w-4 shrink-0 text-[13px] text-n-ink-2 tabular-nums">{index + 1}</span>
              <span
                data-testid="scene-title"
                className={cn('min-w-0 flex-1 truncate', isActive && 'font-medium')}
              >
                {scene.title}
              </span>
              <span className="shrink-0 text-[13px] text-n-ink-2">{sceneTypeLabel(scene.type)}</span>
            </button>
          );
        })}

        {/* Single row for the next page being generated (clickable) */}
        {generatingOutlines.length > 0 &&
          (() => {
            const outline = generatingOutlines[0];
            const isFailed =
              generationInterrupted || failedOutlines.some((f) => f.id === outline.id);
            const isRetrying = retryingOutlineId === outline.id;
            const isPaused = generationStatus === 'paused';
            const isActive = currentSceneId === PENDING_SCENE_ID;

            return (
              <div
                key={`generating-${outline.id}`}
                onClick={() => {
                  if (isFailed) return;
                  if (onSceneSelect) {
                    onSceneSelect(PENDING_SCENE_ID);
                  } else {
                    setCurrentSceneId(PENDING_SCENE_ID);
                  }
                }}
                className={cn(
                  'flex flex-col gap-0.5 rounded-md px-2 py-1.5 text-sm transition-colors',
                  isFailed ? 'cursor-default' : 'cursor-pointer hover:bg-n-hover',
                  isActive && !isFailed && 'bg-n-sel',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="w-4 shrink-0 text-[13px] text-n-ink-2 tabular-nums">
                    {scenes.length + 1}
                  </span>
                  <span className={cn('min-w-0 flex-1 truncate', !isFailed && 'text-n-ink-2')}>
                    {outline.title}
                  </span>
                  {!isFailed ? (
                    <span className="shrink-0 text-[13px] text-n-blue">
                      {isPaused ? t('stage.paused') : t('stage.generating')}
                    </span>
                  ) : null}
                </div>
                {isFailed ? (
                  <div className="flex items-center gap-1 pl-6 text-[13px] text-n-red">
                    {onRetryOutline && !generationInterrupted ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRetryOutline(outline.id);
                        }}
                        disabled={isRetrying}
                        className="-ml-1 rounded-md p-1 transition-colors hover:bg-n-red-bg disabled:opacity-50"
                        title={t('generation.retryScene')}
                      >
                        <RefreshCw className={cn('size-3.5', isRetrying && 'animate-spin')} />
                      </button>
                    ) : (
                      <AlertCircle className="size-3.5" />
                    )}
                    <span>
                      {isRetrying
                        ? t('generation.retryingScene')
                        : generationInterrupted
                          ? t('stage.generationInterrupted')
                          : (failureMessage ?? t('stage.generationFailed'))}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })()}
      </div>
    </PageRail>
  );
}
