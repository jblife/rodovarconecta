import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchEmployeeStats, searchEmployees, useEmployeesMeta, type EmployeeStats } from '../lib/employeeDirectory';
import { isOfficialManager } from '../lib/permissions';
import {
  Users, Layers, UserCheck, Search, LayoutGrid, List, Mail, Phone, MessageSquare, User, MoreVertical,
  Building2, MapPin, CalendarDays, Smartphone, BadgeCheck, Inbox,
} from 'lucide-react';
import type { Employee, SystemConfig } from '../types';
import { CorporateModal } from './ui/CorporateModal';
import { DirectMessageBox } from './DirectMessageBox';
import { apiDmConversations, apiDmUnread, type DirectConversationDto } from '../lib/serverApi';
import { OPEN_PROFILE_EVENT, OPEN_PROFILE_STORAGE_KEY, requestOpenCollaboratorProfile } from '../lib/collaboratorProfileEvents';
import './CollaboratorsPremium.css';

const DEFAULT_AVATAR = '/assets/default-avatar.png';
const DEFAULT_COVER = '/assets/banner-rodovar-conecta-highway.png';
export { requestOpenCollaboratorProfile };

function formatJoined(value?: string): string {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isNaN(d.getTime()) && /\d{4}-\d{2}-\d{2}/.test(value)) {
    return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  }
  return value;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function Avatar({ src, className }: { src?: string; className?: string }) {
  return (
    <img
      className={className}
      src={src || DEFAULT_AVATAR}
      alt=""
      loading="lazy"
      onError={(event) => {
        if (!event.currentTarget.src.endsWith(DEFAULT_AVATAR)) event.currentTarget.src = DEFAULT_AVATAR;
      }}
    />
  );
}

export function CollaboratorsPremium({
  employees, currentUser, systemConfig, onChat, onOpenMessages, onAdmin,
}: {
  employees: Employee[];
  currentUser: Employee;
  systemConfig?: SystemConfig;
  onChat?: (employee: Employee) => void;
  onOpenMessages?: () => void;
  onAdmin: () => void;
}) {
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('Todos');
  const [mode, setMode] = useState<'cards' | 'list'>('cards');
  const [selected, setSelected] = useState<Employee | null>(null);
  const [unread, setUnread] = useState<{ total: number; porRemetente: Record<string, number> }>({ total: 0, porRemetente: {} });
  const [inboxOpen, setInboxOpen] = useState(false);
  const [conversations, setConversations] = useState<DirectConversationDto[] | null>(null);
  // Empresas grandes: lista parcial no app, busca e números vêm do servidor
  const meta = useEmployeesMeta();
  const remote = meta.truncated;
  const PAGE = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [remoteRows, setRemoteRows] = useState<Employee[]>([]);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteStats, setRemoteStats] = useState<EmployeeStats | null>(null);
  useEffect(() => { setVisibleCount(PAGE); }, [search, department, mode]);
  useEffect(() => {
    if (!remote) return;
    const ctrl = new AbortController();
    void fetchEmployeeStats(ctrl.signal).then(setRemoteStats).catch(() => undefined);
    return () => ctrl.abort();
  }, [remote]);
  useEffect(() => {
    if (!remote) return;
    const ctrl = new AbortController();
    setRemoteLoading(true);
    const timer = window.setTimeout(() => {
      searchEmployees({ q: search.trim(), department, limit: 60, offset: 0, signal: ctrl.signal })
        .then((r) => { setRemoteRows(r.employees); setRemoteTotal(r.total); })
        .catch(() => undefined)
        .finally(() => setRemoteLoading(false));
    }, 300);
    return () => { ctrl.abort(); window.clearTimeout(timer); };
  }, [remote, search, department]);
  const loadMoreRemote = () => {
    setRemoteLoading(true);
    searchEmployees({ q: search.trim(), department, limit: 60, offset: remoteRows.length })
      .then((r) => { setRemoteRows((prev) => [...prev, ...r.employees]); setRemoteTotal(r.total); })
      .catch(() => undefined)
      .finally(() => setRemoteLoading(false));
  };

  const departments = useMemo(
    () => remote && remoteStats?.departments?.length
      ? remoteStats.departments
      : [...new Set(employees.map((e) => e.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [employees, remote, remoteStats]
  );
  const rows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return employees
      .filter((e) => (department === 'Todos' || e.department === department) &&
        [e.name, e.roleTitle, e.department].join(' ').toLocaleLowerCase('pt-BR').includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [employees, search, department]);

  const stats = useMemo(() => {
    const active = employees.filter((e) => e.active !== false && e.approvalStatus !== 'PENDENTE');
    const pending = employees.filter((e) => e.approvalStatus === 'PENDENTE').length;
    const firstAccess = active.filter((e) => e.mustChangePassword).length;
    const since = Date.now() - 30 * 86_400_000;
    const recent = employees.filter((e) => {
      const t = Date.parse(e.joinedAt || e.approvedAt || '');
      return Number.isFinite(t) && t >= since;
    }).length;
    const leaders = active.filter((e) => e.accessLevel === 'DIRETORIA' || e.accessLevel === 'ADMINISTRADOR' || /gerente|diretor|coordenador|supervisor/i.test(e.roleTitle || '')).length;
    const bySector = new Map<string, number>();
    for (const e of active) bySector.set(e.department || 'Sem setor', (bySector.get(e.department || 'Sem setor') || 0) + 1);
    if (remote && remoteStats) {
      return { active: remoteStats.active, inactive: remoteStats.inactive, pending: remoteStats.pending, firstAccess: remoteStats.firstAccess, recent: remoteStats.recent, leaders: remoteStats.leaders, bySector: new Map(Object.entries(remoteStats.byDepartment)) };
    }
    return { active: active.length, inactive: employees.length - active.length - pending, pending, firstAccess, recent, leaders, bySector };
  }, [employees, remote, remoteStats]);
  const sectorBreakdown = useMemo(
    () => [...stats.bySector.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')),
    [stats]
  );
  const maxSector = Math.max(1, ...sectorBreakdown.map((d) => d.count));
  const kpis = [
    { icon: UserCheck, label: 'Colaboradores ativos', value: stats.active, hint: stats.inactive > 0 ? `${stats.inactive} inativo(s)` : 'Todos com acesso liberado', tone: 'green' },
    { icon: Layers, label: 'Setores com equipe', value: sectorBreakdown.length, hint: sectorBreakdown[0] ? `Maior: ${sectorBreakdown[0].name} (${sectorBreakdown[0].count})` : '', tone: 'blue' },
    { icon: BadgeCheck, label: 'Lideranças', value: stats.leaders, hint: 'Diretoria, gerência e administração', tone: 'dark' },
    { icon: CalendarDays, label: 'Novos (30 dias)', value: stats.recent, hint: 'Entraram no portal no último mês', tone: 'yellow' },
    { icon: Users, label: 'Aguardando 1º acesso', value: stats.firstAccess, hint: 'Ainda não trocaram a senha inicial', tone: stats.firstAccess > 0 ? 'amber' : 'green' },
    { icon: Search, label: 'Cadastros pendentes', value: stats.pending, hint: stats.pending > 0 ? 'Aguardando aprovação da Administração' : 'Nenhum cadastro aguardando', tone: stats.pending > 0 ? 'amber' : 'green' },
  ];
  const master = currentUser.id === 'emp-admin-master' && currentUser.accessLevel === 'ADMINISTRADOR';
  const canViewStats = currentUser.accessLevel === 'ADMINISTRADOR' || currentUser.accessLevel === 'DIRETORIA' ||
    currentUser.accessProfile === 'DIRETORIA' || currentUser.accessProfile === 'FINANCEIRO' ||
    isOfficialManager(currentUser);
  const coverUrl = systemConfig?.profileCover?.imageUrl || DEFAULT_COVER;
  const coverPos = `${systemConfig?.profileCover?.focusX ?? 50}% ${systemConfig?.profileCover?.focusY ?? 50}%`;

  const refreshUnread = useCallback(() => {
    void apiDmUnread().then(setUnread).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshUnread();
    const t = window.setInterval(() => document.visibilityState === 'visible' && refreshUnread(), 15000);
    return () => window.clearInterval(t);
  }, [refreshUnread]);

  // Abrir perfil pedido por outra tela (ex.: paleta de comandos "Enviar Mensagem")
  useEffect(() => {
    const open = (id: string | null) => {
      if (!id) return;
      const emp = employees.find((e) => e.id === id);
      if (emp) {
        setSelected(emp);
        try { sessionStorage.removeItem(OPEN_PROFILE_STORAGE_KEY); } catch { /* sem storage */ }
      }
    };
    try { open(sessionStorage.getItem(OPEN_PROFILE_STORAGE_KEY)); } catch { /* sem storage */ }
    const handler = (ev: Event) => open(String((ev as CustomEvent).detail || ''));
    window.addEventListener(OPEN_PROFILE_EVENT, handler);
    return () => window.removeEventListener(OPEN_PROFILE_EVENT, handler);
  }, [employees]);

  const openInbox = () => {
    setInboxOpen(true);
    setConversations(null);
    void apiDmConversations().then(setConversations);
  };

  const openProfile = (e: Employee) => {
    setInboxOpen(false);
    setSelected(e);
  };

  const closeProfile = () => {
    setSelected(null);
    refreshUnread();
  };

  const contacts = (e: Employee) => (
    <div className="cc-contacts">
      {e.email && <a href={'mailto:' + e.email}><Mail size={15} /><span>{e.email}</span></a>}
      {e.phoneExt && <p><Phone size={15} /><span>{e.phoneExt}</span></p>}
    </div>
  );

  return (
    <section className="cc-premium">
      <header className="cc-banner">
        <span className="cc-symbol"><Users size={36} /></span>
        <div>
          <h1>Central de Colaboradores</h1>
          <p>Diretório de pessoas, setores e mensagens diretas entre profissionais da RODOVAR.</p>
        </div>
      </header>

      {canViewStats && (
        <section className="cc-insights" aria-label="Indicadores da equipe">
          <div className="cc-kpis">
            {kpis.map((k) => (
              <article key={k.label} className="cc-kpi" data-tone={k.tone}>
                <span className="cc-kpi-icon"><k.icon size={20} /></span>
                <div>
                  <strong>{k.value}</strong>
                  <p>{k.label}</p>
                  {k.hint && <small>{k.hint}</small>}
                </div>
              </article>
            ))}
          </div>
          <div className="cc-dist">
            <header>
              <h3>Equipe por setor</h3>
              <span>Clique para filtrar</span>
            </header>
            <ul>
              {sectorBreakdown.map((d) => (
                <li key={d.name}>
                  <button type="button" className={department === d.name ? 'is-active' : ''} onClick={() => setDepartment(department === d.name ? 'Todos' : d.name)}>
                    <span className="cc-dist-name">{d.name}</span>
                    <span className="cc-dist-bar"><i style={{ width: `${Math.max(6, (d.count / maxSector) * 100)}%` }} /></span>
                    <span className="cc-dist-count">{d.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="cc-toolbar">
        <label className="cc-search">
          <Search size={19} />
          <input aria-label="Buscar colaborador" placeholder="Buscar colaborador por nome, cargo ou setor..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select aria-label="Departamento" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="Todos">Todos os Departamentos</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </select>
        <div className="cc-modes">
          <button aria-label="Visualização em cards" aria-pressed={mode === 'cards'} onClick={() => setMode('cards')}><LayoutGrid size={20} /></button>
          <button aria-label="Visualização em lista" aria-pressed={mode === 'list'} onClick={() => setMode('list')}><List size={20} /></button>
        </div>
        <button className="cc-inbox-btn" onClick={() => (onOpenMessages ? onOpenMessages() : openInbox())} aria-label={`Mensagens${unread.total ? `, ${unread.total} não lidas` : ''}`}>
          <Inbox size={18} /> Mensagens
          {unread.total > 0 && <span className="cc-badge">{unread.total > 99 ? '99+' : unread.total}</span>}
        </button>
        {master && <button className="cc-primary" onClick={onAdmin}>Gerenciar contas</button>}
      </div>

      {remote && (
        <p className="cc-count" role="status">{remoteLoading ? 'Buscando…' : `Mostrando ${remoteRows.length.toLocaleString('pt-BR')} de ${remoteTotal.toLocaleString('pt-BR')} colaborador(es)`}</p>
      )}
      <div className={'cc-grid cc-' + mode}>
        {(remote ? remoteRows : rows.slice(0, visibleCount)).map((e) => {
          const n = unread.porRemetente[e.id] || 0;
          const self = e.id === currentUser.id;
          return (
            <article key={e.id} className="cc-card">
              <div className="cc-person">
                <span className="cc-avatar-wrap">
                  <Avatar src={e.avatar} />
                  {n > 0 && <span className="cc-badge cc-badge--avatar" aria-label={`${n} mensagens não lidas`}>{n}</span>}
                </span>
                <div>
                  <h2>{e.name}{self && <em className="cc-you"> (você)</em>}</h2>
                  <p>{e.roleTitle || 'Cargo não informado'}</p>
                  <span className="cc-sector" data-sector={e.accessProfile}>{e.department}</span>
                </div>
                {master && (
                  <details className="cc-menu">
                    <summary aria-label={'Opções de ' + e.name}><MoreVertical size={20} /></summary>
                    <button onClick={onAdmin}>Administrar contas</button>
                  </details>
                )}
              </div>
              <div className="cc-card-bottom">
                {contacts(e)}
                <div className="cc-actions">
                  {!self && e.active !== false && (
                    <button onClick={() => (onChat ? onChat(e) : openProfile(e))} aria-label={`Mensagem para ${e.name}`}><MessageSquare size={16} />Mensagem</button>
                  )}
                  <button className="cc-primary" onClick={() => openProfile(e)}><User size={16} />Ver Perfil</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!remote && rows.length > visibleCount && (
        <div className="cc-more"><button type="button" onClick={() => setVisibleCount((n) => n + PAGE)}>Mostrar mais ({(rows.length - visibleCount).toLocaleString('pt-BR')} restantes)</button></div>
      )}
      {remote && remoteRows.length < remoteTotal && (
        <div className="cc-more"><button type="button" disabled={remoteLoading} onClick={loadMoreRemote}>{remoteLoading ? 'Carregando…' : `Mostrar mais (${(remoteTotal - remoteRows.length).toLocaleString('pt-BR')} restantes)`}</button></div>
      )}
      {!(remote ? remoteRows.length || remoteLoading : rows.length) && <p role="status" className="cc-empty">Nenhum colaborador encontrado para os filtros selecionados.</p>}

      {/* Caixa de entrada */}
      <CorporateModal isOpen={inboxOpen} onClose={() => setInboxOpen(false)} title="Mensagens" subtitle="Suas conversas com outros profissionais" maxWidth="xl">
        <div className="cc-inbox">
          {conversations === null && <p className="cc-inbox-state">Carregando conversas…</p>}
          {conversations?.length === 0 && (
            <p className="cc-inbox-state">Nenhuma conversa ainda. Abra o perfil de um colaborador para enviar a primeira mensagem.</p>
          )}
          {conversations?.map((c) => {
            const emp = employees.find((e) => e.id === c.other.id);
            return (
              <button key={c.conversationId} type="button" className={'cc-inbox-row' + (c.unread ? ' is-unread' : '')} disabled={!emp} onClick={() => emp && openProfile(emp)}>
                <Avatar src={emp?.avatar || c.other.avatar} />
                <span className="cc-inbox-main">
                  <strong>{c.other.name}</strong>
                  <small>{c.other.roleTitle} · {c.other.department}</small>
                  {c.lastMessage && <span className="cc-inbox-last">{c.lastMessage.fromMe ? 'Você: ' : ''}{c.lastMessage.text}</span>}
                </span>
                <span className="cc-inbox-meta">
                  {c.lastMessage && <small>{relativeTime(c.lastMessage.createdAtIso)}</small>}
                  {c.unread > 0 && <span className="cc-badge">{c.unread}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </CorporateModal>

      {/* Perfil premium com caixa de mensagens */}
      <CorporateModal isOpen={!!selected} onClose={closeProfile} title="Perfil do Colaborador" subtitle="Informações profissionais e mensagens diretas" maxWidth="5xl">
        {selected && (
          <div className="cp-profile">
            <div className="cp-cover">
              <img src={selected.coverUrl || coverUrl} style={{ objectPosition: coverPos }} alt="" onError={(e) => { e.currentTarget.src = DEFAULT_COVER; }} />
              <div className="cp-cover-shade" />
            </div>
            <div className="cp-identity">
              <Avatar src={selected.avatar} className="cp-avatar" />
              <div className="cp-names">
                <h2>{selected.name}</h2>
                <p>{selected.roleTitle || 'Colaborador RODOVAR'}</p>
                <div className="cp-chips">
                  <span className="cc-sector" data-sector={selected.accessProfile}>{selected.department}</span>
                  <span className={'cp-status' + (selected.active !== false ? ' is-on' : '')}>
                    <BadgeCheck size={14} />{selected.active !== false ? 'Ativo' : 'Inativo'}
                  </span>
                </div>
              </div>
            </div>
            <div className="cp-body">
              <aside className="cp-info">
                <h3>Contato e dados profissionais</h3>
                <dl>
                  <div><dt><Mail size={16} />E-mail corporativo</dt><dd>{selected.email ? <a href={'mailto:' + selected.email}>{selected.email}</a> : 'Não informado'}</dd></div>
                  <div><dt><Phone size={16} />Telefone / Ramal</dt><dd>{selected.phoneExt || 'Não informado'}</dd></div>
                  {selected.phone && <div><dt><Smartphone size={16} />Celular</dt><dd>{selected.phone}</dd></div>}
                  <div><dt><Building2 size={16} />Departamento</dt><dd>{selected.department || 'Não informado'}</dd></div>
                  {selected.location && <div><dt><MapPin size={16} />Unidade</dt><dd>{selected.location}</dd></div>}
                  {selected.joinedAt && <div><dt><CalendarDays size={16} />Na RODOVAR desde</dt><dd>{formatJoined(selected.joinedAt)}</dd></div>}
                </dl>
              </aside>
              <section className="cp-messages" aria-label="Mensagens">
                <DirectMessageBox other={selected} currentUser={currentUser} onRead={refreshUnread} />
              </section>
            </div>
          </div>
        )}
      </CorporateModal>
    </section>
  );
}
