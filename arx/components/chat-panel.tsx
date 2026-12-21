'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, X } from 'lucide-react';
import { arxEmit } from '@/lib/bus';

interface ChatPanelProps {
  onClose: () => void;
  onSpeak: (text: string) => void;
  question?: string | null;
  onAsked?: () => void;
}

export default function ChatPanel({ onClose, onSpeak, question, onAsked }: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<{ role: 'you' | 'arx'; text: string }[]>([
    { role: 'arx', text: 'سلام، من ARX هستم. چطور می‌توانم کمکتان کنم؟' },
  ]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const shapeWords: [RegExp, 'sphere' | 'cube' | 'line' | 'circle' | 'square'][] = [
    [/کره|sphere|گوی/, 'sphere'], [/مکعب|cube/, 'cube'], [/خط|line/, 'line'],
    [/دایره|circle/, 'circle'], [/مربع|square/, 'square'],
  ];

  async function sendMessage(override?: string) {
    const userText = (override ?? input).trim();
    if (!userText) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'you', text: userText }]);

    if(/blueprint|بلوپرینت|مدار چاپی|pcb|معماری سیستم|کارگاه|بلندر|blender|craft/i.test(userText)){
      arxEmit({type:'studio',tool:/بلندر|blender|craft|کارگاه/i.test(userText)?'creative':/مدار|pcb/i.test(userText)?'electronics':/سیستم/.test(userText)?'systems':'mechanical'});return;
    }
    // Shape requests are rendered instantly in the shared 3D board.
    const shape = shapeWords.find(([re]) => re.test(userText))?.[1];
    if (shape) {
      arxEmit({ type: 'shape', shape });
      setMessages((prev) => [...prev, { role: 'arx', text: `شکل ${shape} در صحنه سه بعدی ایجاد شد.` }]);
      onSpeak(`شکل ${shape} ایجاد شد`);
      return;
    }

    await ask(userText, true);
  }

  async function ask(userText: string, shown = false) {
    if (!shown) setMessages((prev) => [...prev, { role: 'you', text: userText }]);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userText }),
      });
      const data = await res.json();
      const text = data.text || (data.type === 'confirm' ? `نیاز به تایید: ${data.question}` : JSON.stringify(data));
      setMessages((prev) => [...prev, { role: 'arx', text }]);
      if (data.type === 'confirm') {
        arxEmit({ type: 'confirm', id: data.id, question: data.question, args: data.args });
      }
      if (data.text) onSpeak(data.text);
    } catch {
      setMessages((prev) => [...prev, { role: 'arx', text: 'خطا در ارتباط با سرویس.' }]);
    }
  }

  useEffect(() => {
    if (!question) return;
    onAsked?.();
    void ask(question);
  }, [question]);

  return (
    <div className="flex flex-col h-full bg-arx-panel/95 backdrop-blur-heavy border border-arx-line/60 shadow-2xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-arx-line/40 bg-arx-panel/80">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-arx-accent flex items-center justify-center text-[9px] text-white font-bold">
            A
          </div>
          <div>
            <div className="text-xs font-bold text-arx-text">ARX</div>
            <div className="text-[10px] text-arx-muted">دستیار هوشیار</div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-lg flex items-center justify-center bg-transparent text-arx-muted hover:bg-red-500/20 hover:text-red-400 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`max-w-[85%] p-3 rounded-xl rounded-tl-none ${
              msg.role === 'you'
                ? 'ml-auto bg-gradient-to-r from-arx-accent2 to-arx-accent text-white border-b-rgray-none'
                : 'mr-auto bg-arx-dark/40 border border-arx-line/30 text-arx-text'
            }`}
          >
            <div className="text-[10px] text-arx-muted mb-1 uppercase tracking-wider">
              {msg.role === 'you' ? 'شما' : 'ARX'}
            </div>
            <div data-air-text="" className="text-sm leading-relaxed">{msg.text}</div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-arx-line/40 bg-arx-panel/80 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {['یک کره قرمز بساز', 'مکعب آبی بساز', 'بلوپرینت','مدار چاپی','کارگاه Blender'].map((q) => (
            <button
              key={q}
              onClick={() => void sendMessage(q)}
              className="rounded-full border border-arx-line/40 bg-arx-dark/40 px-2.5 py-1 text-[10px] text-arx-muted transition-colors hover:border-arx-accent2/50 hover:text-arx-accent"
            >
              {q}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void sendMessage()}
            placeholder="پیام را بنویسید…"
            className="flex-1 rounded-xl border border-arx-line/40 bg-arx-dark/60 px-4 py-3 text-sm text-arx-text placeholder-arx-muted focus:border-arx-accent2 focus:outline-none focus:ring-1 focus:ring-arx-accent2/50"
          />
          <button
            data-air-manual="" onClick={() => void sendMessage()}
            className="rounded-xl bg-gradient-to-r from-arx-accent2 to-arx-accent px-5 py-3 font-medium text-white shadow-[0_0_15px_rgba(124,157,255,0.3)] transition-all hover:from-arx-accent hover:to-arx-accent2 hover:shadow-[0_0_25px_rgba(124,157,255,0.4)] disabled:opacity-50"
            disabled={!input.trim()}
          >
            <Send className="ml-1 h-4 w-4" /> ارسال
          </button>
        </div>
      </div>
    </div>
  );
}
