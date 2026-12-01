import React, { useCallback, useEffect, useState } from 'react';
import { UnitSelect } from './UnitSelect';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
  Trash2,
} from 'lucide-react';
import {
  AccessDecisionRecord,
  AccountApprovalStatus,
  Department,
  Employee,
  SystemConfig,
  UserRole,
} from '../types';
import {
  AVAILABLE_MODULES,
  ALL_MODULE_IDS,
  getDefaultPermissionsForDepartment,
  resolveAccessProfileFromSector,
} from '../lib/permissions';
import { resolveEmployeeSectorLabel } from '../lib/adminMetrics';
import {
  apiAdminChangeUserPassword,
  apiFetchAdminAccessRequests,
  apiSubmitAdminDecision,
  resolveAvatarUrl,
  apiDeleteUser,
} from '../lib/serverApi';
import { CorporateModal } from './ui/CorporateModal';
import { emitPortalToast } from './ui/GlobalToastViewport';

interface AccessReleaseTabProps {
  currentUser: Employee;
  systemConfig?: SystemConfig;
  onPendingCountChange?: (count: number) => void;
  onAccountsUpdated?: (accounts: Employee[]) => void;
}

const STATUS_BADGE_STYLES: Record<
  AccountApprovalStatus,
  { bg: string; text: string; label: string }
> = {
  PENDENTE: {
    bg: 'bg-amber-100 border border-amber-300',
    text: 'text-amber-900',
    label: 'PENDENTE',
  },
  APROVADO: {
    bg: 'bg-emerald-100 border border-emerald-300',
    text: 'text-emerald-900',
    label: 'APROVADO',
  },
  RECUSADO: {
    bg: 'bg-red-100 border border-red-300',
    text: 'text-red-900',
    label: 'RECUSADO',
  },
  SUSPENSO: {
    bg: 'bg-gray-200 border border-gray-400',
    text: 'text-gray-900',
    label: 'SUSPENSO',
  },
};

export const AccessReleaseTab: React.FC<AccessReleaseTabProps> = ({
  currentUser,
  systemConfig,
  onPendingCountChange,
  onAccountsUpdated,
}) => {
  const [accounts, setAccounts] = useState<Employee[]>([]);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [decisionsHistory, setDecisionsHistory] = useState<AccessDecisionRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'TODOS' | AccountApprovalStatus>('TODOS');
  const [searchQuery, setSearchQuery] = useState<string>('');
  // Empresas grandes: contas vêm do servidor em páginas, já filtradas por busca e situação
  const [paginated, setPaginated] = useState(false);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [accountsTotal, setAccountsTotal] = useState(0);
  const [totalAccounts, setTotalAccounts] = useState(0);
  const filterRef = React.useRef({ q: '', status: 'TODOS' as string, paginated: false, loaded: 0 });
  filterRef.current.q = searchQuery;
  filterRef.current.status = statusFilter;
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Modal state for explicit Role + Permissions + Reason configuration before decision
  const [decisionModal, setDecisionModal] = useState<{
    target: Employee;
    action: 'APROVAR' | 'RECUSAR' | 'SUSPENDER' | 'ALTERAR_PERMISSOES';
    accessLevel: UserRole;
    department: Department;
    roleTitle: string;
    location: string;
    permissoesPaginas: string[];
    reason: string;
  } | null>(null);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Modal state for admin changing any collaborator's password (persisted in Neon)
  const [passwordModalTarget, setPasswordModalTarget] = useState<Employee | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [requireChangeOnNextLogin, setRequireChangeOnNextLogin] = useState(true);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  const openPasswordModal = (acc: Employee) => {
    setPasswordModalTarget(acc);
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setRequireChangeOnNextLogin(acc.id !== currentUser.id);
    setShowNewPassword(false);
    setPasswordModalError('');
  };

  const handleSaveUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalTarget || isSavingPassword) return;
    if (newPasswordInput.length < 8) {
      const msg = 'A nova senha deve ter no mínimo 8 caracteres.';
      setPasswordModalError(msg);
      emitPortalToast({ type: 'error', title: 'Senha inválida', message: msg });
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      const msg = 'A confirmação de senha não confere com a nova senha.';
      setPasswordModalError(msg);
      emitPortalToast({ type: 'error', title: 'Senha não confere', message: msg });
      return;
    }

    setIsSavingPassword(true);
    setPasswordModalError('');
    try {
      const res = await apiAdminChangeUserPassword(passwordModalTarget.id, {
        password: newPasswordInput,
        mustChangePassword: requireChangeOnNextLogin,
      });
      if (!res.ok) {
        const err = res.error || 'Não foi possível alterar a senha no banco de dados.';
        setPasswordModalError(err);
        emitPortalToast({ type: 'error', title: 'Erro ao alterar senha', message: err });
        return;
      }

      const targetName = passwordModalTarget.name;
      setPasswordModalTarget(null);
      const okMsg = `Senha de ${targetName} alterada e salva no Neon com sucesso.`;
      setFeedbackBanner({ type: 'success', message: okMsg });
      emitPortalToast({ type: 'success', title: 'Senha alterada', message: okMsg });
      await loadData();
    } catch {
      const err = 'Falha de comunicação com o servidor ao salvar a nova senha.';
      setPasswordModalError(err);
      emitPortalToast({ type: 'error', title: 'Erro de comunicação', message: err });
    } finally {
      setIsSavingPassword(false);
    }
  };

  const loadData = useCallback(async (append = false) => {
    setIsLoading(true);
    try {
      const f = filterRef.current;
      const res = await apiFetchAdminAccessRequests(
        f.paginated ? { q: f.q.trim(), status: f.status, limit: 100, offset: append ? f.loaded : 0 } : undefined
      );
      if (res.ok) {
        const isPaged = Boolean(res.accountsPaginated);
        f.paginated = isPaged;
        setPaginated(isPaged);
        setStatusCounts(res.statusCounts || {});
        setAccountsTotal(res.accountsTotal ?? res.accounts.length);
        setTotalAccounts(res.totalAccounts ?? res.accounts.length);
        setAccounts((prev) => {
          const next = append ? [...prev, ...res.accounts] : res.accounts;
          f.loaded = next.length;
          return next;
        });
        setPendingCount(res.pendingCount);
        setDecisionsHistory(res.decisionsHistory);
        onPendingCountChange?.(res.pendingCount);
        // Lista parcial não pode substituir a lista de colaboradores do app
        if (!isPaged) onAccountsUpdated?.(res.accounts);
      } else {
        setFeedbackBanner({
          type: 'error',
          message: res.error || 'Falha ao carregar solicitações de acesso do banco.',
        });
      }
    } catch {
      setFeedbackBanner({
        type: 'error',
        message: 'Erro de conexão com o servidor ao consultar solicitações de uso.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [onPendingCountChange, onAccountsUpdated]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Com paginação, busca e filtro de situação são aplicados no servidor
  useEffect(() => {
    if (!paginated) return;
    const timer = window.setTimeout(() => void loadData(false), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, statusFilter, paginated]);

  const openDecisionModal = (
    target: Employee,
    action: 'APROVAR' | 'RECUSAR' | 'SUSPENDER' | 'ALTERAR_PERMISSOES'
  ) => {
    setFeedbackBanner(null);
    const defaultRole: UserRole = target.accessLevel || 'FUNCIONARIO';
    const resolvedSector = resolveEmployeeSectorLabel(target) as Department;
    const defaultPerms =
      Array.isArray(target.permissoesPaginas) && target.permissoesPaginas.length > 0
        ? Array.from(new Set(target.permissoesPaginas))
        : getDefaultPermissionsForDepartment(resolvedSector, defaultRole, target.accessProfile);

    setDecisionModal({
      target,
      action,
      accessLevel: defaultRole,
      department: resolvedSector,
      roleTitle: target.roleTitle || `Colaborador (${resolvedSector})`,
      location: target.location || 'BA - Salvador',
      permissoesPaginas: defaultPerms,
      reason: '',
    });
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal || isSubmittingDecision) return;

    setIsSubmittingDecision(true);
    setFeedbackBanner(null);
    try {
      const res = await apiSubmitAdminDecision(decisionModal.target.id, {
        action: decisionModal.action,
        accessLevel: decisionModal.accessLevel,
        accessProfile: resolveAccessProfileFromSector(
          decisionModal.department,
          decisionModal.accessLevel,
          undefined,
          decisionModal.roleTitle
        ),
        department: decisionModal.department,
        roleTitle: decisionModal.roleTitle,
        location: decisionModal.location,
        permissoesPaginas: decisionModal.permissoesPaginas,
        reason: decisionModal.reason,
      });

      if (!res.ok) {
        const msg = res.error || 'O servidor recusou a operação administrativa.';
        setFeedbackBanner({
          type: 'error',
          message: msg,
        });
        emitPortalToast({ type: 'error', message: msg });
        return;
      }

      const okMsg = `Decisão (${decisionModal.action}) efetivada no servidor para ${decisionModal.target.name}.`;
      setFeedbackBanner({
        type: 'success',
        message: okMsg,
      });
      emitPortalToast({ type: 'success', message: okMsg });
      setDecisionModal(null);
      await loadData();
    } catch {
      const err = 'Erro de comunicação ao efetivar decisão no servidor.';
      setFeedbackBanner({
        type: 'error',
        message: err,
      });
      emitPortalToast({ type: 'error', message: err });
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  const filteredAccounts = paginated ? accounts : accounts.filter((acc) => {
    const status = acc.approvalStatus || 'APROVADO';
    if (statusFilter !== 'TODOS' && status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const sectorLabel = resolveEmployeeSectorLabel(acc).toLowerCase();
      return (
        acc.name.toLowerCase().includes(q) ||
        (acc.login || acc.email).toLowerCase().includes(q) ||
        acc.department.toLowerCase().includes(q) ||
        sectorLabel.includes(q)
      );
    }
    return true;
  });

  const activeAdminsCount = accounts.filter(
    (a) =>
      a.accessLevel === 'ADMINISTRADOR' &&
      (a.approvalStatus || 'APROVADO') === 'APROVADO' &&
      a.active
  ).length;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-[#080B0D] text-white rounded-xl p-5 border border-[#FFD400]/40 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 stroke-[2.3]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-white">Liberação de uso</h2>
              <span
                data-testid="pending-requests-badge"
                className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-[#FFD400] text-[#080B0D]"
              >
                {pendingCount} Pendente(s) no Banco
              </span>
            </div>
            <p className="text-xs text-gray-300 mt-1">
              Aprove, recuse ou suspenda solicitações de acesso. Defina explicitamente o perfil e
              as permissões de cada conta. Senhas nunca são exibidas.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadData(false)}
          className="bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#FFD400] ${isLoading ? 'animate-spin' : ''}`} />
          <span>Atualizar Banco</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          role="alert"
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-red-50 border-red-300 text-[#E5252A]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#E5252A]" />
            )}
            <span>{feedbackBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-gray-400 hover:text-gray-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Distinction Summary Cards: Existing Users vs Pending Requests */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            Colaboradores Ativos
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-extrabold text-emerald-700 tabular-nums">
              {paginated ? (statusCounts.APROVADO || 0) : accounts.filter((a) => (a.approvalStatus || 'APROVADO') === 'APROVADO' && a.active).length}
            </span>
            <span className="text-[11px] text-gray-400">no Neon</span>
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            Solicitações Pendentes
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              data-testid="summary-pending-count"
              className={`text-xl font-extrabold tabular-nums ${
                pendingCount > 0 ? 'text-amber-600' : 'text-gray-700'
              }`}
            >
              {pendingCount}
            </span>
            <span className="text-[11px] text-gray-400">
              {pendingCount === 0 ? 'fila em dia' : 'aguardando'}
            </span>
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            Total Cadastrado
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-extrabold text-[#15191D] tabular-nums">
              {paginated ? totalAccounts : accounts.length}
            </span>
            <span className="text-[11px] text-gray-400">usuários</span>
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            Administradores
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-extrabold text-[#15191D] tabular-nums">
              {activeAdminsCount}
            </span>
            <span className="text-[11px] text-gray-400">ativos</span>
          </div>
        </div>
      </div>

      {/* Status Filter Bar & Search */}
      <div className="bg-white rounded-xl p-4 border border-gray-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['TODOS', 'PENDENTE', 'APROVADO', 'RECUSADO', 'SUSPENSO'] as const).map((st) => {
            const count =
              paginated
                ? st === 'TODOS' ? totalAccounts : statusCounts[st] || 0
                : st === 'TODOS'
                ? accounts.length
                : accounts.filter((a) => (a.approvalStatus || 'APROVADO') === st).length;
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#080B0D] text-[#FFD400]'
                    : 'bg-[#F3F5F7] text-gray-700 hover:bg-gray-200'
                }`}
              >
                <span>{st}</span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.2 rounded ${
                    active ? 'bg-[#FFD400] text-[#080B0D]' : 'bg-white text-gray-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar nome, usuário ou setor..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#F3F5F7] border border-gray-200 text-xs font-medium"
          />
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-white rounded-xl border border-gray-200/80 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#080B0D] text-white uppercase text-[10px] font-extrabold tracking-wider">
                <th className="py-3 px-4">Nome</th>
                <th className="py-3 px-3">Usuário</th>
                <th className="py-3 px-3">Setor / Perfil</th>
                <th className="py-3 px-3">Data da solicitação</th>
                <th className="py-3 px-3">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-6 text-center">
                    {statusFilter === 'PENDENTE' ? (
                      <div className="max-w-md mx-auto space-y-3">
                        <div className="w-11 h-11 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                          <CheckCircle2 className="w-6 h-6" />
                        </div>
                        <h3 className="text-sm font-extrabold text-[#080B0D]">
                          Nenhuma solicitação de acesso pendente
                        </h3>
                        <p className="text-xs text-gray-500 leading-relaxed">
                          Todos os <strong>{accounts.length} colaboradores corporativos</strong> cadastrados já possuem acesso aprovado e sincronizado no Neon PostgreSQL. Novas solicitações de acesso realizadas por colaboradores na tela inicial entrarão automaticamente nesta fila para deliberação do administrador.
                        </p>
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() => setStatusFilter('TODOS')}
                            className="bg-[#080B0D] hover:bg-black text-[#FFD400] text-xs font-bold px-4 py-2 rounded-lg cursor-pointer transition shadow-xs inline-flex items-center gap-1.5"
                          >
                            <span>Ver Todos os Colaboradores ({accounts.length})</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="py-4 text-gray-500 font-semibold">
                        Nenhum registro encontrado para o filtro selecionado.
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const status: AccountApprovalStatus = acc.approvalStatus || 'APROVADO';
                  const badge = STATUS_BADGE_STYLES[status];
                  const isSelf = acc.id === currentUser.id;
                  const isLastActiveAdmin =
                    acc.accessLevel === 'ADMINISTRADOR' &&
                    status === 'APROVADO' &&
                    acc.active &&
                    activeAdminsCount <= 1;

                  const formattedDate = acc.requestedAt
                    ? new Date(acc.requestedAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : acc.joinedAt || '02/01/2020';

                  return (
                    <tr key={acc.id} className="hover:bg-gray-50/90 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={resolveAvatarUrl(acc, systemConfig)}
                            alt={acc.name}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover aspect-square border-2 border-[#FFD400] shrink-0 bg-[#15191D]"
                          />
                          <div>
                            <p className="font-extrabold text-[#15191D] flex items-center gap-1.5">
                              <span>{acc.name}</span>
                              {isSelf && (
                                <span className="text-[10px] font-bold bg-[#080B0D] text-[#FFD400] px-1.5 py-0.5 rounded">
                                  Você
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-gray-500">{acc.roleTitle}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 font-mono font-bold text-[#15191D]">
                        {acc.login || acc.email}
                      </td>

                      <td className="py-3.5 px-3">
                        <p className="font-bold text-[#15191D]">{resolveEmployeeSectorLabel(acc)}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="inline-block font-mono text-[10px] font-extrabold bg-[#080B0D] text-[#FFD400] px-1.5 py-0.5 rounded">
                            {acc.accessLevel}
                          </span>
                          {acc.accessProfile && acc.accessProfile !== acc.accessLevel && (
                            <span className="inline-block font-mono text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded">
                              {acc.accessProfile}
                            </span>
                          )}
                          {acc.accessLevel !== 'ADMINISTRADOR' && (
                            <span className="inline-block font-mono text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">
                              {(acc.permissoesPaginas?.length || 0)} págs
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 font-mono text-[11px] text-gray-600">
                        {formattedDate}
                      </td>

                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold ${badge.bg} ${badge.text}`}
                        >
                          {status === 'PENDENTE' && <Clock className="w-3 h-3" />}
                          {status === 'APROVADO' && <CheckCircle2 className="w-3 h-3" />}
                          {status === 'RECUSADO' && <UserX className="w-3 h-3" />}
                          {status === 'SUSPENSO' && <Ban className="w-3 h-3" />}
                          <span>{badge.label}</span>
                        </span>
                        {acc.approvedBy && (
                          <p className="text-[10px] text-gray-400 mt-1 truncate max-w-[180px]">
                            Por: {acc.approvedBy}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {!isSelf && !isLastActiveAdmin && <button type="button" aria-label={`Excluir cadastro de ${acc.name}`} onClick={() => {setDeleteTarget(acc);setDeleteError('');}} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100"><Trash2 className="h-3.5 w-3.5" />Excluir cadastro</button>}
                          {/* Permitir acesso */}
                          {status !== 'APROVADO' && (
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => openDecisionModal(acc, 'APROVAR')}
                              title={
                                isSelf
                                  ? 'Você não pode aprovar a própria conta'
                                  : 'Definir perfil/permissões e permitir acesso'
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 transition ${
                                isSelf
                                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                  : 'bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] cursor-pointer shadow-2xs'
                              }`}
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Permitir acesso</span>
                            </button>
                          )}

                          {/* Alterar senha (vinculado ao Neon para qualquer colaborador) */}
                          <button
                            type="button"
                            aria-label={`Alterar senha de ${acc.name}`}
                            onClick={() => openPasswordModal(acc)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FFFBEB] hover:bg-[#FFD400]/40 text-[#080B0D] border border-[#FFD400]/60 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Alterar senha</span>
                          </button>

                          {/* Configurar Permissões (para contas já aprovadas) */}
                          {status === 'APROVADO' && (
                            <button
                              type="button"
                              onClick={() => openDecisionModal(acc, 'ALTERAR_PERMISSOES')}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F3F5F7] hover:bg-[#FFD400]/30 text-[#15191D] border border-gray-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>Permissões</span>
                            </button>
                          )}

                          {/* Recusar */}
                          {status !== 'RECUSADO' && (
                            <button
                              type="button"
                              disabled={isLastActiveAdmin}
                              onClick={() => openDecisionModal(acc, 'RECUSAR')}
                              title={
                                isLastActiveAdmin
                                  ? 'Não é permitido desativar o último administrador ativo'
                                  : 'Recusar acesso e bloquear conta'
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                isLastActiveAdmin
                                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                  : 'bg-red-50 hover:bg-red-100 text-[#E5252A] border border-red-200 cursor-pointer'
                              }`}
                            >
                              <UserX className="w-3.5 h-3.5" />
                              <span>Recusar</span>
                            </button>
                          )}

                          {/* Suspender acesso */}
                          {status !== 'SUSPENSO' && (
                            <button
                              type="button"
                              disabled={isLastActiveAdmin}
                              onClick={() => openDecisionModal(acc, 'SUSPENDER')}
                              title={
                                isLastActiveAdmin
                                  ? 'Não é permitido suspender o último administrador ativo'
                                  : 'Suspender acesso e revogar sessões ativas imediatamente'
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                isLastActiveAdmin
                                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                  : 'bg-[#080B0D] hover:bg-gray-800 text-white cursor-pointer'
                              }`}
                            >
                              <Ban className="w-3.5 h-3.5 text-[#FFD400]" />
                              <span>Suspender acesso</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {paginated && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-gray-100 text-xs text-gray-600">
            <span>
              Mostrando {accounts.length.toLocaleString('pt-BR')} de {accountsTotal.toLocaleString('pt-BR')} conta(s)
              {searchQuery.trim() || statusFilter !== 'TODOS' ? ' com os filtros atuais' : ''}
            </span>
            {accounts.length < accountsTotal && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void loadData(true)}
                className="px-3.5 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400] font-extrabold disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? 'Carregando…' : 'Carregar mais'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modal: Alterar Senha de Qualquer Colaborador (Neon) */}
      <CorporateModal
        isOpen={!!passwordModalTarget}
        onClose={() => {
          if (!isSavingPassword) setPasswordModalTarget(null);
        }}
        title="Alterar Senha do Colaborador"
        subtitle={
          passwordModalTarget
            ? `${passwordModalTarget.name} (${passwordModalTarget.login || passwordModalTarget.email})`
            : ''
        }
        icon={<KeyRound className="w-5 h-5" />}
        maxWidth="md"
        isLoading={isSavingPassword}
        footer={
          <>
            <button
              type="button"
              disabled={isSavingPassword}
              onClick={() => setPasswordModalTarget(null)}
              className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="admin-change-password-form"
              disabled={isSavingPassword}
              className="rounded-lg bg-[#FFD400] hover:bg-[#ffdf33] px-4 py-2 text-xs font-extrabold text-[#080B0D] disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {isSavingPassword ? 'Salvando no Neon...' : 'Salvar Nova Senha'}
            </button>
          </>
        }
      >
        <form
          id="admin-change-password-form"
          onSubmit={handleSaveUserPassword}
          className="space-y-4 text-xs"
        >
          <div className="p-3 rounded-xl bg-[#F8FAFC] border border-gray-200">
            <p className="font-bold text-[#080B0D]">{passwordModalTarget?.name}</p>
            <p className="text-gray-500 mt-0.5">
              Setor: <strong>{passwordModalTarget ? resolveEmployeeSectorLabel(passwordModalTarget) : ''}</strong> • Acesso: <strong>{passwordModalTarget?.accessLevel}</strong>
            </p>
          </div>

          <div>
            <label htmlFor="admin-new-password" className="block font-bold text-gray-700 mb-1">
              Nova senha *
            </label>
            <div className="relative">
              <input
                id="admin-new-password"
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                value={newPasswordInput}
                onChange={(e) => {
                  setNewPasswordInput(e.target.value);
                  if (passwordModalError) setPasswordModalError('');
                }}
                placeholder="Mínimo de 8 caracteres"
                className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#FFD400] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-[#080B0D] cursor-pointer"
                aria-label={showNewPassword ? 'Ocultar senha' : 'Visualizar senha'}
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Use pelo menos 8 caracteres (sem repetir o mesmo caractere ou senhas comuns).
            </p>
          </div>

          <div>
            <label htmlFor="admin-confirm-password" className="block font-bold text-gray-700 mb-1">
              Confirmar nova senha *
            </label>
            <input
              id="admin-confirm-password"
              type={showNewPassword ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={128}
              value={confirmPasswordInput}
              onChange={(e) => {
                setConfirmPasswordInput(e.target.value);
                if (passwordModalError) setPasswordModalError('');
              }}
              placeholder="Repita a nova senha"
              className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#FFD400] focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={requireChangeOnNextLogin}
              onChange={(e) => setRequireChangeOnNextLogin(e.target.checked)}
              className="mt-0.5 rounded accent-[#080B0D]"
            />
            <span className="text-gray-700 font-medium leading-snug">
              Exigir que este colaborador defina uma nova senha pessoal no próximo acesso.
            </span>
          </label>

          {passwordModalError && (
            <p role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
              {passwordModalError}
            </p>
          )}
        </form>
      </CorporateModal>

      {/* Audit History of Access Release Decisions */}
      <CorporateModal isOpen={!!deleteTarget} onClose={() => {if(!isDeleting)setDeleteTarget(null);}} title="Excluir cadastro" subtitle="Exclusão do acesso com preservação do histórico" maxWidth="md" footer={<><button type="button" disabled={isDeleting} onClick={() => setDeleteTarget(null)} className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-bold">Cancelar</button><button type="button" disabled={isDeleting} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50" onClick={async () => {
        if(!deleteTarget || isDeleting)return;setIsDeleting(true);setDeleteError('');
        try {const result=await apiDeleteUser(deleteTarget.id);if(!result.ok)throw Error(result.error || 'Não foi possível excluir o cadastro.');setDeleteTarget(null);const okMsg='Cadastro excluído. Sessões revogadas e histórico preservado.';setFeedbackBanner({type:'success',message:okMsg});emitPortalToast({type:'success',message:okMsg});await loadData();}
        catch(e){const err=(e as Error).message;setDeleteError(err);emitPortalToast({type:'error',message:err});}finally{setIsDeleting(false);}
      }}>{isDeleting?'Excluindo...':'Excluir cadastro'}</button></>}>
        <p className="text-sm text-gray-700">Excluir o cadastro de <strong>{deleteTarget?.name}</strong> ({deleteTarget?.login || deleteTarget?.email})?</p><p className="mt-3 text-sm text-gray-500">O usuário será removido da lista e não poderá entrar. Suas sessões serão encerradas; documentos, fretes e históricos anteriores serão preservados.</p>{deleteError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
      </CorporateModal>
      <div className="bg-white rounded-xl p-5 border border-gray-200/80 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-[#15191D]">
              Registro Auditado de Decisões Administrativas (Liberação de uso)
            </h3>
            <p className="text-xs text-gray-500">
              Histórico imutável com administrador responsável, data real do servidor, ação e motivo
            </p>
          </div>
          <span className="font-mono text-[10px] font-bold bg-[#080B0D] text-[#FFD400] px-2.5 py-1 rounded">
            {decisionsHistory.length} decisão(ões)
          </span>
        </div>

        {decisionsHistory.length === 0 ? (
          <p className="text-xs text-gray-400 py-3">
            Nenhuma decisão manual registrada nesta sessão ainda.
          </p>
        ) : (
          <div className="divide-y divide-gray-100 max-h-60 overflow-y-auto">
            {decisionsHistory.map((d) => (
              <div
                key={d.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono text-[10px] font-extrabold bg-[#080B0D] text-[#FFD400] px-2 py-0.5 rounded mr-2">
                    {d.action} → {d.newStatus}
                  </span>
                  <strong className="text-[#15191D]">{d.targetName}</strong>{' '}
                  <span className="text-gray-500 font-mono">({d.targetLogin})</span>
                  <span className="text-gray-500"> • Perfil definido: {d.accessLevel}</span>
                  {d.reason && (
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      <strong>Motivo:</strong> {d.reason}
                    </p>
                  )}
                </div>
                <div className="text-right text-[11px] text-gray-500 shrink-0 font-mono">
                  <p className="font-bold text-[#15191D]">Admin: {d.adminName}</p>
                  <p>{d.timestampFormatted}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Explicit Profile, Permissions & Decision Confirmation */}
      {decisionModal && (
        <CorporateModal
          isOpen={Boolean(decisionModal)}
          onClose={() => setDecisionModal(null)}
          maxWidth="2xl"
          icon={<ShieldAlert className="w-5 h-5" />}
          title={
            decisionModal.action === 'APROVAR'
              ? 'Permitir Acesso e Definir Permissões'
              : decisionModal.action === 'RECUSAR'
              ? 'Recusar Solicitação de Acesso'
              : decisionModal.action === 'SUSPENDER'
              ? 'Suspender Acesso e Revogar Sessões'
              : 'Atualizar Perfil e Permissões'
          }
          subtitle={`Conta: ${decisionModal.target.name} (${
            decisionModal.target.login || decisionModal.target.email
          })`}
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setDecisionModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="admin-decision-form"
                disabled={isSubmittingDecision}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer ${
                  decisionModal.action === 'RECUSAR' || decisionModal.action === 'SUSPENDER'
                    ? 'bg-[#E5252A] hover:bg-red-700 text-white'
                    : 'bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D]'
                }`}
              >
                {isSubmittingDecision
                  ? 'Efetivando no servidor…'
                  : decisionModal.action === 'APROVAR'
                  ? 'Confirmar e Permitir Acesso'
                  : decisionModal.action === 'RECUSAR'
                  ? 'Confirmar Recusa'
                  : decisionModal.action === 'SUSPENDER'
                  ? 'Confirmar Suspensão e Revogar Sessões'
                  : 'Salvar Permissões'}
              </button>
            </div>
          }
        >
          <form
            id="admin-decision-form"
            onSubmit={handleConfirmDecision}
            className="space-y-4 text-xs"
          >
            {(decisionModal.action === 'APROVAR' ||
              decisionModal.action === 'ALTERAR_PERMISSOES') && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-extrabold text-[#15191D] mb-1">
                      Perfil de Acesso (RBAC) *
                    </label>
                    <select
                      value={decisionModal.accessLevel}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRole;
                        setDecisionModal({
                          ...decisionModal,
                          accessLevel: nextRole,
                          permissoesPaginas: getDefaultPermissionsForDepartment(
                            decisionModal.department,
                            nextRole
                          ),
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                    >
                      <option value="FUNCIONARIO">FUNCIONÁRIO (Padrão)</option>
                      <option value="DIRETORIA">DIRETORIA</option>
                      <option value="ADMINISTRADOR">ADMINISTRADOR</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-extrabold text-[#15191D] mb-1">
                      Setor Corporativo *
                    </label>
                    <select
                      value={decisionModal.department}
                      onChange={(e) => {
                        const nextDept = e.target.value as Department;
                        setDecisionModal({
                          ...decisionModal,
                          department: nextDept,
                          permissoesPaginas: getDefaultPermissionsForDepartment(
                            nextDept,
                            decisionModal.accessLevel
                          ),
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                    >
                      <option value="Comercial">Comercial</option>
                      <option value="Expedição">Expedição</option>
                      <option value="Monitoramento">Monitoramento</option>
                      <option value="Emissão de Documentos">Emissão de Documentos (CT-e, MDF-e, CIOT)</option>
                      <option value="Painel TV">Painel TV (TV do galpão)</option>
                      <option value="Financeiro">Financeiro</option>
                      <option value="Recursos Humanos">Recursos Humanos</option>
                      <option value="Diretoria">Diretoria</option>
                      <option value="Administrativo">Administrativo</option>
                      <option value="Logística">Logística</option>
                      <option value="Operacional">Operacional</option>
                      <option value="Segurança">Segurança</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-extrabold text-[#15191D] mb-1">
                    Cargo / Função
                  </label>
                  <input
                    type="text"
                    value={decisionModal.roleTitle}
                    onChange={(e) =>
                      setDecisionModal({ ...decisionModal, roleTitle: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-extrabold text-[#15191D] mb-1">Unidade (filial)</label>
                  <UnitSelect
                    value={decisionModal.location}
                    onChange={(v) => setDecisionModal({ ...decisionModal, location: v })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="font-extrabold text-[#15191D]">
                      Permissões Explícitas de Páginas e Módulos{' '}
                      <span className="font-mono text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded ml-1">
                        {decisionModal.permissoesPaginas.length}/{AVAILABLE_MODULES.length} ativas
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionModal({
                            ...decisionModal,
                            permissoesPaginas: [...ALL_MODULE_IDS],
                          })
                        }
                        className="text-[10px] font-bold bg-[#FFD400]/40 hover:bg-[#FFD400] text-[#080B0D] px-2 py-0.5 rounded cursor-pointer"
                      >
                        Marcar Todos
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionModal({
                            ...decisionModal,
                            permissoesPaginas: getDefaultPermissionsForDepartment(
                              decisionModal.department,
                              decisionModal.accessLevel
                            ),
                          })
                        }
                        className="text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.5 rounded cursor-pointer"
                      >
                        Padrão do Setor
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionModal({
                            ...decisionModal,
                            permissoesPaginas: ['inicio'],
                          })
                        }
                        className="text-[10px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-600 px-2 py-0.5 rounded cursor-pointer"
                      >
                        Mínimo (Início)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-[#F8FAFC] border border-gray-200 p-2.5 rounded-xl max-h-60 overflow-y-auto">
                    {AVAILABLE_MODULES.map((mod) => {
                      const checked = decisionModal.permissoesPaginas.includes(mod.id);
                      return (
                        <label
                          key={mod.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition ${
                            checked
                              ? 'bg-amber-50/90 border-[#FFD400] font-bold text-[#15191D] shadow-2xs'
                              : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? Array.from(new Set([...decisionModal.permissoesPaginas, mod.id]))
                                : decisionModal.permissoesPaginas.filter((id) => id !== mod.id);
                              setDecisionModal({
                                ...decisionModal,
                                permissoesPaginas: next.length > 0 ? next : ['inicio'],
                              });
                            }}
                            className="mt-0.5 rounded text-[#080B0D]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate">{mod.label}</span>
                              <span
                                className={`text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                  checked
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-gray-100 text-gray-500'
                                }`}
                              >
                                {checked ? 'ATIVA' : mod.badgeCategory}
                              </span>
                            </div>
                            <p className="text-[10px] text-gray-500 font-normal leading-tight line-clamp-2 mt-0.5">
                              {mod.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block font-extrabold text-[#15191D] mb-1">
                Motivo / Observação da Decisão Administrativa
              </label>
              <textarea
                rows={2}
                value={decisionModal.reason}
                onChange={(e) =>
                  setDecisionModal({ ...decisionModal, reason: e.target.value })
                }
                placeholder="Informe o motivo ou justificativa para registro na auditoria..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </form>
        </CorporateModal>
      )}
    </div>
  );
};
