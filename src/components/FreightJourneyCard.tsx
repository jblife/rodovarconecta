// Linha do tempo do frete em linguagem simples: onde está, quem cuida e o próximo passo.
import React from 'react';
import { ArrowRight, Check, Clock, User } from 'lucide-react';
import { freightJourney, type FreightJourneyInput } from '../lib/freightJourney';

export function FreightJourneyCard({ freight }: { freight: FreightJourneyInput }) {
  const j = freightJourney(freight);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3" aria-label="Onde está este frete">
      <ol className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {j.passos.map((p, i) => (
          <li key={p.key} className="relative">
            {i < j.passos.length - 1 && (
              <span className={`hidden sm:block absolute top-4 left-[calc(50%+18px)] right-[calc(-50%+18px)] h-0.5 ${p.estado === 'feito' ? 'bg-emerald-400' : 'bg-slate-200'}`} aria-hidden="true" />
            )}
            <div className="flex flex-col items-center text-center gap-1">
              <span
                className={`relative z-10 w-8 h-8 rounded-full grid place-items-center text-xs font-black border-2 ${
                  p.estado === 'feito'
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : p.estado === 'agora'
                      ? 'bg-[#FFD400] border-slate-900 text-slate-900 ring-4 ring-[#FFD400]/30'
                      : p.estado === 'cancelado'
                        ? 'bg-red-50 border-red-200 text-red-400'
                        : 'bg-white border-slate-300 text-slate-400'
                }`}
              >
                {p.estado === 'feito' ? <Check className="w-4 h-4" /> : i + 1}
              </span>
              <span className={`text-[11px] font-black ${p.estado === 'agora' ? 'text-slate-900' : p.estado === 'feito' ? 'text-emerald-700' : 'text-slate-400'}`}>{p.titulo}</span>
              <span className="text-[10px] leading-tight text-slate-500 line-clamp-2">{p.detalhe}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="rounded-xl bg-slate-900 text-white p-3 grid gap-2 sm:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-[#FFD400] flex items-center gap-1"><Clock className="w-3 h-3" /> Agora · {j.etapa}</p>
          <p className="text-sm font-semibold mt-0.5">{j.agora}</p>
        </div>
        <div className="sm:border-l sm:border-white/10 sm:pl-3">
          <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1"><ArrowRight className="w-3 h-3" /> Próximo passo</p>
          <p className="text-sm mt-0.5">{j.proximo}</p>
          {j.quem !== '—' && <p className="text-[11px] text-slate-300 mt-1 flex items-center gap-1"><User className="w-3 h-3" /> Com: <b className="text-white">{j.quem}</b></p>}
        </div>
      </div>
    </section>
  );
}
