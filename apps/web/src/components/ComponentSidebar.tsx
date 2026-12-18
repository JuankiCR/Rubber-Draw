import { useEffect, useState } from 'react';
import { Sidebar } from '@excalidraw/excalidraw';
import {
  BookmarkPlus,
  Copy,
  Globe,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  COMPONENT_DEFINITIONS,
  normalizeTableProps,
  type ComponentPropsMap,
  type ComponentType,
  type MobileScreenProps,
  type SelectedComponentInstance,
  type TableProps,
  type WebWindowProps,
} from '@rubber-draw/components';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import { libraryApi } from '../lib/api';

export interface WorkspacePresetItem {
  id: string;
  name: string;
  createdAt: string;
  elements: ExcalidrawElementLike[];
}

interface ComponentSidebarProps {
  workspaceId: string;
  canWrite: boolean;
  docked: boolean;
  onDock: (docked: boolean) => void;
  selectedInstance: SelectedComponentInstance | null;
  hasSelection: boolean;
  onInsertComponent: (type: ComponentType) => void;
  onPatchComponent: <T extends ComponentType>(
    instanceId: string,
    patch: Partial<ComponentPropsMap[T]>,
  ) => void;
  onDuplicateComponent: (instanceId: string) => void;
  onSaveSelectionAsPreset: (name: string) => WorkspacePresetItem | null;
  onInsertPreset: (preset: WorkspacePresetItem) => void;
}

function ComponentIcon({ type }: { type: ComponentType }) {
  switch (type) {
    case 'table':
      return <Table2 size={18} />;
    case 'mobile_screen':
      return <Smartphone size={18} />;
    case 'web_window':
      return <Globe size={18} />;
  }
}

export function ComponentSidebar({
  workspaceId,
  canWrite,
  docked,
  onDock,
  selectedInstance,
  hasSelection,
  onInsertComponent,
  onPatchComponent,
  onDuplicateComponent,
  onSaveSelectionAsPreset,
  onInsertPreset,
}: ComponentSidebarProps) {
  const [presets, setPresets] = useState<WorkspacePresetItem[]>([]);
  const [presetName, setPresetName] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);

  useEffect(() => {
    void libraryApi
      .getWorkspaceLibrary(workspaceId)
      .then((res) => {
        const items = Array.isArray(res.library.items) ? res.library.items : [];
        setPresets(
          items.filter(
            (i): i is WorkspacePresetItem =>
              typeof i === 'object' &&
              i !== null &&
              typeof (i as WorkspacePresetItem).id === 'string' &&
              Array.isArray((i as WorkspacePresetItem).elements),
          ),
        );
      })
      .catch(() => {});
  }, [workspaceId]);

  const handleSavePreset = async () => {
    setPresetError(null);
    const trimmed = presetName.trim();
    if (!trimmed) {
      setPresetError('Escribe un nombre para el preset.');
      return;
    }
    const created = onSaveSelectionAsPreset(trimmed);
    if (!created) {
      setPresetError('Selecciona uno o más elementos en el canvas.');
      return;
    }
    setSavingPreset(true);
    try {
      const next = [created, ...presets];
      await libraryApi.saveWorkspaceLibrary(workspaceId, next);
      setPresets(next);
      setPresetName('');
    } catch {
      setPresetError('No se pudo guardar el preset en el servidor.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    try {
      await libraryApi.saveWorkspaceLibrary(workspaceId, next);
      setPresets(next);
    } catch {
      setPresetError('No se pudo eliminar el preset.');
    }
  };

  return (
    <Sidebar
      name="rubber-components"
      docked={docked}
      onDock={onDock}
      className="rd-sidebar"
    >
      <Sidebar.Header>
        <span className="row" style={{ fontWeight: 600, fontSize: 14 }}>
          <SlidersHorizontal size={15} /> Componentes
        </span>
      </Sidebar.Header>

      <Sidebar.Tabs>
        <Sidebar.TabTriggers>
          <Sidebar.TabTrigger tab="catalog">Catálogo</Sidebar.TabTrigger>
          <Sidebar.TabTrigger tab="inspector">Inspector</Sidebar.TabTrigger>
          <Sidebar.TabTrigger tab="presets">Presets</Sidebar.TabTrigger>
        </Sidebar.TabTriggers>

        <Sidebar.Tab tab="catalog">
          <div className="rd-sidebar-body stack">
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Inserta componentes paramétricos editables. Sus cambios se sincronizan en tiempo real y preservan flechas y texto manual.
            </p>
            {COMPONENT_DEFINITIONS.map((def) => (
              <div className="rd-comp-card" key={def.type}>
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <span className="rd-comp-icon">
                    <ComponentIcon type={def.type} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{def.label}</div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {def.description}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!canWrite}
                  onClick={() => onInsertComponent(def.type)}
                >
                  <Plus size={14} /> Insertar
                </button>
              </div>
            ))}
          </div>
        </Sidebar.Tab>

        <Sidebar.Tab tab="inspector">
          <div className="rd-sidebar-body stack">
            {!selectedInstance ? (
              <div className="rd-empty-inspector">
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  Selecciona una <strong>Tabla</strong>, <strong>Pantalla móvil</strong> o <strong>Ventana web</strong> en el canvas para editar sus propiedades aquí.
                </p>
              </div>
            ) : (
              <>
                <div className="row-between">
                  <span className="badge badge-accent">
                    <ComponentIcon type={selectedInstance.componentType} />
                    {selectedInstance.componentType === 'table'
                      ? 'Tabla'
                      : selectedInstance.componentType === 'mobile_screen'
                        ? 'Pantalla móvil'
                        : 'Ventana web'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!canWrite}
                    onClick={() => onDuplicateComponent(selectedInstance.instanceId)}
                  >
                    <Copy size={13} /> Duplicar
                  </button>
                </div>

                {selectedInstance.componentType === 'table' && (
                  <TableInspector
                    disabled={!canWrite}
                    props={selectedInstance.props as TableProps}
                    onChange={(patch) =>
                      onPatchComponent<'table'>(selectedInstance.instanceId, patch)
                    }
                  />
                )}

                {selectedInstance.componentType === 'mobile_screen' && (
                  <MobileInspector
                    disabled={!canWrite}
                    props={selectedInstance.props as MobileScreenProps}
                    onChange={(patch) =>
                      onPatchComponent<'mobile_screen'>(selectedInstance.instanceId, patch)
                    }
                  />
                )}

                {selectedInstance.componentType === 'web_window' && (
                  <WebWindowInspector
                    disabled={!canWrite}
                    props={selectedInstance.props as WebWindowProps}
                    onChange={(patch) =>
                      onPatchComponent<'web_window'>(selectedInstance.instanceId, patch)
                    }
                  />
                )}
              </>
            )}
          </div>
        </Sidebar.Tab>

        <Sidebar.Tab tab="presets">
          <div className="rd-sidebar-body stack">
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Guarda selecciones de figuras como presets compartidos para todo el workspace.
            </p>
            {presetError && <div className="alert alert-error">{presetError}</div>}

            <div className="stack" style={{ gap: 6 }}>
              <input
                className="input"
                placeholder="Nombre del preset..."
                value={presetName}
                disabled={!canWrite || savingPreset}
                onChange={(e) => setPresetName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!canWrite || !hasSelection || savingPreset}
                onClick={() => void handleSavePreset()}
              >
                <BookmarkPlus size={14} />
                {savingPreset ? 'Guardando...' : 'Guardar selección'}
              </button>
            </div>

            {presets.length === 0 ? (
              <div className="rd-empty-inspector">
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  Aún no hay presets compartidos en este workspace.
                </p>
              </div>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {presets.map((preset) => (
                  <div className="list-row" key={preset.id}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {preset.name}
                      </div>
                      <div className="muted tabular-nums" style={{ fontSize: 11 }}>
                        {preset.elements.length} elementos
                      </div>
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={!canWrite}
                        onClick={() => onInsertPreset(preset)}
                      >
                        Insertar
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        disabled={!canWrite}
                        aria-label="Eliminar preset"
                        onClick={() => void handleDeletePreset(preset.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Sidebar.Tab>
      </Sidebar.Tabs>
    </Sidebar>
  );
}

function TableInspector({
  props,
  disabled,
  onChange,
}: {
  props: TableProps;
  disabled: boolean;
  onChange: (patch: Partial<TableProps>) => void;
}) {
  const norm = normalizeTableProps(props);

  const updateHeader = (colIdx: number, value: string) => {
    const nextHeaders = [...norm.headers];
    nextHeaders[colIdx] = value;
    onChange({ headers: nextHeaders });
  };

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const nextCells = norm.cells.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : row,
    );
    onChange({ cells: nextCells });
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="rd-grid-2">
        <div className="field">
          <label className="tabular-nums">Columnas ({norm.columns})</label>
          <div className="row">
            <button
              type="button"
              className="btn btn-sm"
              disabled={disabled || norm.columns <= 1}
              onClick={() => onChange({ columns: norm.columns - 1 })}
            >
              -
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={disabled || norm.columns >= 12}
              onClick={() => onChange({ columns: norm.columns + 1 })}
            >
              +
            </button>
          </div>
        </div>
        <div className="field">
          <label className="tabular-nums">Filas ({norm.rows})</label>
          <div className="row">
            <button
              type="button"
              className="btn btn-sm"
              disabled={disabled || norm.rows <= 1}
              onClick={() => onChange({ rows: norm.rows - 1 })}
            >
              -
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={disabled || norm.rows >= 20}
              onClick={() => onChange({ rows: norm.rows + 1 })}
            >
              +
            </button>
          </div>
        </div>
      </div>

      <div className="rd-grid-2">
        <div className="field">
          <label>Tema</label>
          <select
            className="select"
            disabled={disabled}
            value={norm.theme}
            onChange={(e) => onChange({ theme: e.target.value as TableProps['theme'] })}
          >
            <option value="indigo">Índigo</option>
            <option value="slate">Pizarra</option>
            <option value="light">Claro</option>
          </select>
        </div>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label className="row" style={{ fontSize: 13, cursor: 'pointer', height: 36 }}>
            <input
              type="checkbox"
              disabled={disabled}
              checked={norm.hasHeader}
              onChange={(e) => onChange({ hasHeader: e.target.checked })}
            />
            Encabezado
          </label>
        </div>
      </div>

      <div className="rd-grid-2">
        <div className="field">
          <label>Ancho col.</label>
          <input
            type="number"
            className="input"
            min={80}
            max={320}
            disabled={disabled}
            value={norm.columnWidth}
            onChange={(e) => onChange({ columnWidth: Math.max(80, Math.min(320, Number(e.target.value) || 150)) })}
          />
        </div>
        <div className="field">
          <label>Alto fila</label>
          <input
            type="number"
            className="input"
            min={32}
            max={100}
            disabled={disabled}
            value={norm.rowHeight}
            onChange={(e) => onChange({ rowHeight: Math.max(32, Math.min(100, Number(e.target.value) || 44)) })}
          />
        </div>
      </div>

      {norm.hasHeader && (
        <div className="stack" style={{ gap: 4 }}>
          <label style={{ fontSize: 12, fontWeight: 600 }}>Encabezados</label>
          {norm.headers.map((h, c) => (
            <input
              key={`hdr-${c}`}
              className="input"
              style={{ height: 30, fontSize: 12 }}
              disabled={disabled}
              value={h}
              onChange={(e) => updateHeader(c, e.target.value)}
            />
          ))}
        </div>
      )}

      <div className="stack" style={{ gap: 6 }}>
        <label style={{ fontSize: 12, fontWeight: 600 }}>Celdas</label>
        {norm.cells.map((row, r) => (
          <div key={`r-${r}`} className="rd-cell-row">
            {row.map((cell, c) => (
              <input
                key={`c-${r}-${c}`}
                className="input"
                style={{ height: 28, fontSize: 12, minWidth: 0, flex: 1 }}
                disabled={disabled}
                value={cell}
                onChange={(e) => updateCell(r, c, e.target.value)}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function MobileInspector({
  props,
  disabled,
  onChange,
}: {
  props: MobileScreenProps;
  disabled: boolean;
  onChange: (patch: Partial<MobileScreenProps>) => void;
}) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="rd-grid-2">
        <div className="field">
          <label>Dispositivo</label>
          <select
            className="select"
            disabled={disabled}
            value={props.device}
            onChange={(e) => onChange({ device: e.target.value as MobileScreenProps['device'] })}
          >
            <option value="ios">iOS</option>
            <option value="android">Android</option>
          </select>
        </div>
        <div className="field">
          <label>Tema</label>
          <select
            className="select"
            disabled={disabled}
            value={props.theme}
            onChange={(e) => onChange({ theme: e.target.value as MobileScreenProps['theme'] })}
          >
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </select>
        </div>
      </div>

      <div className="field">
        <label>Estado de pantalla</label>
        <select
          className="select"
          disabled={disabled}
          value={props.state}
          onChange={(e) => onChange({ state: e.target.value as MobileScreenProps['state'] })}
        >
          <option value="default">Normal</option>
          <option value="loading">Cargando</option>
          <option value="empty">Vacío</option>
          <option value="error">Error</option>
        </select>
      </div>

      <div className="stack" style={{ gap: 4 }}>
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" disabled={disabled} checked={props.showStatusBar} onChange={(e) => onChange({ showStatusBar: e.target.checked })} />
          Barra de estado
        </label>
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" disabled={disabled} checked={props.showBottomNav} onChange={(e) => onChange({ showBottomNav: e.target.checked })} />
          Navegación inferior
        </label>
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" disabled={disabled} checked={props.showKeyboard} onChange={(e) => onChange({ showKeyboard: e.target.checked })} />
          Teclado visible
        </label>
      </div>

      <div className="field">
        <label>Título</label>
        <input className="input" disabled={disabled} value={props.title} onChange={(e) => onChange({ title: e.target.value })} />
      </div>
      <div className="field">
        <label>Contenido</label>
        <input className="input" disabled={disabled} value={props.subtitle} onChange={(e) => onChange({ subtitle: e.target.value })} />
      </div>
      <div className="field">
        <label>Botón principal (CTA)</label>
        <input className="input" disabled={disabled} value={props.ctaLabel} onChange={(e) => onChange({ ctaLabel: e.target.value })} />
      </div>

      <div className="rd-grid-2">
        <div className="field">
          <label>Ancho</label>
          <input type="number" className="input" min={260} max={440} disabled={disabled} value={props.width} onChange={(e) => onChange({ width: Math.max(260, Math.min(440, Number(e.target.value) || 320)) })} />
        </div>
        <div className="field">
          <label>Alto</label>
          <input type="number" className="input" min={480} max={860} disabled={disabled} value={props.height} onChange={(e) => onChange({ height: Math.max(480, Math.min(860, Number(e.target.value) || 620)) })} />
        </div>
      </div>
    </div>
  );
}

function WebWindowInspector({
  props,
  disabled,
  onChange,
}: {
  props: WebWindowProps;
  disabled: boolean;
  onChange: (patch: Partial<WebWindowProps>) => void;
}) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="rd-grid-2">
        <div className="field">
          <label>Estilo</label>
          <select
            className="select"
            disabled={disabled}
            value={props.chrome}
            onChange={(e) => onChange({ chrome: e.target.value as WebWindowProps['chrome'] })}
          >
            <option value="macos">macOS</option>
            <option value="windows">Windows</option>
            <option value="minimal">Mínimo</option>
          </select>
        </div>
        <div className="field">
          <label>Tema</label>
          <select
            className="select"
            disabled={disabled}
            value={props.theme}
            onChange={(e) => onChange({ theme: e.target.value as WebWindowProps['theme'] })}
          >
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </select>
        </div>
      </div>

      <div className="field">
        <label>Layout</label>
        <select
          className="select"
          disabled={disabled}
          value={props.layout}
          onChange={(e) => onChange({ layout: e.target.value as WebWindowProps['layout'] })}
        >
          <option value="dashboard">Dashboard</option>
          <option value="sidebar">Sidebar + contenido</option>
          <option value="form">Formulario</option>
          <option value="blank">En blanco</option>
        </select>
      </div>

      <label className="row" style={{ fontSize: 13 }}>
        <input type="checkbox" disabled={disabled} checked={props.showAddressBar} onChange={(e) => onChange({ showAddressBar: e.target.checked })} />
        Barra de dirección (URL)
      </label>

      <div className="field">
        <label>Título de ventana</label>
        <input className="input" disabled={disabled} value={props.title} onChange={(e) => onChange({ title: e.target.value })} />
      </div>
      <div className="field">
        <label>URL</label>
        <input className="input" disabled={disabled} value={props.url} onChange={(e) => onChange({ url: e.target.value })} />
      </div>
      <div className="field">
        <label>Encabezado</label>
        <input className="input" disabled={disabled} value={props.heading} onChange={(e) => onChange({ heading: e.target.value })} />
      </div>
      <div className="field">
        <label>Texto</label>
        <input className="input" disabled={disabled} value={props.bodyText} onChange={(e) => onChange({ bodyText: e.target.value })} />
      </div>

      <div className="rd-grid-2">
        <div className="field">
          <label>Ancho</label>
          <input type="number" className="input" min={420} max={1200} disabled={disabled} value={props.width} onChange={(e) => onChange({ width: Math.max(420, Math.min(1200, Number(e.target.value) || 720)) })} />
        </div>
        <div className="field">
          <label>Alto</label>
          <input type="number" className="input" min={300} max={820} disabled={disabled} value={props.height} onChange={(e) => onChange({ height: Math.max(300, Math.min(820, Number(e.target.value) || 460)) })} />
        </div>
      </div>
    </div>
  );
}
