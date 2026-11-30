import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Trash2, Trophy, X } from 'lucide-react';
import { MAP_THEMES, type WinnerHistoryEntry } from '../types/raffle';

interface WinnerHistoryPanelProps {
  history: WinnerHistoryEntry[];
  onRemoveEntry: (id: string) => void;
  onClearHistory: () => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const WinnerHistoryPanel: React.FC<WinnerHistoryPanelProps> = ({
  history,
  onRemoveEntry,
  onClearHistory,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const prevCountRef = useRef(history.length);

  // 새 당첨 결과가 추가되면 접혀 있던 패널을 자동으로 펼침
  useEffect(() => {
    if (history.length > prevCountRef.current) {
      setIsExpanded(true);
    }
    prevCountRef.current = history.length;
  }, [history.length]);

  const mapNameById = (id: WinnerHistoryEntry['mapTheme']) =>
    MAP_THEMES.find((m) => m.id === id)?.name ?? id;

  return (
    <section
      aria-label="당첨 히스토리"
      className="flex flex-col shrink-0 border-t border-neutral-200 bg-white"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-neutral-200 bg-neutral-50">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
        >
          <Trophy className="w-4 h-4 text-[#800020] shrink-0" />
          <h2 className="text-sm font-semibold text-[#800020] truncate">
            당첨 히스토리
          </h2>
          <span className="text-xs text-neutral-500 tabular-nums whitespace-nowrap">
            · {history.length}건
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              title="이번 세션 당첨 기록 비우기"
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-neutral-500 hover:text-[#800020] hover:bg-neutral-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>비우기</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-label={isExpanded ? '당첨 히스토리 접기' : '당첨 히스토리 펼치기'}
            className="p-1 rounded text-neutral-500 hover:text-[#800020] hover:bg-neutral-100 transition-colors cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {isExpanded && (
        <div className="max-h-40 overflow-y-auto px-3 py-2 space-y-1.5 bg-white">
          {history.length === 0 ? (
            <p className="py-3 text-center text-xs text-neutral-400">
              아직 기록된 당첨자가 없습니다. 핀볼 추첨 완료 시 이 탭 세션 동안 자동 저장됩니다.
            </p>
          ) : (
            history.map((entry) => (
              <div
                key={entry.id}
                className="group flex items-start justify-between gap-2 px-2.5 py-2 rounded-md border border-neutral-200 bg-neutral-50/70 hover:border-[#800020]/35 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-semibold text-neutral-400 tabular-nums shrink-0">
                      #{entry.round}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/15"
                      style={{ backgroundColor: entry.winnerColor }}
                    />
                    <span className="text-xs font-bold text-[#800020] truncate">
                      {entry.winnerNickname}
                    </span>
                    <span className="text-[10px] text-neutral-400 tabular-nums shrink-0 ml-auto">
                      {formatClock(entry.recordedAt)}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-neutral-600 tabular-nums">
                    <span className="truncate">{mapNameById(entry.mapTheme)}</span>
                    <span className="text-neutral-300" aria-hidden="true">·</span>
                    <span>{entry.winCondition === 'first' ? '첫 도착' : '마지막 도착'}</span>
                    <span className="text-neutral-300" aria-hidden="true">·</span>
                    <span>
                      공 {entry.winnerBallCount}/{entry.totalMarbles}개
                    </span>
                    <span className="text-neutral-300" aria-hidden="true">·</span>
                    <span>{(entry.finishTimeMs / 1000).toFixed(1)}초</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveEntry(entry.id)}
                  title="기록 삭제"
                  aria-label={`${entry.round}회차 당첨 기록 삭제`}
                  className="p-0.5 rounded text-neutral-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#800020] transition-opacity shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
