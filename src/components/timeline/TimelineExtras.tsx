// Recursos do timeline moderno: @menções, frete marcado, prévias de vídeo e o selo do Rodovinho.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, PauseCircle, Search, Sparkles, Truck, X } from 'lucide-react';
import type { SocialFreightRef } from '../../types';
import { apiFetchFreightOptions, apiFetchMentionOptions, type MentionOption } from '../../lib/serverApi';

export const RODOVINHO_ID = 'rodovinho';
export const RODOVINHO_IMG = '/assets/rodovinho/rodovinho.webp';
export const RODOVINHO_AVATAR = '/assets/rodovinho/rodovinho-avatar.webp';
const first = (n: string) => String(n || '').trim().split(/\s+/)[0];

let cache: Promise<MentionOption[]> | null = null;
export function useMentionOptions() {
  const [people, setPeople] = useState<MentionOption[]>([]);
  useEffect(() => {
    cache ||= apiFetchMentionOptions();
    let on = true;
    void cache.then((p) => on && setPeople(p));
    return () => {
      on = false;
    };
  }, []);
  return people;
}

type FieldProps = {
  value: string;
  onChange: (v: string) => void;
  onMention: (id: string) => void;
  people: MentionOption[];
  as?: 'textarea' | 'input';
  inputRef?: React.Ref<any>;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement> & React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>;

/** Campo de texto com sugestão de pessoas ao digitar "@". */
export function MentionField({ value, onChange, onMention, people, as = 'textarea', inputRef, onKeyDown, ...rest }: FieldProps) {
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const local = useRef<any>(null);
  const setRef = (el: any) => {
    local.current = el;
    if (typeof inputRef === 'function') inputRef(el);
    else if (inputRef && typeof inputRef === 'object') (inputRef as any).current = el;
  };
  const matches = useMemo(() => {
    if (query === null) return [];
    const q = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return people.filter((p) => p.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q)).slice(0, 7);
  }, [people, query]);

  const detect = (text: string, caret: number) => {
    const m = /(^|\s)@([\p{L}\d._-]{0,30})$/u.exec(text.slice(0, caret));
    setQuery(m ? m[2] : null);
    setActive(0);
  };
  const choose = (p: MentionOption) => {
    const el = local.current as HTMLTextAreaElement | HTMLInputElement | null;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([\p{L}\d._-]{0,30})$/u, `@${first(p.name)} `);
    const next = before + value.slice(caret);
    onChange(next);
    onMention(p.id);
    setQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };
  const common = {
    ...rest,
    ref: setRef,
    value,
    onChange: (e: any) => {
      onChange(e.target.value);
      detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
    },
    onKeyDown: (e: any) => {
      if (matches.length) {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % matches.length); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(matches[active]); return; }
        if (e.key === 'Escape') { e.preventDefault(); setQuery(null); return; }
      }
      onKeyDown?.(e);
    },
    onBlur: () => window.setTimeout(() => setQuery(null), 150),
  };
  return (
    <div className="relative w-full">
      {as === 'input' ? <input type="text" {...(common as any)} /> : <textarea {...(common as any)} />}
      {matches.length > 0 && (
        <ul role="listbox" aria-label="Marcar pessoa" className="absolute left-0 top-full mt-1 z-50 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-gray-200 shadow-xl p-1">
          {matches.map((p, i) => (
            <li key={p.id}>
              <button type="button" role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); choose(p); }} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left ${i === active ? 'bg-amber-50' : 'hover:bg-gray-50'}`}>
                <img src={p.avatar} alt="" className={`w-7 h-7 rounded-full object-cover ${p.bot ? 'bg-[#FFD400]' : ''}`} />
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#080B0D] truncate">{p.name}{p.bot && <span className="ml-1 text-[9px] px-1.5 py-0.5 rounded-full bg-[#080B0D] text-[#FFD400]">IA</span>}</span>
                  <span className="block text-[10.5px] text-gray-500 truncate">{p.bot ? 'Pergunte sobre fretes, pessoas e mais' : [p.role, p.department].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Destaca @menções no texto. */
export function highlightMentions(text: string): React.ReactNode[] {
  return String(text || '').split(/(@[\p{L}\d._-]{2,30})/u).map((part, i) =>
    part.startsWith('@') ? (
      <strong key={i} className={`font-extrabold ${/^@rodovinho$/i.test(part) ? 'text-amber-700' : 'text-blue-700'}`}>{part}</strong>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

const ESTADO: Record<SocialFreightRef['estado'], { label: string; cls: string }> = {
  ATIVO: { label: 'Ativo', cls: 'bg-emerald-100 text-emerald-800' },
  PARADO: { label: 'Parado', cls: 'bg-red-100 text-red-700' },
  ENCERRADO: { label: 'Encerrado', cls: 'bg-gray-100 text-gray-600' },
};

/** Cartão do frete marcado na publicação. */
export function FreightCard({ f, onRemove }: { f: SocialFreightRef; onRemove?: () => void }) {
  const st = ESTADO[f.estado] || ESTADO.ATIVO;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-gradient-to-r from-[#0B1015] to-[#1E2833] text-white p-3">
      <span className="w-9 h-9 rounded-lg bg-[#FFD400] text-[#080B0D] grid place-items-center shrink-0"><Truck className="w-5 h-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-black flex flex-wrap items-center gap-1.5">
          Frete {f.protocol}
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${st.cls}`}>{f.estado === 'PARADO' && <PauseCircle className="inline w-3 h-3 mr-0.5" />}{st.label}</span>
        </p>
        <p className="text-[11.5px] text-slate-300 truncate">{f.cliente} · <MapPin className="inline w-3 h-3" /> {f.origem} → {f.destino}</p>
        <p className="text-[11px] text-slate-400 truncate">{f.status}{f.motorista ? ` · ${f.motorista}` : ''}{f.placa ? ` · ${f.placa}` : ''}{f.previsao ? ` · previsão ${f.previsao.split('-').reverse().join('/')}` : ''}</p>
      </div>
      {onRemove && <button type="button" onClick={onRemove} aria-label="Remover frete" className="text-slate-300 hover:text-white"><X className="w-4 h-4" /></button>}
    </div>
  );
}

/** Botão + janela para escolher um frete ativo ou parado. */
export function FreightPickerButton({ onPick }: { onPick: (f: SocialFreightRef) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('');
  const [list, setList] = useState<SocialFreightRef[] | null>(null);
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => void apiFetchFreightOptions(q, estado).then(setList), 200);
    return () => window.clearTimeout(t);
  }, [open, q, estado]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="px-3 py-1.5 rounded-lg hover:bg-gray-100 text-xs font-bold text-gray-600 flex items-center gap-1.5 transition cursor-pointer">
        <Truck className="w-4 h-4 text-emerald-600" />
        <span>Frete</span>
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[120] bg-black/45 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Marcar frete" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div className="bg-white rounded-2xl w-full max-w-lg p-4 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold flex items-center gap-1.5"><Truck size={16} /> Marcar um frete na publicação</h3>
                <button type="button" onClick={() => setOpen(false)} aria-label="Fechar"><X className="w-5 h-5 text-gray-400" /></button>
              </div>
              <div className="flex gap-2">
                <label className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-gray-50">
                  <Search className="w-4 h-4 text-gray-400" />
                  <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Protocolo, cliente, motorista, placa, destino…" className="w-full bg-transparent text-xs focus:outline-none" />
                </label>
                {[['', 'Todos'], ['ATIVO', 'Ativos'], ['PARADO', 'Parados']].map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={estado === v} onClick={() => setEstado(v)} className={`px-2.5 rounded-xl text-[11px] font-black border ${estado === v ? 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]' : 'bg-white border-gray-200 text-gray-600'}`}>{l}</button>
                ))}
              </div>
              <div className="max-h-80 overflow-y-auto space-y-2">
                {list === null && <p className="text-xs text-gray-400 text-center py-4">Carregando fretes…</p>}
                {list?.length === 0 && <p className="text-xs text-gray-400 text-center py-4">Nenhum frete ativo ou parado encontrado.</p>}
                {list?.map((f) => (
                  <button key={f.id} type="button" className="w-full text-left hover:opacity-90" onClick={() => { onPick(f); setOpen(false); }}>
                    <FreightCard f={f} />
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

/** Prévia de vídeo/link: YouTube (inclui Shorts), Vimeo, MP4/WebM e cartões para redes sociais. */
export function LinkPreview({ url }: { url: string }) {
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d{6,})/);
  if (yt) {
    return <YouTubeLite id={yt[1]} short={/shorts\//.test(url)} />;
  }
  if (vimeo) {
    return (
      <div className="rounded-xl overflow-hidden border border-gray-200 bg-black aspect-video max-h-80">
        <iframe src={`https://player.vimeo.com/video/${vimeo[1]}`} title="Vídeo do Vimeo" className="w-full h-full border-0" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen loading="lazy" />
      </div>
    );
  }
  if (/\.(mp4|webm|mov)(\?|#|$)/i.test(url)) {
    return <video src={url} controls preload="metadata" playsInline className="w-full max-h-96 rounded-xl border border-gray-200 bg-black" />;
  }
  const kind = /instagram\.com/.test(url) ? ['📷', 'Publicação do Instagram'] : /tiktok\.com/.test(url) ? ['🎵', 'Vídeo do TikTok'] : /kwai\./.test(url) ? ['⚡', 'Vídeo do Kwai'] : /facebook\.com|fb\.watch/.test(url) ? ['📘', 'Publicação do Facebook'] : /linkedin\.com/.test(url) ? ['💼', 'Publicação do LinkedIn'] : ['🔗', 'Link externo'];
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    /* mantém a URL */
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-3 bg-gray-50 hover:bg-gray-100 rounded-xl border border-gray-200/80 transition group">
      <div className="w-10 h-10 rounded-lg bg-[#15191D] text-[#FFD400] flex items-center justify-center shrink-0 text-sm">{kind[0]}</div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-gray-900 truncate group-hover:text-blue-600">{kind[1]} · {host}</p>
        <p className="text-[11px] text-gray-500 truncate mt-0.5">{url}</p>
      </div>
    </a>
  );
}

/** Miniatura leve do YouTube: só carrega o player ao tocar (página mais rápida). */
function YouTubeLite({ id, short }: { id: string; short?: boolean }) {
  const [play, setPlay] = useState(false);
  return (
    <div className={`relative rounded-xl overflow-hidden border border-gray-200 bg-black ${short ? 'aspect-[9/16] max-h-[28rem] mx-auto' : 'aspect-video max-h-80'}`}>
      {play ? (
        <iframe src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`} title="Vídeo do YouTube" className="w-full h-full border-0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
      ) : (
        <button type="button" onClick={() => setPlay(true)} className="group w-full h-full" aria-label="Assistir vídeo">
          <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition" />
          <span className="absolute inset-0 grid place-items-center">
            <span className="w-16 h-11 rounded-2xl bg-red-600 grid place-items-center shadow-xl group-hover:scale-105 transition">
              <span className="ml-1 w-0 h-0 border-y-[9px] border-y-transparent border-l-[15px] border-l-white" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

/** Selo do Rodovinho nas publicações e comentários dele. */
export function RodovinhoBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-black px-1.5 py-0.5 rounded-full bg-[#080B0D] text-[#FFD400]" title="Rodovinho, o mascote da RODOVAR com inteligência artificial">
      <Sparkles className="w-3 h-3" /> Mascote · IA
    </span>
  );
}

/** Card de boas-vindas do Rodovinho no topo do timeline (ensina a usar @Rodovinho). */
export function RodovinhoTip({ onAsk }: { onAsk: (text: string) => void }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem('rodovinho-tip-hidden') === '1');
  if (hidden) return null;
  const ask = ['@Rodovinho como está a operação hoje?', '@Rodovinho quais fretes estão atrasados?', '@Rodovinho me dá um conselho'];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-r from-[#fff8d6] via-white to-white p-4 pr-28 sm:pr-36">
      <img src={RODOVINHO_IMG} alt="Rodovinho, mascote da RODOVAR" className="pointer-events-none absolute right-2 top-7 bottom-2 w-24 sm:w-32 h-[calc(100%-2.25rem)] object-contain object-bottom drop-shadow-xl rodovinho-bob" />
      <button type="button" onClick={() => { localStorage.setItem('rodovinho-tip-hidden', '1'); setHidden(true); }} aria-label="Ocultar dica" className="absolute right-2 top-2 z-10 text-gray-400 hover:text-gray-700"><X className="w-4 h-4" /></button>
      <p className="text-[11px] font-black uppercase tracking-wider text-amber-700 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> Novo na linha do tempo</p>
      <h4 className="text-sm font-black text-[#080B0D] mt-0.5">Oi, eu sou o Rodovinho! 🛞</h4>
      <p className="text-xs text-gray-600 mt-1 max-w-md">Me marque com <b>@Rodovinho</b> e pergunte sobre um frete (marque o frete ou escreva o protocolo), pessoas da equipe ou a operação. Também passo aqui para dar bom dia e comemorar as datas especiais!</p>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {ask.map((a) => (
          <button key={a} type="button" onClick={() => onAsk(a)} className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white border border-amber-200 hover:bg-amber-50 text-amber-900">{a.replace('@Rodovinho ', '')}</button>
        ))}
      </div>
    </div>
  );
}
