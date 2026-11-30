export type RaffleStep = 1 | 2 | 3 | 4;

export type ConnectionMode = 'simulator' | 'chzzk_proxy' | 'chzzk_live';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface ChatMessage {
  id: string;
  userId: string;
  nickname: string;
  message: string;
  timestamp: number;
  source: 'simulator' | 'chzzk';
  /** Parsed badge info for UI display */
  metaTag?: string;
}

export type NumberAggregationMode = 'last' | 'average' | 'sum' | 'max';

export interface Participant {
  id: string;
  nickname: string;
  color: string;
  joinedAt: number;
  /** Valid numbers collected during Stage 2 relay */
  collectedNumbers: number[];
  /** Computed or manually overridden ball count for Stage 4 */
  ballCount: number;
  /** Whether ballCount was manually edited in Stage 3 */
  isManuallyEdited?: boolean;
  /** Whether Stage 2 calling has been completed for this participant */
  calledCompleted?: boolean;
}

export type WinCondition = 'first' | 'last';

export type MapThemeId = 'classic' | 'bounce' | 'wind' | 'mixer';

export interface MapThemeMeta {
  id: MapThemeId;
  name: string;
  subtitle: string;
  physicsTag: string;
  accentHex: string;
}

export interface PinballWinnerResult {
  participant: Participant;
  winCondition: WinCondition;
  mapTheme: MapThemeId;
  totalMarbles: number;
  finishTimeMs: number;
  finishOrder: Array<{
    marbleId: string;
    participantId: string;
    nickname: string;
    color: string;
    finishedAtMs: number;
  }>;
}

export interface WinnerHistoryEntry {
  id: string;
  round: number;
  winnerNickname: string;
  winnerColor: string;
  winnerBallCount: number;
  winCondition: WinCondition;
  mapTheme: MapThemeId;
  totalMarbles: number;
  totalParticipants: number;
  finishTimeMs: number;
  recordedAt: number;
}

export const MAP_THEMES: MapThemeMeta[] = [
  {
    id: 'classic',
    name: '클래식 버건디',
    subtitle: '정석적인 핀 배열과 균형 잡힌 장애물 코스',
    physicsTag: '균형 반발 · 정석 낙하',
    accentHex: '#800020',
  },
  {
    id: 'bounce',
    name: '바운스 캐슬',
    subtitle: '고탄성 범퍼와 스프링 보드가 공을 강하게 튕기는 코스',
    physicsTag: '초고탄성 범퍼 · 예측불가 튕김',
    accentHex: '#800020',
  },
  {
    id: 'wind',
    name: '윈드 터널',
    subtitle: '상승 기류와 좌우 돌풍이 공의 궤적을 뒤흔드는 코스',
    physicsTag: '상승 기류 · 교차 바람 외력',
    accentHex: '#800020',
  },
  {
    id: 'mixer',
    name: '스핀 믹서',
    subtitle: '회전하는 대형 프로펠러와 풍차가 공을 섞고 지연시키는 코스',
    physicsTag: '회전 프로펠러 · 역방향 믹싱',
    accentHex: '#800020',
  },
];

/** Curated high-contrast marble palette legible against pure #FFFFFF white */
export const MARBLE_PALETTE: string[] = [
  '#E63946',
  '#F4A261',
  '#E9C46A',
  '#2A9D8F',
  '#4CC9F0',
  '#A855F7',
  '#EC4899',
  '#84CC16',
  '#FB7185',
  '#38BDF8',
  '#FBBF24',
  '#34D399',
  '#C084FC',
  '#FB923C',
  '#60A5FA',
  '#F87171',
];

export function pickParticipantColor(index: number): string {
  return MARBLE_PALETTE[index % MARBLE_PALETTE.length];
}
