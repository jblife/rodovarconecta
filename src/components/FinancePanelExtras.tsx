import React, { useState } from 'react';
import { UnitUnavailableBadge } from './UnitUnavailableBadge';
import { Check, Copy, MapPin, Radar, Truck } from 'lucide-react';
import type { Employee, FreightRecord } from '../types';
import { PersonPhoto } from './OperatorPicker';
import { CarrierBrandLogo, getUnitShortTag } from '../lib/carrierLogos';

const BRAND_NAME: Record<string, string> = {
  RODOVAR: 'RODOVAR Transportes e Logística',
  'VL TRANSPORTES': 'VL Transportes',
  'RCK FLUX LOG LTDA': 'RCK Flux Log Ltda',
  AXD: 'AXD',
};

function statusTone(order: FreightRecord): { label: string; cls: string } {
  if (order.adiantamentoPago && order.saldoPago) return { label: 'Pago integral', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
  if (order.adiantamentoPago) return { label: 'Saldo pendente', cls: 'bg-amber-100 text-amber-900 border-amber-300' };
  return { label: 'Adiantamento pendente', cls: 'bg-red-100 text-red-800 border-red-300' };
}

/** Cabeçalho do painel de detalhes do pagamento com a logo da empresa escolhida no frete. */
export function FinancePanelHeader({ order, employees }: { order: FreightRecord; employees?: Employee[] }) {
  const brand = order.empresaMarca || 'RODOVAR';
  const monName = String(order.monitoramentoResponsavel || '').trim();
  const monPerson = (employees || []).find(
    (e) => (order.monitoramentoResponsavelId && e.id === order.monitoramentoResponsavelId) || (monName && e.name === monName)
  );
  const st = statusTone(order);
  return (
    <div className="mb-4 rounded-2xl overflow-hidden border border-zinc-200 shrink-0">
      <div className="bg-[#080B0D] px-4 py-3 flex items-center justify-between gap-3">
        <div className="bg-white rounded-lg px-2.5 py-1.5 shrink-0">
          <CarrierBrandLogo brand={brand} size="md" />
        </div>
        <div className="text-right min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#FFD400]">Empresa do frete</p>
          <p className="text-[12px] font-extrabold text-white truncate">{BRAND_NAME[brand] || brand}</p>
        </div>
      </div>
      <div className="p-4 space-y-1.5 bg-white">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="!m-0 text-[22px] font-black text-[#080B0D]">Frete {order.code}</h2>
          <span className="px-2 py-0.5 rounded bg-[#11151C] text-[#FACC15] font-black text-[10px] whitespace-nowrap">
            {getUnitShortTag(order.unidadeOperacional)}
          </span>
          <UnitUnavailableBadge unit={order.unidadeOperacional} compact />
          <span className={`px-2 py-0.5 rounded-full border text-[11px] font-extrabold whitespace-nowrap ${st.cls}`}>{st.label}</span>
        </div>
        <p className="!m-0 font-bold text-zinc-800">{order.cliente}</p>
        <p className="!m-0 text-sm text-zinc-600 flex items-center gap-1.5">
          <MapPin size={14} /> {order.origem} → {order.destino}
        </p>
        {order.motoristaNome && (
          <p className="!m-0 text-sm text-zinc-600 flex items-center gap-1.5">
            <Truck size={14} /> {order.motoristaNome}
            {order.motoristaTelefone ? ` · ${order.motoristaTelefone}` : ''}
          </p>
        )}
      </div>
      <div className="px-4 py-3 bg-[#F8FAFC] border-t border-zinc-200 flex items-center gap-3 min-h-[64px]">
        {monName ? (
          <PersonPhoto name={monName} avatar={monPerson?.avatar} size={42} />
        ) : (
          <span className="w-[42px] h-[42px] rounded-full bg-zinc-200 text-zinc-500 flex items-center justify-center shrink-0">
            <Radar size={18} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="!m-0 text-[10px] font-black uppercase tracking-widest text-sky-700">Monitoramento</p>
          {monName ? (
            <>
              <p className="!m-0 text-[14px] font-black text-[#080B0D] truncate">{monName}</p>
              {monPerson && (monPerson.roleTitle || monPerson.department) && (
                <p className="!m-0 text-[11px] font-semibold text-zinc-500 truncate">
                  {[monPerson.roleTitle, monPerson.department].filter(Boolean).join(' • ')}
                </p>
              )}
            </>
          ) : (
            <p className="!m-0 text-[13px] font-bold text-amber-700">Ainda sem responsável no Monitoramento</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Progresso do pagamento, linha do tempo e dados bancários com botão de copiar o PIX. */
export function FinancePaymentInsights({ order }: { order: FreightRecord; canSeeValues?: boolean }) {
  const [copied, setCopied] = useState(false);
  const steps = [
    { label: 'Adiantamento', done: order.adiantamentoPago, when: order.adiantamentoPagoEm, due: order.vencimentoAdiantamentoIso },
    { label: 'Entrega comprovada', done: order.entregaConfirmada || Boolean(order.docs?.comprovanteEntrega), when: order.entregaConfirmadaEm },
    { label: 'Saldo', done: order.saldoPago, when: order.saldoPagoEm, due: order.vencimentoSaldoIso },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const pct = Math.round((doneCount / steps.length) * 100);
  const fmtDate = (iso?: string) => {
    if (!iso) return '';
    const d = iso.slice(0, 10).split('-');
    return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : iso;
  };

  const copyPix = async () => {
    try {
      await navigator.clipboard.writeText(order.chavePix);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* navegador sem permissão de cópia */
    }
  };

  return (
    <div className="space-y-3 my-3">
      <div className="rounded-xl border border-zinc-200 p-3.5 bg-white">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[12px] font-extrabold text-zinc-800">Andamento do pagamento</span>
          <span className="text-[12px] font-black text-zinc-900">{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-200 overflow-hidden">
          <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <ol className="mt-3 grid grid-cols-3 gap-2">
          {steps.map((s) => (
            <li key={s.label} className="text-center">
              <span
                className={`mx-auto mb-1 grid place-items-center w-7 h-7 rounded-full text-[11px] font-black ${
                  s.done ? 'bg-emerald-600 text-white' : 'bg-zinc-200 text-zinc-600'
                }`}
              >
                {s.done ? <Check size={14} /> : '•'}
              </span>
              <p className="!m-0 text-[11px] font-bold text-zinc-800 leading-tight">{s.label}</p>
              <p className="!m-0 text-[10px] text-zinc-500 leading-tight">
                {s.done ? (s.when ? `feito ${String(s.when).slice(0, 10).split('-').reverse().join('/')}` : 'feito') : s.due ? `vence ${fmtDate(s.due)}` : 'pendente'}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {(order.favorecido || order.chavePix || order.banco) && (
        <div className="rounded-xl border border-zinc-200 p-3.5 bg-zinc-50 space-y-1.5">
          <p className="!m-0 text-[12px] font-extrabold text-zinc-800">Dados para pagamento</p>
          {order.favorecido && (
            <p className="!m-0 text-[12.5px] text-zinc-700">
              Favorecido: <strong>{order.favorecido}</strong>
            </p>
          )}
          {order.banco && (
            <p className="!m-0 text-[12.5px] text-zinc-700">
              Banco: <strong>{order.banco}</strong>
              {order.agencia ? ` · Ag. ${order.agencia}` : ''}
              {order.conta ? ` · Conta ${order.conta}` : ''}
            </p>
          )}
          {order.chavePix && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] text-zinc-700">
                PIX ({order.tipoChavePix}): <strong className="font-mono">{order.chavePix}</strong>
              </span>
              <button
                type="button"
                onClick={() => void copyPix()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#080B0D] text-[#FFD400] text-[11px] font-extrabold"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copiado' : 'Copiar PIX'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
