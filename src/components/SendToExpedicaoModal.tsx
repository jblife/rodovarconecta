import React, { useState } from 'react';
import { UnitUnavailableBadge } from './UnitUnavailableBadge';
import { ArrowRight, CalendarClock, Check, MapPin, Package, Send, Users, Wallet, X } from 'lucide-react';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import type { FreightOperatorOption } from '../lib/serverApi';

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

function OperatorAvatar({ op, size = 52 }: { op: FreightOperatorOption; size?: number }) {
  const [failed, setFailed] = useState(false);
  const hasPhoto = Boolean(op.avatar) && !op.avatar.includes('default-avatar') && !failed;
  return hasPhoto ? (
    <img src={op.avatar} alt="" onError={() => setFailed(true)} className="rounded-full object-cover ring-2 ring-white shadow" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full grid place-items-center bg-gradient-to-br from-[#1f2937] to-[#0b1220] text-[#FFD400] font-black ring-2 ring-white shadow" style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {initials(op.name) || '?'}
    </span>
  );
}

export interface SendToExpedicaoModalProps {
  freight: {
    protocol: string;
    cliente: string;
    empresaMarca?: string;
    origemCidadeUf: string;
    destinoCidadeUf: string;
    enderecoColeta?: string;
    tipoCarga?: string;
    dataColetaLabel: string;
    valorLabel: string;
    camposPendentesExpedicao?: string[];
    unidadeOperacional?: string;
  };
  operators: FreightOperatorOption[];
  /** Quem está enviando: se também tem a Expedição liberada (papel duplo), aparece primeiro como "Você". */
  currentUserId?: string;
  selected: string;
  onSelect: (id: string) => void;
  sending: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

/** Confirmação premium: o Comercial escolhe com um toque quem da Expedição recebe o frete. */
export function SendToExpedicaoModal({ freight, operators, currentUserId, selected, onSelect, sending, onClose, onSubmit }: SendToExpedicaoModalProps) {
  const chosen = operators.find((o) => o.id === selected);
  const self = currentUserId ? operators.find((o) => o.id === currentUserId) : undefined;
  const ordered = self ? [self, ...operators.filter((o) => o.id !== self.id)] : operators;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <form
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Enviar ${freight.protocol} à Expedição`}
        className="bg-white rounded-3xl w-full max-w-2xl max-h-[94dvh] flex flex-col overflow-hidden shadow-[0_30px_80px_-20px_rgba(0,0,0,.6)]"
      >
        {/* Cabeçalho com a marca do frete */}
        <div className="relative px-6 pt-5 pb-5 text-white bg-[radial-gradient(circle_at_85%_10%,rgba(255,212,0,.25),transparent_45%),linear-gradient(120deg,#0b1220,#18233a)]">
          <button type="button" onClick={onClose} aria-label="Fechar" className="absolute top-4 right-4 w-9 h-9 grid place-items-center rounded-xl bg-white/10 hover:bg-white/20">
            <X size={18} />
          </button>
          <div className="flex items-center gap-4 pr-10">
            <div className="shrink-0 rounded-2xl bg-white px-3 py-2 shadow-lg">
              <CarrierBrandLogo brand={(freight.empresaMarca as any) || 'RODOVAR'} size="md" />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold tracking-[.14em] uppercase text-[#FFD400]">
                <Check size={12} /> Contratação confirmada
              </span>
              <h3 className="text-xl font-black tracking-tight leading-tight">Enviar {freight.protocol} à Expedição</h3>
              <UnitUnavailableBadge unit={freight.unidadeOperacional} compact className="mt-1" />
              <p className="text-sm text-slate-300 truncate">{freight.cliente}</p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 text-sm font-bold">
            <MapPin size={15} className="text-[#FFD400] shrink-0" />
            <span className="truncate">{freight.origemCidadeUf}</span>
            <ArrowRight size={15} className="text-slate-400 shrink-0" />
            <span className="truncate">{freight.destinoCidadeUf}</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Resumo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1"><CalendarClock size={12} /> Coleta</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5">{freight.dataColetaLabel}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1"><Package size={12} /> Material</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5 truncate">{freight.tipoCarga || '—'}</p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center gap-1"><Wallet size={12} /> Valor com o cliente</p>
              <p className="text-sm font-black text-emerald-800 mt-0.5">{freight.valorLabel}</p>
            </div>
          </div>
          {freight.enderecoColeta && <p className="text-xs text-slate-600 -mt-2"><strong>Endereço de coleta:</strong> {freight.enderecoColeta}</p>}

          {/* Quem recebe */}
          <div>
            <p className="text-sm font-extrabold text-slate-900 mb-1">Para quem vai na Expedição?</p>
            <p className="text-xs text-slate-500 mb-3">Toque em uma pessoa ou deixe na fila para qualquer um assumir.</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => onSelect('FILA_DISPONIVEL')}
                aria-pressed={selected === 'FILA_DISPONIVEL'}
                className={`relative flex flex-col items-center text-center gap-1.5 rounded-2xl border-2 p-3 transition ${selected === 'FILA_DISPONIVEL' ? 'border-[#E9BE00] bg-[#FFFBEA] shadow-[0_0_0_4px_rgba(255,212,0,.2)]' : 'border-slate-200 hover:border-slate-300 bg-white'}`}
              >
                <span className="w-[52px] h-[52px] rounded-full grid place-items-center bg-slate-100 text-slate-600 ring-2 ring-white shadow"><Users size={22} /></span>
                <span className="text-[13px] font-extrabold text-slate-900 leading-tight">Fila da Expedição</span>
                <span className="text-[11px] text-slate-500 leading-tight">Qualquer pessoa autorizada assume</span>
                {selected === 'FILA_DISPONIVEL' && <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#FFD400] grid place-items-center"><Check size={12} /></span>}
              </button>
              {ordered.map((op) => {
                const active = selected === op.id;
                const isSelf = op.id === self?.id;
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => onSelect(op.id)}
                    aria-pressed={active}
                    className={`relative flex flex-col items-center text-center gap-1.5 rounded-2xl border-2 p-3 transition ${active ? 'border-[#E9BE00] bg-[#FFFBEA] shadow-[0_0_0_4px_rgba(255,212,0,.2)]' : 'border-slate-200 hover:border-slate-300 bg-white'}`}
                  >
                    <OperatorAvatar op={op} />
                    <span className="text-[13px] font-extrabold text-slate-900 leading-tight line-clamp-2">{op.name}</span>
                    <span className="text-[11px] text-slate-500 leading-tight line-clamp-1">{isSelf ? 'Você · Comercial + Expedição' : op.roleTitle || op.department}</span>
                    {isSelf && <span className="absolute top-2 left-2 rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-black uppercase text-[#FFD400]">Você</span>}
                    {active && <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#FFD400] grid place-items-center"><Check size={12} /></span>}
                  </button>
                );
              })}
            </div>
          </div>

          {freight.camposPendentesExpedicao && freight.camposPendentesExpedicao.length > 0 && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950">
              <p className="font-extrabold mb-1">A Expedição vai completar:</p>
              <div className="flex flex-wrap gap-1.5">
                {freight.camposPendentesExpedicao.map((c, i) => (
                  <span key={i} className="rounded-full bg-white border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold">{c}</span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <p className="text-xs text-slate-600 mr-auto">
            Vai para: <strong className="text-slate-900">{chosen ? (chosen.id === self?.id ? 'você mesmo(a)' : chosen.name) : 'Fila da Expedição'}</strong>
            {chosen && chosen.id === self?.id && <span className="block text-[11px] text-slate-500">Depois de enviar, a Expedição abre para você continuar até o Financeiro.</span>}
          </p>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={sending}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-b from-[#FFE033] to-[#FFD000] border border-[#E9BE00] text-slate-950 text-sm font-black flex items-center gap-2 shadow-[0_8px_20px_-10px_#d4a800] disabled:opacity-60"
          >
            <Send size={16} /> {sending ? 'Enviando…' : 'Confirmar e enviar'}
          </button>
        </div>
      </form>
    </div>
  );
}
