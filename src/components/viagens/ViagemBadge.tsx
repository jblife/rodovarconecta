import React from 'react';
import { Link2 } from 'lucide-react';

/** Selo "VG-001": o frete viaja junto com outros num mesmo motorista (viagem consolidada). */
export function ViagemBadge({ protocolo, ordem, className = '' }: { protocolo?: string; ordem?: number; className?: string }) {
  if (!protocolo) return null;
  return (
    <span
      title={`Viagem consolidada ${protocolo}${ordem ? ` · parada ${ordem}` : ''}: este frete vai junto com outros no mesmo motorista. Cliente e valor continuam os deste frete.`}
      className={`inline-flex items-center gap-1 align-middle ml-1.5 px-1.5 py-0.5 rounded-md bg-[#FFD400] text-slate-900 text-[10px] font-black whitespace-nowrap ${className}`}
    >
      <Link2 className="w-3 h-3" /> {protocolo}
      {ordem ? <span className="font-bold opacity-70">· {ordem}ª</span> : null}
    </span>
  );
}
