import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Sparkles, Volume2, X } from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
  timestamp: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  aiConfigured: boolean | null;
  buildContext: () => unknown;
  queuedPrompt?: { question: string; extraContext?: unknown; nonce: number } | null;
  micSupported: boolean;
  micActive: boolean;
  onStartVoice: (onText: (t: string) => void) => void;
  onStopVoice: () => void;
  audioSupported: boolean;
  onSpeak: (text: string, force?: boolean) => void;
}

const EXAMPLE_QUESTIONS = [
  'Are there any known hazards on my current route?',
  'What should I watch out for at upcoming junctions?',
  'Why does my route show unassessed right now?',
  'How does Live Guardian protect my privacy?',
  'What precautions should I take on unfamiliar rural roads?',
];

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  open,
  onClose,
  aiConfigured,
  buildContext,
  queuedPrompt,
  micSupported,
  micActive,
  onStartVoice,
  onStopVoice,
  audioSupported,
  onSpeak,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const lastNonceRef = useRef<number>(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  useEffect(() => {
    if (!open && micActive) onStopVoice();
  }, [open, micActive, onStopVoice]);

  const sendQuestion = async (question: string, extraContext?: unknown) => {
    const trimmed = question.trim();
    if (!trimmed || busy) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);

    try {
      const resp = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'driver',
          question: trimmed,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          context: extraContext
            ? { drivingContext: buildContext(), details: extraContext }
            : buildContext(),
        }),
      });
      const data = (await resp.json()) as { answer?: string; message?: string };
      const answerText = data.answer;
      if (!resp.ok || !answerText) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: data.message || 'The driving assistant is temporarily unavailable.',
            error: true,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: answerText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: 'Could not reach the assistant right now. Navigation and safety alerts continue working normally.',
          error: true,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (queuedPrompt && queuedPrompt.nonce !== lastNonceRef.current) {
      lastNonceRef.current = queuedPrompt.nonce;
      void sendQuestion(queuedPrompt.question, queuedPrompt.extraContext);
    }
  }, [queuedPrompt]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 w-full max-w-md h-full bg-[#1B1D1F] border-l border-[#313438] shadow-2xl flex flex-col"
        aria-label="Driving Assistant"
      >
        <div className="px-5 py-4 border-b border-[#2E3135] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F5D500] text-[#101112]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold text-[#F4F4F0] truncate">
                RoadShield Assistant
              </div>
              <div className="text-[11px] text-[#969B9A]">
                Only use while safely parked
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#969B9A] hover:text-[#F4F4F0] hover:bg-[#2A2D31] rounded"
            aria-label="Close assistant"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {aiConfigured === false && (
          <div className="mx-4 mt-3 px-3 py-2.5 rounded-md bg-[#222426] border border-[#383C40] text-xs text-[#969B9A]">
            The assistant is temporarily unavailable. Navigation, road advisories, and Live Guardian continue working normally.
          </div>
        )}

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 text-xs">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="bg-[#222426] border border-[#313438] rounded-md p-3.5 text-[#D4D6D4] leading-relaxed">
                Ask about your current route, upcoming junctions, road hazard availability, vehicle conflict warnings, or driving precautions.
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#969B9A]">Quick questions</div>
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendQuestion(q)}
                    className="w-full text-left px-3 py-2.5 rounded-md bg-[#222426] border border-[#313438] text-[#F4F4F0] hover:border-[#F5D500]/50 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-lg p-3 leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#F5D500] text-[#101112] ml-8 font-medium'
                  : m.error
                  ? 'bg-[#E05252]/12 border border-[#E05252]/40 text-[#F4F4F0] mr-4'
                  : 'bg-[#222426] border border-[#313438] text-[#F4F4F0] mr-4'
              }`}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>
              <div
                className={`mt-1.5 text-[10px] flex items-center justify-between gap-2 ${
                  m.role === 'user' ? 'text-[#101112]/70' : 'text-[#969B9A]'
                }`}
              >
                <span>{m.timestamp}</span>
                {m.role === 'assistant' && !m.error && audioSupported && (
                  <button
                    type="button"
                    onClick={() => onSpeak(m.text, true)}
                    className="inline-flex items-center gap-1 text-[#F5D500] hover:underline"
                    aria-label="Read answer aloud"
                  >
                    <Volume2 className="h-3 w-3" />
                    <span>Listen</span>
                  </button>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="bg-[#222426] border border-[#313438] rounded-lg p-3 mr-8 text-[#969B9A] animate-pulse">
              Checking your current road information…
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (micActive) onStopVoice();
            void sendQuestion(input);
          }}
          className="p-4 border-t border-[#2E3135] bg-[#16181A] space-y-2"
        >
          {micActive && (
            <div className="text-[11px] text-[#E05252] flex items-center gap-1.5">
              <Mic className="h-3.5 w-3.5 animate-pulse" />
              <span>Listening for your question…</span>
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your route or road safety…"
              className="flex-1 h-9 px-3 text-xs bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0] placeholder:text-[#6E7375]"
              aria-label="Ask RoadShield Assistant"
            />
            {micSupported && (
              <button
                type="button"
                onClick={() => {
                  if (micActive) onStopVoice();
                  else onStartVoice((spoken) => setInput(spoken));
                }}
                className={`h-9 w-9 shrink-0 flex items-center justify-center rounded-md border ${
                  micActive
                    ? 'bg-[#E05252]/20 border-[#E05252] text-[#E05252]'
                    : 'bg-[#222426] border-[#383C40] text-[#F5D500]'
                }`}
                aria-label={micActive ? 'Stop listening' : 'Speak question'}
              >
                <Mic className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="h-9 w-9 shrink-0 flex items-center justify-center rounded-md bg-[#F5D500] text-[#101112] hover:bg-[#D9B900] disabled:opacity-40"
              aria-label="Send question"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <div className="text-[10px] text-[#969B9A]">
            Advisory information only. Always follow official road signage.
          </div>
        </form>
      </aside>
    </div>
  );
};
