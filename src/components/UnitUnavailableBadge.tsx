// Aviso mostrado nos fretes cuja filial foi removida na Administração.
// O frete continua igual; só ganha este selo até a filial ser restaurada.
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { UNIT_UNAVAILABLE_LABEL, isUnitUnavailable, useUnitsVersion } from '../lib/operationalUnits';

export function UnitUnavailableBadge({ unit, compact = false, className = '' }: { unit?: string | null; compact?: boolean; className?: string }) {
  useUnitsVersion();
  if (!isUnitUnavailable(unit)) return null;
  return (
    <span
      role="status"
      title={`${UNIT_UNAVAILABLE_LABEL}: a filial "${unit}" foi removida na Administração. Os dados do frete foram mantidos.`}
      className={`inline-flex items-center gap-1 rounded-md border border-red-300 bg-red-50 font-black uppercase text-red-700 max-w-full ${compact ? 'px-1.5 py-0.5 text-[9px] leading-tight whitespace-normal' : 'px-2 py-1 text-[10px] tracking-wide whitespace-nowrap'} ${className}`}
    >
      <AlertTriangle className={`shrink-0 ${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} />
      {UNIT_UNAVAILABLE_LABEL}
    </span>
  );
}
