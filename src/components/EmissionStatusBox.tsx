import React from 'react';
import { CheckCircle2, Clock, FileText, MinusCircle } from 'lucide-react';
import type { FreightDocumentEmission } from '../types';
import { EMISSION_DOC_LABEL, EMISSION_DOC_TYPES, emissionDoc, emissionPendingDocs, emissionWaitMinutes, formatWait } from '../lib/documentEmission';

/** Situação da Emissão de Documentos (CT-e, MDF-e, CIOT) de um frete, para o Monitoramento acompanhar. */
export function EmissionStatusBox({ emissao, blocking }: { emissao?: FreightDocumentEmission | null; blocking?: boolean }) {
  if (!emissao) return null;
  const pend = emissionPendingDocs(emissao);
  const done = pend.length === 0;
  return (
    <div className={`rounded-xl border-2 p-3 text-xs space-y-2 ${done ? 'border-emerald-300 bg-emerald-50' : blocking ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`font-black uppercase flex items-center gap-1.5 ${done ? 'text-emerald-900' : blocking ? 'text-red-900' : 'text-amber-900'}`}>
          <FileText className="w-3.5 h-3.5" /> Emissão de documentos
        </p>
        <span className="font-bold text-gray-600 flex items-center gap-1">
          <Clock className="w-3 h-3" />
          {done ? `Concluída em ${formatWait(emissionWaitMinutes(emissao))}` : `Aguardando há ${formatWait(emissionWaitMinutes(emissao))}`}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {EMISSION_DOC_TYPES.map((d) => {
          const r = emissionDoc(emissao, d);
          return (
            <div key={d} className="rounded-lg bg-white border border-gray-200 px-2 py-1.5">
              <p className="font-extrabold text-[#15191D] flex items-center gap-1">
                {r.status === 'EMITIDO' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : r.status === 'DISPENSADO' ? <MinusCircle className="w-3 h-3 text-gray-500" /> : <Clock className="w-3 h-3 text-amber-600" />}
                {EMISSION_DOC_LABEL[d].replace(' (Manifesto)', '').replace(' (recibo do motorista)', '')}
              </p>
              <p className="text-[10px] text-gray-600 truncate">
                {r.status === 'EMITIDO' ? `Nº ${r.numero}` : r.status === 'DISPENSADO' ? 'Dispensado' : 'Pendente'}
              </p>
            </div>
          );
        })}
      </div>
      {emissao.responsavelNome && !done && <p className="text-[11px] text-gray-700">Emissão com: <strong>{emissao.responsavelNome}</strong></p>}
      {!done && blocking && (
        <p className="font-bold text-red-800">A viagem só pode ser liberada quando a Emissão concluir: {pend.map((d) => EMISSION_DOC_LABEL[d]).join(', ')}.</p>
      )}
      {done && <p className="font-bold text-emerald-800">Documentos prontos. Libere a viagem avançando para "Em transporte".</p>}
    </div>
  );
}
