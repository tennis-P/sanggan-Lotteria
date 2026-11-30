import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Matter from 'matter-js';
import {
  Camera,
  Crosshair,
  Crown,
  Eye,
  FastForward,
  Flag,
  Maximize2,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  MAP_THEMES,
  type MapThemeId,
  type Participant,
  type PinballWinnerResult,
  type WinCondition,
} from '../types/raffle';
import { soundFx } from '../utils/soundFx';
import {
  CHUTE_LEFT_X,
  CHUTE_RIGHT_X,
  CHUTE_TOP_Y,
  FINISH_Y,
  MAX_MARBLE_SPEED,
  SLOWMO_TRIGGER_DIST,
  SPAWN_MAX_Y,
  SPAWN_MIN_Y,
  START_BAR_Y,
  WALL_THICK,
  WORLD_H,
  WORLD_W,
  buildPinballMapBodies,
  type SpinnerDef,
  type WindZoneDef,
} from '../utils/pinballMap';
import { obsSync, type ObsBackgroundMode } from '../utils/obsSync';

const SPEED_OPTIONS = [1, 1.5, 2, 3] as const;
type SpeedMultiplier = (typeof SPEED_OPTIONS)[number];

interface PinballCanvasProps {
  participants: Participant[];
  onBackToEdit: () => void;
  onStartNewRaffle: () => void;
  onWinnerDetermined?: (result: PinballWinnerResult) => void;
  /** True when rendered inside the clean OBS Overlay view */
  overlayMode?: boolean;
  /** Outer background mode for OBS Overlay */
  overlayBg?: ObsBackgroundMode;
}

type RaceStatus = 'ready' | 'running' | 'slowmo' | 'finished';
type CameraMode = 'auto' | 'full';

interface MarbleMeta {
  marbleId: string;
  participantId: string;
  nickname: string;
  color: string;
  radius: number;
  finished: boolean;
  finishedAtMs: number;
  stuckTicks: number;
  clumpTicks: number;
  repelCooldown: number;
  trail: Array<{ x: number; y: number }>;
}

interface BumperFlash {
  bodyId: number;
  until: number;
}

interface RepelPulse {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  angle: number;
  spin: number;
  life: number;
}

const MAP_ICON_MAP: Record<MapThemeId, React.ReactNode> = {
  classic: <Crown className="w-3.5 h-3.5 shrink-0" />,
  bounce: <Zap className="w-3.5 h-3.5 shrink-0" />,
  wind: <Wind className="w-3.5 h-3.5 shrink-0" />,
  mixer: <Waves className="w-3.5 h-3.5 shrink-0" />,
};

export const PinballCanvas: React.FC<PinballCanvasProps> = ({
  participants,
  onBackToEdit,
  onStartNewRaffle,
  onWinnerDetermined,
  overlayMode = false,
  overlayBg = 'white',
}) => {
  const [mapTheme, setMapTheme] = useState<MapThemeId>('classic');
  const [winCondition, setWinCondition] = useState<WinCondition>('first');
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto');
  const [speedMultiplier, setSpeedMultiplier] = useState<SpeedMultiplier>(1);
  const [raceStatus, setRaceStatus] = useState<RaceStatus>('ready');
  const [muted, setMuted] = useState(false);
  const [winnerResult, setWinnerResult] = useState<PinballWinnerResult | null>(null);
  const [focusedParticipantId, setFocusedParticipantId] = useState<string | null>(null);
  const [focusedMarbleOffset, setFocusedMarbleOffset] = useState(0);
  const [hudStats, setHudStats] = useState<{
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
  }>({
    total: 0,
    finished: 0,
    leaderName: '-',
    leaderColor: '#800020',
    topList: [],
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Mutable physics state kept outside React renders for 60fps
  const engineRef = useRef<Matter.Engine | null>(null);
  const marblesRef = useRef<Array<{ body: Matter.Body; meta: MarbleMeta }>>([]);
  const gateBodiesRef = useRef<Matter.Body[]>([]);
  const spinnersRef = useRef<SpinnerDef[]>([]);
  const windZonesRef = useRef<WindZoneDef[]>([]);
  const bumperFlashesRef = useRef<Map<number, BumperFlash>>(new Map());
  const repelPulsesRef = useRef<RepelPulse[]>([]);
  const confettiRef = useRef<ConfettiParticle[]>([]);
  const finishOrderRef = useRef<PinballWinnerResult['finishOrder']>([]);
  const winnerResultRef = useRef<PinballWinnerResult | null>(null);
  const hudStatsRef = useRef(hudStats);

  const raceStatusRef = useRef<RaceStatus>('ready');
  const winConditionRef = useRef<WinCondition>(winCondition);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const mapThemeRef = useRef<MapThemeId>(mapTheme);
  const overlayBgRef = useRef<ObsBackgroundMode>(overlayBg);
  const raceStartMsRef = useRef<number>(0);
  const simTickRef = useRef<number>(0);
  const cameraRef = useRef<{ x: number; y: number; zoom: number }>({
    x: WORLD_W / 2,
    y: 190,
    zoom: 1,
  });

  const onWinnerDeterminedRef = useRef(onWinnerDetermined);
  const winnerModalTimerRef = useRef<number | null>(null);
  const focusedParticipantIdRef = useRef<string | null>(focusedParticipantId);
  const focusedMarbleOffsetRef = useRef<number>(focusedMarbleOffset);
  const speedMultiplierRef = useRef<SpeedMultiplier>(speedMultiplier);

  useEffect(() => {
    onWinnerDeterminedRef.current = onWinnerDetermined;
  }, [onWinnerDetermined]);

  useEffect(() => {
    speedMultiplierRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    focusedParticipantIdRef.current = focusedParticipantId;
  }, [focusedParticipantId]);

  useEffect(() => {
    focusedMarbleOffsetRef.current = focusedMarbleOffset;
  }, [focusedMarbleOffset]);

  useEffect(() => {
    winConditionRef.current = winCondition;
  }, [winCondition]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    mapThemeRef.current = mapTheme;
  }, [mapTheme]);

  useEffect(() => {
    overlayBgRef.current = overlayBg;
  }, [overlayBg]);

  useEffect(() => {
    winnerResultRef.current = winnerResult;
  }, [winnerResult]);

  useEffect(() => {
    hudStatsRef.current = hudStats;
  }, [hudStats]);

  useEffect(() => {
    soundFx.setMuted(muted);
  }, [muted]);

  const activeParticipants = useMemo(
    () => participants.filter((p) => p.ballCount > 0),
    [participants],
  );

  const totalMarbleCount = useMemo(
    () => activeParticipants.reduce((sum, p) => sum + p.ballCount, 0),
    [activeParticipants],
  );

  const computeStartBarSlots = useCallback((count: number) => {
    const innerPadX = 12;
    const availW = WORLD_W - WALL_THICK * 2 - innerPadX * 2;
    const barTopSurface = START_BAR_Y - 8;
    const spawnBottom = Math.min(SPAWN_MAX_Y, barTopSurface - 2);
    const availH = spawnBottom - SPAWN_MIN_Y;

    let radius = count > 160 ? 9.5 : count > 100 ? 11 : count > 45 ? 12.5 : 14;
    while (radius > 5.5) {
      const stepX = radius * 2.16;
      const stepY = radius * 2.12;
      const testCols = Math.max(1, Math.floor((availW - radius * 2) / stepX) + 1);
      const testRows = Math.ceil(Math.max(1, count) / testCols);
      if (testRows * stepY <= availH - radius * 0.5) {
        break;
      }
      radius -= 0.5;
    }

    const stepX = radius * 2.16;
    const stepY = radius * 2.08;
    const maxCols = Math.max(1, Math.floor((availW - radius * 2) / stepX) + 1);
    const cols = Math.min(maxCols, Math.max(1, count));
    const totalRows = Math.ceil(Math.max(1, count) / cols);

    const minSafeX = WALL_THICK + radius + innerPadX;
    const maxSafeX = WORLD_W - WALL_THICK - radius - innerPadX;
    const minSafeY = SPAWN_MIN_Y + radius + 2;
    const maxSafeY = barTopSurface - radius - 1;
    const actualRowStep =
      totalRows > 1
        ? Math.min(stepY, Math.max(radius * 1.45, (maxSafeY - minSafeY) / (totalRows - 1)))
        : 0;

    const slots: Array<{ x: number; y: number }> = [];
    for (let idx = 0; idx < count; idx += 1) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const rowCount = row === totalRows - 1 ? count - row * cols : cols;
      const rowSpanW = Math.max(0, (rowCount - 1) * stepX);
      const jitterX = (Math.random() - 0.5) * Math.min(3.2, radius * 0.25);

      const rawX = WORLD_W / 2 - rowSpanW / 2 + col * stepX + jitterX;
      const rawY = maxSafeY - row * actualRowStep;

      slots.push({
        x: Math.max(minSafeX, Math.min(maxSafeX, rawX)),
        y: Math.max(minSafeY, Math.min(maxSafeY, rawY)),
      });
    }

    return { radius, slots };
  }, []);

  const spawnConfetti = useCallback((originX: number, originY: number) => {
    const colors = ['#800020', '#6B0F1A', '#A81834', '#1F2937', '#B91C1C', '#6B7280'];
    for (let i = 0; i < 85; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.5 + Math.random() * 8.5;
      confettiRef.current.push({
        x: originX + (Math.random() - 0.5) * 140,
        y: originY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4.5,
        color: colors[i % colors.length],
        size: 5 + Math.random() * 6,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.25,
        life: 1,
      });
    }
  }, []);

  /**
   * 물리 월드 및 마블 초기화
   * - 모든 공이 핀볼 외벽과 상단 호퍼 내부(SPAWN_MIN_Y ~ SPAWN_MAX_Y) 안에서만 생성되도록 반지름·좌표를 엄격 보정
   */
  const resetWorld = useCallback(
    (themeToUse: MapThemeId = mapThemeRef.current) => {
      if (engineRef.current) {
        Matter.World.clear(engineRef.current.world, false);
        Matter.Engine.clear(engineRef.current);
      }

      const engine = Matter.Engine.create({
        // 박진감 있는 체공감과 서스펜스를 살리기 위해 부드러운 중력 적용
        gravity: { x: 0, y: 0.46, scale: 0.001 },
        positionIterations: 8,
        velocityIterations: 6,
      });
      engine.timing.timeScale = 1;
      engineRef.current = engine;

      marblesRef.current = [];
      finishOrderRef.current = [];
      confettiRef.current = [];
      repelPulsesRef.current = [];
      bumperFlashesRef.current.clear();
      simTickRef.current = 0;
      if (winnerModalTimerRef.current !== null) {
        window.clearTimeout(winnerModalTimerRef.current);
        winnerModalTimerRef.current = null;
      }
      raceStatusRef.current = 'ready';
      setRaceStatus('ready');
      setWinnerResult(null);
      winnerResultRef.current = null;
      setFocusedParticipantId(null);
      focusedParticipantIdRef.current = null;
      setFocusedMarbleOffset(0);
      focusedMarbleOffsetRef.current = 0;

      const built = buildPinballMapBodies(themeToUse);
      Matter.World.add(engine.world, built.staticBodies);
      gateBodiesRef.current = built.gateBodies;
      spinnersRef.current = built.spinners;
      windZonesRef.current = built.windZones;

      // 마블 목록 생성 및 무작위 셔플 (출발 위치 공정성 확보)
      const rawMarbles: Array<{ participant: Participant; index: number }> = [];
      activeParticipants.forEach((p) => {
        for (let i = 0; i < p.ballCount; i += 1) {
          rawMarbles.push({ participant: p, index: i });
        }
      });

      for (let i = rawMarbles.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [rawMarbles[i], rawMarbles[j]] = [rawMarbles[j], rawMarbles[i]];
      }

      // 공 갯수에 따라 반지름을 동적으로 축소하여 모든 공이 상단 직선바 위 보드 내부에만 생성되도록 보장
      const { radius, slots } = computeStartBarSlots(rawMarbles.length);
      const createdMarbles: Array<{ body: Matter.Body; meta: MarbleMeta }> = [];

      rawMarbles.forEach((item, idx) => {
        const { x, y } = slots[idx];

        const body = Matter.Bodies.circle(x, y, radius, {
          restitution: themeToUse === 'bounce' ? 0.88 : 0.72,
          friction: 0.006,
          frictionAir: themeToUse === 'wind' ? 0.015 : 0.011,
          density: 0.0022,
          label: 'marble',
        });

        const meta: MarbleMeta = {
          marbleId: `m_${item.participant.id}_${item.index}`,
          participantId: item.participant.id,
          nickname: item.participant.nickname,
          color: item.participant.color,
          radius,
          finished: false,
          finishedAtMs: 0,
          stuckTicks: 0,
          clumpTicks: 0,
          repelCooldown: 0,
          trail: [],
        };

        createdMarbles.push({ body, meta });
      });

      marblesRef.current = createdMarbles;
      Matter.World.add(
        engine.world,
        createdMarbles.map((m) => m.body),
      );

      // 충돌 이벤트: 범퍼 반발 부스트, 최종 일자 믹서 상승 킥 & 효과음
      Matter.Events.on(engine, 'collisionStart', (event) => {
        if (raceStatusRef.current === 'ready') return;
        const now = performance.now();

        for (const pair of event.pairs) {
          const { bodyA, bodyB } = pair;
          const isMarbleA = bodyA.label === 'marble';
          const isMarbleB = bodyB.label === 'marble';
          if (!isMarbleA && !isMarbleB) continue;

          const marbleBody = isMarbleA ? bodyA : bodyB;
          const otherBody = isMarbleA ? bodyB : bodyA;

          if (otherBody.label === 'bumper' || otherBody.label === 'trampoline') {
            bumperFlashesRef.current.set(otherBody.id, {
              bodyId: otherBody.id,
              until: now + 220,
            });
            soundFx.playPinHit(true);

            const dx = marbleBody.position.x - otherBody.position.x;
            const dy = marbleBody.position.y - otherBody.position.y;
            const dist = Math.hypot(dx, dy) || 1;
            const boost = mapThemeRef.current === 'bounce' ? 8.0 : 5.2;
            Matter.Body.setVelocity(marbleBody, {
              x: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, (dx / dist) * boost + (Math.random() - 0.5) * 2.0)),
              y: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, (dy / dist) * boost - 1.4)),
            });
          } else if (otherBody.label === 'peg' || otherBody.label === 'diamond') {
            bumperFlashesRef.current.set(otherBody.id, {
              bodyId: otherBody.id,
              until: now + 150,
            });
            soundFx.playPinHit(false);
          } else if (otherBody.label === 'final_mixer_blade' || otherBody.label === 'final_mixer') {
            // 좁은 결승 입구 위 최종 일자 믹서: 공을 위로 강하게 튕겨 올려 역전 연출!
            soundFx.playPinHit(true);
            Matter.Body.setVelocity(marbleBody, {
              x: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, (Math.random() - 0.5) * 6.8)),
              y: Math.max(-MAX_MARBLE_SPEED, -(6.8 + Math.random() * 4.0)),
            });
          } else if (otherBody.label === 'spinner_blade' || otherBody.label === 'spinner') {
            soundFx.playPinHit(false);
            Matter.Body.setVelocity(marbleBody, {
              x: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, marbleBody.velocity.x + (Math.random() - 0.5) * 6.2)),
              y: Math.max(-MAX_MARBLE_SPEED, Math.min(-1.8, marbleBody.velocity.y - 2.6)),
            });
          }
        }
      });

      cameraRef.current = {
        x: WORLD_W / 2,
        y: 175,
        zoom: 1,
      };

      const initialTopList = activeParticipants.map((p) => ({
        id: p.id,
        participantId: p.id,
        nickname: p.nickname,
        color: p.color,
        activeCount: p.ballCount,
        totalCount: p.ballCount,
        progress: Math.round(((START_BAR_Y - 18) / FINISH_Y) * 100),
      }));

      const initialHud = {
        total: createdMarbles.length,
        finished: 0,
        leaderName: createdMarbles[0]?.meta.nickname ?? '-',
        leaderColor: createdMarbles[0]?.meta.color ?? '#800020',
        topList: initialTopList,
      };
      setHudStats(initialHud);
      hudStatsRef.current = initialHud;
    },
    [activeParticipants, computeStartBarSlots],
  );

  // 참가자 또는 맵 변경 시 리셋
  useEffect(() => {
    resetWorld(mapTheme);
  }, [mapTheme, resetWorld]);

  const handleStartRace = () => {
    const engine = engineRef.current;
    if (!engine || marblesRef.current.length === 0) return;

    if (raceStatusRef.current === 'finished') {
      resetWorld(mapTheme);
      setTimeout(() => {
        const freshEngine = engineRef.current;
        if (!freshEngine) return;
        gateBodiesRef.current.forEach((g) => Matter.World.remove(freshEngine.world, g));
        gateBodiesRef.current = [];
        raceStartMsRef.current = performance.now();
        raceStatusRef.current = 'running';
        setRaceStatus('running');
        soundFx.playRelayNext();
      }, 60);
      return;
    }

    if (raceStatusRef.current === 'ready') {
      gateBodiesRef.current.forEach((g) => Matter.World.remove(engine.world, g));
      gateBodiesRef.current = [];
      marblesRef.current.forEach(({ body }) => {
        Matter.Body.setVelocity(body, {
          x: (Math.random() - 0.5) * 1.8,
          y: Math.random() * 1.2,
        });
      });
      raceStartMsRef.current = performance.now();
      raceStatusRef.current = 'running';
      setRaceStatus('running');
      soundFx.playRelayNext();
    }
  };

  const handleShuffleMarblePositions = () => {
    if (raceStatusRef.current !== 'ready' || marblesRef.current.length < 2) return;
    const marbles = marblesRef.current;
    const { slots } = computeStartBarSlots(marbles.length);

    // Fisher-Yates shuffle of slot positions on top of the straight bar
    for (let i = slots.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }

    marbles.forEach(({ body, meta }, idx) => {
      Matter.Body.setPosition(body, slots[idx]);
      Matter.Body.setVelocity(body, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(body, 0);
      meta.trail = [];
    });

    soundFx.playShuffleTick();
  };

  const handleSelectParticipantCategory = (participantId: string) => {
    setCameraMode('auto');
    cameraModeRef.current = 'auto';
    if (focusedParticipantIdRef.current === participantId) {
      setFocusedMarbleOffset((prev) => prev + 1);
    } else {
      setFocusedParticipantId(participantId);
      setFocusedMarbleOffset(0);
    }
  };

  const handleClearCategoryFocus = () => {
    setFocusedParticipantId(null);
    setFocusedMarbleOffset(0);
  };

  const handleNudge = () => {
    if (raceStatusRef.current !== 'running' && raceStatusRef.current !== 'slowmo') return;
    marblesRef.current.forEach(({ body, meta }) => {
      if (meta.finished) return;
      Matter.Body.setVelocity(body, {
        x: body.velocity.x + (Math.random() - 0.5) * 6.5,
        y: body.velocity.y - 3.5 - Math.random() * 2.5,
      });
    });
    soundFx.playShuffleTick();
  };

  /**
   * 메인 60fps 물리 업데이트 + 커스텀 버건디 캔버스 렌더 루프 + OBS 실시간 프레임 동기화
   */
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastHudUpdate = 0;
    let lastObsBroadcast = 0;
    let simAccumulator = 0;
    const FIXED_STEP_MS = 16.6667;

    const finalizeWinner = (winningMarble: { body: Matter.Body; meta: MarbleMeta }) => {
      if (raceStatusRef.current === 'finished') return;
      raceStatusRef.current = 'finished';
      setRaceStatus('finished');

      const engine = engineRef.current;
      if (engine) {
        engine.timing.timeScale = 0.25;
      }

      spawnConfetti(winningMarble.body.position.x, FINISH_Y - 30);
      soundFx.playVictoryFanfare();

      const winnerParticipant =
        activeParticipants.find((p) => p.id === winningMarble.meta.participantId) ?? {
          id: winningMarble.meta.participantId,
          nickname: winningMarble.meta.nickname,
          color: winningMarble.meta.color,
          joinedAt: Date.now(),
          collectedNumbers: [],
          ballCount: 1,
        };

      const finishTimeMs = Math.max(0, performance.now() - raceStartMsRef.current);
      const result: PinballWinnerResult = {
        participant: winnerParticipant,
        winCondition: winConditionRef.current,
        mapTheme: mapThemeRef.current,
        totalMarbles: marblesRef.current.length,
        finishTimeMs,
        finishOrder: [...finishOrderRef.current],
      };

      onWinnerDeterminedRef.current?.(result);

      if (winnerModalTimerRef.current !== null) {
        window.clearTimeout(winnerModalTimerRef.current);
      }

      winnerModalTimerRef.current = window.setTimeout(() => {
        winnerModalTimerRef.current = null;
        winnerResultRef.current = result;
        setWinnerResult(result);
      }, 850);
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(32, Math.max(8, now - lastTime));
      lastTime = now;

      const engine = engineRef.current;
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!engine || !canvas || !container) return;

      // 캔버스 해상도 동기화 (HiDPI)
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.floor(rect.width));
      const targetH = Math.max(420, Math.floor(rect.height));
      if (canvas.width !== Math.floor(targetW * dpr) || canvas.height !== Math.floor(targetH * dpr)) {
        canvas.width = Math.floor(targetW * dpr);
        canvas.height = Math.floor(targetH * dpr);
      }

      // 물리 시뮬레이션 스텝 (배속 지원: 고정 타임스텝 서브스텝으로 3배속에서도 터널링 방지)
      const status = raceStatusRef.current;

      if (status !== 'ready') {
        const effectiveMult = status === 'slowmo' || status === 'finished' ? 1 : speedMultiplierRef.current;
        simAccumulator = Math.min(96, simAccumulator + dt * effectiveMult);
        let substeps = 0;

        while (simAccumulator >= FIXED_STEP_MS && substeps < 4) {
          simAccumulator -= FIXED_STEP_MS;
          substeps += 1;
          simTickRef.current += 1;

          // 1) 모든 믹서(테마 프로펠러 + 막판 일자 믹서) 회전 업데이트
          const scale = engine.timing.timeScale;
          for (const sp of spinnersRef.current) {
            Matter.Body.setAngle(sp.body, sp.body.angle + sp.angularSpeed * scale);
            Matter.Body.setAngularVelocity(sp.body, sp.angularSpeed * scale);
          }

          // 2) 윈드 터널 외력 적용
          if (windZonesRef.current.length > 0) {
            const phase = simTickRef.current * 0.025;
            for (const { body, meta } of marblesRef.current) {
              if (meta.finished) continue;
              for (const wz of windZonesRef.current) {
                if (
                  body.position.x >= wz.x &&
                  body.position.x <= wz.x + wz.w &&
                  body.position.y >= wz.y &&
                  body.position.y <= wz.y + wz.h
                ) {
                  const dynFx = wz.fx + (wz.oscillateX ? Math.sin(phase) * wz.oscillateX : 0);
                  Matter.Body.applyForce(body, body.position, {
                    x: dynFx * body.mass,
                    y: wz.fy * body.mass,
                  });
                }
              }
            }
          }

          Matter.Engine.update(engine, FIXED_STEP_MS);
        }

        // 3) 보드 경계 보호, 속도 상한, 끼임 방지, 트레일 및 결승선 통과 판정
        const activeMarbles: Array<{ body: Matter.Body; meta: MarbleMeta }> = [];

        for (const entry of marblesRef.current) {
          const { body, meta } = entry;
          if (meta.finished) continue;

          // 핀볼 외벽 밖 이탈 절대 방지 (안전 경계 보정)
          const minX = WALL_THICK + meta.radius + 1;
          const maxX = WORLD_W - WALL_THICK - meta.radius - 1;
          const minY = meta.radius + 2;
          if (body.position.x < minX || body.position.x > maxX || body.position.y < minY) {
            const clampedX = Math.max(minX, Math.min(maxX, body.position.x));
            const clampedY = Math.max(minY, body.position.y);
            Matter.Body.setPosition(body, { x: clampedX, y: clampedY });
            Matter.Body.setVelocity(body, {
              x: body.position.x < minX ? Math.abs(body.velocity.x) * 0.6 + 1 : body.position.x > maxX ? -Math.abs(body.velocity.x) * 0.6 - 1 : body.velocity.x,
              y: body.position.y < minY ? Math.abs(body.velocity.y) * 0.5 + 1 : body.velocity.y,
            });
          }

          // 속도 클램프 (터널링 방지)
          const speed = Math.hypot(body.velocity.x, body.velocity.y);
          if (speed > MAX_MARBLE_SPEED) {
            const ratio = MAX_MARBLE_SPEED / speed;
            Matter.Body.setVelocity(body, {
              x: body.velocity.x * ratio,
              y: body.velocity.y * ratio,
            });
          }

          // 단독 끼임 감지 (속도가 0.32 미만으로 55프레임 이상 지속 시 미세 튕김)
          if (status === 'running' && speed < 0.32) {
            meta.stuckTicks += 1;
            if (meta.stuckTicks > 55) {
              Matter.Body.setVelocity(body, {
                x: (Math.random() - 0.5) * 5.6,
                y: -2.6,
              });
              meta.stuckTicks = 0;
            }
          } else {
            meta.stuckTicks = 0;
          }

          if (meta.repelCooldown > 0) {
            meta.repelCooldown -= 1;
          }

          // 잔상 트레일 기록
          if (simTickRef.current % 2 === 0) {
            meta.trail.push({ x: body.position.x, y: body.position.y });
            if (meta.trail.length > 7) meta.trail.shift();
          }

          // 결승선 통과 체크
          if (body.position.y >= FINISH_Y) {
            meta.finished = true;
            meta.finishedAtMs = performance.now() - raceStartMsRef.current;
            finishOrderRef.current.push({
              marbleId: meta.marbleId,
              participantId: meta.participantId,
              nickname: meta.nickname,
              color: meta.color,
              finishedAtMs: meta.finishedAtMs,
            });

            if (winConditionRef.current === 'first') {
              finalizeWinner(entry);
            } else {
              const remainingNow = marblesRef.current.filter((m) => !m.meta.finished).length;
              if (remainingNow === 0) {
                finalizeWinner(entry);
              }
            }
          } else {
            activeMarbles.push(entry);
          }
        }

        // 3.5) 한 공간 밀집(뭉침) 감지 및 자동 밀쳐내기 (Auto-Repel Clump Breaker)
        if (status === 'running' && activeMarbles.length >= 2) {
          const clusterRadius = Math.max(activeMarbles[0].meta.radius * 4.5, 58);
          const clusterRadiusSq = clusterRadius * clusterRadius;
          const burstCandidates: Array<{
            cx: number;
            cy: number;
            members: Array<{ body: Matter.Body; meta: MarbleMeta }>;
          }> = [];
          const visitedForBurst = new Set<string>();

          for (let i = 0; i < activeMarbles.length; i += 1) {
            const a = activeMarbles[i];
            if (a.meta.repelCooldown > 0) {
              a.meta.clumpTicks = 0;
              continue;
            }

            let sumX = a.body.position.x;
            let sumY = a.body.position.y;
            let sumSpeed = Math.hypot(a.body.velocity.x, a.body.velocity.y);
            const neighbors: Array<{ body: Matter.Body; meta: MarbleMeta }> = [a];

            for (let j = 0; j < activeMarbles.length; j += 1) {
              if (i === j) continue;
              const b = activeMarbles[j];
              const dx = b.body.position.x - a.body.position.x;
              const dy = b.body.position.y - a.body.position.y;
              if (dx * dx + dy * dy <= clusterRadiusSq) {
                neighbors.push(b);
                sumX += b.body.position.x;
                sumY += b.body.position.y;
                sumSpeed += Math.hypot(b.body.velocity.x, b.body.velocity.y);
              }
            }

            const avgSpeed = sumSpeed / neighbors.length;
            const isTightCrowd =
              (neighbors.length >= 3 && avgSpeed < 2.7) ||
              (neighbors.length >= 2 && avgSpeed < 1.15);

            if (isTightCrowd) {
              a.meta.clumpTicks += 1;
              if (a.meta.clumpTicks >= 22 && !visitedForBurst.has(a.meta.marbleId)) {
                const cx = sumX / neighbors.length;
                const cy = sumY / neighbors.length;
                neighbors.forEach((m) => visitedForBurst.add(m.meta.marbleId));
                burstCandidates.push({ cx, cy, members: neighbors });
              }
            } else {
              a.meta.clumpTicks = Math.max(0, a.meta.clumpTicks - 2);
            }
          }

          for (const cluster of burstCandidates) {
            cluster.members.forEach((m, idx) => {
              const dx = m.body.position.x - cluster.cx;
              const dy = m.body.position.y - cluster.cy;
              let dist = Math.hypot(dx, dy);
              let nx: number;
              let ny: number;
              if (dist < 1.5) {
                const angle = (idx / Math.max(1, cluster.members.length)) * Math.PI * 2 + Math.random() * 0.6;
                nx = Math.cos(angle);
                ny = Math.sin(angle);
              } else {
                nx = dx / dist;
                ny = dy / dist;
              }
              const forceMag = 5.4 + Math.random() * 2.4;
              Matter.Body.setVelocity(m.body, {
                x: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, m.body.velocity.x * 0.35 + nx * forceMag + (Math.random() - 0.5) * 1.8)),
                y: Math.max(-MAX_MARBLE_SPEED, Math.min(MAX_MARBLE_SPEED, m.body.velocity.y * 0.35 + ny * forceMag - 2.1)),
              });
              m.meta.clumpTicks = 0;
              m.meta.repelCooldown = 34;
            });

            repelPulsesRef.current.push({
              x: cluster.cx,
              y: cluster.cy,
              radius: 14,
              maxRadius: clusterRadius * 1.15,
              alpha: 0.72,
            });
          }
        }

        // 4) 슬로우 모션 자동 트리거 (결승선 임박 시)
        if (status === 'running' && activeMarbles.length > 0) {
          if (winConditionRef.current === 'first') {
            const leader = activeMarbles.reduce((a, b) => (a.body.position.y > b.body.position.y ? a : b));
            if (leader.body.position.y >= FINISH_Y - SLOWMO_TRIGGER_DIST) {
              raceStatusRef.current = 'slowmo';
              setRaceStatus('slowmo');
              engine.timing.timeScale = 0.28;
              soundFx.playFinishSlowMo();
            }
          } else if (winConditionRef.current === 'last' && activeMarbles.length === 1) {
            const lastMarble = activeMarbles[0];
            if (lastMarble.body.position.y >= FINISH_Y - SLOWMO_TRIGGER_DIST - 40) {
              raceStatusRef.current = 'slowmo';
              setRaceStatus('slowmo');
              engine.timing.timeScale = 0.3;
              soundFx.playFinishSlowMo();
            }
          }
        }
      } else {
        // 준비 상태: 중력이 작용하여 상단 직선바 위에 공들이 차분히 안착하고 가만히 대기하도록 감쇠 적용
        Matter.Engine.update(engine, dt);
        for (const { body, meta } of marblesRef.current) {
          const minX = WALL_THICK + meta.radius + 1;
          const maxX = WORLD_W - WALL_THICK - meta.radius - 1;
          const minY = meta.radius + 2;
          if (body.position.x < minX || body.position.x > maxX || body.position.y < minY) {
            Matter.Body.setPosition(body, {
              x: Math.max(minX, Math.min(maxX, body.position.x)),
              y: Math.max(minY, body.position.y),
            });
          }
          // 직선바 위에서 튀거나 굴러다니지 않도록 부드럽게 정지 유도
          const vx = Math.abs(body.velocity.x) < 0.08 ? 0 : body.velocity.x * 0.82;
          const vy = Math.abs(body.velocity.y) < 0.08 ? 0 : body.velocity.y * 0.9;
          Matter.Body.setVelocity(body, { x: vx, y: vy });
          Matter.Body.setAngularVelocity(body, body.angularVelocity * 0.75);
        }
      }

      // 자동 밀쳐내기 충격파 링 업데이트
      for (let i = repelPulsesRef.current.length - 1; i >= 0; i -= 1) {
        const pulse = repelPulsesRef.current[i];
        pulse.radius += (pulse.maxRadius - pulse.radius) * 0.22 + 1.5;
        pulse.alpha -= 0.045;
        if (pulse.alpha <= 0) {
          repelPulsesRef.current.splice(i, 1);
        }
      }

      // 컨페티 파티클 업데이트
      for (let i = confettiRef.current.length - 1; i >= 0; i -= 1) {
        const p = confettiRef.current[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.16;
        p.angle += p.spin;
        p.life -= 0.008;
        if (p.life <= 0) confettiRef.current.splice(i, 1);
      }

      // 5) 포커스 대상 마블 및 카메라 계산
      // - 특정 공 카테고리(참가자)를 클릭한 경우: 해당 참가자의 공으로 확대 추적
      // - 기본 자동 추적: 항상 "맨 위에 있는 공 (y 좌표가 가장 작은 미완주 공)"을 적당한 크기로 클로즈업
      const racingMarbles = marblesRef.current.filter((m) => !m.meta.finished);
      const selectedParticipantId = focusedParticipantIdRef.current;
      let focusMarble: { body: Matter.Body; meta: MarbleMeta } | null = null;

      if (selectedParticipantId) {
        const matchingActive = racingMarbles
          .filter((m) => m.meta.participantId === selectedParticipantId)
          .sort((a, b) =>
            winConditionRef.current === 'first'
              ? b.body.position.y - a.body.position.y
              : a.body.position.y - b.body.position.y,
          );
        if (matchingActive.length > 0) {
          focusMarble = matchingActive[focusedMarbleOffsetRef.current % matchingActive.length];
        } else {
          const matchingAny = marblesRef.current.filter(
            (m) => m.meta.participantId === selectedParticipantId,
          );
          focusMarble = matchingAny[matchingAny.length - 1] ?? null;
        }
      }

      if (!focusMarble) {
        if (racingMarbles.length > 0) {
          focusMarble = racingMarbles.reduce((a, b) =>
            a.body.position.y < b.body.position.y ? a : b,
          );
        } else if (marblesRef.current.length > 0) {
          focusMarble = marblesRef.current[marblesRef.current.length - 1];
        }
      }

      const baseAutoScale = Math.min(targetW / WORLD_W, 1.05);
      const fullScale = Math.min((targetW - 24) / WORLD_W, (targetH - 24) / WORLD_H);

      let desiredCamX = WORLD_W / 2;
      let desiredCamY = WORLD_H / 2;
      let desiredZoom = fullScale;

      if (cameraModeRef.current === 'auto') {
        if (raceStatusRef.current === 'ready' && !selectedParticipantId) {
          // 준비 상태(직선바 대기): 바 위에 놓인 전체 공들이 한눈에 보이도록 프레이밍
          desiredZoom = Math.max(baseAutoScale * 1.02, 0.92);
          desiredCamX = WORLD_W / 2;
          desiredCamY = 175;
        } else if (focusMarble) {
          // 적당히 공과 주변 장애물이 선명하게 보이는 클로즈업 배율 (화면상 공 반지름 ~26px 기준)
          const isFinishDrama = raceStatusRef.current === 'slowmo' || raceStatusRef.current === 'finished';
          const targetScreenBallRadius = selectedParticipantId ? 28 : isFinishDrama ? 29 : 25;
          const radiusBasedZoom = targetScreenBallRadius / Math.max(6, focusMarble.meta.radius);
          const viewportMaxZoom = Math.max(1.55, targetW / 290);
          desiredZoom = Math.min(
            viewportMaxZoom,
            Math.max(1.85, Math.min(isFinishDrama ? 2.75 : 2.55, radiusBasedZoom)),
          );

          const halfViewW = targetW / (2 * desiredZoom);
          const halfViewH = targetH / (2 * desiredZoom);
          const minCamX = Math.min(WORLD_W / 2, halfViewW - 20);
          const maxCamX = Math.max(WORLD_W / 2, WORLD_W - halfViewW + 20);
          desiredCamX = Math.max(minCamX, Math.min(maxCamX, focusMarble.body.position.x));
          desiredCamY = Math.max(
            halfViewH - 24,
            Math.min(WORLD_H - halfViewH + 24, focusMarble.body.position.y + 16),
          );
        } else {
          desiredZoom = Math.max(baseAutoScale * 1.65, 1.5);
          const halfViewH = targetH / (2 * desiredZoom);
          desiredCamX = WORLD_W / 2;
          desiredCamY = Math.max(halfViewH - 24, Math.min(WORLD_H - halfViewH + 24, FINISH_Y - 120));
        }
      }

      cameraRef.current.x += (desiredCamX - cameraRef.current.x) * 0.11;
      cameraRef.current.y += (desiredCamY - cameraRef.current.y) * 0.11;
      cameraRef.current.zoom += (desiredZoom - cameraRef.current.zoom) * 0.11;

      // 6) HUD 통계 스로틀 갱신 (120ms마다, 참가자 공 카테고리별 집계)
      if (now - lastHudUpdate > 120) {
        lastHudUpdate = now;
        const categoryMap = new Map<
          string,
          {
            participantId: string;
            nickname: string;
            color: string;
            activeCount: number;
            totalCount: number;
            bestY: number;
            hasActive: boolean;
          }
        >();

        for (const m of marblesRef.current) {
          const existing = categoryMap.get(m.meta.participantId);
          const y = m.body.position.y;
          if (!existing) {
            categoryMap.set(m.meta.participantId, {
              participantId: m.meta.participantId,
              nickname: m.meta.nickname,
              color: m.meta.color,
              activeCount: m.meta.finished ? 0 : 1,
              totalCount: 1,
              bestY: y,
              hasActive: !m.meta.finished,
            });
          } else {
            existing.totalCount += 1;
            if (!m.meta.finished) {
              existing.activeCount += 1;
              if (!existing.hasActive) {
                existing.hasActive = true;
                existing.bestY = y;
              } else if (winConditionRef.current === 'first') {
                existing.bestY = Math.max(existing.bestY, y);
              } else {
                existing.bestY = Math.min(existing.bestY, y);
              }
            } else if (!existing.hasActive) {
              existing.bestY = Math.max(existing.bestY, y);
            }
          }
        }

        const sortedCategories = Array.from(categoryMap.values()).sort((a, b) => {
          if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
          return winConditionRef.current === 'first' ? b.bestY - a.bestY : a.bestY - b.bestY;
        });

        const nextHud = {
          total: marblesRef.current.length,
          finished: finishOrderRef.current.length,
          leaderName:
            sortedCategories[0]?.nickname ??
            finishOrderRef.current[finishOrderRef.current.length - 1]?.nickname ??
            '-',
          leaderColor: sortedCategories[0]?.color ?? '#800020',
          topList: sortedCategories.map((cat) => ({
            id: cat.participantId,
            participantId: cat.participantId,
            nickname: cat.nickname,
            color: cat.color,
            activeCount: cat.activeCount,
            totalCount: cat.totalCount,
            progress: cat.hasActive
              ? Math.max(0, Math.min(99, Math.round((cat.bestY / FINISH_Y) * 100)))
              : 100,
          })),
        };
        hudStatsRef.current = nextHud;
        setHudStats(nextHud);
      }

      // 7) OBS Browser Source용 실시간 프레임 브로드캐스트 (~30fps)
      if (now - lastObsBroadcast > 32) {
        lastObsBroadcast = now;
        obsSync.publishPinballFrame({
          mapTheme: mapThemeRef.current,
          winCondition: winConditionRef.current,
          raceStatus: raceStatusRef.current,
          camera: { ...cameraRef.current },
          gateOpen: gateBodiesRef.current.length === 0,
          simTick: simTickRef.current,
          focusMarbleId: focusMarble?.meta.marbleId ?? null,
          spinnerAngles: spinnersRef.current.map((s) => s.body.angle),
          marbles: marblesRef.current.map((m) => ({
            id: m.meta.marbleId,
            x: m.body.position.x,
            y: m.body.position.y,
            r: m.meta.radius,
            color: m.meta.color,
            nickname: m.meta.nickname,
            finished: m.meta.finished,
          })),
          repelPulses: repelPulsesRef.current.map((p) => ({
            x: p.x,
            y: p.y,
            radius: p.radius,
            alpha: p.alpha,
          })),
          confetti: confettiRef.current.map((c) => ({
            x: c.x,
            y: c.y,
            color: c.color,
            size: c.size,
            angle: c.angle,
            life: c.life,
          })),
          hudStats: hudStatsRef.current,
          winnerResult: winnerResultRef.current,
        });
      }

      // =====================================================================
      // RENDER CANVAS
      // =====================================================================
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 외곽 배경 (OBS 투명 / 크로마키 / 화이트 지원)
      if (overlayMode && overlayBgRef.current === 'transparent') {
        ctx.clearRect(0, 0, targetW, targetH);
      } else if (overlayMode && overlayBgRef.current === 'chroma') {
        ctx.fillStyle = '#00FF00';
        ctx.fillRect(0, 0, targetW, targetH);
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      // 카메라 변환 적용
      ctx.translate(targetW / 2, targetH / 2);
      ctx.scale(cameraRef.current.zoom, cameraRef.current.zoom);
      ctx.translate(-cameraRef.current.x, -cameraRef.current.y);

      // 보드 내부 화이트 배경 (OBS 투명 모드에서도 반투명/깔끔한 화이트 보드 유지)
      ctx.fillStyle = overlayMode && overlayBgRef.current === 'transparent' ? 'rgba(255, 255, 255, 0.94)' : '#FFFFFF';
      ctx.fillRect(WALL_THICK, 0, WORLD_W - WALL_THICK * 2, WORLD_H);

      // 은은한 세로 그리드 라인
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.045)';
      ctx.lineWidth = 1;
      for (let gx = 130; gx < WORLD_W - 80; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }

      // 구간 거리 마커 (500px 단위, 버건디 텍스트)
      ctx.fillStyle = 'rgba(128, 0, 32, 0.65)';
      ctx.font = '600 12px "S-CoreDream", sans-serif';
      ctx.textAlign = 'left';
      for (let gy = 500; gy < FINISH_Y; gy += 500) {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
        ctx.setLineDash([6, 8]);
        ctx.moveTo(WALL_THICK, gy);
        ctx.lineTo(WORLD_W - WALL_THICK, gy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillText(`${Math.round((gy / FINISH_Y) * 100)}% 구간`, WALL_THICK + 14, gy - 8);
      }

      // 막판 좁은 결승 입구 & 상승 일자 믹서 존 가이드 표시
      ctx.fillStyle = 'rgba(128, 0, 32, 0.045)';
      ctx.fillRect(WALL_THICK, 2150, WORLD_W - WALL_THICK * 2, FINISH_Y - 2150);
      ctx.fillStyle = 'rgba(128, 0, 32, 0.08)';
      ctx.fillRect(CHUTE_LEFT_X, CHUTE_TOP_Y, CHUTE_RIGHT_X - CHUTE_LEFT_X, FINISH_Y - CHUTE_TOP_Y);
      ctx.fillStyle = 'rgba(128, 0, 32, 0.55)';
      ctx.font = '700 12px "S-CoreDream", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FINAL MIXER · 좁은 결승 입구 & 상승 바', WORLD_W / 2, 2178);

      // 윈드 터널 바람 존 렌더링
      if (windZonesRef.current.length > 0) {
        const phase = simTickRef.current * 0.025;
        for (const wz of windZonesRef.current) {
          ctx.fillStyle = wz.color;
          ctx.fillRect(wz.x, wz.y, wz.w, wz.h);

          ctx.strokeStyle = 'rgba(128, 0, 32, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(wz.x, wz.y, wz.w, wz.h);
          ctx.setLineDash([]);

          const effFx = wz.fx + (wz.oscillateX ? Math.sin(phase) * wz.oscillateX : 0);
          const isUpdraft = wz.fy <= -0.00015;
          ctx.strokeStyle = isUpdraft ? 'rgba(128, 0, 32, 0.38)' : 'rgba(0, 0, 0, 0.16)';
          ctx.lineWidth = 2;

          for (let s = 0; s < 10; s += 1) {
            if (isUpdraft) {
              const sx = wz.x + ((s + 0.5) / 10) * wz.w;
              const offset = ((simTickRef.current * 4.2 + s * 47) % wz.h);
              const sy = wz.y + wz.h - offset;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(sx, Math.max(wz.y, sy - 38));
              ctx.stroke();
            } else {
              const dir = effFx >= 0 ? 1 : -1;
              const sy = wz.y + ((s + 0.5) / 10) * wz.h;
              const offset = ((simTickRef.current * 5.2 + s * 73) % wz.w);
              const sx = dir > 0 ? wz.x + offset : wz.x + wz.w - offset;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(sx + dir * 48, sy);
              ctx.stroke();
            }
          }

          ctx.fillStyle = '#800020';
          ctx.font = '600 13px "S-CoreDream", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(wz.label, wz.x + wz.w / 2, wz.y + 22);
        }
      }

      // 결승선 체커보드 렌더링 (화이트 & 버건디)
      const checkSize = 18;
      const numChecks = Math.ceil((WORLD_W - WALL_THICK * 2) / checkSize);
      for (let i = 0; i < numChecks; i += 1) {
        const cx = WALL_THICK + i * checkSize;
        ctx.fillStyle = i % 2 === 0 ? '#800020' : '#F3F4F6';
        ctx.fillRect(cx, FINISH_Y, checkSize, 12);
        ctx.fillStyle = i % 2 === 0 ? '#F3F4F6' : '#800020';
        ctx.fillRect(cx, FINISH_Y + 12, checkSize, 12);
      }
      ctx.fillStyle = '#800020';
      ctx.font = '700 15px "S-CoreDream", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        winConditionRef.current === 'first' ? 'FINISH LINE · 첫 번째 도착 당첨' : 'FINISH LINE · 마지막 도착 당첨',
        WORLD_W / 2,
        FINISH_Y + 42,
      );

      // 정적 장애물 및 프로펠러 렌더링
      const allBodies = Matter.Composite.allBodies(engine.world);
      for (const body of allBodies) {
        if (body.label === 'marble') continue;

        const flash = bumperFlashesRef.current.get(body.id);
        const isFlashing = Boolean(flash && flash.until > now);

        if (body.label === 'spinner' || body.label === 'final_mixer') {
          const isFinal = body.label === 'final_mixer';
          for (let pIdx = 1; pIdx < body.parts.length; pIdx += 1) {
            const part = body.parts[pIdx];
            ctx.beginPath();
            part.vertices.forEach((v, i) => {
              if (i === 0) ctx.moveTo(v.x, v.y);
              else ctx.lineTo(v.x, v.y);
            });
            ctx.closePath();
            ctx.fillStyle = isFinal ? '#FFF5F7' : '#F9FAFB';
            ctx.fill();
            ctx.strokeStyle = '#800020';
            ctx.lineWidth = isFinal ? 3 : 2.5;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(body.position.x, body.position.y, isFinal ? 14 : 13, 0, Math.PI * 2);
          ctx.fillStyle = '#800020';
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          continue;
        }

        if (body.label === 'peg' || body.label === 'bumper') {
          const r = body.circleRadius ?? 10;
          ctx.beginPath();
          ctx.arc(body.position.x, body.position.y, r, 0, Math.PI * 2);
          if (body.label === 'bumper') {
            ctx.fillStyle = isFlashing ? '#800020' : '#FAFAFA';
            ctx.fill();
            ctx.strokeStyle = '#800020';
            ctx.lineWidth = isFlashing ? 4.5 : 3;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(body.position.x, body.position.y, r * 0.52, 0, Math.PI * 2);
            ctx.strokeStyle = isFlashing ? '#FFFFFF' : 'rgba(128, 0, 32, 0.45)';
            ctx.lineWidth = 1.8;
            ctx.stroke();
          } else {
            ctx.fillStyle = isFlashing ? '#800020' : '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = '#800020';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          continue;
        }

        ctx.beginPath();
        body.vertices.forEach((v, i) => {
          if (i === 0) ctx.moveTo(v.x, v.y);
          else ctx.lineTo(v.x, v.y);
        });
        ctx.closePath();

        if (body.label === 'wall' || body.label === 'bottom_catch') {
          ctx.fillStyle = '#F3F4F6';
          ctx.fill();
          ctx.strokeStyle = '#D4D4D8';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else if (body.label === 'gate') {
          ctx.fillStyle = '#FAFAFA';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.5;
          ctx.stroke();

          ctx.fillStyle = '#800020';
          ctx.font = '700 11px "S-CoreDream", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('START BAR · 낙하 대기 직선바', WORLD_W / 2, body.position.y + 1);
          ctx.textBaseline = 'alphabetic';
        } else if (body.label === 'funnel' || body.label === 'chute') {
          ctx.fillStyle = '#FAFAFA';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        } else if (body.label === 'trampoline') {
          ctx.fillStyle = isFlashing ? '#800020' : '#F9FAFB';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else if (body.label === 'diamond') {
          ctx.fillStyle = isFlashing ? '#800020' : '#FAFAFA';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = '#F4F4F5';
          ctx.fill();
          ctx.strokeStyle = '#A1A1AA';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }

      // 자동 밀쳐내기 충격파 링 렌더링
      for (const pulse of repelPulsesRef.current) {
        ctx.beginPath();
        ctx.arc(pulse.x, pulse.y, pulse.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(128, 0, 32, ${Math.max(0, pulse.alpha)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // 마블 잔상 트레일 & 마블 본체 렌더링
      for (const entry of marblesRef.current) {
        const { body, meta } = entry;
        const { x, y } = body.position;
        const r = meta.radius;

        if (meta.trail.length > 1 && !meta.finished) {
          for (let i = 0; i < meta.trail.length; i += 1) {
            const pt = meta.trail[i];
            const alpha = ((i + 1) / meta.trail.length) * 0.22;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r * (0.45 + (i / meta.trail.length) * 0.4), 0, Math.PI * 2);
            ctx.fillStyle = meta.color;
            ctx.globalAlpha = alpha;
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }

        // 추적 대상(최상단 또는 선택된 공 카테고리) 버건디 타깃 링
        const isFocus =
          focusMarble &&
          focusMarble.meta.marbleId === meta.marbleId &&
          (status !== 'ready' || Boolean(selectedParticipantId));
        if (isFocus) {
          ctx.beginPath();
          ctx.arc(x, y, r + 6, 0, Math.PI * 2);
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = meta.color;
        ctx.fill();
        ctx.strokeStyle = '#171717';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.fill();
      }

      // 마블 닉네임 라벨
      ctx.font = '600 11px "S-CoreDream", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const entry of marblesRef.current) {
        const { body, meta } = entry;
        const { x, y } = body.position;
        const labelText = meta.nickname.length > 9 ? `${meta.nickname.slice(0, 8)}…` : meta.nickname;
        const labelY = y - meta.radius - 4;

        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.lineJoin = 'round';
        ctx.strokeText(labelText, x, labelY);

        ctx.fillStyle = '#171717';
        ctx.fillText(labelText, x, labelY);
      }

      // 축하 컨페티 파티클
      for (const p of confettiRef.current) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (winnerModalTimerRef.current !== null) {
        window.clearTimeout(winnerModalTimerRef.current);
        winnerModalTimerRef.current = null;
      }
    };
  }, [activeParticipants, overlayMode, spawnConfetti]);

  const currentMapMeta = MAP_THEMES.find((m) => m.id === mapTheme) ?? MAP_THEMES[0];
  const isLocked = raceStatus === 'running' || raceStatus === 'slowmo';

  const outerBgClass = overlayMode
    ? overlayBg === 'transparent'
      ? 'bg-transparent'
      : overlayBg === 'chroma'
        ? 'bg-[#00FF00]'
        : 'bg-white'
    : 'bg-white';

  return (
    <div className={`h-full flex flex-col overflow-hidden relative ${outerBgClass}`}>
      {/* Top Broadcast Control Bar (hidden in clean OBS Overlay mode) */}
      {!overlayMode && (
        <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Map Selector */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {MAP_THEMES.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={isLocked}
                onClick={() => setMapTheme(m.id)}
                title={m.subtitle}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  mapTheme === m.id
                    ? 'bg-white text-[#800020] border border-[#800020] shadow-2xs'
                    : 'bg-white text-neutral-600 border border-neutral-200 hover:text-[#800020]'
                }`}
              >
                {MAP_ICON_MAP[m.id]}
                <span>{m.name}</span>
              </button>
            ))}
          </div>

          {/* Win Condition Toggle + Camera + Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <div
              className="flex items-center p-0.5 rounded-md bg-neutral-100 border border-neutral-200"
              role="group"
              aria-label="당첨 조건 선택"
            >
              <button
                type="button"
                disabled={isLocked}
                onClick={() => setWinCondition('first')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  winCondition === 'first'
                    ? 'bg-white text-[#800020] border border-[#800020]/50 shadow-2xs'
                    : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>첫 번째 도착 당첨</span>
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => setWinCondition('last')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  winCondition === 'last'
                    ? 'bg-white text-[#800020] border border-[#800020]/50 shadow-2xs'
                    : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>마지막 도착 당첨</span>
              </button>
            </div>

            {/* Speed Multiplier Segmented Toggle */}
            <div
              className="flex items-center p-0.5 rounded-md bg-neutral-100 border border-neutral-200"
              role="group"
              aria-label="진행 배속 선택"
            >
              <span className="px-1.5 text-neutral-500 flex items-center" title="시뮬레이션 배속">
                <FastForward className="w-3.5 h-3.5 text-[#800020]" />
              </span>
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSpeedMultiplier(opt)}
                  className={`px-2 py-1 rounded text-xs font-bold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                    speedMultiplier === opt
                      ? 'bg-white text-[#800020] border border-[#800020]/50 shadow-2xs'
                      : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
                  }`}
                >
                  {opt}x
                </button>
              ))}
            </div>

            {/* Camera Toggle */}
            <button
              type="button"
              onClick={() => setCameraMode((prev) => (prev === 'auto' ? 'full' : 'auto'))}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-xs text-neutral-700 hover:text-[#800020] whitespace-nowrap cursor-pointer"
              title="카메라 시점 전환 (맨 위 공 클로즈업 / 전체 맵)"
            >
              {cameraMode === 'auto' ? <Camera className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{cameraMode === 'auto' ? '최상단 클로즈업' : '전체 맵'}</span>
            </button>

            {/* Mute Toggle */}
            <button
              type="button"
              onClick={() => setMuted((prev) => !prev)}
              className="p-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 hover:text-[#800020] cursor-pointer"
              title={muted ? '효과음 켜기' : '효과음 끄기'}
              aria-label={muted ? '효과음 켜기' : '효과음 끄기'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Action CTA */}
            {raceStatus === 'ready' || raceStatus === 'finished' ? (
              <>
                {raceStatus === 'ready' && (
                  <button
                    type="button"
                    disabled={totalMarbleCount < 2}
                    onClick={handleShuffleMarblePositions}
                    title="직선바 위에 놓인 공들의 위치를 무작위로 섞습니다"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020]/50 text-[#800020] text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>공 위치 섞기</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={totalMarbleCount === 0}
                  onClick={handleStartRace}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020] text-[#800020] text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{raceStatus === 'finished' ? '다시 추첨' : '낙하 시작'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleNudge}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020]/60 text-[#800020] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  title="공이 걸렸을 때 보드를 살짝 흔듭니다"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>흔들기</span>
                </button>
                <button
                  type="button"
                  onClick={() => resetWorld(mapTheme)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 hover:text-[#800020] text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>초기화</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Canvas Stage */}
      <div ref={containerRef} className={`flex-1 relative min-h-0 overflow-hidden ${outerBgClass}`}>
        <canvas ref={canvasRef} className="block w-full h-full" />

        {/* Overlay-mode hover-reveal quick trigger (bottom-left so OBS viewers don't see UI unless hovered) */}
        {overlayMode && totalMarbleCount > 0 && (
          <div className="absolute bottom-4 left-4 z-10 flex items-center gap-1.5 opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity bg-white/95 border border-neutral-200 rounded-lg p-1.5 shadow-md">
            {raceStatus === 'ready' && (
              <button
                type="button"
                onClick={handleShuffleMarblePositions}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020]/50 text-[#800020] text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>공 위치 섞기</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleStartRace}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020] text-[#800020] text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{raceStatus === 'finished' ? '다시 추첨' : '낙하 시작'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const idx = SPEED_OPTIONS.indexOf(speedMultiplier);
                setSpeedMultiplier(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-[#800020] text-xs font-bold tabular-nums whitespace-nowrap cursor-pointer"
              title="배속 변경"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>{speedMultiplier}x</span>
            </button>
            <button
              type="button"
              onClick={() => setCameraMode((prev) => (prev === 'auto' ? 'full' : 'auto'))}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs whitespace-nowrap cursor-pointer"
            >
              {cameraMode === 'auto' ? '최상단 클로즈업' : '전체 맵'}
            </button>
            <button
              type="button"
              onClick={() => resetWorld(mapTheme)}
              className="p-1.5 rounded-md bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 cursor-pointer"
              title="초기화"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Unobtrusive Top-Left Map Info */}
        <div className="pointer-events-none absolute top-3 left-3 bg-white/94 border border-neutral-200 rounded-lg px-3.5 py-2 backdrop-blur-sm shadow-xs">
          <div className="text-xs font-bold text-[#800020]">{currentMapMeta.name}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {currentMapMeta.physicsTag} · 막판 일자 믹서
          </div>
        </div>

        {/* Enlarged Interactive Top-Right Ball Categories & Live Telemetry */}
        {totalMarbleCount > 0 && (
          <div className="pointer-events-auto absolute top-3 right-3 z-10 w-64 sm:w-72 bg-white/96 border border-neutral-200 rounded-xl p-4 backdrop-blur-sm shadow-sm flex flex-col max-h-[56vh]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-neutral-200 shrink-0">
              <span className="text-sm font-extrabold text-[#800020]">
                {winCondition === 'first' ? '실시간 선두' : '실시간 최후미'}
              </span>
              <span className="text-xs font-semibold text-neutral-600 tabular-nums">
                도착 {hudStats.finished} / {hudStats.total}
              </span>
            </div>

            {focusedParticipantId && (
              <div className="mt-2.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#800020]/6 border border-[#800020]/30 shrink-0">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#800020] truncate">
                  <Crosshair className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {hudStats.topList.find((item) => item.participantId === focusedParticipantId)?.nickname ?? '선택 공'} 확대 중
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleClearCategoryFocus}
                  className="flex items-center gap-0.5 text-[11px] font-semibold text-[#800020] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>해제</span>
                </button>
              </div>
            )}

            <p className="text-[11px] text-neutral-400 mt-2 mb-1.5 shrink-0">
              공 카테고리를 클릭하면 해당 공 위치로 확대됩니다
            </p>

            {hudStats.topList.length > 0 ? (
              <div className="space-y-1.5 overflow-y-auto pr-0.5 flex-1 min-h-0">
                {hudStats.topList.map((item, idx) => {
                  const isSelected = focusedParticipantId === item.participantId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectParticipantCategory(item.participantId)}
                      title={`${item.nickname} 공으로 카메라 확대 (다시 클릭 시 다음 공 전환)`}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#800020]/8 border-[#800020] shadow-2xs'
                          : 'bg-neutral-50/70 hover:bg-neutral-100/90 border-neutral-200/80 hover:border-[#800020]/40'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-5 text-xs font-extrabold tabular-nums shrink-0 ${
                            idx === 0 || isSelected ? 'text-[#800020]' : 'text-neutral-400'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span
                          className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-neutral-900 truncate leading-tight">
                            {item.nickname}
                          </div>
                          <div className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                            남은 공 {item.activeCount}/{item.totalCount}개
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-extrabold text-[#800020] tabular-nums shrink-0">
                        {item.progress}%
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-3 text-xs text-neutral-400">직선바 개방 대기 중</div>
            )}
          </div>
        )}

        {/* Slow Motion Indicator Banner */}
        {raceStatus === 'slowmo' && (
          <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 px-5 py-2 rounded-lg bg-white/95 border border-[#800020] text-[#800020] text-sm font-bold tracking-wide shadow-md">
            결승선 임박 · 슬로우 모션 판정 중
          </div>
        )}

        {/* Empty State if 0 marbles */}
        {totalMarbleCount === 0 && !overlayMode && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/92 p-6 text-center">
            <Eye className="w-10 h-10 text-[#800020]/70 mb-3" />
            <h2 className="text-lg font-bold text-[#800020]">출전할 공이 없습니다</h2>
            <p className="text-xs text-neutral-600 mt-1.5 max-w-sm">
              3단계에서 참가자별 공 갯수를 1개 이상 설정한 뒤 핀볼 추첨을 시작해 주세요.
            </p>
            <button
              type="button"
              onClick={onBackToEdit}
              className="mt-4 px-4 py-2 rounded-lg bg-white border border-[#800020] text-[#800020] text-xs font-bold cursor-pointer"
            >
              3단계 공 갯수 설정으로 돌아가기
            </button>
          </div>
        )}

        {/* Winner Celebration Modal */}
        {winnerResult && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4">
            <div className="w-full max-w-md rounded-2xl bg-white border border-[#800020] p-7 text-center shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-full bg-neutral-50 border border-[#800020] flex items-center justify-center mb-4">
                <Trophy className="w-7 h-7 text-[#800020]" />
              </div>

              <p className="text-xs font-semibold text-neutral-500 tracking-wide">
                {winnerResult.winCondition === 'first' ? '첫 번째 도착 최종 당첨자' : '마지막 도착 최종 당첨자'}
              </p>

              <div className="flex items-center justify-center gap-3 mt-3 mb-2">
                <span
                  className="w-5 h-5 rounded-full ring-2 ring-black/15 shrink-0"
                  style={{ backgroundColor: winnerResult.participant.color }}
                />
                <h2 className="text-3xl font-extrabold text-[#800020] tracking-tight">
                  {winnerResult.participant.nickname}
                </h2>
              </div>

              <p className="text-xs text-neutral-500 tabular-nums mb-6">
                {MAP_THEMES.find((m) => m.id === winnerResult.mapTheme)?.name}
                <span className="mx-1.5">·</span>
                보유 공 {winnerResult.participant.ballCount}개 / 총 {winnerResult.totalMarbles}개
                <span className="mx-1.5">·</span>
                {(winnerResult.finishTimeMs / 1000).toFixed(2)}초
              </p>

              {!overlayMode && (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setWinnerResult(null);
                      resetWorld(mapTheme);
                    }}
                    className="w-full sm:w-auto flex-1 px-4 py-2.5 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-[#800020] text-[#800020] text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    다시 추첨하기
                  </button>
                  <button
                    type="button"
                    onClick={onBackToEdit}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 hover:text-[#800020] text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    공 갯수 수정
                  </button>
                  <button
                    type="button"
                    onClick={onStartNewRaffle}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-500 hover:text-[#800020] text-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    새 추첨
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
