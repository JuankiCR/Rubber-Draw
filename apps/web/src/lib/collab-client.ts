import type { ExcalidrawElementLike } from '@rubber-draw/domain';

export type CollabStatus = 'connecting' | 'connected' | 'disconnected';

export interface RemoteCollaborator {
  clientId: string;
  userId: string;
  displayName: string;
  canWrite: boolean;
}

export interface CollabInitPayload {
  clientId: string;
  revision: number;
  elements: ExcalidrawElementLike[];
  appState: Record<string, unknown>;
  canWrite: boolean;
  collaborators: RemoteCollaborator[];
}

export interface CollabPointerPayload {
  fromClientId: string;
  userId: string;
  displayName: string;
  pointer: { x: number; y: number; tool?: string };
  button: 'up' | 'down';
}

export interface CollabClientHandlers {
  onInit: (payload: CollabInitPayload) => void;
  onElementsDelta: (payload: {
    fromClientId: string;
    elements: ExcalidrawElementLike[];
    appState?: Record<string, unknown>;
  }) => void;
  onPointer: (payload: CollabPointerPayload) => void;
  onCollaborators: (collaborators: RemoteCollaborator[]) => void;
  onPersisted: (revision: number) => void;
  onError: (code: string, message: string) => void;
  onStatusChange: (status: CollabStatus) => void;
}

export class CollabClient {
  private readonly diagramId: string;
  private readonly handlers: CollabClientHandlers;
  private ws: WebSocket | null = null;
  private closedByClient = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;

  constructor(diagramId: string, handlers: CollabClientHandlers) {
    this.diagramId = diagramId;
    this.handlers = handlers;
  }

  connect(): void {
    this.closedByClient = false;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.closedByClient) return;
    this.handlers.onStatusChange('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/collab/${encodeURIComponent(this.diagramId)}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.handlers.onStatusChange('connected');
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'init':
          this.handlers.onInit(msg as unknown as CollabInitPayload);
          break;
        case 'elements_delta':
          this.handlers.onElementsDelta({
            fromClientId: String(msg.fromClientId ?? ''),
            elements: (msg.elements as ExcalidrawElementLike[]) ?? [],
            appState: msg.appState as Record<string, unknown> | undefined,
          });
          break;
        case 'pointer':
          this.handlers.onPointer(msg as unknown as CollabPointerPayload);
          break;
        case 'collaborators':
          this.handlers.onCollaborators((msg.collaborators as RemoteCollaborator[]) ?? []);
          break;
        case 'persisted':
          this.handlers.onPersisted(Number(msg.revision ?? 0));
          break;
        case 'error':
          this.handlers.onError(String(msg.code ?? 'ERROR'), String(msg.message ?? 'Collab error'));
          break;
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.handlers.onStatusChange('disconnected');
      if (!this.closedByClient) {
        const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 15000);
        this.reconnectAttempt += 1;
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  sendElementsDelta(elements: ExcalidrawElementLike[], appState?: Record<string, unknown>): boolean {
    if (!this.isConnected()) return false;
    this.ws!.send(JSON.stringify({ type: 'elements_delta', elements, appState }));
    return true;
  }

  sendPointer(pointer: { x: number; y: number; tool?: string }, button: 'up' | 'down'): void {
    if (!this.isConnected()) return;
    this.ws!.send(JSON.stringify({ type: 'pointer', pointer, button }));
  }

  requestFlush(): void {
    if (!this.isConnected()) return;
    this.ws!.send(JSON.stringify({ type: 'flush' }));
  }

  disconnect(): void {
    this.closedByClient = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
