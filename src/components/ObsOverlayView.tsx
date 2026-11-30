import React, { useEffect, useMemo, useRef, useState } from 'react';
import Matter from 'matter-js';
import {
  ArrowLeft,
  Check,
  Copy,
  Monitor,
  Trophy,
  Users,
} from 'lucide-react';
import { MAP_THEMES, type MapThemeId, type Participant, type PinballWinnerResult } from '../types/raffle';
import {
  CHUTE_LEFT_X,
  CHUTE_RIGHT_X,
  CHUTE_TOP_Y,
  FINISH_Y,
  WALL_THICK,
  WORLD_H,
  WORLD_W,
  buildPinballMapBodies,
  type BuiltPinballMap,
} from '../utils/pinballMap';
import {
  buildObsOverlayUrl,
  obsSync,
  type ObsBackgroundMode,
  type ObsDashboardSnapshot,
  type ObsPinballFrame,
} from '../utils/obsSync';
import { PinballCanvas } from './PinballCanvas';

interface ObsOverlayViewProps {
  /** True when opened via ?obs=1 standalone OBS Browser Source URL */
  isStandalone: boolean;
  /** Initial background mode (from URL query ?bg=... or default) */
  initialBgMode?: ObsBackgroundMode;
  /** Live state passed directly when viewing in-app OBS mode */
  liveSnapshot?: ObsDashboardSnapshot;
  /** Callbacks used only in in-app OBS mode for Stage 4 Pinball */
  onExitOverlay?: () => void;
  onBackToEdit?: () => void;
  onStartNewRaffle?: () => void;
  onWinnerDetermined?: (result: PinballWinnerResult) => void;
}

/**
 * 독립 실행(?obs=1) OBS 브라우저 소스 전용 미러링 핀볼 캔버스
 * - 대시보드에서 브로드캐스트되는 실시간 물리 프레임(ObsPinballFrame)을 100% 동일하게 렌더링
 */
const ObsMirrorPinballCanvas: React.FC<{
  frame: ObsPinballFrame | null;
  bgMode: ObsBackgroundMode;
}> = ({ frame, bgMode }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<ObsPinballFrame | null>(frame);
  const bgModeRef = useRef<ObsBackgroundMode>(bgMode);
  const mapCacheRef = useRef<{ theme: MapThemeId; built: BuiltPinballMap } | null>(null);

  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  useEffect(() => {
    bgModeRef.current = bgMode;
  }, [bgMode]);

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      rafId = requestAnimationFrame(render);
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.floor(rect.width));
      const targetH = Math.max(420, Math.floor(rect.height));
      if (canvas.width !== Math.floor(targetW * dpr) || canvas.height !== Math.floor(targetH * dpr)) {
        canvas.width = Math.floor(targetW * dpr);
        canvas.height = Math.floor(targetH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      const mode = bgModeRef.current;
      if (mode === 'transparent') {
        ctx.clearRect(0, 0, targetW, targetH);
      } else if (mode === 'chroma') {
        ctx.fillStyle = '#00FF00';
        ctx.fillRect(0, 0, targetW, targetH);
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      const f = frameRef.current;
      if (!f) {
        ctx.restore();
        return;
      }

      // 맵 정적 지오메트리 캐시 (테마 변경 시에만 생성)
      if (!mapCacheRef.current || mapCacheRef.current.theme !== f.mapTheme) {
        mapCacheRef.current = {
          theme: f.mapTheme,
          built: buildPinballMapBodies(f.mapTheme),
        };
      }
      const { built } = mapCacheRef.current;

      // 스핀 믹서 각도 동기화
      built.spinners.forEach((sp, idx) => {
        const nextAngle = f.spinnerAngles[idx];
        if (typeof nextAngle === 'number') {
          Matter.Body.setAngle(sp.body, nextAngle);
        }
      });

      // 카메라 적용
      ctx.translate(targetW / 2, targetH / 2);
      ctx.scale(f.camera.zoom, f.camera.zoom);
      ctx.translate(-f.camera.x, -f.camera.y);

      // 보드 내부 화이트 배경
      ctx.fillStyle = mode === 'transparent' ? 'rgba(255, 255, 255, 0.94)' : '#FFFFFF';
      ctx.fillRect(WALL_THICK, 0, WORLD_W - WALL_THICK * 2, WORLD_H);

      // 세로 그리드
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.045)';
      ctx.lineWidth = 1;
      for (let gx = 130; gx < WORLD_W - 80; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }

      // 구간 거리 마커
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

      // 막판 좁은 결승 입구 & 상승 일자 믹서 존
      ctx.fillStyle = 'rgba(128, 0, 32, 0.045)';
      ctx.fillRect(WALL_THICK, 2150, WORLD_W - WALL_THICK * 2, FINISH_Y - 2150);
      ctx.fillStyle = 'rgba(128, 0, 32, 0.08)';
      ctx.fillRect(CHUTE_LEFT_X, CHUTE_TOP_Y, CHUTE_RIGHT_X - CHUTE_LEFT_X, FINISH_Y - CHUTE_TOP_Y);
      ctx.fillStyle = 'rgba(128, 0, 32, 0.55)';
      ctx.font = '700 12px "S-CoreDream", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FINAL MIXER · 좁은 결승 입구 & 상승 바', WORLD_W / 2, 2178);

      // 윈드 존
      if (built.windZones.length > 0) {
        const phase = f.simTick * 0.025;
        for (const wz of built.windZones) {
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
              const offset = ((f.simTick * 4.2 + s * 47) % wz.h);
              const sy = wz.y + wz.h - offset;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(sx, Math.max(wz.y, sy - 38));
              ctx.stroke();
            } else {
              const dir = effFx >= 0 ? 1 : -1;
              const sy = wz.y + ((s + 0.5) / 10) * wz.h;
              const offset = ((f.simTick * 5.2 + s * 73) % wz.w);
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

      // 결승선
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
        f.winCondition === 'first' ? 'FINISH LINE · 첫 번째 도착 당첨' : 'FINISH LINE · 마지막 도착 당첨',
        WORLD_W / 2,
        FINISH_Y + 42,
      );

      // 정적 장애물 & 믹서
      for (const body of built.staticBodies) {
        if (body.label === 'gate' && f.gateOpen) continue;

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
          ctx.fillStyle = body.label === 'bumper' ? '#FAFAFA' : '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = body.label === 'bumper' ? 3 : 2;
          ctx.stroke();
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
        } else if (
          body.label === 'gate' ||
          body.label === 'trampoline' ||
          body.label === 'diamond' ||
          body.label === 'funnel' ||
          body.label === 'chute'
        ) {
          ctx.fillStyle = '#FAFAFA';
          ctx.fill();
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = body.label === 'funnel' || body.label === 'chute' ? 2.2 : 2.5;
          ctx.stroke();

          if (body.label === 'gate') {
            ctx.fillStyle = '#800020';
            ctx.font = '700 11px "S-CoreDream", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('START BAR · 낙하 대기 직선바', WORLD_W / 2, body.position.y + 1);
            ctx.textBaseline = 'alphabetic';
          }
        } else {
          ctx.fillStyle = '#F4F4F5';
          ctx.fill();
          ctx.strokeStyle = '#A1A1AA';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }

      // 자동 밀쳐내기 링
      for (const pulse of f.repelPulses) {
        ctx.beginPath();
        ctx.arc(pulse.x, pulse.y, pulse.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(128, 0, 32, ${Math.max(0, pulse.alpha)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // 마블
      for (const m of f.marbles) {
        if (f.focusMarbleId === m.id && f.raceStatus !== 'ready') {
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r + 6, 0, Math.PI * 2);
          ctx.strokeStyle = '#800020';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = m.color;
        ctx.fill();
        ctx.strokeStyle = '#171717';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(m.x - m.r * 0.32, m.y - m.r * 0.32, m.r * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.fill();
      }

      // 닉네임 라벨
      ctx.font = '600 11px "S-CoreDream", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const m of f.marbles) {
        const labelText = m.nickname.length > 9 ? `${m.nickname.slice(0, 8)}…` : m.nickname;
        const labelY = m.y - m.r - 4;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.lineJoin = 'round';
        ctx.strokeText(labelText, m.x, labelY);
        ctx.fillStyle = '#171717';
        ctx.fillText(labelText, m.x, labelY);
      }

      // 컨페티
      for (const p of f.confetti) {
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

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const currentMapMeta = frame
    ? MAP_THEMES.find((m) => m.id === frame.mapTheme) ?? MAP_THEMES[0]
    : MAP_THEMES[0];

  return (
    <div ref={containerRef} className="w-full h-full relative overflow-hidden">
      <canvas ref={canvasRef} className="block w-full h-full" />

      {frame ? (
        <>
          <div className="pointer-events-none absolute top-4 left-4 bg-white/95 border border-neutral-200 rounded-lg px-4 py-2.5 shadow-sm">
            <div className="text-xs font-bold text-[#800020]">{currentMapMeta.name}</div>
            <div className="text-[11px] text-neutral-500 mt-0.5">
              {currentMapMeta.physicsTag} · 막판 일자 믹서
            </div>
          </div>

          <div className="pointer-events-none absolute top-4 right-4 w-64 sm:w-72 bg-white/96 border border-neutral-200 rounded-xl p-4 shadow-sm space-y-2.5 max-h-[52vh] overflow-hidden">
            <div className="flex items-center justify-between text-xs text-neutral-600 tabular-nums border-b border-neutral-200 pb-2">
              <span className="text-sm text-[#800020] font-extrabold">
                {frame.winCondition === 'first' ? '실시간 선두' : '실시간 최후미'}
              </span>
              <span className="font-semibold">
                도착 {frame.hudStats.finished} / {frame.hudStats.total}
              </span>
            </div>
            {frame.hudStats.topList.length > 0 ? (
              <div className="space-y-1.5">
                {frame.hudStats.topList.slice(0, 8).map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-neutral-50/80 border border-neutral-200/70"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-5 text-xs font-extrabold tabular-nums shrink-0 ${
                          idx === 0 ? 'text-[#800020]' : 'text-neutral-400'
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
                        <div className="text-[11px] text-neutral-500 tabular-nums">
                          {item.activeCount}/{item.totalCount}개
                        </div>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-[#800020] tabular-nums shrink-0">
                      {item.progress}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-neutral-400">직선바 개방 대기 중</div>
            )}
          </div>

          {frame.raceStatus === 'slowmo' && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 px-5 py-2 rounded-lg bg-white/95 border border-[#800020] text-[#800020] text-sm font-bold shadow-md">
              결승선 임박 · 슬로우 모션 판정 중
            </div>
          )}

          {frame.winnerResult && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="w-full max-w-md rounded-2xl bg-white/98 border-2 border-[#800020] p-8 text-center shadow-2xl">
                <div className="w-14 h-14 mx-auto rounded-full bg-neutral-50 border border-[#800020] flex items-center justify-center mb-4">
                  <Trophy className="w-7 h-7 text-[#800020]" />
                </div>
                <p className="text-xs font-semibold text-neutral-500 tracking-wide">
                  {frame.winnerResult.winCondition === 'first'
                    ? '첫 번째 도착 최종 당첨자'
                    : '마지막 도착 최종 당첨자'}
                </p>
                <div className="flex items-center justify-center gap-3 mt-3 mb-2">
                  <span
                    className="w-5 h-5 rounded-full ring-2 ring-black/15 shrink-0"
                    style={{ backgroundColor: frame.winnerResult.participant.color }}
                  />
                  <h2 className="text-4xl font-extrabold text-[#800020] tracking-tight">
                    {frame.winnerResult.participant.nickname}
                  </h2>
                </div>
                <p className="text-xs text-neutral-500 tabular-nums">
                  {MAP_THEMES.find((m) => m.id === frame.winnerResult?.mapTheme)?.name}
                  <span className="mx-1.5">·</span>
                  보유 공 {frame.winnerResult.participant.ballCount}개 / 총 {frame.winnerResult.totalMarbles}개
                  <span className="mx-1.5">·</span>
                  {(frame.winnerResult.finishTimeMs / 1000).toFixed(2)}초
                </p>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center p-6">
          <div className="rounded-xl bg-white/95 border border-neutral-200 px-6 py-5 text-center shadow-sm max-w-sm">
            <p className="text-sm font-bold text-[#800020]">핀볼 스테이지 동기화 대기 중</p>
            <p className="text-xs text-neutral-500 mt-1">
              메인 대시보드에서 4단계 핀볼 추첨 화면이 열리면 실시간으로 미러링됩니다.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export const ObsOverlayView: React.FC<ObsOverlayViewProps> = ({
  isStandalone,
  initialBgMode = 'transparent',
  liveSnapshot,
  onExitOverlay,
  onBackToEdit,
  onStartNewRaffle,
  onWinnerDetermined,
}) => {
  const [bgMode, setBgMode] = useState<ObsBackgroundMode>(initialBgMode);
  const [copied, setCopied] = useState(false);
  const [syncedSnapshot, setSyncedSnapshot] = useState<ObsDashboardSnapshot | null>(() =>
    isStandalone ? obsSync.loadLastDashboardState() : null,
  );
  const [pinballFrame, setPinballFrame] = useState<ObsPinballFrame | null>(null);

  // 투명 모드일 때 html/body 배경을 실제 transparent로 설정 (OBS 브라우저 소스 알파 합성 지원)
  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevBodyBg = document.body.style.backgroundColor;

    if (bgMode === 'transparent') {
      document.documentElement.style.backgroundColor = 'transparent';
      document.body.style.backgroundColor = 'transparent';
    } else if (bgMode === 'chroma') {
      document.documentElement.style.backgroundColor = '#00FF00';
      document.body.style.backgroundColor = '#00FF00';
    } else {
      document.documentElement.style.backgroundColor = '#FFFFFF';
      document.body.style.backgroundColor = '#FFFFFF';
    }

    return () => {
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.body.style.backgroundColor = prevBodyBg;
    };
  }, [bgMode]);

  // 독립 OBS 모드에서는 BroadcastChannel + localStorage로 대시보드와 실시간 동기화
  useEffect(() => {
    if (!isStandalone) return;
    const unsub = obsSync.subscribe({
      onDashboardState: (snap) => setSyncedSnapshot(snap),
      onPinballFrame: (frame) => setPinballFrame(frame),
    });
    obsSync.requestSync();
    return unsub;
  }, [isStandalone]);

  const snapshot = isStandalone ? syncedSnapshot : liveSnapshot ?? null;

  const handleCopyUrl = async () => {
    const url = buildObsOverlayUrl(bgMode);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const bgClass =
    bgMode === 'transparent'
      ? 'bg-transparent'
      : bgMode === 'chroma'
        ? 'bg-[#00FF00]'
        : 'bg-white';

  const currentParticipant: Participant | undefined = useMemo(() => {
    if (!snapshot) return undefined;
    return snapshot.participants[snapshot.relayIndex];
  }, [snapshot]);

  const totalBalls = useMemo(
    () => (snapshot ? snapshot.participants.reduce((acc, p) => acc + p.ballCount, 0) : 0),
    [snapshot],
  );

  return (
    <div className={`h-screen w-screen relative overflow-hidden select-none ${bgClass}`}>
      {/* Hover-Reveal OBS Floating Utility Bar (invisible to viewers unless mouse hovers top-right) */}
      <div
        className={`fixed top-3 right-3 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 border border-neutral-200 shadow-md transition-opacity ${
          isStandalone ? 'opacity-0 hover:opacity-100 focus-within:opacity-100' : 'opacity-30 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <span className="flex items-center gap-1 text-[11px] font-bold text-[#800020] pr-1 whitespace-nowrap">
          <Monitor className="w-3.5 h-3.5" />
          OBS
        </span>

        <div className="flex items-center p-0.5 rounded bg-neutral-100 border border-neutral-200">
          {(
            [
              { id: 'transparent', label: '투명' },
              { id: 'chroma', label: '크로마키' },
              { id: 'white', label: '화이트' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setBgMode(opt.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                bgMode === opt.id
                  ? 'bg-white text-[#800020] border border-[#800020]/40'
                  : 'text-neutral-600 hover:text-neutral-900 border border-transparent'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleCopyUrl}
          title="OBS 브라우저 소스 URL 복사"
          className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-neutral-50 border border-neutral-300 text-[11px] font-semibold text-neutral-700 hover:text-[#800020] whitespace-nowrap cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-[#800020]" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'URL 복사됨' : 'OBS URL 복사'}</span>
        </button>

        {!isStandalone && onExitOverlay && (
          <button
            type="button"
            onClick={onExitOverlay}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-neutral-50 border border-[#800020] text-[11px] font-bold text-[#800020] whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>대시보드 복귀</span>
          </button>
        )}
      </div>

      {/* Main Broadcast Stage Content */}
      {!snapshot ? (
        <div className="h-full w-full flex items-center justify-center p-8">
          <div className="rounded-2xl bg-white/95 border border-[#800020]/30 px-8 py-6 text-center shadow-lg max-w-md">
            <h1 className="text-xl font-extrabold text-[#800020]">생간 추첨기 · OBS 오버레이</h1>
            <p className="text-xs text-neutral-600 mt-2 leading-relaxed">
              메인 대시보드 탭을 열어 추첨을 진행하면 이 오버레이 화면에 실시간으로 동기화됩니다.
            </p>
          </div>
        </div>
      ) : snapshot.step === 4 ? (
        isStandalone ? (
          <ObsMirrorPinballCanvas frame={pinballFrame} bgMode={bgMode} />
        ) : (
          <PinballCanvas
            participants={snapshot.participants}
            onBackToEdit={onBackToEdit ?? (() => {})}
            onStartNewRaffle={onStartNewRaffle ?? (() => {})}
            onWinnerDetermined={onWinnerDetermined}
            overlayMode
            overlayBg={bgMode}
          />
        )
      ) : snapshot.step === 1 ? (
        /* Stage 1 Broadcast Overlay: Participant Recruitment */
        <div className="h-full w-full flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-3xl rounded-2xl bg-white/95 border-2 border-[#800020]/25 shadow-xl p-8 space-y-6">
            <div className="flex items-center justify-between gap-4 border-b border-neutral-200 pb-4">
              <div>
                <p className="text-xs font-bold text-[#800020] tracking-wide">생간 추첨기 · 1단계 참가자 모집</p>
                <h1 className="text-2xl font-extrabold text-neutral-900 mt-1">
                  {snapshot.requireKeyword
                    ? `채팅에 "${snapshot.joinKeyword || '!참여'}" 입력으로 참여`
                    : '채팅 참여 시 자동 등록'}
                </h1>
              </div>
              <div className="text-right shrink-0">
                <div className="text-5xl font-extrabold text-[#800020] tabular-nums leading-none">
                  {snapshot.recruitRemaining}
                  <span className="text-xl font-bold ml-0.5">초</span>
                </div>
                <p className="text-xs text-neutral-500 mt-1 tabular-nums">
                  {snapshot.isRecruiting ? '모집 진행 중' : '모집 대기 / 완료'} · 총 {snapshot.participants.length}명
                </p>
              </div>
            </div>

            <div className="w-full h-2.5 rounded-full bg-neutral-100 overflow-hidden">
              <div
                className="h-full bg-[#800020] transition-all duration-500"
                style={{
                  width: `${
                    snapshot.recruitDuration > 0
                      ? Math.max(0, Math.min(100, (snapshot.recruitRemaining / snapshot.recruitDuration) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>

            {snapshot.participants.length === 0 ? (
              <div className="py-10 text-center text-sm text-neutral-400">
                참가자 채팅 대기 중…
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-[42vh] overflow-y-auto pr-1">
                {snapshot.participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 bg-neutral-50"
                  >
                    <span className="text-[11px] font-bold text-neutral-400 tabular-nums shrink-0">
                      {idx + 1}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/15"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="text-xs font-bold text-neutral-900 truncate">{p.nickname}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : snapshot.step === 2 ? (
        /* Stage 2 Broadcast Overlay: Relay Nickname Callout */
        <div className="h-full w-full flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-2xl rounded-2xl bg-white/95 border-2 border-[#800020]/30 shadow-xl p-8 text-center space-y-6">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-500 border-b border-neutral-200 pb-3 tabular-nums">
              <span className="text-[#800020] font-bold">생간 추첨기 · 2단계 릴레이 호명</span>
              <span>
                {Math.min(snapshot.relayIndex + 1, Math.max(1, snapshot.participants.length))} /{' '}
                {snapshot.participants.length}번째 · 유효 숫자 {snapshot.minNumber}~{snapshot.maxNumber}
              </span>
            </div>

            {currentParticipant ? (
              <>
                <div className="space-y-2 py-2">
                  <div className="flex items-center justify-center gap-3">
                    <span
                      className="w-5 h-5 rounded-full ring-2 ring-black/15 shrink-0"
                      style={{ backgroundColor: currentParticipant.color }}
                    />
                    <h1 className="text-5xl font-extrabold text-[#800020] tracking-tight">
                      {currentParticipant.nickname}
                    </h1>
                  </div>
                  <p className="text-sm text-neutral-600 tabular-nums">
                    남은 시간 <strong className="text-[#800020]">{snapshot.relayRemaining}초</strong> · 확정 공{' '}
                    <strong className="text-[#800020]">{currentParticipant.ballCount}개</strong>
                  </p>
                </div>

                <div className="w-full h-3 rounded-full bg-neutral-100 overflow-hidden">
                  <div
                    className="h-full bg-[#800020] transition-all duration-300"
                    style={{
                      width: `${
                        snapshot.relayWaitSec > 0
                          ? Math.max(0, Math.min(100, (snapshot.relayRemaining / snapshot.relayWaitSec) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>

                {snapshot.recentValidNumbers.length > 0 && (
                  <div className="flex items-center justify-center flex-wrap gap-2 pt-2">
                    {snapshot.recentValidNumbers.slice(-8).map((item) => (
                      <span
                        key={item.id}
                        className="px-2.5 py-1 rounded-md bg-neutral-50 border border-neutral-200 text-xs tabular-nums"
                      >
                        <span className="text-neutral-500 mr-1">{item.sender}</span>
                        <strong className="text-[#800020]">{item.value}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="py-10 text-sm text-neutral-400">호명할 참가자가 없습니다.</p>
            )}
          </div>
        </div>
      ) : (
        /* Stage 3 Broadcast Overlay: Ball Count Roster */
        <div className="h-full w-full flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-3xl rounded-2xl bg-white/95 border-2 border-[#800020]/25 shadow-xl p-8 space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
              <div>
                <p className="text-xs font-bold text-[#800020]">생간 추첨기 · 3단계 출전 공 현황</p>
                <h1 className="text-2xl font-extrabold text-neutral-900 mt-1">핀볼 출전 명단</h1>
              </div>
              <div className="flex items-center gap-3 text-sm font-bold text-[#800020] tabular-nums">
                <Users className="w-4 h-4" />
                <span>{snapshot.participants.length}명</span>
                <span className="text-neutral-300">·</span>
                <span>총 {totalBalls}개</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[55vh] overflow-y-auto pr-1">
              {snapshot.participants.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-neutral-200 bg-neutral-50"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="text-sm font-bold text-neutral-900 truncate">{p.nickname}</span>
                  </div>
                  <span className="text-sm font-extrabold text-[#800020] tabular-nums shrink-0">
                    {p.ballCount}개
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Compact Recent Winners Corner Strip (Bottom-Right) */}
      {snapshot && snapshot.winnerHistory.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-20 w-56 rounded-xl bg-white/95 border border-neutral-200 p-3 shadow-sm space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#800020]">
            <Trophy className="w-3.5 h-3.5 shrink-0" />
            <span>최근 당첨 히스토리</span>
          </div>
          <div className="space-y-1">
            {snapshot.winnerHistory.slice(0, 3).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-semibold text-neutral-400 tabular-nums shrink-0">
                    #{entry.round}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0 ring-1 ring-black/15"
                    style={{ backgroundColor: entry.winnerColor }}
                  />
                  <span className="font-bold text-neutral-900 truncate">{entry.winnerNickname}</span>
                </div>
                <span className="text-[10px] text-neutral-500 tabular-nums shrink-0">
                  {(entry.finishTimeMs / 1000).toFixed(1)}s
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
