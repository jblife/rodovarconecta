// Ficha do frete encontrada pelo CT-e no Centro Logístico: quem é o frete e onde está cada volume.
import { ArrowRight, CheckCircle2, FileText, MapPin, PackageCheck, PackageX, Truck, User, Warehouse } from 'lucide-react';
import { LC_STATUS_LABEL } from '../../lib/logisticsCenter';
import { kg, type LcFreteCteRow } from './lcApi';

const STEPS = ['Frete', 'No galpão', 'Em trânsito', 'Saiu'] as const;

function stageOf(r: LcFreteCteRow): number {
  if (!r.volumes.length) return /não passou/.test(r.resumo) ? 3 : 0;
  if (r.volumes.every((v) => v.status === 'EXPEDIDO')) return 3;
  if (r.volumes.some((v) => v.status === 'EM_TRANSFERENCIA')) return 2;
  return 1;
}

export function FreteCteCard({ r, query, onVolume }: { r: LcFreteCteRow; query: string; onVolume: (id: string) => void }) {
  const stage = stageOf(r);
  const qd = query.replace(/\D/g, '');
  const cteHit = !!qd && r.cte.replace(/\D/g, '').includes(qd.replace(/^0+/, ''));
  return (
    <article className="rounded-3xl border border-slate-200 bg-white overflow-hidden shadow-sm lc-rise">
      {/* Cabeçalho do frete: CT-e em destaque */}
      <div className="bg-slate-950 text-white p-4 flex flex-wrap items-start gap-3">
        <div className="rounded-2xl bg-[#FFD400] text-slate-950 px-3 py-2">
          <span className="block text-[10px] font-black uppercase tracking-wider opacity-70">CT-e</span>
          <span className="block font-mono text-xl font-black leading-tight">{r.cte || 'sem CT-e'}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <b className="font-mono text-sm text-[#FFD400]">{r.protocol}</b>
            {r.situacao && <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${r.cancelado ? 'bg-red-500 text-white' : 'bg-white/15'}`}>{r.situacao}</span>}
            {cteHit && <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950">CT-e encontrado</span>}
          </div>
          <p className="text-base font-black mt-0.5 truncate">{r.cliente}</p>
          <p className="text-xs text-slate-300 flex items-center gap-1.5 flex-wrap">
            <MapPin className="w-3.5 h-3.5" /> {r.origem || '—'} <ArrowRight className="w-3.5 h-3.5" /> {r.destino || '—'}
          </p>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {/* Onde está agora */}
        <div className={`rounded-2xl p-3 flex items-start gap-2 ${r.volumes.length ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'}`}>
          {r.volumes.length ? <PackageCheck className="w-5 h-5 shrink-0" /> : <PackageX className="w-5 h-5 shrink-0" />}
          <div>
            <span className="block text-[10px] font-black uppercase tracking-wider opacity-70">Onde está a mercadoria</span>
            <p className="text-sm font-black">{r.resumo}</p>
          </div>
        </div>

        {/* Linha do tempo */}
        <ol className="grid grid-cols-4 gap-1" aria-label="Etapa da mercadoria">
          {STEPS.map((s, i) => (
            <li key={s} className="text-center">
              <span className={`block h-1.5 rounded-full ${i <= stage ? 'bg-[#e9be00]' : 'bg-slate-200'}`} />
              <span className={`block text-[10px] font-black uppercase mt-1 ${i === stage ? 'text-slate-900' : 'text-slate-400'}`}>{s}</span>
            </li>
          ))}
        </ol>

        {/* Dados do frete */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1"><FileText className="w-3 h-3" /> NF-e</dt><dd className="font-black truncate">{r.nfe || '—'}</dd></div>
          <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[10px] font-bold uppercase text-slate-500">Carga</dt><dd className="font-black truncate">{r.tipoCarga || '—'}{r.pesoKg ? ` · ${kg(r.pesoKg)}` : ''}</dd></div>
          <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1"><Truck className="w-3 h-3" /> Motorista</dt><dd className="font-black truncate">{r.motorista || '—'}{r.placa ? ` · ${r.placa}` : ''}</dd></div>
          <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1"><User className="w-3 h-3" /> Vendedor</dt><dd className="font-black truncate">{r.vendedor || '—'}</dd></div>
        </dl>

        {/* Volumes */}
        {r.volumes.length > 0 && (
          <div>
            <h3 className="text-[11px] font-black uppercase tracking-wide text-slate-500 mb-1.5 flex items-center gap-1"><Warehouse className="w-3.5 h-3.5" /> Volumes no Centro Logístico ({r.volumes.length})</h3>
            <ul className="space-y-1.5">
              {r.volumes.map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => onVolume(v.id)} className="w-full text-left rounded-xl border border-slate-200 p-2.5 hover:border-[#e9be00] hover:bg-[#fffbea] transition flex items-center gap-2">
                    {v.endereco ? <span className="font-mono text-sm font-black bg-slate-900 text-[#FFD400] rounded-lg px-2 py-1 shrink-0">{v.endereco}</span> : <CheckCircle2 className="w-5 h-5 text-slate-400 shrink-0" />}
                    <span className="min-w-0">
                      <b className="font-mono text-xs block">{v.codigo} · {v.quantidade} vol · {kg(v.pesoKg)}</b>
                      <span className="text-[11px] text-slate-600 block truncate">{v.onde}</span>
                      <span className="text-[10px] text-slate-400 block">{LC_STATUS_LABEL[v.status]} · entrou em {v.entradaEmFormatado}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </article>
  );
}
