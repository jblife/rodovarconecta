import React, { useMemo } from 'react';
import { CheckCircle2, Eye, Lock, ShieldCheck, XCircle } from 'lucide-react';
import type { Employee } from '../types';
import {
  AVAILABLE_MODULES,
  canApproveAutorizacaoColeta,
  canConfirmFreightPayment,
  canManageFleet,
  canOperateMonitoring,
  canViewFinancialValuesAndStats,
  canViewStatistics,
  hasPagePermission,
  resolveAccessProfileFromSector,
} from '../lib/permissions';

/** Capacidades especiais em linguagem simples, calculadas com as mesmas regras do sistema. */
export function describeSpecialCapabilities(u: Employee): { label: string; allowed: boolean; why: string }[] {
  const isAdmin = u.accessLevel === 'ADMINISTRADOR';
  const isDiretoria = u.accessLevel === 'DIRETORIA' || u.accessProfile === 'DIRETORIA';
  return [
    { label: 'Ver valores (R$) e estatísticas financeiras', allowed: canViewFinancialValuesAndStats(u), why: 'Financeiro autorizado, Diretoria ou Administrador' },
    { label: 'Ver a página Estatísticas', allowed: canViewStatistics(u), why: 'Gerente, Diretoria, Financeiro ou Monitoramento' },
    { label: 'Confirmar pagamentos de fretes e requisições', allowed: canConfirmFreightPayment(u), why: 'Somente perfil Financeiro com a página Financeiro' },
    { label: 'Operar o Monitoramento (fretes ativos)', allowed: canOperateMonitoring(u), why: 'Perfil Monitoramento ou chave “Monitoramento” ligada' },
    { label: 'Autorizar uso da frota da casa', allowed: canApproveAutorizacaoColeta(u), why: 'Somente Diretoria e Gerentes' },
    { label: 'Cadastrar e editar veículos da frota', allowed: canManageFleet(u), why: 'Somente Diretoria e Gerentes' },
    { label: 'Atender chamados do RH', allowed: hasPagePermission(u, 'atendimento_rh'), why: 'Somente o RH (nem o Administrador)' },
    { label: 'Gerenciar documentos da empresa', allowed: isAdmin || isDiretoria, why: 'Administrador ou Diretoria' },
    { label: 'Administração (usuários, backup, liberações)', allowed: isAdmin, why: 'Somente Administrador' },
  ];
}

export function PermissionSummary({ draft }: { draft: Partial<Employee> & { permissoesPaginas: string[] } }) {
  const user = useMemo<Employee>(() => {
    const base = {
      id: draft.id || 'preview',
      name: draft.name || '',
      email: draft.email || '',
      avatar: '',
      active: true,
      approvalStatus: 'APROVADO',
      ...draft,
    } as Employee;
    return {
      ...base,
      accessProfile: base.accessProfile || resolveAccessProfileFromSector(base.department, base.accessLevel, base.accessProfile, base.roleTitle),
    } as Employee;
  }, [draft]);

  const pages = AVAILABLE_MODULES.filter((m) => !m.id.includes('_aprovar') && !m.id.includes('_confirmar'));
  const visible = pages.filter((m) => hasPagePermission(user, m.id));
  // Marcada no formulário, mas a regra do perfil não deixa abrir (ex.: Atendimento RH para quem não é do RH)
  const blocked = pages.filter((m) => draft.permissoesPaginas.includes(m.id) && !hasPagePermission(user, m.id));
  const caps = describeSpecialCapabilities(user);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[#B58F00]" />
        <p className="text-xs font-extrabold text-[#15191D]">Resumo: o que esta pessoa vai ver e fazer</p>
        <span className="ml-auto text-[10px] font-bold text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">
          Perfil: {user.accessProfile || '—'} · {user.accessLevel}
        </span>
      </div>

      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1">
          <Eye className="w-3 h-3" /> Páginas no menu ({visible.length})
        </p>
        <div className="flex flex-wrap gap-1">
          {visible.length === 0 && <span className="text-[11px] text-slate-500">Nenhuma página além do Início.</span>}
          {visible.map((m) => (
            <span key={m.id} className="text-[10.5px] font-bold rounded-md bg-amber-50 border border-[#FACC15]/60 text-[#15191D] px-1.5 py-0.5">
              {m.label}
            </span>
          ))}
        </div>
      </div>

      {blocked.length > 0 && (
        <div className="rounded-lg bg-orange-50 border border-orange-200 p-2 text-[11px] text-orange-800">
          <p className="font-extrabold flex items-center gap-1"><Lock className="w-3 h-3" /> Marcadas, mas o perfil não libera:</p>
          <p className="mt-0.5">{blocked.map((m) => m.label).join(', ')}. Essas páginas têm regra própria e continuarão escondidas.</p>
        </div>
      )}

      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Ações especiais</p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
          {caps.map((c) => (
            <li key={c.label} className={`flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[11px] ${c.allowed ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-50 text-slate-500'}`} title={c.why}>
              {c.allowed ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 mt-px" /> : <XCircle className="w-3.5 h-3.5 shrink-0 text-slate-400 mt-px" />}
              <span>
                <span className="font-bold">{c.label}</span>
                <span className="block text-[10px] opacity-75">{c.why}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
