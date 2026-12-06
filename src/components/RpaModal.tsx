// Janela do RPA: escolhe a empresa (RODOVAR, RCK ou VL), o que entra no pagamento e imprime/salva em PDF.
import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, CheckSquare, Printer, Receipt, Square, X } from 'lucide-react';
import type { ActiveCarrierBrand, UnifiedFreightRecord } from '../types';
import { COMPANY_LEGAL_PROFILES } from '../lib/freightOrderPdfGenerator';
import { adiantamentoPercent, buildRpaHtml, buildRpaPages, fmtCnpj, type RpaParcela } from '../lib/rpaDocument';
import { brl, deliveryLegs } from '../lib/freightExtras';
import { MoneyInput } from './comercial/FreightExtrasSection';

const BRANDS: { v: ActiveCarrierBrand; t: string }[] = [
  { v: 'RODOVAR', t: 'RODOVAR' },
  { v: 'RCK FLUX LOG LTDA', t: 'RCK' },
  { v: 'VL TRANSPORTES', t: 'VL' },
];

export function RpaModal({ freight: f, issuedBy, onClose }: { freight: UnifiedFreightRecord; issuedBy: string; onClose: () => void }) {
  const initialBrand: ActiveCarrierBrand = (BRANDS.some((b) => b.v === f.empresaMarca) ? f.empresaMarca : 'RODOVAR') as ActiveCarrierBrand;
  const [brand, setBrand] = useState<ActiveCarrierBrand>(initialBrand);
  const legs = deliveryLegs(f);
  const [modo, setModo] = useState<'JUNTO' | 'SEPARADO'>(f.rpaModo || 'JUNTO');
  const [parcela, setParcela] = useState<RpaParcela>('TOTAL');
  const [incluirFrete, setIncluirFrete] = useState(true);
  const eq = f.equipeApoio && f.equipeApoio.pagoPor !== 'CLIENTE' ? f.equipeApoio : undefined;
  const [incluirChapas, setIncluirChapas] = useState(Boolean(eq?.chapas));
  const [incluirAjudantes, setIncluirAjudantes] = useState(Boolean(eq?.ajudantes));
  const [descontos, setDescontos] = useState(0);
  const [descontosDescricao, setDescontosDescricao] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const pct = adiantamentoPercent(f.condicoesPagamento);

  const opts = useMemo(() => {
    const p = COMPANY_LEGAL_PROFILES[brand];
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return {
      company: { brand, legalName: p.legalName, cnpj: p.cnpj, ie: p.ie, address: p.address, phone: p.phone, logoUrl: p.logoPath.startsWith('data:') ? p.logoPath : `${origin}${p.logoPath}` },
      modo,
      parcela,
      incluirFrete,
      incluirChapas,
      incluirAjudantes,
      descontosCentavos: descontos,
      descontosDescricao: descontosDescricao.trim(),
      emitidoPor: issuedBy,
      emitidoEm: new Date(),
    };
  }, [brand, modo, parcela, incluirFrete, incluirChapas, incluirAjudantes, descontos, descontosDescricao, issuedBy]);
  const html = useMemo(() => buildRpaHtml(f, opts), [f, opts]);
  const pages = useMemo(() => buildRpaPages(f, opts), [f, opts]);
  const liquido = pages.reduce((a, p) => a + p.liquidoCentavos, 0);
  const semValor = !f.valorContratadoCentavos && !legs.some((l) => l.valorMotoristaCentavos);

  const Check = ({ on, set, label, hint, disabled }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => set(!on)} className={`w-full flex items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-40 ${on ? 'border-[#080B0D] bg-[#FFFBEA]' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
      {on ? <CheckSquare className="w-4 h-4 mt-0.5 text-[#080B0D] shrink-0" /> : <Square className="w-4 h-4 mt-0.5 text-gray-400 shrink-0" />}
      <span><b className="block text-xs text-[#080B0D]">{label}</b>{hint && <span className="block text-[11px] text-gray-500">{hint}</span>}</span>
    </button>
  );
  const chip = (active: boolean) => `px-3 py-2 rounded-xl text-xs font-extrabold border transition ${active ? 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]' : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'}`;

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-[#05070a]/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="rpa-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-[1400px] h-[94dvh] bg-[#F4F6F9] rounded-3xl overflow-hidden flex flex-col shadow-2xl">
        <header className="relative shrink-0 px-5 sm:px-7 py-4 flex items-center gap-4 text-white bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.2),transparent_45%),linear-gradient(120deg,#07090c,#151b24)]">
          <span className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#FFD400] via-[#FFD400]/60 to-transparent" aria-hidden="true" />
          <span className="w-11 h-11 rounded-2xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center"><Receipt className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h2 id="rpa-title" className="text-lg sm:text-xl font-black">RPA — Recibo de Pagamento a Autônomo</h2>
            <p className="text-xs text-gray-400 truncate">Frete {f.protocol} · {f.favorecidoPagamento || f.motoristaNome || 'Motorista a definir'} · {f.origemCidadeUf} → {f.destinoCidadeUf}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="w-10 h-10 rounded-xl flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
        </header>

        <div className="flex-1 min-h-0 grid lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="min-h-0 overflow-y-auto bg-white border-r border-gray-200 p-5 space-y-5">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5"><Building2 className="w-3.5 h-3.5" /> Empresa que paga</span>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {BRANDS.map((b) => (
                  <button key={b.v} type="button" aria-pressed={brand === b.v} onClick={() => setBrand(b.v)} className={chip(brand === b.v)}>{b.t}</button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-gray-500">{COMPANY_LEGAL_PROFILES[brand].legalName} · CNPJ {fmtCnpj(COMPANY_LEGAL_PROFILES[brand].cnpj)}</p>
            </div>

            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Parcela</span>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {([['TOTAL', 'Total'], ['ADIANTAMENTO', `Adiant. ${pct}%`], ['SALDO', `Saldo ${100 - pct}%`]] as const).map(([v, t]) => (
                  <button key={v} type="button" aria-pressed={parcela === v} onClick={() => setParcela(v)} className={chip(parcela === v)}>{t}</button>
                ))}
              </div>
            </div>

            {legs.length > 1 && (
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{legs.length} entregas</span>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={modo === 'JUNTO'} onClick={() => setModo('JUNTO')} className={chip(modo === 'JUNTO')}>Tudo junto</button>
                  <button type="button" aria-pressed={modo === 'SEPARADO'} onClick={() => setModo('SEPARADO')} className={chip(modo === 'SEPARADO')}>Um por entrega</button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">O que entra no pagamento</span>
              <Check on={incluirFrete} set={setIncluirFrete} label="Frete" hint={semValor ? 'Valor do motorista ainda não informado' : f.valoresEntregaModo === 'POR_ENTREGA' ? 'Valor de cada entrega' : brl(f.valorContratadoCentavos || 0)} />
              <Check on={incluirChapas} set={setIncluirChapas} disabled={!eq?.chapas} label="Chapas" hint={eq?.chapas ? `${eq.chapas} × ${brl(eq.valorChapaCentavos)}` : 'Sem chapa pago pela transportadora'} />
              <Check on={incluirAjudantes} set={setIncluirAjudantes} disabled={!eq?.ajudantes} label="Ajudantes" hint={eq?.ajudantes ? `${eq.ajudantes} × ${brl(eq.valorAjudanteCentavos)}` : 'Sem ajudante pago pela transportadora'} />
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Descontos e retenções</span>
              <MoneyInput ariaLabel="Valor dos descontos" value={descontos} onChange={setDescontos} />
              <input value={descontosDescricao} onChange={(e) => setDescontosDescricao(e.target.value.slice(0, 80))} placeholder="Ex.: INSS 11%, adiantamento já pago" className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs" />
              <p className="text-[11px] text-gray-500">Retenções de INSS, IR e ISS são conferidas pelo Financeiro.</p>
            </div>

            <div className="rounded-2xl bg-[#080B0D] text-white p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{pages.length > 1 ? `${pages.length} recibos · total líquido` : 'Valor líquido'}</span>
              <strong className="block text-2xl font-black text-[#FFD400] tabular-nums">{brl(liquido)}</strong>
            </div>
          </aside>

          <div className="min-h-0 flex flex-col">
            <iframe ref={frame} title="Prévia do RPA" srcDoc={html} className="flex-1 w-full bg-[#e9ecf1] border-0" />
          </div>
        </div>

        <footer className="shrink-0 bg-white border-t border-gray-200 px-5 py-3 flex items-center justify-between gap-3">
          <span className="text-xs text-gray-500 hidden sm:block">Para salvar em PDF, escolha "Salvar como PDF" na janela de impressão.</span>
          <div className="flex gap-2 ml-auto">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50">Fechar</button>
            <button type="button" onClick={() => frame.current?.contentWindow?.print()} className="px-5 py-2.5 rounded-xl bg-[#FFD400] text-[#080B0D] text-sm font-black inline-flex items-center gap-2 hover:brightness-105">
              <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
