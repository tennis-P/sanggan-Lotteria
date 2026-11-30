import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Dices,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  SkipForward,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import type { NumberAggregationMode, Participant, RaffleStep } from '../types/raffle';

export interface ParticipantManagerProps {
  step: RaffleStep;
  participants: Participant[];
  // Stage 1: Recruitment
  recruitDuration: number;
  onRecruitDurationChange: (sec: number) => void;
  recruitRemaining: number;
  isRecruiting: boolean;
  joinKeyword: string;
  onJoinKeywordChange: (kw: string) => void;
  requireKeyword: boolean;
  onRequireKeywordChange: (req: boolean) => void;
  isShuffling: boolean;
  onStartRecruit: () => void;
  onStopRecruit: () => void;
  onShuffleParticipants: () => void;
  onClearParticipants: () => void;
  onAddManualParticipant: (nickname: string, ballCount?: number) => void;
  onRemoveParticipant: (id: string) => void;
  // Stage 2: Relay Nickname Calling
  relayWaitSec: number;
  onRelayWaitSecChange: (sec: number) => void;
  minNumber: number;
  maxNumber: number;
  onMinNumberChange: (val: number) => void;
  onMaxNumberChange: (val: number) => void;
  aggregationMode: NumberAggregationMode;
  onAggregationModeChange: (mode: NumberAggregationMode) => void;
  relayIndex: number;
  relayRemaining: number;
  isRelayRunning: boolean;
  recentValidNumbers: Array<{ id: string; sender: string; value: number }>;
  onStartOrResumeRelay: () => void;
  onPauseRelay: () => void;
  onNextRelayParticipant: () => void;
  onRestartRelay: () => void;
  // Stage 3: Ball Count Editing
  onUpdateBallCount: (id: string, count: number) => void;
  onResetAllBallCounts: (value: number) => void;
  onRandomizeAllBallCounts: () => void;
  // Step Navigation
  onGoToStep: (step: RaffleStep) => void;
}

const AGGREGATION_OPTIONS: Array<{ id: NumberAggregationMode; label: string; desc: string }> = [
  { id: 'last', label: '마지막 숫자', desc: '가장 최근 입력된 유효 숫자 반영' },
  { id: 'average', label: '평균값', desc: '수집된 유효 숫자의 반올림 평균' },
  { id: 'max', label: '최댓값', desc: '수집된 숫자 중 가장 큰 값' },
  { id: 'sum', label: '합산', desc: '수집된 숫자 총합 (최대 100개 제한)' },
];

export function computeAggregatedBallCount(
  numbers: number[],
  mode: NumberAggregationMode,
  fallbackMin: number,
): number {
  if (numbers.length === 0) return Math.max(1, fallbackMin);
  switch (mode) {
    case 'last':
      return numbers[numbers.length - 1];
    case 'average': {
      const avg = numbers.reduce((acc, n) => acc + n, 0) / numbers.length;
      return Math.max(1, Math.round(avg));
    }
    case 'max':
      return Math.max(...numbers);
    case 'sum': {
      const total = numbers.reduce((acc, n) => acc + n, 0);
      return Math.min(100, Math.max(1, total));
    }
  }
}

/**
 * 좌측 패널에 표시되는 단계별 설정 및 참가자 목록 컨트롤러
 */
export const ParticipantSidebarControls: React.FC<ParticipantManagerProps> = ({
  step,
  participants,
  recruitDuration,
  onRecruitDurationChange,
  isRecruiting,
  joinKeyword,
  onJoinKeywordChange,
  requireKeyword,
  onRequireKeywordChange,
  onRemoveParticipant,
  relayWaitSec,
  onRelayWaitSecChange,
  minNumber,
  maxNumber,
  onMinNumberChange,
  onMaxNumberChange,
  aggregationMode,
  onAggregationModeChange,
  relayIndex,
  onUpdateBallCount,
}) => {
  const totalBalls = participants.reduce((acc, p) => acc + p.ballCount, 0);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-white">
      {/* Contextual Settings Area */}
      <div className="px-4 py-3.5 border-b border-neutral-200 space-y-3 bg-neutral-50">
        {step === 1 && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#800020]">1단계 모집 설정</h3>
              <span className="text-xs text-neutral-500 tabular-nums">
                참가자 {participants.length}명
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-600">모집 시간 (초)</span>
                <input
                  type="number"
                  min={5}
                  max={600}
                  disabled={isRecruiting}
                  value={recruitDuration}
                  onChange={(e) => onRecruitDurationChange(Math.max(5, Math.min(600, Number(e.target.value) || 10)))}
                  className="w-full px-2.5 py-1.5 text-sm tabular-nums rounded-md bg-white border border-neutral-300 text-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-400 focus:outline-none focus:border-[#800020]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-600">참여 키워드</span>
                <input
                  type="text"
                  disabled={!requireKeyword}
                  value={joinKeyword}
                  onChange={(e) => onJoinKeywordChange(e.target.value)}
                  placeholder="!참여"
                  className="w-full px-2.5 py-1.5 text-sm rounded-md bg-white border border-neutral-300 text-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-400 focus:outline-none focus:border-[#800020]"
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={requireKeyword}
                onChange={(e) => onRequireKeywordChange(e.target.checked)}
                className="accent-[#800020] rounded cursor-pointer"
              />
              <span>특정 키워드 포함 채팅만 수집</span>
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#800020]">2단계 호명 · 숫자 분석 설정</h3>
              <span className="text-xs text-neutral-500 tabular-nums">
                {Math.min(relayIndex + 1, Math.max(1, participants.length))} / {participants.length}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-600">대기 (초)</span>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={relayWaitSec}
                  onChange={(e) => onRelayWaitSecChange(Math.max(2, Math.min(60, Number(e.target.value) || 5)))}
                  className="w-full px-2 py-1.5 text-sm tabular-nums rounded-md bg-white border border-neutral-300 text-neutral-900 focus:outline-none focus:border-[#800020]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-600">최소 숫자</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={minNumber}
                  onChange={(e) => onMinNumberChange(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2 py-1.5 text-sm tabular-nums rounded-md bg-white border border-neutral-300 text-neutral-900 focus:outline-none focus:border-[#800020]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-neutral-600">최대 숫자</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={maxNumber}
                  onChange={(e) => onMaxNumberChange(Math.max(1, Math.min(200, Number(e.target.value) || 50)))}
                  className="w-full px-2 py-1.5 text-sm tabular-nums rounded-md bg-white border border-neutral-300 text-neutral-900 focus:outline-none focus:border-[#800020]"
                />
              </label>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-neutral-600">숫자 집계 방식</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-md border border-neutral-200">
                {AGGREGATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onAggregationModeChange(opt.id)}
                    title={opt.desc}
                    className={`px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                      aggregationMode === opt.id
                        ? 'bg-white text-[#800020] border border-[#800020]/40 shadow-2xs'
                        : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {(step === 3 || step === 4) && (
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[#800020]">
                {step === 3 ? '3단계 공 배정 현황' : '4단계 출전 마블 현황'}
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                참가자 {participants.length}명 · 총 공 {totalBalls}개
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Live Participant List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1 bg-white">
        {participants.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-400 space-y-1">
            <Users className="w-6 h-6 mx-auto opacity-50 mb-2" />
            <p>아직 참가자가 없습니다.</p>
            <p className="text-[11px]">모집을 시작하거나 하단 시뮬레이터로 추가해 보세요.</p>
          </div>
        ) : (
          participants.map((p, idx) => {
            const isCurrentRelay = step === 2 && idx === relayIndex;
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs transition-colors ${
                  isCurrentRelay
                    ? 'bg-neutral-50 border border-[#800020]'
                    : 'bg-white border border-neutral-200/80 hover:border-neutral-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 text-[11px] text-neutral-400 tabular-nums shrink-0">
                    {idx + 1}.
                  </span>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/10"
                    style={{ backgroundColor: p.color }}
                    aria-hidden="true"
                  />
                  <span className={`font-medium truncate ${isCurrentRelay ? 'text-[#800020] font-semibold' : 'text-neutral-800'}`}>
                    {p.nickname}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {step === 1 ? (
                    <button
                      type="button"
                      onClick={() => onRemoveParticipant(p.id)}
                      className="p-1 text-neutral-400 hover:text-[#800020] transition-colors cursor-pointer"
                      title="참가자 제외"
                      aria-label={`${p.nickname} 제외`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : step === 3 ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdateBallCount(p.id, Math.max(0, p.ballCount - 1))}
                        className="w-5 h-5 flex items-center justify-center rounded bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-700 hover:text-[#800020] cursor-pointer"
                        aria-label="공 감소"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center font-semibold text-[#800020] tabular-nums">
                        {p.ballCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateBallCount(p.id, Math.min(200, p.ballCount + 1))}
                        className="w-5 h-5 flex items-center justify-center rounded bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-700 hover:text-[#800020] cursor-pointer"
                        aria-label="공 증가"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="font-semibold text-[#800020] tabular-nums">
                      {p.ballCount}개
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

/**
 * 우측 메인 스테이지: 1단계(모집/셔플), 2단계(릴레이 호명), 3단계(공 갯수 편집) 렌더링
 */
export const ParticipantManager: React.FC<ParticipantManagerProps> = (props) => {
  const {
    step,
    participants,
    recruitDuration,
    recruitRemaining,
    isRecruiting,
    joinKeyword,
    requireKeyword,
    isShuffling,
    onStartRecruit,
    onStopRecruit,
    onShuffleParticipants,
    onClearParticipants,
    onAddManualParticipant,
    onRemoveParticipant,
    relayWaitSec,
    minNumber,
    maxNumber,
    aggregationMode,
    relayIndex,
    relayRemaining,
    isRelayRunning,
    recentValidNumbers,
    onStartOrResumeRelay,
    onPauseRelay,
    onNextRelayParticipant,
    onRestartRelay,
    onUpdateBallCount,
    onResetAllBallCounts,
    onRandomizeAllBallCounts,
    onGoToStep,
  } = props;

  const [manualNick, setManualNick] = useState('');
  const [manualBalls, setManualBalls] = useState(5);

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualNick.trim()) return;
    onAddManualParticipant(manualNick.trim(), manualBalls);
    setManualNick('');
  };

  // =========================================================================
  // STAGE 1: 참가자 모집 & 순서 섞기
  // =========================================================================
  if (step === 1) {
    const progressPct =
      recruitDuration > 0 ? Math.max(0, Math.min(100, (recruitRemaining / recruitDuration) * 100)) : 0;

    return (
      <div className="h-full flex flex-col p-6 lg:p-8 overflow-y-auto bg-white">
        {/* Top Stage Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-neutral-200">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#800020]">
              1단계 · 참가자 모집 및 순서 셔플
            </p>
            <h1 className="text-2xl lg:text-3xl font-bold text-[#800020] tracking-tight">
              {isRecruiting
                ? '시청자 참여 모집 진행 중'
                : participants.length > 0
                  ? '모집 완료 — 순서를 섞어주세요'
                  : '추첨 참가자를 모집해 주세요'}
            </h1>
            <p className="text-sm text-neutral-600">
              {requireKeyword
                ? `채팅창에 "${joinKeyword || '!참여'}"를 입력한 시청자가 중복 없이 자동 등록됩니다.`
                : '모집 시간 동안 채팅을 입력한 모든 시청자가 중복 없이 자동 등록됩니다.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isRecruiting ? (
              <button
                type="button"
                onClick={onStartRecruit}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-[#800020] text-[#800020] text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>모집 시작 ({recruitDuration}초)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopRecruit}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 border border-neutral-300 text-neutral-800 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                <span>모집 조기 종료</span>
              </button>
            )}

            <button
              type="button"
              onClick={onShuffleParticipants}
              disabled={participants.length < 2 || isRecruiting || isShuffling}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 hover:text-[#800020] text-sm font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Shuffle className={`w-4 h-4 ${isShuffling ? 'animate-spin' : ''}`} />
              <span>{isShuffling ? '섞는 중...' : '순서 섞기'}</span>
            </button>

            <button
              type="button"
              onClick={() => onGoToStep(2)}
              disabled={participants.length === 0 || isRecruiting}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-[#800020] text-[#800020] text-sm font-bold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <span>2단계 호명 시작</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Recruitment Countdown Hero Strip */}
        <div className="my-6 p-6 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="w-16 h-16 rounded-xl bg-white border border-[#800020]/40 flex flex-col items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-[#800020] mb-0.5" />
              <span className="text-[10px] text-neutral-500">남은 시간</span>
            </div>
            <div>
              <div className="text-4xl lg:text-5xl font-extrabold text-[#800020] tabular-nums tracking-tight">
                {isRecruiting ? recruitRemaining : recruitDuration}
                <span className="text-lg font-medium text-neutral-500 ml-1.5">초</span>
              </div>
              <p className="text-xs text-neutral-600 mt-1">
                {isRecruiting
                  ? '실시간 채팅을 수집하는 중입니다.'
                  : '모집 시작 버튼을 누르면 카운트다운이 시작됩니다.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-8 text-right">
            <div>
              <div className="text-xs text-neutral-500">현재 등록 인원</div>
              <div className="text-3xl font-bold text-[#800020] tabular-nums mt-0.5">
                {participants.length}
                <span className="text-sm font-normal text-neutral-500 ml-1">명</span>
              </div>
            </div>
            <div className="h-10 w-px bg-neutral-200" aria-hidden="true" />
            <div>
              <div className="text-xs text-neutral-500">참여 키워드</div>
              <div className="text-xl font-bold text-[#800020] mt-1">
                {requireKeyword ? joinKeyword || '!참여' : '전체 채팅'}
              </div>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden mb-6">
          <div
            className="h-full bg-[#800020] transition-all duration-300"
            style={{ width: `${isRecruiting ? progressPct : participants.length > 0 ? 100 : 0}%` }}
          />
        </div>

        {/* Participant Roster Grid with Layout Animation for Shuffling */}
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-[#800020]">
            호명 대기 순서 ({participants.length}명)
          </h2>
          {participants.length > 0 && (
            <button
              type="button"
              onClick={onClearParticipants}
              disabled={isRecruiting}
              className="text-xs text-neutral-500 hover:text-[#800020] transition-colors disabled:opacity-40 cursor-pointer"
            >
              명단 전체 비우기
            </button>
          )}
        </div>

        {participants.length === 0 ? (
          <div className="flex-1 min-h-[220px] rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 flex flex-col items-center justify-center p-8 text-center">
            <Users className="w-10 h-10 text-[#800020]/70 mb-3" />
            <p className="text-base font-semibold text-[#800020]">
              참가자 모집을 시작해 보세요
            </p>
            <p className="text-xs text-neutral-600 mt-1.5 max-w-md leading-relaxed">
              상단의 <strong className="text-neutral-900">모집 시작</strong>을 누르거나, 좌측 하단 가상 채팅 시뮬레이터에서{' '}
              <strong className="text-neutral-900">랜덤 참여 +5명</strong> 버튼을 클릭해 즉시 테스트할 수 있습니다.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            <AnimatePresence mode="popLayout">
              {participants.map((p, idx) => (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-lg border transition-colors ${
                    isShuffling
                      ? 'bg-neutral-50 border-[#800020]'
                      : 'bg-white border-neutral-200 hover:border-[#800020]/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-bold text-[#800020] tabular-nums w-5 shrink-0">
                      {idx + 1}
                    </span>
                    <span
                      className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="text-sm font-medium text-neutral-900 truncate">
                      {p.nickname}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveParticipant(p.id)}
                    className="text-neutral-400 hover:text-[#800020] transition-colors shrink-0 cursor-pointer"
                    aria-label={`${p.nickname} 삭제`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: 릴레이 닉네임 호명 & 숫자 채팅 수집
  // =========================================================================
  if (step === 2) {
    const currentParticipant = participants[relayIndex] ?? null;
    const upcomingParticipants = participants.slice(relayIndex + 1, relayIndex + 6);
    const timerPct = relayWaitSec > 0 ? Math.max(0, Math.min(100, (relayRemaining / relayWaitSec) * 100)) : 0;
    const aggLabel = AGGREGATION_OPTIONS.find((o) => o.id === aggregationMode)?.label ?? '마지막 숫자';

    return (
      <div className="h-full flex flex-col p-6 lg:p-8 overflow-y-auto bg-white">
        {/* Stage Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-neutral-200">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#800020]">
              2단계 · 릴레이 닉네임 호명 및 숫자 채팅 수집
            </p>
            <h1 className="text-2xl lg:text-3xl font-bold text-[#800020]">
              시청자 숫자 채팅 집계 스테이지
            </h1>
            <p className="text-sm text-neutral-600 tabular-nums">
              유효 범위 {Math.min(minNumber, maxNumber)} ~ {Math.max(minNumber, maxNumber)} · 집계 방식: {aggLabel}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isRelayRunning ? (
              <button
                type="button"
                onClick={onStartOrResumeRelay}
                disabled={participants.length === 0}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-[#800020] text-[#800020] text-sm font-bold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{relayRemaining < relayWaitSec && relayRemaining > 0 ? '호명 재개' : '릴레이 호명 시작'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onPauseRelay}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 border border-neutral-300 text-neutral-800 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                <span>일시정지</span>
              </button>
            )}

            <button
              type="button"
              onClick={onNextRelayParticipant}
              disabled={!currentParticipant}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 hover:text-[#800020] text-sm font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
              <span>다음 차례</span>
            </button>

            <button
              type="button"
              onClick={onRestartRelay}
              disabled={participants.length === 0}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-500 hover:text-[#800020] text-sm transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
              title="처음 참가자부터 다시 호명"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onGoToStep(3)}
              disabled={participants.length === 0}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-[#800020]/60 text-[#800020] text-sm font-semibold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <span>3단계로 건너뛰기</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Broadcast Spotlight Card */}
        {currentParticipant ? (
          <div className="my-6 flex-1 flex flex-col justify-center">
            <motion.div
              key={currentParticipant.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="rounded-2xl bg-neutral-50 border border-[#800020]/35 p-8 lg:p-10 flex flex-col items-center text-center"
            >
              <div className="text-xs font-medium text-neutral-500 tabular-nums mb-3">
                호명 순서 {relayIndex + 1} / {participants.length}
                <span className="mx-2 text-neutral-300">·</span>
                <span className="text-[#800020] font-semibold">
                  {isRelayRunning ? '채팅 숫자 수집 중' : '호명 대기 중'}
                </span>
              </div>

              {/* Participant Name & Marble Swatch */}
              <div className="flex items-center justify-center gap-4 mb-6">
                <span
                  className="w-7 h-7 rounded-full shrink-0 ring-2 ring-black/10"
                  style={{ backgroundColor: currentParticipant.color }}
                />
                <h2 className="text-4xl lg:text-6xl font-extrabold text-[#800020] tracking-tight">
                  {currentParticipant.nickname}
                </h2>
              </div>

              {/* Countdown Bar + Seconds */}
              <div className="w-full max-w-xl space-y-2 mb-8">
                <div className="flex items-center justify-between text-xs text-neutral-600 tabular-nums">
                  <span>남은 입력 시간</span>
                  <span className="text-lg font-bold text-[#800020]">
                    {relayRemaining}초
                  </span>
                </div>
                <div className="w-full h-3 bg-neutral-200 rounded-full overflow-hidden border border-neutral-300/70">
                  <div
                    className="h-full bg-[#800020] transition-all duration-300"
                    style={{ width: `${timerPct}%` }}
                  />
                </div>
              </div>

              {/* Captured Ball Count Readout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-xl">
                <div className="p-5 rounded-xl bg-white border border-neutral-200">
                  <div className="text-xs text-neutral-500">현재 확정 공 갯수</div>
                  <div className="text-4xl font-extrabold text-[#800020] tabular-nums mt-1">
                    {currentParticipant.ballCount}
                    <span className="text-base font-medium text-neutral-500 ml-1">개</span>
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-1 tabular-nums">
                    {currentParticipant.collectedNumbers.length > 0
                      ? `수집된 유효 숫자 ${currentParticipant.collectedNumbers.length}건 (${aggLabel})`
                      : `아직 입력 없음 (기본값 ${Math.max(1, minNumber)}개)`}
                  </div>
                </div>

                <div className="p-5 rounded-xl bg-white border border-neutral-200 flex flex-col justify-between text-left">
                  <div className="text-xs text-neutral-500 mb-2">실시간 포착된 숫자 채팅</div>
                  {recentValidNumbers.length === 0 ? (
                    <p className="text-xs text-neutral-400 my-auto">
                      {isRelayRunning
                        ? `채팅창에 ${Math.min(minNumber, maxNumber)}~${Math.max(minNumber, maxNumber)} 숫자를 입력해 주세요.`
                        : '릴레이 호명 시작 버튼을 누르면 숫자 분석이 활성화됩니다.'}
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-20 overflow-y-auto">
                      {recentValidNumbers.slice(-4).map((item) => (
                        <div key={item.id} className="flex items-center justify-between text-xs">
                          <span className="text-neutral-700 truncate mr-2">{item.sender}</span>
                          <span className="font-bold text-[#800020] tabular-nums">{item.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>

            {/* Up Next Queue */}
            <div className="mt-6 flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <span className="text-xs font-semibold text-[#800020] whitespace-nowrap">
                다음 호명 대기
              </span>
              {upcomingParticipants.length === 0 ? (
                <span className="text-xs text-neutral-600">
                  마지막 참가자입니다 — 종료 시 3단계로 자동 이동합니다.
                </span>
              ) : (
                <div className="flex items-center gap-3 overflow-x-auto text-xs">
                  {upcomingParticipants.map((p, idx) => (
                    <div key={p.id} className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
                      <span className="text-neutral-400 tabular-nums">{relayIndex + idx + 2}.</span>
                      <span
                        className="w-2 h-2 rounded-full ring-1 ring-black/10"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="text-neutral-800">{p.nickname}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center text-neutral-500">
            <p className="text-base font-medium text-[#800020]">호명할 참가자가 없습니다.</p>
            <button
              type="button"
              onClick={() => onGoToStep(1)}
              className="mt-4 px-4 py-2 rounded-lg bg-white border border-[#800020] text-[#800020] text-sm font-semibold cursor-pointer"
            >
              1단계로 돌아가기
            </button>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STAGE 3: 공 갯수 확인 및 수동 편집
  // =========================================================================
  const totalMarbles = participants.reduce((acc, p) => acc + p.ballCount, 0);

  return (
    <div className="h-full flex flex-col p-6 lg:p-8 overflow-y-auto bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-neutral-200">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#800020]">
            3단계 · 공 갯수 최종 확인 및 수동 편집
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#800020]">
            핀볼 출전 마블 수량 조정
          </h1>
          <p className="text-sm text-neutral-600 tabular-nums">
            총 참가자 {participants.length}명 · 총 생성될 마블 <strong className="text-[#800020]">{totalMarbles}개</strong>
            {totalMarbles > 250 && ' (안정적인 60fps 시뮬레이션을 위해 250개 이하 권장)'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRandomizeAllBallCounts}
            disabled={participants.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 hover:text-[#800020] text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Dices className="w-4 h-4" />
            <span>랜덤 배분</span>
          </button>

          <button
            type="button"
            onClick={() => onResetAllBallCounts(1)}
            disabled={participants.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-600 hover:text-[#800020] text-xs font-medium transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>모두 1개로</span>
          </button>

          <button
            type="button"
            onClick={() => onGoToStep(4)}
            disabled={totalMarbles === 0}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-[#800020] text-[#800020] text-sm font-bold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <span>4단계 핀볼 스테이지 이동</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick manual participant adder */}
      <form
        onSubmit={handleManualAdd}
        className="my-5 flex flex-wrap items-center gap-2.5 p-3.5 rounded-xl bg-neutral-50 border border-neutral-200"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-[#800020] mr-1">
          <UserPlus className="w-4 h-4 text-[#800020]" />
          <span>참가자 직접 추가</span>
        </div>
        <input
          type="text"
          value={manualNick}
          onChange={(e) => setManualNick(e.target.value)}
          placeholder="시청자 닉네임"
          className="flex-1 min-w-[160px] px-3 py-1.5 text-sm rounded-md bg-white border border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#800020]"
        />
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-neutral-600">공 갯수</span>
          <input
            type="number"
            min={1}
            max={100}
            value={manualBalls}
            onChange={(e) => setManualBalls(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            className="w-20 px-2.5 py-1.5 text-sm tabular-nums rounded-md bg-white border border-neutral-300 text-neutral-900 focus:outline-none focus:border-[#800020]"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020] text-[#800020] text-xs font-semibold transition-colors cursor-pointer"
        >
          추가
        </button>
      </form>

      {/* Editable Table */}
      {participants.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-10 text-center">
          <p className="text-base font-semibold text-[#800020]">등록된 참가자가 없습니다.</p>
          <p className="text-xs text-neutral-500 mt-1">
            위 입력창에서 직접 추가하거나 1단계에서 참가자를 모집해 주세요.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 text-xs font-semibold text-[#800020] bg-neutral-50">
                <th className="py-3 px-4 w-14">순번</th>
                <th className="py-3 px-4">시청자 닉네임</th>
                <th className="py-3 px-4 hidden md:table-cell">2단계 수집 숫자</th>
                <th className="py-3 px-4 text-right w-48">추첨 값 (공 갯수)</th>
                <th className="py-3 px-4 text-right w-24">비중</th>
                <th className="py-3 px-4 text-right w-14">삭제</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/80 text-sm">
              {participants.map((p, idx) => {
                const share = totalMarbles > 0 ? ((p.ballCount / totalMarbles) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={p.id} className="hover:bg-neutral-50 transition-colors">
                    <td className="py-3 px-4 text-xs text-neutral-400 tabular-nums">{idx + 1}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0 ring-1 ring-black/15"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="font-semibold text-neutral-900">{p.nickname}</span>
                        {p.isManuallyEdited && (
                          <span className="text-[11px] text-neutral-400">· 수정됨</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell text-xs text-neutral-500 tabular-nums">
                      {p.collectedNumbers.length > 0
                        ? p.collectedNumbers.slice(-6).join(', ')
                        : '직접 설정'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onUpdateBallCount(p.id, Math.max(0, p.ballCount - 1))}
                          className="w-7 h-7 flex items-center justify-center rounded-md bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-700 hover:text-[#800020] transition-colors cursor-pointer"
                          aria-label={`${p.nickname} 공 1 감소`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={p.ballCount}
                          onChange={(e) =>
                            onUpdateBallCount(
                              p.id,
                              Math.max(0, Math.min(200, Number.parseInt(e.target.value, 10) || 0)),
                            )
                          }
                          className="w-16 px-2 py-1 text-center text-sm font-bold text-[#800020] tabular-nums rounded-md bg-white border border-neutral-300 focus:outline-none focus:border-[#800020]"
                        />
                        <button
                          type="button"
                          onClick={() => onUpdateBallCount(p.id, Math.min(200, p.ballCount + 1))}
                          className="w-7 h-7 flex items-center justify-center rounded-md bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-700 hover:text-[#800020] transition-colors cursor-pointer"
                          aria-label={`${p.nickname} 공 1 증가`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right text-xs text-neutral-600 tabular-nums">
                      {share}%
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onRemoveParticipant(p.id)}
                        className="p-1.5 text-neutral-400 hover:text-[#800020] transition-colors cursor-pointer"
                        aria-label={`${p.nickname} 삭제`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Hint */}
      {totalMarbles > 0 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-xs text-neutral-500">
          <Check className="w-3.5 h-3.5 text-[#800020]" />
          <span>공 갯수가 0인 참가자는 핀볼 게임에서 자동으로 제외됩니다.</span>
        </div>
      )}
    </div>
  );
};
