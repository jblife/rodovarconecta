// Selos de chapa, munk e prioridade (MONITORA 2XR) usados no Fretes Ativos e no Painel TV.
import React from 'react';
import { progBadge, type FreightMonitora, type Tone } from '../../lib/monitora2xr';

const TONE: Record<Tone, string> = {
  red: 'bg-red-100 text-red-700 border-red-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  blue: 'bg-sky-100 text-sky-700 border-sky-200',
  green: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function MonitoraBadges({ monitora, className = '' }: { monitora?: FreightMonitora | null; className?: string }) {
  if (!monitora) return null;
  const items = [progBadge('chapa', monitora.chapa), progBadge('munk', monitora.munk), progBadge('guindaste', monitora.guindaste)].filter(Boolean) as { label: string; tone: Tone }[];
  const pendentes = (monitora.lembretes || []).filter((l) => !l.feito).length;
  const prio = monitora.prioridade && monitora.prioridade !== 'NORMAL' ? monitora.prioridade : '';
  if (!items.length && !pendentes && !prio) return null;
  return (
    <span className={`inline-flex flex-wrap gap-1 align-middle ml-1.5 ${className}`}>
      {prio && <span className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black uppercase ${prio === 'URGENTE' ? TONE.red : TONE.amber}`}>{prio === 'URGENTE' ? '🔥 Urgente' : 'Prioridade alta'}</span>}
      {items.map((b) => (
        <span key={b.label} className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black ${TONE[b.tone]}`}>{b.label}</span>
      ))}
      {pendentes > 0 && <span className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black ${TONE.slate}`}>⏰ {pendentes}</span>}
    </span>
  );
}
