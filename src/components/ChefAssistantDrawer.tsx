import { useEffect, useRef, useState } from 'react';
import { Brain, Send, Sparkles, X } from 'lucide-react';
import type { ChatMessage, MenuItem } from '../types/pizzeria';

interface ChefAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  visibleMenu: MenuItem[];
}

const INITIAL_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'model',
  text: 'Ciao, sono Marco, il Maestro Fornaio e Pizzaiolo di Panificio Morrone Cosimo. Posso consigliarti le nostre pizze, suggerirti aggiunte o modifiche agli ingredienti e aiutarti con eventuali allergie.',
  timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }),
};

const QUICK_PROMPTS = [
  'Consigliami una pizza senza lattosio',
  'Cosa aggiungo sulla Pizza Diavola?',
  'Menu per 4 persone dal listino',
];

export function ChefAssistantDrawer({
  isOpen,
  onClose,
  visibleMenu,
}: ChefAssistantDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState('');
  const [highThinking, setHighThinking] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isLoading) return;

    const userTurn: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }),
    };

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userTurn]);
    setInput('');
    setErrorMsg('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          highThinking,
          menuContext: visibleMenu.map((item) => ({
            name: item.name,
            category: item.category,
            price: item.price,
            priceUnit: item.priceUnit,
            variants: item.variants,
            description: item.description,
            allergens: item.allergens,
          })),
        }),
      });

      const data = (await response.json()) as {
        reply?: string;
        modelUsed?: string;
        highThinking?: boolean;
        error?: string;
      };

      if (!response.ok || !data.reply) {
        throw new Error(data.error || 'Impossibile ottenere una risposta in questo momento.');
      }

      const modelTurn: ChatMessage = {
        id: `model-${Date.now()}`,
        role: 'model',
        text: data.reply,
        modelUsed: data.modelUsed,
        highThinking: data.highThinking,
        timestamp: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, modelTurn]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Errore di connessione con il server.';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-zinc-950/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chef-chat-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md bg-white h-full border-l border-zinc-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <h2 id="chef-chat-title" className="font-display text-lg font-semibold text-zinc-900">
              Assistente Chef &amp; Sommelier
            </h2>
            <p className="text-xs text-zinc-500">
              Consigli su abbinamenti, allergeni e personalizzazioni
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi assistente"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Thinking Mode Toggle Bar */}
        <div className="px-5 py-2.5 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-zinc-700">
            <Brain className="w-4 h-4 text-red-700 shrink-0" />
            <span className="font-medium">Ragionamento avanzato</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={highThinking}
            onClick={() => setHighThinking((v) => !v)}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              highThinking
                ? 'bg-zinc-900 text-white'
                : 'bg-white border border-zinc-300 text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {highThinking ? 'Attivo (Profondo)' : 'Rapido'}
          </button>
        </div>

        {/* Scrollable Thread */}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                  msg.role === 'user'
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100 text-zinc-800 border border-zinc-200/70'
                }`}
              >
                {msg.text}
              </div>
              <span className="text-[11px] text-zinc-400 mt-1 px-1">
                {msg.role === 'user' ? 'Tu' : 'Chef Marco'} · {msg.timestamp}
                {msg.highThinking ? ' · Analisi approfondita' : ''}
              </span>
            </div>
          ))}

          {isLoading && (
            <div className="flex items-start">
              <div className="bg-zinc-100 border border-zinc-200/70 rounded-xl px-4 py-3 text-xs text-zinc-600 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-red-700 animate-spin" />
                <span>
                  {highThinking
                    ? 'Sto valutando il menu e gli abbinamenti...'
                    : 'Sto scrivendo la risposta...'}
                </span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Quick Prompts */}
        <div className="px-5 py-2.5 border-t border-zinc-200 flex items-center gap-2 overflow-x-auto">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isLoading}
              onClick={() => void sendMessage(prompt)}
              className="text-xs px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-zinc-200 bg-white flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Chiedi su allergie, impasti, vini o menu..."
            disabled={isLoading}
            className="flex-1 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none focus:ring-1 focus:ring-red-700 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            aria-label="Invia messaggio"
            className="w-11 h-11 rounded-lg bg-red-700 hover:bg-red-800 disabled:bg-zinc-300 text-white flex items-center justify-center transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
