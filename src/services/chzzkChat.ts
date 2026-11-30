import type { ChatMessage, ConnectionMode, ConnectionStatus } from '../types/raffle';

/**
 * CHZZK 실제 WebSocket 프록시 연동을 위한 추상화 인터페이스.
 *
 * [추후 백엔드 연동 가이드]
 * 브라우저에서 치지직 채팅 소켓(kr-cc-chat.naver.com)은 CORS 및 헤더 제약이 있으므로,
 * 별도 Node.js 프록시 서버(예: `ws://localhost:4000/api/chzzk/ws?channelId=...`)를 띄우고
 * 아래 `proxyUrl` 옵션으로 연결하면 `ChzzkChatService`가 자동으로 실제 채팅 이벤트를
 * 동일한 `ChatMessage` 포맷으로 스트리밍합니다.
 */
export interface ChzzkConnectOptions {
  /** 추후 구현할 자체 WebSocket 프록시 엔드포인트 (미지정 시 테스트 시뮬레이터 모드로 연결) */
  proxyUrl?: string;
}

/** 채널 주소(https://chzzk.naver.com/live/xxxx)를 붙여넣어도 ID만 뽑아냅니다. */
function extractChannelId(input: string): string {
  return input.match(/[0-9a-f]{32}/i)?.[0] ?? input;
}

/** electron/preload.cjs 가 넣어주는 치지직 연결 기능 (exe에서만 존재) */
declare global {
  interface Window {
    chzzk?: {
      connect(channelId: string): Promise<void>;
      disconnect(): Promise<void>;
      onChat(cb: (m: { userId?: string; nickname: string; message: string }) => void): () => void;
      onStatus(cb: (s: { status: ConnectionStatus; detail: string }) => void): () => void;
    };
  }
}

export type ChatMessageListener = (message: ChatMessage) => void;
export type ConnectionStatusListener = (status: ConnectionStatus, detail?: string) => void;

export interface IChzzkChatService {
  readonly channelId: string;
  readonly mode: ConnectionMode;
  readonly status: ConnectionStatus;

  connect(channelId: string, options?: ChzzkConnectOptions): Promise<void>;
  disconnect(): void;
  onMessage(listener: ChatMessageListener): () => void;
  onStatusChange(listener: ConnectionStatusListener): () => void;

  // 시뮬레이터(테스트 모드) 전용 헬퍼
  sendSimulatedMessage(nickname: string, message: string): void;
  simulateJoinBurst(count: number, keyword: string, existingNicknames?: Set<string>): void;
  simulateNumberBurst(min: number, max: number, count: number): void;
  startAutoSimulator(getMessageSpec: () => { nickname: string; message: string } | null, intervalMs?: number): void;
  stopAutoSimulator(): void;
}

/** 가상 시청자 닉네임 풀 (치지직 방송 감성) */
const MOCK_NICKNAMES: string[] = [
  '버건디와인',
  '새벽치즈냥',
  '간장계란밥',
  '핀볼장인99',
  '치즈폭탄',
  '레드벨벳곰',
  '도파민헌터',
  '마블깎는노인',
  '생간러버',
  '금손당첨기원',
  '야식먹는부엉이',
  '초코라떼샷추가',
  '운빨갓겜',
  '행운의네잎',
  '고양이발바닥',
  '로즈골드별',
  '막차탑승객',
  '추첨왕자',
  '밤하늘유성',
  '치즈볼한박스',
  '황금열쇠',
  '소금빵마니아',
  '주사위굴림',
  '승리의여신',
  '단풍잎산책',
  '달빛커피',
  '미니핀볼러',
  '하이라이트각',
  '오늘의주인공',
  '럭키세븐77',
  '불타는고구마',
  '새우깡도둑',
  '아이스아메',
  '별빛스트리머팬',
  '꿀벌날개',
  '바닐라구름',
];

let msgSeq = 0;
function createMessageId(): string {
  msgSeq += 1;
  return `chat_${Date.now()}_${msgSeq}`;
}

export class ChzzkChatService implements IChzzkChatService {
  private _channelId = '';
  private _mode: ConnectionMode = 'simulator';
  private _status: ConnectionStatus = 'disconnected';
  private ws: WebSocket | null = null;
  private unsubBridge: Array<() => void> = [];
  private autoTimer: ReturnType<typeof setInterval> | null = null;

  private messageListeners = new Set<ChatMessageListener>();
  private statusListeners = new Set<ConnectionStatusListener>();

  get channelId(): string {
    return this._channelId;
  }

  get mode(): ConnectionMode {
    return this._mode;
  }

  get status(): ConnectionStatus {
    return this._status;
  }

  private emitStatus(status: ConnectionStatus, detail?: string): void {
    this._status = status;
    this.statusListeners.forEach((cb) => cb(status, detail));
  }

  private emitMessage(message: ChatMessage): void {
    this.messageListeners.forEach((cb) => cb(message));
  }

  async connect(channelId: string, options?: ChzzkConnectOptions): Promise<void> {
    const trimmed = channelId.trim();
    this.disconnect();
    this._channelId = trimmed;

    // 1) 실제 치지직 WebSocket 프록시 URL이 제공된 경우
    if (options?.proxyUrl && trimmed) {
      this._mode = 'chzzk_proxy';
      this.emitStatus('connecting', `프록시 연결 중 (${trimmed})`);

      return new Promise((resolve, reject) => {
        try {
          const url = new URL(options.proxyUrl!);
          url.searchParams.set('channelId', trimmed);

          const socket = new WebSocket(url.toString());
          this.ws = socket;

          socket.onopen = () => {
            this.emitStatus('connected', `치지직 채널 연동됨 (${trimmed})`);
            resolve();
          };

          socket.onmessage = (event) => {
            try {
              const payload = JSON.parse(String(event.data));
              // 표준 프록시 메시지 규격: { userId, nickname, message, timestamp? }
              if (payload && typeof payload.message === 'string') {
                this.emitMessage({
                  id: createMessageId(),
                  userId: String(payload.userId ?? payload.nickname ?? 'unknown'),
                  nickname: String(payload.nickname ?? '익명시청자'),
                  message: payload.message.trim(),
                  timestamp: typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
                  source: 'chzzk',
                });
              }
            } catch {
              // 무시: 하트비트 또는 비정형 패킷
            }
          };

          socket.onerror = () => {
            this.emitStatus('error', '프록시 서버에 연결할 수 없습니다. 시뮬레이터 모드를 이용해 주세요.');
            reject(new Error('CHZZK proxy WebSocket error'));
          };

          socket.onclose = () => {
            if (this._status === 'connected') {
              this.emitStatus('disconnected', '치지직 채팅 연결이 종료되었습니다.');
            }
          };
        } catch (err) {
          this.emitStatus('error', '잘못된 프록시 URL 형식입니다.');
          reject(err);
        }
      });
    }

    // 2) exe(Electron)에서 실제 치지직 채팅 연결
    const bridge = window.chzzk;
    if (bridge && trimmed) {
      const id = extractChannelId(trimmed);
      this._mode = 'chzzk_live';
      this._channelId = id;
      this.emitStatus('connecting', `치지직 연결 중... (${id})`);
      this.unsubBridge = [
        bridge.onStatus(({ status, detail }) => this.emitStatus(status, detail)),
        bridge.onChat(({ userId, nickname, message }) =>
          this.emitMessage({
            id: createMessageId(),
            userId: userId || nickname,
            nickname,
            message: message.trim(),
            timestamp: Date.now(),
            source: 'chzzk',
          }),
        ),
      ];
      try {
        await bridge.connect(id);
      } catch (err) {
        const msg = err instanceof Error ? err.message.replace(/^.*Error: /, '') : '';
        this.emitStatus('error', `연결 실패: ${msg}`);
      }
      return;
    }

    // 3) 브라우저 단독 실행용 가상 치지직 시뮬레이터 연결
    this._mode = 'simulator';
    this.emitStatus('connecting', '시뮬레이터 채널 초기화 중...');

    await new Promise((r) => setTimeout(r, 260));
    const displayId = trimmed || 'saenggan_demo';
    this._channelId = displayId;
    this.emitStatus('connected', `테스트 모드 연결됨 (${displayId})`);
  }

  disconnect(): void {
    this.stopAutoSimulator();
    if (this.unsubBridge.length) {
      this.unsubBridge.forEach((off) => off());
      this.unsubBridge = [];
      window.chzzk?.disconnect();
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.emitStatus('disconnected', '연결 해제됨');
  }

  onMessage(listener: ChatMessageListener): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  onStatusChange(listener: ConnectionStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  sendSimulatedMessage(nickname: string, message: string): void {
    const cleanNick = nickname.trim() || this.pickRandomNickname();
    const cleanMsg = message.trim();
    if (!cleanMsg) return;

    this.emitMessage({
      id: createMessageId(),
      userId: `sim_${cleanNick}`,
      nickname: cleanNick,
      message: cleanMsg,
      timestamp: Date.now(),
      source: 'simulator',
    });
  }

  simulateJoinBurst(count: number, keyword: string, existingNicknames?: Set<string>): void {
    const available = MOCK_NICKNAMES.filter((n) => !existingNicknames?.has(n));
    const shuffled = [...available].sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, count);

    // 닉네임 풀이 모자라면 번호 붙여서 생성
    while (chosen.length < count) {
      const candidate = `치즈시청자_${Math.floor(100 + Math.random() * 900)}`;
      if (!existingNicknames?.has(candidate) && !chosen.includes(candidate)) {
        chosen.push(candidate);
      }
    }

    const joinText = keyword.trim() || '!참여';
    chosen.forEach((nickname, idx) => {
      setTimeout(() => {
        this.sendSimulatedMessage(nickname, joinText);
      }, idx * 85);
    });
  }

  simulateNumberBurst(min: number, max: number, count: number): void {
    const safeMin = Math.min(min, max);
    const safeMax = Math.max(min, max);

    for (let i = 0; i < count; i += 1) {
      setTimeout(() => {
        const nick = this.pickRandomNickname();
        // 85% 확률로 범위 내 유효 숫자, 15% 확률로 일반 채팅/범위 외 숫자(필터 검증용)
        const roll = Math.random();
        let text: string;
        if (roll < 0.85) {
          const num = Math.floor(Math.random() * (safeMax - safeMin + 1)) + safeMin;
          text = Math.random() < 0.2 ? `${num} 가즈아!` : String(num);
        } else if (roll < 0.93) {
          text = String(safeMax + Math.floor(Math.random() * 40) + 5);
        } else {
          const chatter = ['ㅋㅋㅋㅋㅋ', '와 대박', '높은거 뽑아라!', '가즈아~', '제발!'];
          text = chatter[Math.floor(Math.random() * chatter.length)];
        }
        this.sendSimulatedMessage(nick, text);
      }, i * 160);
    }
  }

  startAutoSimulator(
    getMessageSpec: () => { nickname: string; message: string } | null,
    intervalMs = 650,
  ): void {
    this.stopAutoSimulator();
    this.autoTimer = setInterval(() => {
      const spec = getMessageSpec();
      if (spec) {
        this.sendSimulatedMessage(spec.nickname, spec.message);
      }
    }, intervalMs);
  }

  stopAutoSimulator(): void {
    if (this.autoTimer) {
      clearInterval(this.autoTimer);
      this.autoTimer = null;
    }
  }

  pickRandomNickname(exclude?: Set<string>): string {
    const pool = exclude ? MOCK_NICKNAMES.filter((n) => !exclude.has(n)) : MOCK_NICKNAMES;
    if (pool.length > 0) {
      return pool[Math.floor(Math.random() * pool.length)];
    }
    return `시청자_${Math.floor(1000 + Math.random() * 9000)}`;
  }
}

/**
 * 채팅 문자열에서 유효 숫자를 추출하는 파서.
 * - 순수 숫자("25") 또는 숫자+감탄사("25 가즈아") 형태에서 첫 번째 정수를 추출
 * - [min, max] 범위 밖이면 null 반환
 */
export function parseValidNumberFromChat(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  // 명령어(!참여 등)는 무시
  if (trimmed.startsWith('!')) return null;

  const match = trimmed.match(/^-?\d+/) ?? trimmed.match(/\b(\d+)\b/);
  if (!match) return null;

  const value = Number.parseInt(match[0], 10);
  if (!Number.isFinite(value)) return null;

  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (value < lo || value > hi) return null;

  return value;
}

/** 싱글톤 인스턴스 (React 컴포넌트 간 공유) */
export const chzzkChatService = new ChzzkChatService();
