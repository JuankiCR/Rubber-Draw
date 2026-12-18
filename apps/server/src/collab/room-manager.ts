import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ConflictError,
  diffElements,
  reconcileElements,
  type BackendAdapter,
  type ExcalidrawElementLike,
  type SceneSnapshot,
  type User,
} from '@rubber-draw/domain';

export interface CollaboratorPresence {
  clientId: string;
  userId: string;
  displayName: string;
  canWrite: boolean;
}

interface RoomClient extends CollaboratorPresence {
  socket: WebSocket;
}

interface CollabRoom {
  diagramId: string;
  revision: number;
  elements: ExcalidrawElementLike[];
  appState: Record<string, unknown>;
  dirty: boolean;
  lastUpdatedBy: string | null;
  flushTimer: NodeJS.Timeout | null;
  flushInFlight: Promise<void> | null;
  clients: Map<string, RoomClient>;
}

export interface LiveRoomState {
  revision: number;
  elements: ExcalidrawElementLike[];
  appState: Record<string, unknown>;
}

export interface JoinRoomInput {
  diagramId: string;
  socket: WebSocket;
  user: User;
  canWrite: boolean;
}

interface IncomingPointerMessage {
  type: 'pointer';
  pointer: { x: number; y: number; tool?: string };
  button?: 'up' | 'down';
}

interface IncomingElementsDeltaMessage {
  type: 'elements_delta';
  elements: ExcalidrawElementLike[];
  appState?: Record<string, unknown>;
}

interface IncomingFlushMessage {
  type: 'flush';
}

type IncomingCollabMessage =
  | IncomingPointerMessage
  | IncomingElementsDeltaMessage
  | IncomingFlushMessage;

function sendJson(socket: WebSocket, payload: unknown): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function listCollaborators(room: CollabRoom): CollaboratorPresence[] {
  return Array.from(room.clients.values()).map((c) => ({
    clientId: c.clientId,
    userId: c.userId,
    displayName: c.displayName,
    canWrite: c.canWrite,
  }));
}

function broadcast(room: CollabRoom, payload: unknown, excludeClientId?: string): void {
  const serialized = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (excludeClientId && client.clientId === excludeClientId) continue;
    if (client.socket.readyState === client.socket.OPEN) {
      client.socket.send(serialized);
    }
  }
}

export class CollabRoomManager {
  private readonly adapter: BackendAdapter;
  private readonly flushDebounceMs: number;
  private readonly rooms = new Map<string, CollabRoom>();
  private readonly loadingRooms = new Map<string, Promise<CollabRoom>>();

  constructor(
    adapter: BackendAdapter,
    options?: { flushDebounceMs?: number },
  ) {
    this.adapter = adapter;
    this.flushDebounceMs = options?.flushDebounceMs ?? 2000;
  }

  getLiveState(diagramId: string): LiveRoomState | null {
    const room = this.rooms.get(diagramId);
    if (!room) return null;
    return {
      revision: room.revision,
      elements: room.elements.map((e) => ({ ...e })),
      appState: { ...room.appState },
    };
  }

  syncExternalSnapshot(diagramId: string, revision: number, snapshot: SceneSnapshot): void {
    const room = this.rooms.get(diagramId);
    if (!room) return;
    const prev = room.elements;
    const reconciled = reconcileElements(room.elements, snapshot.elements);
    const changed = diffElements(prev, reconciled);
    room.elements = reconciled;
    room.appState = { ...room.appState, ...snapshot.appState };
    room.revision = Math.max(room.revision, revision);
    room.dirty = false;
    if (changed.length > 0) {
      broadcast(room, {
        type: 'elements_delta',
        fromClientId: 'server',
        elements: changed,
        appState: snapshot.appState,
      });
    }
    broadcast(room, { type: 'persisted', revision: room.revision });
  }

  closeRoom(diagramId: string): void {
    const room = this.rooms.get(diagramId);
    if (!room) return;
    if (room.flushTimer) {
      clearTimeout(room.flushTimer);
      room.flushTimer = null;
    }
    for (const client of room.clients.values()) {
      sendJson(client.socket, {
        type: 'error',
        code: 'ROOM_CLOSED',
        message: 'Diagram was deleted or closed',
      });
      client.socket.close();
    }
    room.clients.clear();
    this.rooms.delete(diagramId);
  }

  async flushAll(): Promise<void> {
    const flushes: Promise<void>[] = [];
    for (const room of this.rooms.values()) {
      if (room.flushTimer) {
        clearTimeout(room.flushTimer);
        room.flushTimer = null;
      }
      if (room.dirty || room.flushInFlight) {
        flushes.push(this.flushRoom(room));
      }
    }
    await Promise.allSettled(flushes);
  }

  private async getOrLoadRoom(diagramId: string): Promise<CollabRoom> {
    const existing = this.rooms.get(diagramId);
    if (existing) return existing;

    const pending = this.loadingRooms.get(diagramId);
    if (pending) return pending;

    const loadPromise = (async (): Promise<CollabRoom> => {
      const metadata = await this.adapter.diagrams.getMetadata(diagramId);
      if (!metadata) {
        throw new Error(`Diagram '${diagramId}' not found`);
      }
      const snapshot = (await this.adapter.diagrams.getSceneSnapshot(diagramId)) ?? {
        elements: [],
        appState: {},
      };
      const room: CollabRoom = {
        diagramId,
        revision: metadata.revision,
        elements: snapshot.elements,
        appState: snapshot.appState,
        dirty: false,
        lastUpdatedBy: null,
        flushTimer: null,
        flushInFlight: null,
        clients: new Map(),
      };
      this.rooms.set(diagramId, room);
      return room;
    })();

    this.loadingRooms.set(diagramId, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.loadingRooms.delete(diagramId);
    }
  }

  async joinRoom({ diagramId, socket, user, canWrite }: JoinRoomInput): Promise<void> {
    let room: CollabRoom;
    try {
      room = await this.getOrLoadRoom(diagramId);
    } catch {
      sendJson(socket, {
        type: 'error',
        code: 'NOT_FOUND',
        message: 'Diagram not found',
      });
      socket.close();
      return;
    }

    const clientId = randomUUID();
    const client: RoomClient = {
      socket,
      clientId,
      userId: user.id,
      displayName: user.displayName,
      canWrite,
    };
    room.clients.set(clientId, client);

    sendJson(socket, {
      type: 'init',
      clientId,
      revision: room.revision,
      elements: room.elements,
      appState: room.appState,
      canWrite,
      collaborators: listCollaborators(room),
    });

    broadcast(
      room,
      { type: 'collaborators', collaborators: listCollaborators(room) },
      clientId,
    );

    socket.on('message', (raw) => {
      let msg: IncomingCollabMessage;
      try {
        msg = JSON.parse(raw.toString()) as IncomingCollabMessage;
      } catch {
        sendJson(socket, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Message must be valid JSON',
        });
        return;
      }

      if (msg.type === 'pointer') {
        broadcast(
          room,
          {
            type: 'pointer',
            fromClientId: clientId,
            userId: user.id,
            displayName: user.displayName,
            pointer: msg.pointer,
            button: msg.button ?? 'up',
          },
          clientId,
        );
        return;
      }

      if (msg.type === 'elements_delta') {
        if (!client.canWrite) {
          sendJson(socket, {
            type: 'error',
            code: 'READ_ONLY',
            message: 'Read-only access',
          });
          return;
        }
        if (!Array.isArray(msg.elements)) {
          sendJson(socket, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'elements must be an array',
          });
          return;
        }

        const prev = room.elements;
        const reconciled = reconcileElements(prev, msg.elements);
        const changed = diffElements(prev, reconciled);
        room.elements = reconciled;
        if (msg.appState && typeof msg.appState === 'object') {
          room.appState = { ...room.appState, ...msg.appState };
        }

        if (changed.length > 0 || msg.appState) {
          room.dirty = true;
          room.lastUpdatedBy = user.id;
          broadcast(
            room,
            {
              type: 'elements_delta',
              fromClientId: clientId,
              elements: changed,
              appState: msg.appState,
            },
            clientId,
          );
          this.scheduleFlush(room);
        }
        return;
      }

      if (msg.type === 'flush') {
        if (client.canWrite && room.dirty) {
          void this.flushRoom(room);
        }
      }
    });

    socket.on('close', () => {
      room.clients.delete(clientId);
      broadcast(room, { type: 'collaborators', collaborators: listCollaborators(room) });

      if (room.clients.size === 0) {
        if (room.flushTimer) {
          clearTimeout(room.flushTimer);
          room.flushTimer = null;
        }
        if (room.dirty || room.flushInFlight) {
          void this.flushRoom(room)
            .catch((err) => {
              console.error(`[collab] flush-on-empty failed for diagram ${room.diagramId}:`, err);
            })
            .finally(() => {
              if (room.clients.size === 0 && !room.dirty) {
                this.rooms.delete(room.diagramId);
              }
            });
        } else {
          this.rooms.delete(room.diagramId);
        }
      }
    });
  }

  private scheduleFlush(room: CollabRoom): void {
    if (room.flushTimer) {
      clearTimeout(room.flushTimer);
    }
    room.flushTimer = setTimeout(() => {
      room.flushTimer = null;
      void this.flushRoom(room);
    }, this.flushDebounceMs);
  }

  async flushRoom(room: CollabRoom): Promise<void> {
    if (room.flushInFlight) {
      await room.flushInFlight;
      if (!room.dirty) return;
    }

    const doFlush = async (): Promise<void> => {
      if (!room.dirty) return;
      const updatedBy = room.lastUpdatedBy ?? 'system';
      const elementsSnapshot = room.elements.map((e) => ({ ...e }));
      const appStateSnapshot = { ...room.appState };
      const versionAtStart = JSON.stringify({
        elements: elementsSnapshot,
        appState: appStateSnapshot,
      });

      const attemptSave = async (expectedRevision: number): Promise<void> => {
        const saved = await this.adapter.diagrams.saveSceneSnapshot({
          diagramId: room.diagramId,
          expectedRevision,
          snapshot: {
            elements: room.elements,
            appState: room.appState,
          },
          updatedBy,
        });
        room.revision = saved.revision;
      };

      try {
        await attemptSave(room.revision);
      } catch (err) {
        if (err instanceof ConflictError) {
          const latestMeta = await this.adapter.diagrams.getMetadata(room.diagramId);
          if (!latestMeta) {
            room.dirty = false;
            return;
          }
          const latestSnapshot = (await this.adapter.diagrams.getSceneSnapshot(room.diagramId)) ?? {
            elements: [],
            appState: {},
          };
          room.elements = reconcileElements(latestSnapshot.elements, room.elements);
          room.appState = { ...latestSnapshot.appState, ...room.appState };
          room.revision = latestMeta.revision;
          await attemptSave(room.revision);
        } else {
          throw err;
        }
      }

      const currentSerialized = JSON.stringify({
        elements: room.elements,
        appState: room.appState,
      });
      if (currentSerialized === versionAtStart) {
        room.dirty = false;
      }

      broadcast(room, { type: 'persisted', revision: room.revision });
    };

    const run = doFlush().finally(() => {
      room.flushInFlight = null;
    });
    room.flushInFlight = run;
    await run;
  }
}
