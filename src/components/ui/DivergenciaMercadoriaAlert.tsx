// Faixa vermelha quando o valor da mercadoria informado foge do valor declarado na Proposta de Frete.
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { textoDivergencia, type DivergenciaMercadoria } from '../../lib/merchandiseDivergence';

export function DivergenciaMercadoriaAlert({ divergencia, compact = false }: { divergencia?: DivergenciaMercadoria | null; compact?: boolean }) {
  if (!divergencia) return null;
  return (
    <div role="alert" className={`flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 text-red-800 ${compact ? 'px-2 py-1 text-[11px]' : 'px-3 py-2 text-xs'}`}>
      <AlertTriangle className={`${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} mt-0.5 shrink-0`} />
      <p>
        <strong>Divergência no valor da mercadoria.</strong> {textoDivergencia(divergencia)}
        {!compact && <span className="block text-red-700/80">Registrado por {divergencia.porNome}. Corrija o valor ou confirme com o cliente e o seguro.</span>}
      </p>
    </div>
  );
}
