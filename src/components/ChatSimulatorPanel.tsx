import React, { useEffect, useRef, useState } from 'react';
import { FlaskConical, MessageSquare, Play, Plus, Send, Square, Sparkles } from 'lucide-react';
import type { ChatMessage, ConnectionStatus, RaffleStep } from '../types/raffle';

interface ChatSimulatorPanelProps {
  messages: ChatMessage[];
  connectionStatus: ConnectionStatus;
  activeStep: RaffleStep;
  joinKeyword: string;
  minNumber: number;
  maxNumber: number;
  autoSimEnabled: boolean;
  onToggleAutoSim: () => void;
  onSimulateJoinBurst: (count: number) => void;
  onSimulateNumberBurst: (count: number) => void;
  onSendManualMessage: (nickname: string, message: string) => void;
  onClearMessages: () => void;
}

const TOOLS_KEY = 'saenggan_show_test_tools';

/** 테스트 도구 표시 여부 (기본: 브라우저에선 보임, exe에선 숨김) */
function loadShowTools(): boolean {
  try {
    const saved = localStorage.getItem(TOOLS_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // 저장소 사용 불가 시 기본값
  }
  return !window.chzzk;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const ChatSimulatorPanel: React.FC<ChatSimulatorPanelProps> = ({
  messages,
  connectionStatus,
  activeStep,
  joinKeyword,
  minNumber,
  maxNumber,
  autoSimEnabled,
  onToggleAutoSim,
  onSimulateJoinBurst,
  onSimulateNumberBurst,
  onSendManualMessage,
  onClearMessages,
}) => {
  const [nickname, setNickname] = useState('테스트시청자');
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSendManualMessage(nickname, text);
    setText('');
  };

  const handleQuickNumber = () => {
    const lo = Math.min(minNumber, maxNumber);
    const hi = Math.max(minNumber, maxNumber);
    const val = Math.floor(Math.random() * (hi - lo + 1)) + lo;
    onSendManualMessage(nickname, String(val));
  };

  const [showTools, setShowTools] = useState(loadShowTools);
  const toggleTools = () => {
    const next = !showTools;
    setShowTools(next);
    if (!next && autoSimEnabled) onToggleAutoSim(); // 숨길 때 자동 채팅도 끄기
    try {
      localStorage.setItem(TOOLS_KEY, next ? '1' : '0');
    } catch {
      // 무시
    }
  };

  return (
    <section className="flex flex-col border-t border-neutral-200 bg-white">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200 bg-neutral-50">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#800020] shrink-0" />
          <h2 className="text-sm font-semibold text-[#800020] truncate">
            {showTools ? '가상 채팅 시뮬레이터' : '채팅'}
          </h2>
          <span className="text-xs text-neutral-500 whitespace-nowrap">
            · {connectionStatus === 'connected' ? '수신 중' : '대기'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={toggleTools}
          title="테스트 도구 보이기/숨기기"
          className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
            showTools ? 'border-[#800020] text-[#800020]' : 'border-neutral-300 text-neutral-500 hover:text-[#800020]'
          }`}
        >
          <FlaskConical className="w-3 h-3" />
          <span>테스트 {showTools ? 'ON' : 'OFF'}</span>
        </button>
        {showTools && (
        <button
          type="button"
          onClick={onToggleAutoSim}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            autoSimEnabled
              ? 'bg-neutral-100 text-[#800020] border border-[#800020]'
              : 'bg-white text-neutral-700 border border-neutral-300 hover:text-[#800020] hover:border-[#800020]/50'
          }`}
          title="현재 단계에 맞춰 가상 시청자 채팅을 자동으로 생성합니다"
        >
          {autoSimEnabled ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
          <span>{autoSimEnabled ? '자동 중지' : '자동 채팅'}</span>
        </button>
        )}
        </div>
      </div>

      {/* Quick simulator buttons */}
      {showTools && (
      <div className="grid grid-cols-2 gap-2 px-4 py-2.5 border-b border-neutral-200 bg-white">
        <button
          type="button"
          onClick={() => onSimulateJoinBurst(5)}
          className={`flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            activeStep === 1
              ? 'bg-neutral-50 text-[#800020] hover:bg-neutral-100 border border-[#800020]/60'
              : 'bg-white text-neutral-700 hover:text-[#800020] border border-neutral-200'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>랜덤 참여 +5명</span>
        </button>
        <button
          type="button"
          onClick={() => onSimulateNumberBurst(5)}
          className={`flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            activeStep === 2
              ? 'bg-neutral-50 text-[#800020] hover:bg-neutral-100 border border-[#800020]/60'
              : 'bg-white text-neutral-700 hover:text-[#800020] border border-neutral-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>숫자 채팅 ×5</span>
        </button>
      </div>
      )}

      {/* Chat feed */}
      <div
        ref={listRef}
        className="h-40 overflow-y-auto px-4 py-2 space-y-1.5 text-xs bg-white"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-neutral-400 gap-1">
            <p>수신된 채팅이 없습니다.</p>
            <p className="text-[11px]">위 버튼으로 가상 시청자 채팅을 생성해 보세요.</p>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="leading-relaxed break-words flex items-baseline gap-1.5">
              <span className="text-[10px] text-neutral-400 tabular-nums shrink-0">
                {formatTime(msg.timestamp)}
              </span>
              <span className="font-semibold text-[#800020] shrink-0">{msg.nickname}</span>
              <span className="text-neutral-800">{msg.message}</span>
              {msg.metaTag && (
                <span className="text-[11px] font-semibold text-[#6B0F1A] shrink-0">
                  · {msg.metaTag}
                </span>
              )}
            </div>
          ))
        )}
      </div>

      {/* Manual chat injection form */}
      {showTools && (
      <form onSubmit={handleSubmit} className="p-3 border-t border-neutral-200 space-y-2 bg-neutral-50">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="닉네임"
            aria-label="가상 시청자 닉네임"
            className="w-24 px-2.5 py-1.5 text-xs rounded-md bg-white border border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#800020]"
          />
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={activeStep === 1 ? `${joinKeyword || '!참여'} 입력` : `${minNumber}~${maxNumber} 숫자 입력`}
            aria-label="가상 채팅 메시지"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md bg-white border border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#800020]"
          />
          <button
            type="submit"
            className="px-2.5 py-1.5 rounded-md bg-white hover:bg-neutral-100 border border-[#800020]/60 text-[#800020] transition-colors shrink-0 cursor-pointer"
            title="채팅 전송"
            aria-label="채팅 전송"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-neutral-500">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSendManualMessage(nickname, joinKeyword || '!참여')}
              className="hover:text-[#800020] underline underline-offset-2 cursor-pointer"
            >
              {joinKeyword || '!참여'} 보내기
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleQuickNumber}
              className="hover:text-[#800020] underline underline-offset-2 cursor-pointer"
            >
              랜덤 숫자 보내기
            </button>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              className="text-neutral-500 hover:text-[#800020] cursor-pointer"
            >
              로그 비우기
            </button>
          )}
        </div>
      </form>
      )}
    </section>
  );
};
