import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CaptureUpdateAction,
  Excalidraw,
  exportToBlob,
  MainMenu,
  WelcomeScreen,
} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  Collaborator,
  DataURL,
  ExcalidrawImperativeAPI,
  LibraryItems,
  SocketId,
} from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { ArrowLeft, PencilRuler, Share2, SlidersHorizontal, Users, Wifi, WifiOff } from 'lucide-react';
import {
  createComponentInstance,
  duplicateComponentInScene,
  findSelectedComponentInstance,
  patchComponentInScene,
  randomNonce,
  type ComponentPropsMap,
  type ComponentType,
  type SelectedComponentInstance,
} from '@rubber-draw/components';
import {
  canManage,
  canWrite,
  diffElements,
  reconcileElements,
  type DiagramMetadata,
  type EffectivePermission,
  type ExcalidrawElementLike,
} from '@rubber-draw/domain';
import { ApiError, blobApi, blobToDataUrl, diagramApi, libraryApi } from '../lib/api';
import { CollabClient, type CollabStatus, type RemoteCollaborator } from '../lib/collab-client';
import { getLocalDraft, markDraftSynced, saveLocalDraft } from '../lib/offline-store';
import { navigate } from '../lib/router';
import { getAppName } from '../lib/runtime-config';
import { useTheme, type ResolvedTheme } from '../lib/theme';
import {
  ComponentSidebar,
  type WorkspacePresetItem,
} from '../components/ComponentSidebar';
import { ShareModal } from '../components/ShareModal';
import { ThemeToggle } from '../components/ThemeToggle';

interface EditorPageProps {
  diagramId: string;
}

const COLLAB_COLORS = [
  { background: '#dbeafe', stroke: '#2563eb' },
  { background: '#dcfce7', stroke: '#16a34a' },
  { background: '#fef3c7', stroke: '#d97706' },
  { background: '#fce7f3', stroke: '#db2777' },
  { background: '#ede9fe', stroke: '#7c3aed' },
];

function colorForClient(clientId: string) {
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) {
    hash = (hash * 31 + clientId.charCodeAt(i)) | 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length]!;
}

/**
 * Picks ONLY safe JSON-serializable keys from Excalidraw's AppState.
 * Never persists the `collaborators` Map or transient UI flags.
 */
function pickSerializableAppState(appState: Partial<AppState>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  if (typeof appState.viewBackgroundColor === 'string') {
    safe.viewBackgroundColor = appState.viewBackgroundColor;
  }
  if (typeof appState.gridSize === 'number') {
    safe.gridSize = appState.gridSize;
  }
  if (typeof appState.gridModeEnabled === 'boolean') {
    safe.gridModeEnabled = appState.gridModeEnabled;
  }
  return safe;
}

function collectReferencedFileIds(elements: readonly ExcalidrawElementLike[]): string[] {
  const ids = new Set<string>();
  for (const el of elements) {
    if (el.isDeleted !== true && el.type === 'image' && typeof el.fileId === 'string') {
      ids.add(el.fileId);
    }
  }
  return Array.from(ids);
}

function makeShortId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeElementsToOrigin(elements: readonly ExcalidrawElementLike[]): ExcalidrawElementLike[] {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const el of elements) {
    if (typeof el.x === 'number' && el.x < minX) minX = el.x;
    if (typeof el.y === 'number' && el.y < minY) minY = el.y;
  }
  const ox = Number.isFinite(minX) ? minX : 0;
  const oy = Number.isFinite(minY) ? minY : 0;
  return elements.map((el) => ({
    ...el,
    x: typeof el.x === 'number' ? el.x - ox : 0,
    y: typeof el.y === 'number' ? el.y - oy : 0,
    boundElements: el.boundElements ?? null,
    frameId: null,
  }));
}

function clonePresetElementsAt(
  presetElements: readonly ExcalidrawElementLike[],
  origin: { x: number; y: number },
): ExcalidrawElementLike[] {
  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();

  for (const el of presetElements) {
    idMap.set(el.id, makeShortId('el'));
    const groups = el.groupIds as string[] | undefined;
    if (Array.isArray(groups)) {
      for (const gid of groups) {
        if (!groupMap.has(gid)) {
          groupMap.set(gid, makeShortId('grp'));
        }
      }
    }
  }

  const now = Date.now();
  return presetElements.map((el) => {
    const newId = idMap.get(el.id) ?? makeShortId('el');
    const groups = Array.isArray(el.groupIds)
      ? (el.groupIds as string[]).map((gid) => groupMap.get(gid) ?? gid)
      : [];
    const bound = Array.isArray(el.boundElements)
      ? (el.boundElements as Array<{ id: string; type: string }>)
          .filter((b) => idMap.has(b.id))
          .map((b) => ({ ...b, id: idMap.get(b.id)! }))
      : null;
    const containerId =
      typeof el.containerId === 'string' && idMap.has(el.containerId)
        ? idMap.get(el.containerId)!
        : null;

    return {
      ...el,
      id: newId,
      x: (typeof el.x === 'number' ? el.x : 0) + origin.x,
      y: (typeof el.y === 'number' ? el.y : 0) + origin.y,
      groupIds: groups,
      boundElements: bound && bound.length > 0 ? bound : null,
      containerId,
      version: 1,
      versionNonce: randomNonce(),
      isDeleted: false,
      updated: now,
    };
  });
}

const EDITOR_UI_OPTIONS = {
  canvasActions: {
    toggleTheme: true,
  },
} as const;

export function EditorPage({ diagramId }: EditorPageProps) {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const expectedThemeRef = useRef<ResolvedTheme>(resolvedTheme);
  const lastCanvasThemeRef = useRef<ResolvedTheme | null>(null);
  const awaitingCanvasThemeSyncRef = useRef<boolean>(false);

  // Update synchronously during render so any Excalidraw onChange emitted in
  // componentDidUpdate (before parent useEffect) sees the pending host change.
  if (expectedThemeRef.current !== resolvedTheme) {
    expectedThemeRef.current = resolvedTheme;
    awaitingCanvasThemeSyncRef.current = true;
  }

  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [metadata, setMetadata] = useState<DiagramMetadata | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [permission, setPermission] = useState<EffectivePermission>('none');
  const [initialElements, setInitialElements] = useState<ExcalidrawElementLike[] | null>(null);
  const [initialAppState, setInitialAppState] = useState<Record<string, unknown>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [collabStatus, setCollabStatus] = useState<CollabStatus>('connecting');
  const [collaboratorList, setCollaboratorList] = useState<RemoteCollaborator[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [sidebarDocked, setSidebarDocked] = useState(false);
  const [selectedInstance, setSelectedInstance] = useState<SelectedComponentInstance | null>(null);
  const [hasSelection, setHasSelection] = useState(false);

  const selectionKeyRef = useRef<string>('');
  const selectedIdsRef = useRef<Record<string, boolean>>({});

  const lastElementsRef = useRef<ExcalidrawElementLike[]>([]);
  const latestAppStateRef = useRef<Record<string, unknown>>({});
  const revisionRef = useRef<number>(0);
  const uploadedFilesRef = useRef<Set<string>>(new Set());
  const loadedFilesRef = useRef<Set<string>>(new Set());
  const collabRef = useRef<CollabClient | null>(null);
  const collaboratorsRef = useRef<Map<SocketId, Collaborator>>(new Map());
  const myClientIdRef = useRef<string | null>(null);
  const lastPointerSentRef = useRef<number>(0);
  const restSaveTimerRef = useRef<number | null>(null);
  const librarySaveTimerRef = useRef<number | null>(null);
  const thumbTimerRef = useRef<number | null>(null);
  const thumbDirtyRef = useRef<boolean>(false);
  const thumbInFlightRef = useRef<boolean>(false);
  const metadataRef = useRef<DiagramMetadata | null>(null);
  metadataRef.current = metadata;

  useEffect(() => {
    const appName = getAppName();
    document.title = metadata?.title ? `${metadata.title} — ${appName}` : appName;
    return () => {
      document.title = getAppName();
    };
  }, [metadata?.title]);
  const hasWritableAccess = canWrite(permission);
  const canManageDiagram = canManage(permission);
  const writableRef = useRef<boolean>(false);
  writableRef.current = hasWritableAccess;

  const captureAndUploadThumbnail = useCallback(async () => {
    const currentMeta = metadataRef.current;
    if (!api || !currentMeta || !writableRef.current || thumbInFlightRef.current) return;

    thumbInFlightRef.current = true;
    thumbDirtyRef.current = false;
    try {
      const elements = api.getSceneElements();
      if (elements.length === 0) {
        if (currentMeta.thumbnailBlobId !== null) {
          const res = await diagramApi.update(diagramId, { thumbnailBlobId: null });
          setMetadata(res.metadata);
        }
        return;
      }

      const appState = api.getAppState();
      const blob = await exportToBlob({
        elements,
        appState: {
          ...appState,
          exportBackground: true,
          exportWithDarkMode: false,
          viewBackgroundColor: appState.viewBackgroundColor || '#ffffff',
        },
        files: api.getFiles(),
        mimeType: 'image/webp',
        quality: 0.85,
        exportPadding: 20,
        maxWidthOrHeight: 640,
      });

      const dataUrl = await blobToDataUrl(blob);
      const thumbId = `thumb_${diagramId}`;
      await blobApi.uploadAsset(thumbId, blob.type || 'image/webp', dataUrl);
      const res = await diagramApi.update(diagramId, { thumbnailBlobId: thumbId });
      setMetadata(res.metadata);
    } catch {
      // Non-critical; keep app responsive and retry on next edit
    } finally {
      thumbInFlightRef.current = false;
    }
  }, [api, diagramId]);

  const scheduleThumbnailCapture = useCallback(() => {
    if (!writableRef.current) return;
    thumbDirtyRef.current = true;
    if (thumbTimerRef.current !== null) {
      window.clearTimeout(thumbTimerRef.current);
    }
    thumbTimerRef.current = window.setTimeout(() => {
      thumbTimerRef.current = null;
      void captureAndUploadThumbnail();
    }, 2500);
  }, [captureAndUploadThumbnail]);

  const hydrateAssets = useCallback(
    async (targetApi: ExcalidrawImperativeAPI, elements: readonly ExcalidrawElementLike[]) => {
      const fileIds = collectReferencedFileIds(elements).filter(
        (id) => !loadedFilesRef.current.has(id),
      );
      if (fileIds.length === 0) return;

      const filesToAdd: BinaryFileData[] = [];
      for (const fileId of fileIds) {
        loadedFilesRef.current.add(fileId);
        uploadedFilesRef.current.add(fileId);
        const fetched = await blobApi.fetchAssetAsDataUrl(blobApi.assetUrl(fileId));
        if (fetched) {
          filesToAdd.push({
            id: fileId as BinaryFileData['id'],
            dataURL: fetched.dataURL as DataURL,
            mimeType: fetched.mimeType as BinaryFileData['mimeType'],
            created: Date.now(),
          });
        }
      }
      if (filesToAdd.length > 0) {
        targetApi.addFiles(filesToAdd);
      }
    },
    [],
  );

  // Load diagram metadata, snapshot & IndexedDB dirty draft
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setInitialElements(null);
    uploadedFilesRef.current.clear();
    loadedFilesRef.current.clear();
    collaboratorsRef.current.clear();

    void (async () => {
      try {
        const [serverRes, localDraft] = await Promise.all([
          diagramApi.get(diagramId),
          getLocalDraft(diagramId),
        ]);
        if (cancelled) return;

        let mergedElements = serverRes.snapshot.elements;
        let mergedAppState = { ...serverRes.snapshot.appState };

        if (localDraft && localDraft.dirty && localDraft.elements.length > 0) {
          mergedElements = reconcileElements(mergedElements, localDraft.elements);
          mergedAppState = { ...mergedAppState, ...localDraft.appState };
        }

        revisionRef.current = serverRes.metadata.revision;
        lastElementsRef.current = mergedElements;
        latestAppStateRef.current = mergedAppState;

        setMetadata(serverRes.metadata);
        setTitleDraft(serverRes.metadata.title);
        setPermission(serverRes.permission);
        setInitialElements(mergedElements);
        setInitialAppState(mergedAppState);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError ? err.message : 'No se pudo cargar el diagrama',
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [diagramId]);

  // Hydrate assets, user library, and connect WebSocket once Excalidraw API is ready
  useEffect(() => {
    if (!api || !metadata) return;

    void hydrateAssets(api, lastElementsRef.current);

    if (
      writableRef.current &&
      !metadata.thumbnailBlobId &&
      lastElementsRef.current.some((el) => el.isDeleted !== true)
    ) {
      scheduleThumbnailCapture();
    }

    void libraryApi
      .getUserLibrary()
      .then((res) => {
        if (Array.isArray(res.library.items) && res.library.items.length > 0) {
          void api.updateLibrary({
            libraryItems: res.library.items as LibraryItems,
            merge: false,
          });
        }
      })
      .catch(() => {});

    const client = new CollabClient(diagramId, {
      onStatusChange: (status) => setCollabStatus(status),
      onInit: (payload) => {
        myClientIdRef.current = payload.clientId;
        revisionRef.current = payload.revision;
        setCollaboratorList(payload.collaborators);
        setMetadata((prev) => (prev ? { ...prev, revision: payload.revision } : prev));

        const prevLocal = lastElementsRef.current;
        const reconciled = reconcileElements(prevLocal, payload.elements);
        const localAhead = diffElements(payload.elements, reconciled);

        lastElementsRef.current = reconciled;
        api.updateScene({
          elements: reconciled as unknown as readonly OrderedExcalidrawElement[],
          appState: payload.appState as unknown as AppState,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        void hydrateAssets(api, reconciled);

        if (payload.canWrite && localAhead.length > 0) {
          client.sendElementsDelta(localAhead, latestAppStateRef.current);
        }
      },
      onElementsDelta: (payload) => {
        if (payload.fromClientId === myClientIdRef.current) return;
        const reconciled = reconcileElements(lastElementsRef.current, payload.elements);
        lastElementsRef.current = reconciled;
        api.updateScene({
          elements: reconciled as unknown as readonly OrderedExcalidrawElement[],
          ...(payload.appState ? { appState: payload.appState as unknown as AppState } : {}),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        void hydrateAssets(api, reconciled);
      },
      onPointer: (payload) => {
        if (payload.fromClientId === myClientIdRef.current) return;
        const sid = payload.fromClientId as SocketId;
        const colors = colorForClient(payload.fromClientId);
        collaboratorsRef.current.set(sid, {
          username: payload.displayName,
          color: colors,
          pointer: {
            x: payload.pointer.x,
            y: payload.pointer.y,
            tool: payload.pointer.tool === 'laser' ? 'laser' : 'pointer',
          },
          button: payload.button,
        });
        api.updateScene({
          collaborators: new Map(collaboratorsRef.current),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      },
      onCollaborators: (list) => {
        setCollaboratorList(list);
        const activeIds = new Set(list.map((c) => c.clientId));
        let pruned = false;
        for (const sid of collaboratorsRef.current.keys()) {
          if (!activeIds.has(sid)) {
            collaboratorsRef.current.delete(sid);
            pruned = true;
          }
        }
        if (pruned) {
          api.updateScene({
            collaborators: new Map(collaboratorsRef.current),
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
      },
      onPersisted: (rev) => {
        revisionRef.current = rev;
        setMetadata((prev) => (prev ? { ...prev, revision: rev } : prev));
        void markDraftSynced(diagramId, rev);
      },
      onError: (_code, msg) => {
        console.warn('[collab]', msg);
      },
    });

    collabRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      collabRef.current = null;
      if (restSaveTimerRef.current !== null) {
        window.clearTimeout(restSaveTimerRef.current);
        restSaveTimerRef.current = null;
      }
      if (librarySaveTimerRef.current !== null) {
        window.clearTimeout(librarySaveTimerRef.current);
        librarySaveTimerRef.current = null;
      }
      if (thumbTimerRef.current !== null) {
        window.clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
    };
  }, [api, diagramId, hydrateAssets, metadata?.id, scheduleThumbnailCapture]);

  const scheduleRestFallbackSave = useCallback(() => {
    if (!writableRef.current) return;
    if (restSaveTimerRef.current !== null) {
      window.clearTimeout(restSaveTimerRef.current);
    }
    restSaveTimerRef.current = window.setTimeout(async () => {
      restSaveTimerRef.current = null;
      if (!writableRef.current || collabRef.current?.isConnected()) return;
      try {
        const res = await diagramApi.saveSnapshot(diagramId, revisionRef.current, {
          elements: lastElementsRef.current,
          appState: latestAppStateRef.current,
        });
        revisionRef.current = res.metadata.revision;
        setMetadata(res.metadata);
        await markDraftSynced(diagramId, res.metadata.revision);
      } catch {
        // Keep dirty draft in IndexedDB for later reconnect
      }
    }, 1500);
  }, [diagramId]);

  const handleSceneChange = useCallback(
    (
      elements: readonly OrderedExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      const incoming = elements as unknown as ExcalidrawElementLike[];
      const canvasTheme = appState.theme;
      if (canvasTheme === 'light' || canvasTheme === 'dark') {
        if (awaitingCanvasThemeSyncRef.current) {
          if (canvasTheme === expectedThemeRef.current) {
            awaitingCanvasThemeSyncRef.current = false;
            lastCanvasThemeRef.current = canvasTheme;
          }
          // Ignore stale intermediate frames while Excalidraw applies the new theme prop
        } else if (
          lastCanvasThemeRef.current !== null &&
          canvasTheme !== lastCanvasThemeRef.current
        ) {
          lastCanvasThemeRef.current = canvasTheme;
          if (canvasTheme !== expectedThemeRef.current) {
            expectedThemeRef.current = canvasTheme;
            setPreference(canvasTheme);
          }
        } else {
          lastCanvasThemeRef.current = canvasTheme;
        }
      }

      const selIds = appState.selectedElementIds ?? {};
      const selKey = Object.keys(selIds)
        .filter((id) => selIds[id])
        .sort()
        .join(',');
      if (selKey !== selectionKeyRef.current) {
        selectionKeyRef.current = selKey;
        selectedIdsRef.current = selIds;
        setHasSelection(selKey.length > 0);
        setSelectedInstance(
          selKey.length > 0 ? findSelectedComponentInstance(incoming, selIds) : null,
        );
      }

      if (!writableRef.current) return;

      // Upload newly added binary assets (deduped by fileId)
      for (const [fileId, file] of Object.entries(files)) {
        if (!uploadedFilesRef.current.has(fileId) && file?.dataURL) {
          uploadedFilesRef.current.add(fileId);
          loadedFilesRef.current.add(fileId);
          void blobApi
            .uploadAsset(fileId, file.mimeType || 'application/octet-stream', file.dataURL)
            .catch(() => {
              uploadedFilesRef.current.delete(fileId);
            });
        }
      }

      const deltas = diffElements(lastElementsRef.current, incoming);
      if (deltas.length === 0) return;

      const safeState = pickSerializableAppState(appState);
      lastElementsRef.current = incoming.map((el) => ({ ...el }));
      latestAppStateRef.current = safeState;

      void saveLocalDraft({
        diagramId,
        revision: revisionRef.current,
        elements: lastElementsRef.current,
        appState: safeState,
        dirty: true,
        savedAt: new Date().toISOString(),
      });

      const sent = collabRef.current?.sendElementsDelta(deltas, safeState) ?? false;
      if (!sent) {
        scheduleRestFallbackSave();
      }
      scheduleThumbnailCapture();
    },
    [diagramId, scheduleRestFallbackSave, scheduleThumbnailCapture, setPreference],
  );

  const getViewportCenter = useCallback((): { x: number; y: number } => {
    if (!api) return { x: 120, y: 120 };
    const st = api.getAppState();
    const zoom = st.zoom?.value || 1;
    return {
      x: Math.round(-st.scrollX + (st.width || 800) / (2 * zoom) - 160),
      y: Math.round(-st.scrollY + (st.height || 600) / (2 * zoom) - 140),
    };
  }, [api]);

  const applyProgrammaticChange = useCallback(
    (
      nextElements: ExcalidrawElementLike[],
      deltas: ExcalidrawElementLike[],
      selectIds?: string[],
    ) => {
      if (!api || !writableRef.current) return;
      lastElementsRef.current = nextElements.map((el) => ({ ...el }));

      const nextSelected = selectIds
        ? Object.fromEntries(selectIds.map((id) => [id, true]))
        : undefined;

      api.updateScene({
        elements: nextElements as unknown as readonly OrderedExcalidrawElement[],
        ...(nextSelected
          ? { appState: { selectedElementIds: nextSelected } as unknown as AppState }
          : {}),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      void saveLocalDraft({
        diagramId,
        revision: revisionRef.current,
        elements: lastElementsRef.current,
        appState: latestAppStateRef.current,
        dirty: true,
        savedAt: new Date().toISOString(),
      });

      const sent = collabRef.current?.sendElementsDelta(deltas, latestAppStateRef.current) ?? false;
      if (!sent) {
        scheduleRestFallbackSave();
      }
      scheduleThumbnailCapture();
    },
    [api, diagramId, scheduleRestFallbackSave, scheduleThumbnailCapture],
  );

  const handleInsertComponent = useCallback(
    (type: ComponentType) => {
      if (!api || !writableRef.current) return;
      const created = createComponentInstance(type, getViewportCenter());
      const current = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
      const next = [...current, ...created.elements];
      applyProgrammaticChange(next, created.elements, [created.elements[0]!.id]);
      setSelectedInstance({
        instanceId: created.instanceId,
        componentType: type,
        schemaVersion: 1,
        origin: getViewportCenter(),
        props: created.props,
      });
      setHasSelection(true);
      api.toggleSidebar({ name: 'rubber-components', tab: 'inspector', force: true });
    },
    [api, applyProgrammaticChange, getViewportCenter],
  );

  const handlePatchComponent = useCallback(
    <T extends ComponentType>(
      instanceId: string,
      patch: Partial<ComponentPropsMap[T]>,
    ) => {
      if (!api || !writableRef.current) return;
      const current = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
      const result = patchComponentInScene<T>(current, instanceId, patch);
      applyProgrammaticChange(result.elements, result.changedElements);
      setSelectedInstance((prev) =>
        prev && prev.instanceId === instanceId
          ? { ...prev, props: result.props }
          : prev,
      );
    },
    [api, applyProgrammaticChange],
  );

  const handleDuplicateComponent = useCallback(
    (instanceId: string) => {
      if (!api || !writableRef.current) return;
      const current = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
      const dup = duplicateComponentInScene(current, instanceId, { x: 48, y: 48 });
      applyProgrammaticChange(dup.elements, dup.addedElements, [dup.addedElements[0]!.id]);
      const inst = findSelectedComponentInstance(dup.elements, { [dup.addedElements[0]!.id]: true });
      if (inst) {
        setSelectedInstance(inst);
      }
    },
    [api, applyProgrammaticChange],
  );

  const handleSaveSelectionAsPreset = useCallback(
    (name: string): WorkspacePresetItem | null => {
      if (!api) return null;
      const selIds = selectedIdsRef.current;
      const current = api.getSceneElements() as unknown as ExcalidrawElementLike[];
      const picked = current.filter((el) => el.isDeleted !== true && selIds[el.id]);
      if (picked.length === 0) return null;
      return {
        id: makeShortId('preset'),
        name,
        createdAt: new Date().toISOString(),
        elements: normalizeElementsToOrigin(picked),
      };
    },
    [api],
  );

  const handleInsertPreset = useCallback(
    (preset: WorkspacePresetItem) => {
      if (!api || !writableRef.current) return;
      const cloned = clonePresetElementsAt(preset.elements, getViewportCenter());
      const current = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
      const next = [...current, ...cloned];
      applyProgrammaticChange(next, cloned, cloned.map((el) => el.id));
    },
    [api, applyProgrammaticChange, getViewportCenter],
  );

  const handlePointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool: 'pointer' | 'laser' }; button: 'up' | 'down' }) => {
      const now = Date.now();
      if (now - lastPointerSentRef.current < 45) return;
      lastPointerSentRef.current = now;
      collabRef.current?.sendPointer(payload.pointer, payload.button);
    },
    [],
  );

  const handleLibraryChange = useCallback((items: LibraryItems) => {
    if (librarySaveTimerRef.current !== null) {
      window.clearTimeout(librarySaveTimerRef.current);
    }
    librarySaveTimerRef.current = window.setTimeout(() => {
      librarySaveTimerRef.current = null;
      void libraryApi.saveUserLibrary(Array.from(items)).catch(() => {});
    }, 800);
  }, []);

  const handleTitleCommit = async () => {
    if (!metadata || !hasWritableAccess) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === metadata.title) {
      setTitleDraft(metadata.title);
      return;
    }
    try {
      const res = await diagramApi.update(metadata.id, { title: trimmed });
      setMetadata(res.metadata);
    } catch {
      setTitleDraft(metadata.title);
    }
  };

  const memoizedInitialData = useMemo(
    () =>
      initialElements === null
        ? null
        : {
            elements: initialElements as unknown as readonly OrderedExcalidrawElement[],
            appState: initialAppState as Partial<AppState>,
          },
    [initialElements, initialAppState],
  );

  const handleBackToDashboard = useCallback(async () => {
    if (thumbDirtyRef.current && writableRef.current) {
      if (thumbTimerRef.current !== null) {
        window.clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
      await Promise.race([
        captureAndUploadThumbnail(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
      ]);
    }
    navigate('/');
  }, [captureAndUploadThumbnail]);

  if (loadError) {
    return (
      <div className="center-screen">
        <div className="card auth-card stack">
          <div className="alert alert-error">{loadError}</div>
          <button type="button" className="btn" onClick={() => navigate('/')}>
            <ArrowLeft size={15} /> Volver al dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!metadata || initialElements === null) {
    return (
      <div className="center-screen">
        <div className="spinner" aria-label="Cargando diagrama" />
      </div>
    );
  }

  return (
    <div className="editor-shell">
      <header className="editor-topbar">
        <div className="row" style={{ minWidth: 0 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void handleBackToDashboard()}
          >
            <ArrowLeft size={15} strokeWidth={1.75} /> Dashboard
          </button>
          <input
            className="input-inline"
            value={titleDraft}
            readOnly={!hasWritableAccess}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void handleTitleCommit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            aria-label="Título del diagrama"
          />
          <span className="badge tabular-nums">rev {metadata.revision}</span>
        </div>

        <div className="row">
          {!hasWritableAccess && <span className="badge badge-warn">Solo lectura</span>}
          <span
            className={`badge ${
              collabStatus === 'connected'
                ? 'badge-success'
                : collabStatus === 'connecting'
                  ? ''
                  : 'badge-warn'
            }`}
          >
            {collabStatus === 'connected' ? (
              <Wifi size={13} strokeWidth={1.75} />
            ) : (
              <WifiOff size={13} strokeWidth={1.75} />
            )}
            {collabStatus === 'connected'
              ? 'En vivo'
              : collabStatus === 'connecting'
                ? 'Conectando...'
                : 'Local (sin WS)'}
          </span>
          {collaboratorList.length > 0 && (
            <span
              className="badge badge-accent tabular-nums"
              title={collaboratorList.map((c) => c.displayName).join(', ')}
            >
              <Users size={13} strokeWidth={1.75} /> {collaboratorList.length}
            </span>
          )}
          <ThemeToggle />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => api?.toggleSidebar({ name: 'rubber-components', tab: selectedInstance ? 'inspector' : 'catalog' })}
          >
            <SlidersHorizontal size={14} strokeWidth={1.75} /> Componentes
          </button>
          {canManageDiagram && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShareOpen(true)}>
              <Share2 size={14} strokeWidth={1.75} /> Compartir
            </button>
          )}
        </div>
      </header>

      <div className="editor-canvas">
        <Excalidraw
          excalidrawAPI={setApi}
          theme={resolvedTheme}
          UIOptions={EDITOR_UI_OPTIONS}
          viewModeEnabled={!hasWritableAccess}
          initialData={memoizedInitialData}
          onChange={handleSceneChange}
          onPointerUpdate={handlePointerUpdate}
          onLibraryChange={handleLibraryChange}
          name={metadata.title}
        >
          <MainMenu>
            <MainMenu.DefaultItems.LoadScene />
            <MainMenu.DefaultItems.SaveToActiveFile />
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.CommandPalette />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.DefaultItems.ToggleTheme
              allowSystemTheme
              theme={preference}
              onSelect={setPreference}
            />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.Help />
          </MainMenu>

          <WelcomeScreen>
            <WelcomeScreen.Center>
              <WelcomeScreen.Center.Logo>
                <span className="brand-mark" style={{ fontSize: 22 }}>
                  <span className="brand-dot" style={{ width: 34, height: 34 }}>
                    <PencilRuler size={18} strokeWidth={1.75} />
                  </span>
                  Rubber-Draw
                </span>
              </WelcomeScreen.Center.Logo>
              <WelcomeScreen.Center.Heading>
                Empieza a dibujar o inserta un componente paramétrico
              </WelcomeScreen.Center.Heading>
              <WelcomeScreen.Center.Menu>
                <WelcomeScreen.Center.MenuItem
                  icon={<SlidersHorizontal size={16} strokeWidth={1.75} />}
                  onSelect={() =>
                    api?.toggleSidebar({
                      name: 'rubber-components',
                      tab: 'catalog',
                      force: true,
                    })
                  }
                >
                  Abrir componentes
                </WelcomeScreen.Center.MenuItem>
                <WelcomeScreen.Center.MenuItemLoadScene />
                <WelcomeScreen.Center.MenuItemHelp />
              </WelcomeScreen.Center.Menu>
            </WelcomeScreen.Center>
          </WelcomeScreen>

          <ComponentSidebar
            workspaceId={metadata.workspaceId}
            canWrite={hasWritableAccess}
            docked={sidebarDocked}
            onDock={setSidebarDocked}
            selectedInstance={selectedInstance}
            hasSelection={hasSelection}
            onInsertComponent={handleInsertComponent}
            onPatchComponent={handlePatchComponent}
            onDuplicateComponent={handleDuplicateComponent}
            onSaveSelectionAsPreset={handleSaveSelectionAsPreset}
            onInsertPreset={handleInsertPreset}
          />
        </Excalidraw>
      </div>

      {shareOpen && (
        <ShareModal
          diagram={metadata}
          onClose={() => setShareOpen(false)}
          onUpdated={(updated) => setMetadata(updated)}
        />
      )}
    </div>
  );
}
