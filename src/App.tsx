import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, Monitor, Plug, Unplug } from 'lucide-react';
import {
  type ChatMessage,
  type ConnectionStatus,
  type NumberAggregationMode,
  type Participant,
  type PinballWinnerResult,
  type RaffleStep,
  type WinnerHistoryEntry,
  pickParticipantColor,
} from './types/raffle';
import { chzzkChatService, parseValidNumberFromChat } from './services/chzzkChat';
import {
  ParticipantManager,
  ParticipantSidebarControls,
  computeAggregatedBallCount,
} from './components/ParticipantManager';
import { ChatSimulatorPanel } from './components/ChatSimulatorPanel';
import { PinballCanvas } from './components/PinballCanvas';
import { WinnerHistoryPanel } from './components/WinnerHistoryPanel';
import { ObsOverlayView } from './components/ObsOverlayView';
import {
  obsSync,
  type ObsBackgroundMode,
  type ObsDashboardSnapshot,
} from './utils/obsSync';
import { soundFx } from './utils/soundFx';

const WINNER_HISTORY_STORAGE_KEY = 'saenggan_winner_history_v1';

function loadSessionWinnerHistory(): WinnerHistoryEntry[] {
  try {
    const raw = window.sessionStorage.getItem(WINNER_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WinnerHistoryEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.round === 'number' &&
        typeof item.winnerNickname === 'string',
    );
  } catch {
    return [];
  }
}

const STEPS: Array<{ id: RaffleStep; shortLabel: string }> = [
  { id: 1, shortLabel: '1. 참가자 모집' },
  { id: 2, shortLabel: '2. 릴레이 호명' },
  { id: 3, shortLabel: '3. 공 갯수 편집' },
  { id: 4, shortLabel: '4. 핀볼 추첨' },
];

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getObsQueryConfig(): { isStandaloneObs: boolean; bgMode: ObsBackgroundMode } {
  if (typeof window === 'undefined') {
    return { isStandaloneObs: false, bgMode: 'transparent' };
  }
  const params = new URLSearchParams(window.location.search);
  const obsParam = params.get('obs');
  const isStandaloneObs = obsParam === '1' || obsParam === 'true';
  const bgParam = params.get('bg');
  const bgMode: ObsBackgroundMode =
    bgParam === 'chroma' || bgParam === 'white' || bgParam === 'transparent'
      ? bgParam
      : 'transparent';
  return { isStandaloneObs, bgMode };
}

/** 연결 상태 표시 색상 */
const STATUS_STYLE: Record<ConnectionStatus, { dot: string; text: string }> = {
  connected: { dot: 'bg-green-500', text: 'text-green-700' },
  connecting: { dot: 'bg-yellow-400 animate-pulse', text: 'text-yellow-700' },
  error: { dot: 'bg-red-500', text: 'text-red-600' },
  disconnected: { dot: 'bg-neutral-400', text: 'text-neutral-500' },
};

export default function App() {
  const obsConfig = useMemo(() => getObsQueryConfig(), []);
  if (obsConfig.isStandaloneObs) {
    return <ObsOverlayView isStandalone initialBgMode={obsConfig.bgMode} />;
  }
  return <RaffleDashboard />;
}

function RaffleDashboard() {
  // Navigation & Workflow Step
  const [step, setStep] = useState<RaffleStep>(1);
  const [obsOverlayOpen, setObsOverlayOpen] = useState(false);

  // CHZZK Connection State
  const [channelIdInput, setChannelIdInput] = useState('saenggan_live');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [connectionDetail, setConnectionDetail] = useState('미연결');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [autoSimEnabled, setAutoSimEnabled] = useState(false);

  // Participants State
  const [participants, setParticipants] = useState<Participant[]>([]);

  // Session-persisted Winner History
  const [winnerHistory, setWinnerHistory] = useState<WinnerHistoryEntry[]>(() =>
    loadSessionWinnerHistory(),
  );

  useEffect(() => {
    try {
      window.sessionStorage.setItem(WINNER_HISTORY_STORAGE_KEY, JSON.stringify(winnerHistory));
    } catch {
      // Ignore storage quota or restricted iframe errors
    }
  }, [winnerHistory]);

  // Stage 1: Recruitment & Shuffle
  const [recruitDuration, setRecruitDuration] = useState(30);
  const [recruitRemaining, setRecruitRemaining] = useState(30);
  const [isRecruiting, setIsRecruiting] = useState(false);
  const [joinKeyword, setJoinKeyword] = useState('!참여');
  const [requireKeyword, setRequireKeyword] = useState(true);
  const [isShuffling, setIsShuffling] = useState(false);

  // Stage 2: Relay Nickname Calling & Number Collection
  const [relayWaitSec, setRelayWaitSec] = useState(8);
  const [minNumber, setMinNumber] = useState(1);
  const [maxNumber, setMaxNumber] = useState(50);
  const [aggregationMode, setAggregationMode] = useState<NumberAggregationMode>('last');
  const [relayIndex, setRelayIndex] = useState(0);
  const [relayRemaining, setRelayRemaining] = useState(8);
  const [isRelayRunning, setIsRelayRunning] = useState(false);
  const [recentValidNumbers, setRecentValidNumbers] = useState<
    Array<{ id: string; sender: string; value: number }>
  >([]);

  // Refs for fresh state inside event listeners & intervals
  const stateRef = useRef({
    step,
    isRecruiting,
    joinKeyword,
    requireKeyword,
    isRelayRunning,
    relayIndex,
    minNumber,
    maxNumber,
    aggregationMode,
    participants,
  });

  useEffect(() => {
    stateRef.current = {
      step,
      isRecruiting,
      joinKeyword,
      requireKeyword,
      isRelayRunning,
      relayIndex,
      minNumber,
      maxNumber,
      aggregationMode,
      participants,
    };
  }, [
    step,
    isRecruiting,
    joinKeyword,
    requireKeyword,
    isRelayRunning,
    relayIndex,
    minNumber,
    maxNumber,
    aggregationMode,
    participants,
  ]);

  const participantNicknamesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    participantNicknamesRef.current = new Set(participants.map((p) => p.nickname));
  }, [participants]);

  // Initial simulator connection + CHZZK message subscription
  useEffect(() => {
    const unsubStatus = chzzkChatService.onStatusChange((status, detail) => {
      setConnectionStatus(status);
      if (detail) setConnectionDetail(detail);
    });

    const unsubMessage = chzzkChatService.onMessage((incoming) => {
      const s = stateRef.current;
      let metaTag: string | undefined;

      // Stage 1: Collect unique participants during recruitment
      if (s.step === 1 && s.isRecruiting) {
        const kw = s.joinKeyword.trim();
        const matches = !s.requireKeyword || !kw || incoming.message.includes(kw);
        if (matches && !participantNicknamesRef.current.has(incoming.nickname)) {
          participantNicknamesRef.current.add(incoming.nickname);
          metaTag = '참여 등록';
          soundFx.playJoin();

          setParticipants((prev) => {
            if (prev.some((p) => p.nickname === incoming.nickname)) {
              return prev;
            }
            return [
              ...prev,
              {
                id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                nickname: incoming.nickname,
                color: pickParticipantColor(prev.length),
                joinedAt: Date.now(),
                collectedNumbers: [],
                ballCount: Math.max(1, s.minNumber),
              },
            ];
          });
        }
      }

      // Stage 2: Analyze valid numeric chat during active relay turn
      if (s.step === 2 && s.isRelayRunning && s.participants[s.relayIndex]) {
        const parsed = parseValidNumberFromChat(incoming.message, s.minNumber, s.maxNumber);
        if (parsed !== null) {
          const targetId = s.participants[s.relayIndex].id;
          metaTag = `유효 숫자 ${parsed}`;
          soundFx.playNumberCaptured();

          setRecentValidNumbers((prev) => [
            ...prev.slice(-14),
            { id: incoming.id, sender: incoming.nickname, value: parsed },
          ]);

          setParticipants((prev) =>
            prev.map((p) => {
              if (p.id !== targetId) return p;
              const nextNums = [...p.collectedNumbers, parsed];
              return {
                ...p,
                collectedNumbers: nextNums,
                ballCount: computeAggregatedBallCount(nextNums, s.aggregationMode, s.minNumber),
              };
            }),
          );
        }
      }

      setChatMessages((prev) => [...prev.slice(-119), { ...incoming, metaTag }]);
    });

    // 브라우저에서는 테스트 모드로 자동 연결 (exe에서는 채널 ID 입력 후 직접 연결)
    if (!window.chzzk) chzzkChatService.connect('saenggan_live').catch(() => {});

    return () => {
      unsubStatus();
      unsubMessage();
      chzzkChatService.stopAutoSimulator();
    };
  }, []);

  // Recalculate active participant ballCount when aggregationMode changes in Stage 2
  useEffect(() => {
    if (step !== 2) return;
    setParticipants((prev) =>
      prev.map((p) => {
        if (p.collectedNumbers.length === 0 || p.isManuallyEdited) return p;
        return {
          ...p,
          ballCount: computeAggregatedBallCount(p.collectedNumbers, aggregationMode, minNumber),
        };
      }),
    );
  }, [aggregationMode, minNumber, step]);

  // Stage 1: Recruitment countdown timer
  useEffect(() => {
    if (!isRecruiting) return;
    const timer = setInterval(() => {
      setRecruitRemaining((prev) => {
        if (prev <= 1) {
          setIsRecruiting(false);
          soundFx.playRelayNext();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecruiting]);

  // Stage 2: Relay calling countdown timer
  const advanceRelayParticipant = useCallback(() => {
    setRecentValidNumbers([]);
    setParticipants((prev) =>
      prev.map((p, idx) =>
        idx === stateRef.current.relayIndex
          ? { ...p, calledCompleted: true, ballCount: Math.max(1, p.ballCount) }
          : p,
      ),
    );

    const nextIdx = stateRef.current.relayIndex + 1;
    if (nextIdx >= stateRef.current.participants.length) {
      // 모든 참가자 호명 완료 -> 자동으로 3단계(공 갯수 확인)로 이동
      setIsRelayRunning(false);
      setStep(3);
      soundFx.playVictoryFanfare();
    } else {
      setRelayIndex(nextIdx);
      setRelayRemaining(relayWaitSec);
      soundFx.playRelayNext();
    }
  }, [relayWaitSec]);

  useEffect(() => {
    if (!isRelayRunning || step !== 2) return;
    const timer = setInterval(() => {
      setRelayRemaining((prev) => {
        if (prev <= 1) {
          advanceRelayParticipant();
          return relayWaitSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isRelayRunning, step, relayWaitSec, advanceRelayParticipant]);

  // Auto-simulator background stream (adapts to current step)
  useEffect(() => {
    if (!autoSimEnabled) {
      chzzkChatService.stopAutoSimulator();
      return;
    }

    chzzkChatService.startAutoSimulator(() => {
      const s = stateRef.current;
      if (s.step === 1 && s.isRecruiting) {
        const existing = new Set(s.participants.map((p) => p.nickname));
        const nick = chzzkChatService.pickRandomNickname(existing);
        return { nickname: nick, message: s.joinKeyword.trim() || '!참여' };
      }
      if (s.step === 2 && s.isRelayRunning) {
        const lo = Math.min(s.minNumber, s.maxNumber);
        const hi = Math.max(s.minNumber, s.maxNumber);
        const val = Math.floor(Math.random() * (hi - lo + 1)) + lo;
        return {
          nickname: chzzkChatService.pickRandomNickname(),
          message: String(val),
        };
      }
      return null;
    }, 680);

    return () => chzzkChatService.stopAutoSimulator();
  }, [autoSimEnabled]);

  // Connection Handler
  const handleConnectToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectionStatus === 'connected') {
      chzzkChatService.disconnect();
      setAutoSimEnabled(false);
    } else {
      await chzzkChatService.connect(channelIdInput);
    }
  };

  // Step transition helper
  const handleGoToStep = (nextStep: RaffleStep) => {
    if (nextStep !== 1) setIsRecruiting(false);
    if (nextStep !== 2) setIsRelayRunning(false);
    if (nextStep === 2) {
      setRelayIndex(0);
      setRelayRemaining(relayWaitSec);
      setRecentValidNumbers([]);
    }
    setStep(nextStep);
  };

  // Stage 1 handlers
  const handleStartRecruit = () => {
    setRecruitRemaining(recruitDuration);
    setIsRecruiting(true);
    soundFx.playRelayNext();
  };

  const handleStopRecruit = () => {
    setIsRecruiting(false);
  };

  const handleShuffleParticipants = () => {
    if (participants.length < 2 || isShuffling) return;
    setIsShuffling(true);
    let ticks = 0;
    const totalTicks = 7;

    const interval = setInterval(() => {
      ticks += 1;
      setParticipants((prev) => fisherYatesShuffle(prev));
      soundFx.playShuffleTick();
      if (ticks >= totalTicks) {
        clearInterval(interval);
        setIsShuffling(false);
      }
    }, 105);
  };

  const handleAddManualParticipant = (nickname: string, ballCount = 5) => {
    setParticipants((prev) => {
      if (prev.some((p) => p.nickname === nickname)) return prev;
      return [
        ...prev,
        {
          id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          nickname,
          color: pickParticipantColor(prev.length),
          joinedAt: Date.now(),
          collectedNumbers: [],
          ballCount: Math.max(1, ballCount),
          isManuallyEdited: true,
        },
      ];
    });
    soundFx.playJoin();
  };

  const handleRemoveParticipant = (id: string) => {
    setParticipants((prev) => prev.filter((p) => p.id !== id));
  };

  const handleClearParticipants = () => {
    setParticipants([]);
    setRelayIndex(0);
  };

  // Stage 2 handlers
  const handleStartOrResumeRelay = () => {
    if (participants.length === 0) return;
    if (relayRemaining <= 0) setRelayRemaining(relayWaitSec);
    setIsRelayRunning(true);
    soundFx.playRelayNext();
  };

  const handlePauseRelay = () => {
    setIsRelayRunning(false);
  };

  const handleRestartRelay = () => {
    setIsRelayRunning(false);
    setRelayIndex(0);
    setRelayRemaining(relayWaitSec);
    setRecentValidNumbers([]);
    setParticipants((prev) =>
      prev.map((p) => ({
        ...p,
        collectedNumbers: [],
        ballCount: Math.max(1, minNumber),
        calledCompleted: false,
      })),
    );
  };

  // Stage 3 handlers
  const handleUpdateBallCount = (id: string, count: number) => {
    setParticipants((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, ballCount: count, isManuallyEdited: true } : p,
      ),
    );
  };

  const handleResetAllBallCounts = (value: number) => {
    setParticipants((prev) =>
      prev.map((p) => ({ ...p, ballCount: value, isManuallyEdited: true })),
    );
  };

  const handleRandomizeAllBallCounts = () => {
    const lo = Math.max(1, Math.min(minNumber, maxNumber));
    const hi = Math.min(25, Math.max(minNumber, maxNumber));
    setParticipants((prev) =>
      prev.map((p) => ({
        ...p,
        ballCount: Math.floor(Math.random() * (hi - lo + 1)) + lo,
        isManuallyEdited: true,
      })),
    );
    soundFx.playShuffleTick();
  };

  // Simulator Panel Handlers
  const handleSimulateJoinBurst = (count: number) => {
    if (connectionStatus !== 'connected') {
      chzzkChatService.connect(channelIdInput).catch(() => {});
    }
    if (step === 1 && !isRecruiting) {
      stateRef.current.isRecruiting = true;
      setRecruitRemaining(recruitDuration);
      setIsRecruiting(true);
    }
    const existing = new Set(participants.map((p) => p.nickname));
    chzzkChatService.simulateJoinBurst(count, joinKeyword || '!참여', existing);
  };

  const handleSimulateNumberBurst = (count: number) => {
    if (connectionStatus !== 'connected') {
      chzzkChatService.connect(channelIdInput).catch(() => {});
    }
    if (step === 2 && !isRelayRunning && participants.length > 0) {
      stateRef.current.isRelayRunning = true;
      setIsRelayRunning(true);
    }
    chzzkChatService.simulateNumberBurst(minNumber, maxNumber, count);
  };

  const handleSendManualMessage = (nickname: string, message: string) => {
    if (connectionStatus !== 'connected') {
      chzzkChatService.connect(channelIdInput).catch(() => {});
    }
    chzzkChatService.sendSimulatedMessage(nickname, message);
  };

  // Winner History Handlers (persisted per browser tab session)
  const handleWinnerDetermined = useCallback((result: PinballWinnerResult) => {
    const activeParticipantCount = stateRef.current.participants.filter((p) => p.ballCount > 0).length;
    setWinnerHistory((prev) => {
      const nextRound = (prev[0]?.round ?? 0) + 1;
      const entry: WinnerHistoryEntry = {
        id: `win_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        round: nextRound,
        winnerNickname: result.participant.nickname,
        winnerColor: result.participant.color,
        winnerBallCount: result.participant.ballCount,
        winCondition: result.winCondition,
        mapTheme: result.mapTheme,
        totalMarbles: result.totalMarbles,
        totalParticipants: Math.max(1, activeParticipantCount),
        finishTimeMs: result.finishTimeMs,
        recordedAt: Date.now(),
      };
      return [entry, ...prev];
    });
  }, []);

  const handleRemoveWinnerHistoryEntry = useCallback((id: string) => {
    setWinnerHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleClearWinnerHistory = useCallback(() => {
    setWinnerHistory([]);
  }, []);

  const managerProps = {
    step,
    participants,
    recruitDuration,
    onRecruitDurationChange: (sec: number) => {
      setRecruitDuration(sec);
      if (!isRecruiting) setRecruitRemaining(sec);
    },
    recruitRemaining,
    isRecruiting,
    joinKeyword,
    onJoinKeywordChange: setJoinKeyword,
    requireKeyword,
    onRequireKeywordChange: setRequireKeyword,
    isShuffling,
    onStartRecruit: handleStartRecruit,
    onStopRecruit: handleStopRecruit,
    onShuffleParticipants: handleShuffleParticipants,
    onClearParticipants: handleClearParticipants,
    onAddManualParticipant: handleAddManualParticipant,
    onRemoveParticipant: handleRemoveParticipant,
    relayWaitSec,
    onRelayWaitSecChange: (sec: number) => {
      setRelayWaitSec(sec);
      if (!isRelayRunning) setRelayRemaining(sec);
    },
    minNumber,
    maxNumber,
    onMinNumberChange: setMinNumber,
    onMaxNumberChange: setMaxNumber,
    aggregationMode,
    onAggregationModeChange: setAggregationMode,
    relayIndex,
    relayRemaining,
    isRelayRunning,
    recentValidNumbers,
    onStartOrResumeRelay: handleStartOrResumeRelay,
    onPauseRelay: handlePauseRelay,
    onNextRelayParticipant: advanceRelayParticipant,
    onRestartRelay: handleRestartRelay,
    onUpdateBallCount: handleUpdateBallCount,
    onResetAllBallCounts: handleResetAllBallCounts,
    onRandomizeAllBallCounts: handleRandomizeAllBallCounts,
    onGoToStep: handleGoToStep,
  };

  // OBS 오버레이 동기화용 대시보드 스냅샷
  const dashboardSnapshot: ObsDashboardSnapshot = useMemo(
    () => ({
      step,
      participants,
      isRecruiting,
      recruitRemaining,
      recruitDuration,
      joinKeyword,
      requireKeyword,
      isRelayRunning,
      relayIndex,
      relayRemaining,
      relayWaitSec,
      recentValidNumbers,
      minNumber,
      maxNumber,
      winnerHistory,
      updatedAt: Date.now(),
    }),
    [
      step,
      participants,
      isRecruiting,
      recruitRemaining,
      recruitDuration,
      joinKeyword,
      requireKeyword,
      isRelayRunning,
      relayIndex,
      relayRemaining,
      relayWaitSec,
      recentValidNumbers,
      minNumber,
      maxNumber,
      winnerHistory,
    ],
  );

  const dashboardSnapshotRef = useRef(dashboardSnapshot);
  useEffect(() => {
    dashboardSnapshotRef.current = dashboardSnapshot;
    obsSync.publishDashboardState(dashboardSnapshot);
  }, [dashboardSnapshot]);

  useEffect(() => {
    return obsSync.subscribe({
      onSyncRequested: () => {
        obsSync.publishDashboardState(dashboardSnapshotRef.current);
      },
    });
  }, []);

  if (obsOverlayOpen) {
    return (
      <ObsOverlayView
        isStandalone={false}
        initialBgMode="transparent"
        liveSnapshot={dashboardSnapshot}
        onExitOverlay={() => setObsOverlayOpen(false)}
        onBackToEdit={() => {
          setObsOverlayOpen(false);
          handleGoToStep(3);
        }}
        onStartNewRaffle={() => {
          handleClearParticipants();
          handleGoToStep(1);
        }}
        onWinnerDetermined={handleWinnerDetermined}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-white text-neutral-900 overflow-hidden">
      {/* Top Broadcast Header (3-Zone Contract) */}
      <header className="h-14 shrink-0 px-5 border-b border-neutral-200 bg-white flex items-center justify-between gap-6">
        {/* Zone 1: Brand Wordmark (Burgundy Primary Text) */}
        <button
          type="button"
          onClick={() => handleGoToStep(1)}
          className="text-lg font-extrabold tracking-tight text-[#800020] hover:text-[#6B0F1A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          생간 추첨기
        </button>

        {/* Zone 2: 4-Step Indicator Navigation */}
        <nav
          aria-label="추첨 진행 단계"
          className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-neutral-100 border border-neutral-200"
        >
          {STEPS.map((item) => {
            const isActive = step === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleGoToStep(item.id)}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#800020] border border-[#800020]/40 shadow-2xs'
                    : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: OBS Overlay Toggle + CHZZK Channel ID Connection Bar */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setObsOverlayOpen(true)}
            title="방송 송출용 OBS 오버레이 화면으로 전환"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-neutral-50 hover:bg-neutral-100 border border-[#800020]/50 text-[#800020] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>OBS 오버레이</span>
          </button>

          <form onSubmit={handleConnectToggle} className="flex items-center gap-2 shrink-0">
            <div className="relative flex items-center">
              <Link2 className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={channelIdInput}
                onChange={(e) => setChannelIdInput(e.target.value)}
                disabled={connectionStatus === 'connected'}
                placeholder="채널 ID 또는 주소"
                aria-label="치지직 채널 ID"
                className="w-32 lg:w-40 pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-white border border-neutral-300 text-neutral-900 placeholder-neutral-400 disabled:bg-neutral-50 disabled:text-neutral-500 focus:outline-none focus:border-[#800020]"
              />
            </div>
            <span
              title={connectionDetail}
              className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap max-w-56 truncate"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${STATUS_STYLE[connectionStatus].dot}`} />
              <span className={STATUS_STYLE[connectionStatus].text}>{connectionDetail}</span>
            </span>
            <button
              type="submit"
              title={connectionDetail}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                connectionStatus === 'connected'
                  ? 'bg-white hover:bg-neutral-50 border border-[#800020]/50 text-[#800020]'
                  : 'bg-white hover:bg-neutral-50 border border-[#800020] text-[#800020]'
              }`}
            >
              {connectionStatus === 'connected' ? (
                <>
                  <Unplug className="w-3.5 h-3.5" />
                  <span>연결 해제</span>
                </>
              ) : (
                <>
                  <Plug className="w-3.5 h-3.5" />
                  <span>채널 연결</span>
                </>
              )}
            </button>
          </form>
        </div>
      </header>

      {/* Mobile Step Switcher Bar (visible on narrow viewports) */}
      <div className="md:hidden flex items-center gap-1 px-3 py-2 border-b border-neutral-200 bg-white overflow-x-auto shrink-0">
        {STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleGoToStep(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              step === item.id
                ? 'bg-neutral-100 text-[#800020] border border-[#800020]/40'
                : 'text-neutral-600'
            }`}
          >
            {item.shortLabel}
          </button>
        ))}
      </div>

      {/* Main Broadcast Dashboard Body: Left Sidebar + Right Focal Stage */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Sidebar: Settings, Roster, Winner History, & Virtual Chat Simulator */}
        <aside className="w-full lg:w-[340px] xl:w-[368px] shrink-0 border-b lg:border-b-0 lg:border-r border-neutral-200 bg-white flex flex-col min-h-0 max-h-[42vh] lg:max-h-none">
          <ParticipantSidebarControls {...managerProps} />
          <WinnerHistoryPanel
            history={winnerHistory}
            onRemoveEntry={handleRemoveWinnerHistoryEntry}
            onClearHistory={handleClearWinnerHistory}
          />
          <ChatSimulatorPanel
            messages={chatMessages}
            connectionStatus={connectionStatus}
            activeStep={step}
            joinKeyword={joinKeyword}
            minNumber={minNumber}
            maxNumber={maxNumber}
            autoSimEnabled={autoSimEnabled}
            onToggleAutoSim={() => setAutoSimEnabled((prev) => !prev)}
            onSimulateJoinBurst={handleSimulateJoinBurst}
            onSimulateNumberBurst={handleSimulateNumberBurst}
            onSendManualMessage={handleSendManualMessage}
            onClearMessages={() => setChatMessages([])}
          />
        </aside>

        {/* Right Main Stage */}
        <main className="flex-1 min-w-0 min-h-0 bg-white overflow-hidden">
          {step === 4 ? (
            <PinballCanvas
              participants={participants}
              onBackToEdit={() => handleGoToStep(3)}
              onStartNewRaffle={() => {
                handleClearParticipants();
                handleGoToStep(1);
              }}
              onWinnerDetermined={handleWinnerDetermined}
            />
          ) : (
            <ParticipantManager {...managerProps} />
          )}
        </main>
      </div>
    </div>
  );
}
