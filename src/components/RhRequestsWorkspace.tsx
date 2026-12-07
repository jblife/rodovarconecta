import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Banknote, LifeBuoy, ShieldCheck } from 'lucide-react';
import type { Employee, InternalRequest } from '../types';
import { SharedRequestsView } from './SharedRequestsView';
import { PaymentRequisitionsView } from './PaymentRequisitionsView';
import { useNotificationRecord } from '../hooks/useNotificationRecord';
import { getAuthHeaders } from '../lib/serverApi';
import { apiListPaymentRequisitions } from '../lib/paymentRequisitions';

type Tab = 'pagamentos' | 'chamados';
type Counts = { open: number; late: number } | null;

const isClosed = (r: InternalRequest) => r.status === 'Concluída' || r.status === 'Cancelada';

/**
 * Central de Solicitações: dois serviços lado a lado, com o mesmo peso visual —
 * Requisições de pagamento (Chapa, descarga, Munk…) e Chamados internos (RH, Administrativo, Financeiro).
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
  const [payCount, setPayCount] = useState<Counts>(null);
  const [ticketCount, setTicketCount] = useState<Counts>(null);

  useEffect(() => {
    if (props.initialOpenRequestModal) setTab('chamados');
  }, [props.initialOpenRequestModal]);

  useEffect(() => {
    if (!recordId) return;
    setTab(recordId.startsWith('preq-') ? 'pagamentos' : 'chamados');
  }, [recordId, revision]);

  const loadCounts = useCallback(async () => {
    try {
      const data = await apiListPaymentRequisitions();
      const open = data.items.filter((i) => i.status === 'ENVIADA' || i.status === 'EM_ANALISE' || i.status === 'DEVOLVIDA');
      setPayCount({ open: open.length, late: data.items.filter((i) => i.status === 'DEVOLVIDA').length });
    } catch {
      setPayCount(null);
    }
    try {
      const r = await fetch('/api/requests', { headers: getAuthHeaders() });
      if (!r.ok) throw Error();
      const data = (await r.json()) as { requests: InternalRequest[] };
      const open = data.requests.filter((x) => !isClosed(x));
      setTicketCount({ open: open.length, late: open.filter((x) => Date.parse(x.currentDueAtIso) < Date.now()).length });
    } catch {
      setTicketCount(null);
    }
  }, []);

  useEffect(() => {
    void loadCounts();
    const onUpdate = () => void loadCounts();
    window.addEventListener('rodovar:workspace-updated', onUpdate);
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadCounts();
    }, 30000);
    return () => {
      window.removeEventListener('rodovar:workspace-updated', onUpdate);
      window.clearInterval(t);
    };
  }, [loadCounts]);

  const options = [
    {
      id: 'pagamentos' as const,
      icon: Banknote,
      kicker: 'Financeiro',
      title: 'Requisições de pagamento',
      text: 'Chapa, descarga, Munk, pedágio e outras despesas da operação, com comprovante e recibo.',
      counts: payCount,
      openLabel: 'em andamento',
      lateLabel: 'devolvidas',
    },
    {
      id: 'chamados' as const,
      icon: LifeBuoy,
      kicker: 'RH · Administrativo · Financeiro',
      title: 'Chamados internos',
      text: 'Pedidos de documentos, dúvidas e solicitações aos setores, com protocolo, prazo de 48h e conversa.',
      counts: ticketCount,
      openLabel: 'abertos',
      lateLabel: 'com prazo vencido',
    },
  ];

  return (
    <div className="space-y-5">
      <section className="rv-photo-frame rv-frame-building relative overflow-hidden rounded-3xl bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.18),transparent_42%),linear-gradient(120deg,#07090c,#141a23)] p-5 text-white shadow-lg sm:p-6">
        <span className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#FFD400] via-[#FFD400]/50 to-transparent" aria-hidden="true" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#FFD400]">Atendimento interno</p>
            <h1 className="mt-1 text-2xl font-black sm:text-[28px]">Central de Solicitações</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-300">Escolha o serviço. Cada pedido recebe protocolo, responsável e prazo — e você acompanha tudo por aqui.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-300">
            <ShieldCheck size={14} className="text-emerald-400" /> Você vê apenas o que seu perfil permite
          </span>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2" role="tablist" aria-label="Serviços da Central de Solicitações">
          {options.map((o) => {
            const active = tab === o.id;
            const Icon = o.icon;
            return (
              <button
                key={o.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(o.id)}
                className={`group relative flex items-start gap-4 rounded-2xl border p-4 text-left transition cursor-pointer sm:p-5 ${
                  active
                    ? 'border-[#FFD400] bg-[#FFD400] text-[#0b0e12] shadow-[0_10px_30px_-12px_rgba(255,212,0,.6)]'
                    : 'border-white/10 bg-white/[0.04] text-white hover:border-white/30 hover:bg-white/[0.08]'
                }`}
              >
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${active ? 'bg-[#0b0e12] text-[#FFD400]' : 'bg-white/10 text-[#FFD400]'}`}>
                  <Icon size={24} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[10px] font-extrabold uppercase tracking-widest ${active ? 'text-[#0b0e12]/60' : 'text-slate-400'}`}>{o.kicker}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-lg font-black">
                    {o.title}
                    <ArrowRight size={16} className={`transition ${active ? 'translate-x-0.5' : 'opacity-0 group-hover:opacity-100'}`} />
                  </span>
                  <span className={`mt-1 block text-xs leading-relaxed ${active ? 'text-[#0b0e12]/75' : 'text-slate-400'}`}>{o.text}</span>
                  <span className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className={`rounded-full px-2.5 py-1 tabular-nums ${active ? 'bg-[#0b0e12] text-[#FFD400]' : 'bg-white/10 text-white'}`}>
                      {o.counts ? `${o.counts.open} ${o.openLabel}` : '—'}
                    </span>
                    {o.counts && o.counts.late > 0 && (
                      <span className={`rounded-full px-2.5 py-1 tabular-nums ${active ? 'bg-red-600 text-white' : 'bg-red-500/20 text-red-300'}`}>
                        {o.counts.late} {o.lateLabel}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {tab === 'pagamentos' ? <PaymentRequisitionsView currentUser={props.currentUser} /> : <SharedRequestsView {...props} />}
    </div>
  );
}
