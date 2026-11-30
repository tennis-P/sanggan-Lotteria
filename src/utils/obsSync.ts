import type {
  MapThemeId,
  Participant,
  PinballWinnerResult,
  RaffleStep,
  WinCondition,
  WinnerHistoryEntry,
} from '../types/raffle';

export type ObsBackgroundMode = 'transparent' | 'chroma' | 'white';

export interface ObsDashboardSnapshot {
  step: RaffleStep;
  participants: Participant[];
  isRecruiting: boolean;
  recruitRemaining: number;
  recruitDuration: number;
  joinKeyword: string;
  requireKeyword: boolean;
  isRelayRunning: boolean;
  relayIndex: number;
  relayRemaining: number;
  relayWaitSec: number;
  recentValidNumbers: Array<{ id: string; sender: string; value: number }>;
  minNumber: number;
  maxNumber: number;
  winnerHistory: WinnerHistoryEntry[];
  updatedAt: number;
}

export interface ObsPinballFrame {
  mapTheme: MapThemeId;
  winCondition: WinCondition;
  raceStatus: 'ready' | 'running' | 'slowmo' | 'finished';
  camera: { x: number; y: number; zoom: number };
  gateOpen: boolean;
  simTick: number;
  focusMarbleId: string | null;
  spinnerAngles: number[];
  marbles: Array<{
    id: string;
    x: number;
    y: number;
    r: number;
    color: string;
    nickname: string;
    finished: boolean;
  }>;
  repelPulses: Array<{ x: number; y: number; radius: number; alpha: number }>;
  confetti: Array<{ x: number; y: number; color: string; size: number; angle: number; life: number }>;
  hudStats: {
    total: number;
    finished: number;
    leaderName: string;
    leaderColor: string;
    topList: Array<{
      id: string;
      participantId: string;
      nickname: string;
      color: string;
      activeCount: number;
      totalCount: number;
      progress: number;
    }>;
  };
  winnerResult: PinballWinnerResult | null;
}

type ObsSyncMessage =
  | { type: 'DASHBOARD_STATE'; payload: ObsDashboardSnapshot }
  | { type: 'PINBALL_FRAME'; payload: ObsPinballFrame }
  | { type: 'REQUEST_SYNC' };

const CHANNEL_NAME = 'saenggan_obs_sync_v1';
const STORAGE_KEY = 'saenggan_obs_state_v1';

class ObsSyncBridge {
  private channel: BroadcastChannel | null = null;

  private ensureChannel(): BroadcastChannel | null {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
      return null;
    }
    if (!this.channel) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
      } catch {
        this.channel = null;
      }
    }
    return this.channel;
  }

  publishDashboardState(snapshot: ObsDashboardSnapshot): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage restrictions
    }
    const ch = this.ensureChannel();
    if (ch) {
      try {
        ch.postMessage({ type: 'DASHBOARD_STATE', payload: snapshot } satisfies ObsSyncMessage);
      } catch {
        // Ignore postMessage errors
      }
    }
  }

  publishPinballFrame(frame: ObsPinballFrame): void {
    const ch = this.ensureChannel();
    if (ch) {
      try {
        ch.postMessage({ type: 'PINBALL_FRAME', payload: frame } satisfies ObsSyncMessage);
      } catch {
        // Ignore
      }
    }
  }

  requestSync(): void {
    const ch = this.ensureChannel();
    if (ch) {
      try {
        ch.postMessage({ type: 'REQUEST_SYNC' } satisfies ObsSyncMessage);
      } catch {
        // Ignore
      }
    }
  }

  loadLastDashboardState(): ObsDashboardSnapshot | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof parsed.step === 'number') {
        return parsed as ObsDashboardSnapshot;
      }
    } catch {
      // Ignore
    }
    return null;
  }

  subscribe(handlers: {
    onDashboardState?: (snapshot: ObsDashboardSnapshot) => void;
    onPinballFrame?: (frame: ObsPinballFrame) => void;
    onSyncRequested?: () => void;
  }): () => void {
    const ch = this.ensureChannel();
    const handleMessage = (ev: MessageEvent<ObsSyncMessage>) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'DASHBOARD_STATE') {
        handlers.onDashboardState?.(msg.payload);
      } else if (msg.type === 'PINBALL_FRAME') {
        handlers.onPinballFrame?.(msg.payload);
      } else if (msg.type === 'REQUEST_SYNC') {
        handlers.onSyncRequested?.();
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && ev.newValue) {
        try {
          const parsed = JSON.parse(ev.newValue) as ObsDashboardSnapshot;
          handlers.onDashboardState?.(parsed);
        } catch {
          // Ignore
        }
      }
    };

    ch?.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);

    return () => {
      ch?.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
    };
  }
}

export const obsSync = new ObsSyncBridge();

export function buildObsOverlayUrl(bg: ObsBackgroundMode = 'transparent'): string {
  if (typeof window === 'undefined') return '?obs=1';
  const url = new URL(window.location.href);
  url.searchParams.set('obs', '1');
  url.searchParams.set('bg', bg);
  return url.toString();
}
