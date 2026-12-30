import type {
  ClientToServerMessage,
  HitEventPayload,
  IncomingProjectilePayload,
  KillFeedItem,
  PlayerColorKey,
  RoomState,
  ServerToClientMessage,
} from '../../shared/protocol';
import { P2PRoomClient, P2PRoomHost } from './p2pRoomHost';

export interface MultiplayerEvents {
  onStatusChange?: (connected: boolean) => void;
  onWelcome?: (playerId: string, room: RoomState) => void;
  onRoomState?: (room: RoomState) => void;
  onHitEvent?: (event: HitEventPayload) => void;
  onIncomingProjectile?: (projectile: IncomingProjectilePayload) => void;
  onKillFeed?: (item: KillFeedItem) => void;
  onShockwave?: (payload: { attackerId: string; attackerName: string; color: PlayerColorKey }) => void;
  onError?: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private p2pHost: P2PRoomHost | null = null;
  private p2pClient: P2PRoomClient | null = null;
  private transport: 'none' | 'ws' | 'p2p_host' | 'p2p_client' = 'none';
  private backendAvailable: boolean | null = null;
  private events: MultiplayerEvents = {};
  private playerId: string | null = null;
  private connectPromise: Promise<void> | null = null;

  setListeners(events: MultiplayerEvents) {
    this.events = events;
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  isConnected(): boolean {
    if (this.transport === 'ws') {
      return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
    }
    return this.transport === 'p2p_host' || this.transport === 'p2p_client';
  }

  private async hasLocalNodeBackend(): Promise<boolean> {
    if (this.backendAvailable !== null) return this.backendAvailable;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 900);
    try {
      const res = await fetch('/api/health', { signal: ctrl.signal });
      const ct = res.headers.get('content-type') || '';
      const ok = res.ok && ct.includes('application/json');
      this.backendAvailable = ok;
      return ok;
    } catch {
      this.backendAvailable = false;
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private dispatchServerMessage = (msg: ServerToClientMessage) => {
    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.events.onWelcome?.(msg.playerId, msg.room);
        break;
      case 'room_state':
        this.events.onRoomState?.(msg.room);
        break;
      case 'hit_event':
        this.events.onHitEvent?.(msg.event);
        break;
      case 'incoming_projectile':
        this.events.onIncomingProjectile?.(msg.projectile);
        break;
      case 'kill_feed':
        this.events.onKillFeed?.(msg.item);
        break;
      case 'shockwave_pulse':
        this.events.onShockwave?.(msg);
        break;
      case 'error':
        this.events.onError?.(msg.message);
        break;
    }
  };

  private connectWs(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    this.connectPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connectPromise = null;
        this.transport = 'ws';
        this.events.onStatusChange?.(true);
        resolve();
      };

      ws.onerror = () => {
        this.connectPromise = null;
        this.events.onStatusChange?.(false);
        reject(new Error('Failed to connect to multiplayer room server'));
      };

      ws.onclose = () => {
        this.connectPromise = null;
        this.ws = null;
        if (this.transport === 'ws') this.transport = 'none';
        this.events.onStatusChange?.(false);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as ServerToClientMessage;
          this.dispatchServerMessage(msg);
        } catch {
          // ignore
        }
      };
    });

    return this.connectPromise;
  }

  async send(msg: ClientToServerMessage) {
    // Active P2P session
    if (this.transport === 'p2p_host' && this.p2pHost) {
      this.p2pHost.handleMessage(this.p2pHost.getHostPlayerId(), msg);
      return;
    }
    if (this.transport === 'p2p_client' && this.p2pClient) {
      this.p2pClient.send(msg);
      return;
    }

    // Check if local Node WS backend is running; otherwise run serverless P2P WebRTC (Vercel)
    const useWs = await this.hasLocalNodeBackend();
    if (useWs) {
      await this.connectWs();
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(msg));
      }
      return;
    }

    if (msg.type === 'create_room') {
      this.disconnect();
      const host = new P2PRoomHost(
        msg.name,
        msg.color,
        msg.signatureRgb,
        msg.settings,
        this.dispatchServerMessage
      );
      await host.start();
      this.p2pHost = host;
      this.transport = 'p2p_host';
      this.events.onStatusChange?.(true);
      return;
    }

    if (msg.type === 'join_room') {
      this.disconnect();
      const client = new P2PRoomClient();
      await client.connectAndJoin(msg.code, msg, this.dispatchServerMessage);
      this.p2pClient = client;
      this.transport = 'p2p_client';
      this.events.onStatusChange?.(true);
    }
  }

  disconnect() {
    if (this.ws) {
      try {
        this.ws.send(JSON.stringify({ type: 'leave_room' }));
      } catch {
        // ignore
      }
      this.ws.close();
      this.ws = null;
    }
    if (this.p2pHost) {
      this.p2pHost.destroy();
      this.p2pHost = null;
    }
    if (this.p2pClient) {
      this.p2pClient.destroy();
      this.p2pClient = null;
    }
    this.transport = 'none';
    this.playerId = null;
    this.events.onStatusChange?.(false);
  }
}

export const multiplayerClient = new MultiplayerClient();
