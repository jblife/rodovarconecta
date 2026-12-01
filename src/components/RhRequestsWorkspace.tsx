import React, { useEffect, useState } from 'react';
import { Banknote, MessagesSquare } from 'lucide-react';
import type { Employee } from '../types';
import { SharedRequestsView } from './SharedRequestsView';
import { PaymentRequisitionsView } from './PaymentRequisitionsView';
import { useNotificationRecord } from '../hooks/useNotificationRecord';

type Tab = 'pagamentos' | 'chamados';

/**
 * Central de Solicitações: Requisições de pagamento (Chapa, descarga, Munk…) e Chamados internos.
 * O atendimento externo e a mesa de trabalho do RH ficam na página exclusiva "Atendimento RH".
 */
export function RhRequestsWorkspace(props: {
  currentUser: Employee;
  initialOpenRequestModal?: boolean;
  onClearInitialModal?: () => void;
  economicMode?: boolean;
}) {
  const { id: recordId, revision } = useNotificationRecord();
  const [tab, setTab] = useState<Tab>(() => {
    if (props.initialOpenRequestModal) return 'chamados';
    if (recordId && !recordId.startsWith('preq-')) return 'chamados';
    return 'pagamentos';
  });

  useEffect(() => {
    if (props.initialOpenRequestModal) setTab('chamados');
  }, [props.initialOpenRequestModal]);

  useEffect(() => {
    if (!recordId) return;
    setTab(recordId.startsWith('preq-') ? 'pagamentos' : 'chamados');
  }, [recordId, revision]);

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs" role="tablist" aria-label="Central de solicitações">
        {(
          [
            ['pagamentos', 'Requisições de pagamento', Banknote],
            ['chamados', 'Chamados internos', MessagesSquare],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-extrabold transition cursor-pointer ${
              tab === id ? 'bg-[#0f172a] text-[#FFD400] shadow-sm' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      {tab === 'pagamentos' ? <PaymentRequisitionsView currentUser={props.currentUser} /> : <SharedRequestsView {...props} />}
    </div>
  );
}
