import React from 'react';
import { Radar } from 'lucide-react';
import { MONITORING_GRANT_ID } from '../lib/permissions';

/**
 * Chave "MONITORAMENTO" do cadastro de funcionários (Administração).
 * Liga/desliga a habilitação individual guardada na lista de permissões da conta.
 */
export function MonitoringGrantToggle({
  permissoesPaginas,
  onChange,
}: {
  permissoesPaginas: string[];
  onChange: (next: string[]) => void;
}) {
  const enabled = permissoesPaginas.includes(MONITORING_GRANT_ID);
  const toggle = () =>
    onChange(
      enabled
        ? permissoesPaginas.filter((id) => id !== MONITORING_GRANT_ID)
        : Array.from(new Set([...permissoesPaginas, MONITORING_GRANT_ID]))
    );

  return (
    <div
      className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
        enabled ? 'bg-[#080B0D] border-[#080B0D] text-white' : 'bg-white border-gray-200 text-[#15191D]'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <span
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            enabled ? 'bg-[#FFD400] text-[#080B0D]' : 'bg-gray-100 text-gray-500'
          }`}
        >
          <Radar className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-wide">Monitoramento</p>
          <p className={`text-[11px] leading-snug ${enabled ? 'text-slate-300' : 'text-gray-500'}`}>
            Habilita esta pessoa a operar fretes no Monitoramento (Fretes Ativos) e a aparecer na lista
            de operadores para a Expedição liberar fretes.
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Habilitar Monitoramento para este funcionário"
        onClick={toggle}
        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors cursor-pointer ${
          enabled ? 'bg-[#FFD400]' : 'bg-gray-300'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            enabled ? 'translate-x-5' : ''
          }`}
        />
      </button>
    </div>
  );
}
