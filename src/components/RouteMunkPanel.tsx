import React from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Construction, Wallet } from 'lucide-react';
import type { RouteMunkOperation } from '../types';

/** Estado editável da operação Munk (valor em reais como texto). */
export type MunkDraft = Omit<RouteMunkOperation, 'valorCentavos'> & { valorReais: string };

export const EMPTY_MUNK: MunkDraft = {
  necessaria: false,
  local: 'COLETA',
  dataIso: '',
  horarioInicio: '',
  horarioFim: '',
  fornecedorNome: '',
  fornecedorContato: '',
  valorReais: '',
  pagamentoAntecipado: true,
  pagamentoStatus: 'PENDENTE',
  pagamentoVencimentoIso: '',
  observacoes: '',
};

export function munkFromRoute(op?: RouteMunkOperation): MunkDraft {
  if (!op) return { ...EMPTY_MUNK };
  return {
    ...EMPTY_MUNK,
    ...op,
    horarioFim: op.horarioFim || '',
    fornecedorContato: op.fornecedorContato || '',
    pagamentoVencimentoIso: op.pagamentoVencimentoIso || '',
    observacoes: op.observacoes || '',
    valorReais: op.valorCentavos ? (op.valorCentavos / 100).toFixed(2).replace('.', ',') : '',
  };
}

export function munkToPayload(d: MunkDraft): RouteMunkOperation | null {
  if (!d.necessaria) return null;
  const clean = d.valorReais.replace(/[R$\s.]/g, '').replace(',', '.');
  const { valorReais: _ignored, ...rest } = d;
  return { ...rest, valorCentavos: Math.max(0, Math.round((Number(clean) || 0) * 100)) };
}

/** Pendências da operação Munk que merecem atenção antes de publicar a rota. */
export function munkWarnings(d: MunkDraft, dataOperacaoIso: string): string[] {
  if (!d.necessaria) return [];
  const w: string[] = [];
  if (!d.dataIso) w.push('Defina a data do Munk.');
  if (d.dataIso && dataOperacaoIso && d.dataIso !== dataOperacaoIso)
    w.push('A data do Munk é diferente da data de operação da rota.');
  if (!d.fornecedorNome.trim()) w.push('Informe o fornecedor do Munk.');
  if (d.pagamentoAntecipado && d.pagamentoStatus !== 'PAGO')
    w.push('Pagamento antecipado do Munk ainda pendente.');
  return w;
}

export function RouteMunkPanel({
  value,
  onChange,
  dataOperacaoIso,
}: {
  value: MunkDraft;
  onChange: (next: MunkDraft) => void;
  dataOperacaoIso: string;
}) {
  const set = <K extends keyof MunkDraft>(key: K, v: MunkDraft[K]) => onChange({ ...value, [key]: v });
  const warnings = munkWarnings(value, dataOperacaoIso);

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-3 ${
        value.necessaria ? 'border-amber-300 bg-amber-50/60' : 'border-zinc-200 bg-zinc-50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-zinc-900 text-amber-400 grid place-items-center">
            <Construction className="w-4 h-4" />
          </span>
          <div>
            <p className="font-extrabold text-zinc-900 text-[13px]">Operação Munk (guindauto)</p>
            <p className="text-[11px] text-zinc-500">Sinalize quando a carga ou descarga precisar de Munk.</p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer select-none font-bold text-zinc-800">
          <input
            type="checkbox"
            checked={value.necessaria}
            onChange={(e) =>
              onChange({
                ...value,
                necessaria: e.target.checked,
                dataIso: value.dataIso || dataOperacaoIso,
              })
            }
            className="w-4 h-4 accent-amber-500"
          />
          Precisa de Munk
        </label>
      </div>

      {value.necessaria && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Onde</label>
              <select
                value={value.local}
                onChange={(e) => set('local', e.target.value as MunkDraft['local'])}
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              >
                <option value="COLETA">Na coleta</option>
                <option value="ENTREGA">Na entrega</option>
                <option value="AMBOS">Coleta e entrega</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Data do Munk *</label>
              <input
                type="date"
                value={value.dataIso}
                onChange={(e) => set('dataIso', e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Início <span className="font-normal text-zinc-500">(opcional)</span></label>
              <input
                type="time"
                value={value.horarioInicio}
                onChange={(e) => set('horarioInicio', e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Término <span className="font-normal text-zinc-500">(opcional)</span></label>
              <input
                type="time"
                value={value.horarioFim || ''}
                onChange={(e) => set('horarioFim', e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Fornecedor do Munk *</label>
              <input
                value={value.fornecedorNome}
                onChange={(e) => set('fornecedorNome', e.target.value)}
                placeholder="Empresa ou operador"
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Contato</label>
              <input
                value={value.fornecedorContato || ''}
                onChange={(e) => set('fornecedorContato', e.target.value)}
                placeholder="(71) 9 0000-0000"
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Valor do Munk (R$)</label>
              <input
                value={value.valorReais}
                inputMode="decimal"
                onChange={(e) => set('valorReais', e.target.value)}
                placeholder="1.500,00"
                className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white font-bold"
              />
            </div>
          </div>

          <div className="rounded-lg bg-white border border-zinc-200 p-2.5 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-zinc-800">
              <Wallet className="w-4 h-4 text-amber-600" /> Pagamento
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={value.pagamentoAntecipado}
                onChange={(e) => set('pagamentoAntecipado', e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              Antecipado (pagar antes da operação)
            </label>
            {value.pagamentoAntecipado && (
              <label className="inline-flex items-center gap-1.5 font-semibold">
                Pagar até
                <input
                  type="date"
                  value={value.pagamentoVencimentoIso || ''}
                  onChange={(e) => set('pagamentoVencimentoIso', e.target.value)}
                  className="px-2 py-1 rounded-lg border border-zinc-300"
                />
              </label>
            )}
            <button
              type="button"
              onClick={() => set('pagamentoStatus', value.pagamentoStatus === 'PAGO' ? 'PENDENTE' : 'PAGO')}
              className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-extrabold ${
                value.pagamentoStatus === 'PAGO'
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}
              title="Alternar situação do pagamento"
            >
              {value.pagamentoStatus === 'PAGO' ? <CheckCircle2 className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
              {value.pagamentoStatus === 'PAGO' ? 'Pago' : 'Pagamento pendente'}
            </button>
          </div>

          <div>
            <label className="font-bold text-zinc-700 block mb-1">Observações do Munk</label>
            <input
              value={value.observacoes || ''}
              onChange={(e) => set('observacoes', e.target.value)}
              placeholder="Capacidade, altura de lança, acesso ao local…"
              className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 bg-white"
            />
          </div>

          {warnings.length > 0 && (
            <div className="rounded-lg bg-amber-100 border border-amber-300 px-3 py-2 text-amber-950 space-y-0.5">
              {warnings.map((w) => (
                <p key={w} className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {w}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
