// Figurinhas animadas da RODOVAR (SVG + CSS, sem GIF externo) e o painel de figurinhas e emojis do chat.
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { RODOVAR_STICKERS, TRANSPORT_EMOJIS, type StickerDef } from '../../lib/rodovarStickers';
import './RodovarStickers.css';

const AMBER = '#f59e0b';
const INK = '#111827';

function Truck({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="4" y="22" width="58" height="34" rx="4" fill={AMBER} />
      <text x="33" y="44" textAnchor="middle" fontSize="9" fontWeight="900" fill={INK} fontFamily="Arial, sans-serif">RODOVAR</text>
      <path d="M62 30h18l12 14v12H62z" fill={INK} />
      <path d="M67 34h11l8 9H67z" fill="#93c5fd" />
      <g className="rs-wheel" style={{ transformOrigin: '22px 58px' }}><circle cx="22" cy="58" r="8" fill={INK} /><circle cx="22" cy="58" r="3" fill="#e5e7eb" /><rect x="21" y="51" width="2" height="4" fill="#e5e7eb" /></g>
      <g className="rs-wheel" style={{ transformOrigin: '76px 58px' }}><circle cx="76" cy="58" r="8" fill={INK} /><circle cx="76" cy="58" r="3" fill="#e5e7eb" /><rect x="75" y="51" width="2" height="4" fill="#e5e7eb" /></g>
    </g>
  );
}

function Box({ x = 0, y = 0, s = 1 }: { x?: number; y?: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 10 L22 0 L44 10 L44 38 L22 48 L0 38 Z" fill="#d97706" />
      <path d="M0 10 L22 20 L44 10 L22 0 Z" fill="#fbbf24" />
      <path d="M22 20 V48" stroke="#92400e" strokeWidth="1.5" />
      <path d="M9 5.5 L31 15.5" stroke="#fde68a" strokeWidth="4" />
    </g>
  );
}

function Art({ id }: { id: string }) {
  switch (id) {
    case 'caminho':
      return (
        <>
          <rect x="0" y="86" width="120" height="10" fill="#374151" />
          <g className="rs-road"><rect x="0" y="90" width="14" height="2" fill="#fde68a" /><rect x="30" y="90" width="14" height="2" fill="#fde68a" /><rect x="60" y="90" width="14" height="2" fill="#fde68a" /><rect x="90" y="90" width="14" height="2" fill="#fde68a" /><rect x="120" y="90" width="14" height="2" fill="#fde68a" /></g>
          <g className="rs-drive"><Truck x={12} y={22} /></g>
          <g className="rs-puff"><circle cx="10" cy="74" r="4" fill="#d1d5db" /><circle cx="4" cy="70" r="3" fill="#e5e7eb" /></g>
        </>
      );
    case 'coletado':
      return (
        <>
          <Truck x={16} y={28} />
          <g className="rs-drop"><Box x={30} y={4} s={0.62} /></g>
        </>
      );
    case 'entregue':
      return (
        <>
          <Box x={30} y={30} s={1.05} />
          <g className="rs-pop" style={{ transformOrigin: '86px 30px' }}><circle cx="86" cy="30" r="17" fill="#16a34a" /><path d="M78 30l6 6 11-12" stroke="#fff" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>
        </>
      );
    case 'canhoto':
      return (
        <>
          <rect x="30" y="12" width="56" height="74" rx="5" fill="#fff" stroke="#d1d5db" strokeWidth="2" />
          {[26, 36, 46, 56].map((y) => <rect key={y} x="38" y={y} width={y === 56 ? 24 : 40} height="4" rx="2" fill="#e5e7eb" />)}
          <path d="M40 74c6-8 10 4 16-3s8 2 14-2" stroke="#1d4ed8" strokeWidth="2" fill="none" />
          <g className="rs-stamp" style={{ transformOrigin: '80px 62px' }}><rect x="62" y="52" width="40" height="20" rx="4" fill="none" stroke="#16a34a" strokeWidth="3" transform="rotate(-14 82 62)" /><text x="82" y="66" textAnchor="middle" fontSize="11" fontWeight="900" fill="#16a34a" transform="rotate(-14 82 62)" fontFamily="Arial, sans-serif">OK</text></g>
        </>
      );
    case 'pago':
      return (
        <>
          <rect x="18" y="40" width="70" height="40" rx="6" fill="#16a34a" />
          <rect x="24" y="46" width="58" height="28" rx="4" fill="none" stroke="#bbf7d0" strokeWidth="2" />
          <text x="53" y="66" textAnchor="middle" fontSize="16" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">R$</text>
          <g className="rs-coin"><circle cx="94" cy="34" r="13" fill={AMBER} stroke="#b45309" strokeWidth="2" /><text x="94" y="39" textAnchor="middle" fontSize="13" fontWeight="900" fill="#78350f" fontFamily="Arial, sans-serif">$</text></g>
        </>
      );
    case 'atraso':
      return (
        <g className="rs-shake" style={{ transformOrigin: '60px 52px' }}>
          <circle cx="60" cy="52" r="34" fill="#fff" stroke="#dc2626" strokeWidth="6" />
          <rect x="40" y="12" width="10" height="10" rx="2" fill="#dc2626" transform="rotate(-30 45 17)" />
          <rect x="70" y="12" width="10" height="10" rx="2" fill="#dc2626" transform="rotate(30 75 17)" />
          <g className="rs-hand" style={{ transformOrigin: '60px 52px' }}><rect x="58" y="28" width="4" height="26" rx="2" fill={INK} /></g>
          <rect x="58" y="50" width="18" height="4" rx="2" fill={INK} />
          <circle cx="60" cy="52" r="4" fill="#dc2626" />
        </g>
      );
    case 'abastecendo':
      return (
        <>
          <rect x="26" y="20" width="40" height="66" rx="5" fill="#dc2626" />
          <rect x="32" y="28" width="28" height="18" rx="2" fill="#fef3c7" />
          <text x="46" y="41" textAnchor="middle" fontSize="9" fontWeight="900" fill={INK} fontFamily="Arial, sans-serif">DIESEL</text>
          <path d="M66 36h10q8 0 8 8v24q0 6 6 6" stroke={INK} strokeWidth="4" fill="none" />
          <rect x="86" y="70" width="10" height="14" rx="2" fill={INK} />
          <g className="rs-drip"><path d="M91 88q-4 6 0 8q4-2 0-8z" fill={AMBER} /></g>
        </>
      );
    case 'chuva':
      return (
        <>
          <g className="rs-float"><ellipse cx="60" cy="34" rx="34" ry="16" fill="#9ca3af" /><circle cx="44" cy="28" r="14" fill="#9ca3af" /><circle cx="68" cy="22" r="16" fill="#9ca3af" /></g>
          {[36, 52, 68, 84].map((x, i) => <rect key={x} className="rs-rain" style={{ animationDelay: `${i * 0.18}s` }} x={x} y="54" width="3" height="10" rx="1.5" fill="#3b82f6" />)}
          <rect x="0" y="88" width="120" height="8" fill="#374151" />
        </>
      );
    case 'sem-sinal':
      return (
        <>
          <rect x="38" y="10" width="44" height="80" rx="8" fill={INK} />
          <rect x="43" y="18" width="34" height="58" rx="3" fill="#1f2937" />
          {[0, 1, 2, 3].map((i) => <rect key={i} className="rs-blink" style={{ animationDelay: `${i * 0.25}s` }} x={48 + i * 7} y={62 - i * 8} width="5" height={8 + i * 8} rx="1" fill={i === 0 ? '#ef4444' : '#4b5563'} />)}
        </>
      );
    case 'fiscalizacao':
      return (
        <>
          <rect x="57" y="56" width="6" height="36" fill="#6b7280" />
          <g className="rs-pop" style={{ transformOrigin: '60px 38px' }}>
            <path d="M47 14h26l18 18v26L73 76H47L29 58V32z" fill="#dc2626" stroke="#fff" strokeWidth="3" />
            <text x="60" y="50" textAnchor="middle" fontSize="15" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">PARE</text>
          </g>
        </>
      );
    case 'bom-dia':
      return (
        <>
          <g className="rs-rise"><circle cx="60" cy="62" r="22" fill={AMBER} />{[0, 45, 90, 135, 180].map((a) => <rect key={a} x="58" y="28" width="4" height="10" rx="2" fill="#fbbf24" transform={`rotate(${a - 90} 60 62)`} />)}</g>
          <path d="M0 70h120v26H0z" fill="#065f46" />
          <path d="M44 96L56 70h8l12 26z" fill="#374151" />
          <rect x="58.5" y="74" width="3" height="5" fill="#fde68a" /><rect x="58" y="84" width="4" height="7" fill="#fde68a" />
        </>
      );
    default:
      return null;
  }
}

/** Figurinha desenhada na conversa. */
export function RodovarSticker({ sticker, size = 132 }: { sticker: StickerDef; size?: number }) {
  const mascot = sticker.id.startsWith('rodovinho');
  return (
    <figure className={`rs-sticker rs-${sticker.id}`} style={{ width: size }} role="img" aria-label={`Figurinha: ${sticker.label}`}>
      {mascot ? (
        <div className="rs-mascot-wrap">
          <img src="/assets/rodovinho/rodovinho.webp" alt="" className="rs-mascot" draggable={false} />
          {sticker.id === 'rodovinho-valeu' && <span className="rs-hearts" aria-hidden="true"><i>❤</i><i>❤</i><i>❤</i></span>}
          {sticker.id === 'rodovinho-joia' && <span className="rs-thumb" aria-hidden="true">👍</span>}
        </div>
      ) : (
        <svg viewBox="0 0 120 100" className="rs-svg" aria-hidden="true">
          <Art id={sticker.id} />
        </svg>
      )}
      <figcaption className="rs-caption">{sticker.label}</figcaption>
    </figure>
  );
}

/** Painel do chat: figurinhas RODOVAR e emojis de transporte. */
export function StickerPicker({ onSticker, onEmoji, onClose }: { onSticker: (s: StickerDef) => void; onEmoji: (e: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'fig' | 'emoji'>('fig');
  return (
    <div className="chat-pop rs-pop-panel" role="dialog" aria-label="Figurinhas e emojis">
      <div className="chat-pop-head">
        <div className="rs-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'fig'} className={tab === 'fig' ? 'is-on' : ''} onClick={() => setTab('fig')}>Figurinhas RODOVAR</button>
          <button type="button" role="tab" aria-selected={tab === 'emoji'} className={tab === 'emoji' ? 'is-on' : ''} onClick={() => setTab('emoji')}>Emojis</button>
        </div>
        <button type="button" className="chat-icon-btn" onClick={onClose} aria-label="Fechar">
          <X size={16} />
        </button>
      </div>
      {tab === 'fig' ? (
        <div className="rs-grid">
          {RODOVAR_STICKERS.map((s) => (
            <button key={s.id} type="button" className="rs-pick" onClick={() => onSticker(s)} title={`Enviar: ${s.label}`}>
              <RodovarSticker sticker={s} size={84} />
            </button>
          ))}
        </div>
      ) : (
        <div className="rs-emojis">
          {TRANSPORT_EMOJIS.map((g) => (
            <div key={g.title}>
              <span className="chat-quick-title">{g.title}</span>
              <div className="rs-emoji-row">
                {g.items.map((e) => (
                  <button key={e} type="button" onClick={() => onEmoji(e)} aria-label={`Inserir ${e}`}>{e}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
