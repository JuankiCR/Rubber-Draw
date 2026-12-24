import { useEffect, useMemo, useState } from 'react';
import { Excalidraw, MainMenu } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  AppState,
  BinaryFileData,
  DataURL,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { Eye, PencilRuler } from 'lucide-react';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import { ApiError, blobApi, publicApi } from '../lib/api';
import { navigate } from '../lib/router';
import { getAppName } from '../lib/runtime-config';
import { useTheme } from '../lib/theme';
import { ThemeToggle } from '../components/ThemeToggle';

interface PublicSharePageProps {
  token: string;
}

const PUBLIC_UI_OPTIONS = {
  canvasActions: {
    toggleTheme: true,
    loadScene: false,
    clearCanvas: false,
    saveToActiveFile: false,
  },
} as const;

export function PublicSharePage({ token }: PublicSharePageProps) {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [title, setTitle] = useState<string>('');
  const [elements, setElements] = useState<ExcalidrawElementLike[] | null>(null);
  const [appState, setAppState] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const isEmbed = useMemo(
    () => new URLSearchParams(window.location.search).get('embed') === '1',
    [],
  );

  useEffect(() => {
    const appName = getAppName();
    document.title = title ? `${title} — ${appName}` : appName;
    return () => {
      document.title = getAppName();
    };
  }, [title]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setElements(null);

    void publicApi
      .getSharedDiagram(token)
      .then((res) => {
        if (cancelled) return;
        setTitle(res.metadata.title);
        setElements(res.snapshot.elements);
        setAppState(res.snapshot.appState);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError
            ? err.message
            : 'Este enlace público no existe o fue revocado.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!api || !elements) return;
    const fileIds = Array.from(
      new Set(
        elements
          .filter((el) => el.isDeleted !== true && el.type === 'image' && typeof el.fileId === 'string')
          .map((el) => el.fileId as string),
      ),
    );
    if (fileIds.length === 0) return;

    void (async () => {
      const files: BinaryFileData[] = [];
      for (const fileId of fileIds) {
        const fetched = await blobApi.fetchAssetAsDataUrl(publicApi.publicAssetUrl(token, fileId));
        if (fetched) {
          files.push({
            id: fileId as BinaryFileData['id'],
            dataURL: fetched.dataURL as DataURL,
            mimeType: fetched.mimeType as BinaryFileData['mimeType'],
            created: Date.now(),
          });
        }
      }
      if (files.length > 0) {
        api.addFiles(files);
      }
    })();
  }, [api, elements, token]);

  const memoizedInitialData = useMemo(
    () =>
      elements === null
        ? null
        : {
            elements: elements as unknown as readonly OrderedExcalidrawElement[],
            appState: appState as Partial<AppState>,
          },
    [elements, appState],
  );

  if (error) {
    return (
      <div className="center-screen">
        <div className="card auth-card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: 19 }}>Enlace no disponible</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            {error}
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/')}>
            Ir a Rubber-Draw
          </button>
        </div>
      </div>
    );
  }

  if (elements === null) {
    return (
      <div className="center-screen">
        <div className="spinner" aria-label="Cargando vista compartida" />
      </div>
    );
  }

  return (
    <div className="editor-shell">
      {!isEmbed && (
        <header className="editor-topbar">
          <div className="row" style={{ minWidth: 0 }}>
            <span className="brand-mark">
              <span className="brand-dot">
                <PencilRuler size={15} strokeWidth={1.75} />
              </span>
              Rubber-Draw
            </span>
            <span style={{ fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </span>
            <span className="badge badge-accent">
              <Eye size={13} strokeWidth={1.75} /> Vista pública de solo lectura
            </span>
          </div>
          <div className="row">
            <ThemeToggle />
            <button type="button" className="btn btn-sm" onClick={() => navigate('/')}>
              Iniciar sesión
            </button>
          </div>
        </header>
      )}
      <div className="editor-canvas">
        <Excalidraw
          excalidrawAPI={setApi}
          theme={resolvedTheme}
          UIOptions={PUBLIC_UI_OPTIONS}
          viewModeEnabled={true}
          initialData={memoizedInitialData}
          name={title}
        >
          <MainMenu>
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ToggleTheme
              allowSystemTheme
              theme={preference}
              onSelect={setPreference}
            />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>
      </div>
    </div>
  );
}
