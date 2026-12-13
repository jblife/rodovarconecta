import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileSearch,
  FileText,
  FolderOpen,
  Inbox,
  Megaphone,
  Newspaper,
  Pause,
  Play,
  PlusCircle,
  RefreshCw,
  Route as RouteIcon,
  ShieldAlert,
  Truck,
  Wallet,
  Zap,
  Ban,
  Briefcase,
  Building2,
  Users,
  Tv,
  MessageSquare,
  Contact,
  Megaphone as MegaphoneIcon,
  type LucideIcon,
  IdCard,
  Radar,
  PackageCheck,
  Navigation,
  Warehouse,
  FileCheck2,
} from 'lucide-react';
import type { Announcement, Employee, MenuSection, SystemConfig } from '../types';
import {
  type WorkspaceActionCategory,
  type WorkspaceActionItem,
  type WorkspaceActionSeverity,
  type WorkspaceHomePayload,
  type WorkspacePeriodKey as WorkspacePeriod,
  type WorkspaceQuickAction,
} from '../lib/homeData';
import { hasPagePermission } from '../lib/permissions';
import { getAuthHeaders } from '../lib/serverApi';
import {
  appQueryClient,
  FREIGHTS_UPDATED_EVENT,
  freightQueryKeys,
} from '../lib/freightQueryCache';
import { compareInternalFirst } from '../lib/activityOrder';
import { WelcomeBannerCarousel } from './WelcomeBannerCarousel';
import './HomePremium.css';

export type WorkspaceNavigationTarget = {
  section: MenuSection;
  recordId?: string;
  actionHint?: string;
};

type Props = {
  user: Employee;
  config: SystemConfig | null | undefined;
  notifications?: any[];
  navigate: (s: MenuSection) => void;
  navigateWorkspace?: (target: WorkspaceNavigationTarget) => void;
  openAnnouncement: (a: Announcement) => void;
  openNotifications?: () => void;
  accessNotification?: (n: any) => void;
  openContacts?: () => void;
};

type ActionSeverityFilter = 'open' | 'all' | WorkspaceActionSeverity;

const SEVERITY_LABEL: Record<WorkspaceActionSeverity, string> = {
  urgente: 'Urgente',
  pendente: 'Pendente',
  normal: 'Normal',
  concluido: 'Concluída',
};

/** Imagens de reserva para comunicados sem capa (variam para a página não ficar repetitiva). */
const FALLBACK_COVERS = [
  '/assets/banner-rodovar-conecta-highway.png',
  '/assets/banner-rodovar-truck.jpg',
  '/assets/header-sunset.jpg',
  '/assets/featured-truck.jpg',
];
const coverFor = (a: Announcement, idx: number) => a.coverImage || FALLBACK_COVERS[idx % FALLBACK_COVERS.length];

const ACTIONS_PREVIEW = 4;

function renderSeverityIcon(severity: WorkspaceActionSeverity) {
  switch (severity) {
    case 'urgente':
      return <ShieldAlert size={12} aria-hidden="true" />;
    case 'pendente':
      return <Clock size={12} aria-hidden="true" />;
    case 'normal':
      return <FileText size={12} aria-hidden="true" />;
    case 'concluido':
      return <CheckCircle2 size={12} aria-hidden="true" />;
  }
}

/**
 * Atalhos complementares: toda página liberada para a pessoa vira um atalho (em tempo real,
 * conforme as permissões), completando a linha até o lado direito da tela.
 */
/** Guia rápido da Início: no máximo 6 atalhos para todos os perfis. */
export const HOME_GUIDE_LIMIT = 6;

const PAGE_SHORTCUTS: { section: MenuSection; label: string; description: string; Icon: LucideIcon }[] = [
  { section: 'fretes_comercial', label: 'Fretes Comercial', description: 'Negociações e envio à Expedição', Icon: Truck },
  { section: 'fretes_expedicao', label: 'Fretes Expedição', description: 'Fechamento e liberação', Icon: ClipboardCheck },
  { section: 'fretes_ativos', label: 'Fretes Ativos', description: 'Monitoramento em tempo real', Icon: Truck },
  { section: 'monitora_2xr', label: 'MONITORA 2XR', description: 'Fila ao vivo, chapa, munk e lembretes', Icon: Radar },
  { section: 'clientes', label: 'Clientes', description: 'Carteira, rastreio e histórico', Icon: Building2 },
  { section: 'motoristas_bloqueados', label: 'Motoristas Bloqueados', description: 'Consultar CPF e placa', Icon: Ban },
  { section: 'escritorio_gerente', label: 'Escritório do Gerente', description: 'Ocorrências, lembretes e checklist', Icon: Briefcase },
  { section: 'rh_pessoas', label: 'RH · Gestão de Pessoas', description: 'Fichas, fotos e contracheques', Icon: IdCard },
  { section: 'painel_tv', label: 'Painel TV', description: 'Quadro de fretes do galpão', Icon: Tv },
  { section: 'comunicados', label: 'Mural', description: 'Comunicados e notícias', Icon: MegaphoneIcon },
  { section: 'mensagens' as MenuSection, label: 'Mensagens', description: 'Conversas com a equipe', Icon: MessageSquare },
  { section: 'solicitacoes', label: 'Solicitações', description: 'Abrir ou acompanhar chamados', Icon: Inbox },
  { section: 'agenda', label: 'Agenda', description: 'Reuniões e eventos oficiais', Icon: CalendarDays },
  { section: 'documentos', label: 'Documentos', description: 'Manuais e normas vigentes', Icon: FolderOpen },
  { section: 'diretorio', label: 'Diretório', description: 'Contatos da equipe', Icon: Contact },
  { section: 'financeiro', label: 'Financeiro', description: 'Pagamentos e comprovantes', Icon: Wallet },
  { section: 'administracao', label: 'Administração', description: 'Usuários, unidades e backups', Icon: Users },
];

function renderQuickActionIcon(iconKey: WorkspaceQuickAction['iconKey']) {
  switch (iconKey) {
    case 'new_freight':
      return <PlusCircle size={22} aria-hidden="true" />;
    case 'routing':
      return <RouteIcon size={22} aria-hidden="true" />;
    case 'collection_auth':
      return <ClipboardCheck size={22} aria-hidden="true" />;
    case 'cte':
      return <FileSearch size={22} aria-hidden="true" />;
    case 'finance':
      return <Wallet size={22} aria-hidden="true" />;
    case 'fleet':
      return <Truck size={22} aria-hidden="true" />;
    case 'requests':
      return <Inbox size={22} aria-hidden="true" />;
    case 'agenda':
      return <CalendarDays size={22} aria-hidden="true" />;
    case 'documents':
      return <FolderOpen size={22} aria-hidden="true" />;
    case 'rh':
      return <IdCard size={22} aria-hidden="true" />;
    case 'monitora':
      return <Radar size={22} aria-hidden="true" />;
    case 'expedition':
      return <PackageCheck size={22} aria-hidden="true" />;
    case 'mural':
      return <Megaphone size={22} aria-hidden="true" />;
    case 'active':
      return <Navigation size={22} aria-hidden="true" />;
    case 'logistics':
      return <Warehouse size={22} aria-hidden="true" />;
    case 'emission':
      return <FileCheck2 size={22} aria-hidden="true" />;
    case 'tv':
      return <Tv size={22} aria-hidden="true" />;
    case 'directory':
      return <Contact size={22} aria-hidden="true" />;
    default:
      return <Zap size={22} aria-hidden="true" />;
  }
}

export async function fetchWorkspaceHome(period: WorkspacePeriod): Promise<WorkspaceHomePayload> {
  const res = await fetch(`/api/workspace/home?period=${encodeURIComponent(period)}`, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || !json.ok) {
    throw new Error(json?.error || 'Não foi possível carregar os dados da página inicial.');
  }
  return json as WorkspaceHomePayload;
}

/**
 * Página Início: capa de boas-vindas, atalhos, comunicado em destaque, últimas atualizações,
 * central de ações (resumida) e próximos eventos. Indicadores e gráficos ficam em Estatísticas.
 */
export function HomePremium({ user, config, navigate, navigateWorkspace, openAnnouncement }: Props) {
  const period: WorkspacePeriod = 'all';
  const [workspace, setWorkspace] = useState<WorkspaceHomePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const [severityFilter, setSeverityFilter] = useState<ActionSeverityFilter>('open');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | WorkspaceActionCategory>('ALL');
  const [showAllActions, setShowAllActions] = useState<boolean>(false);

  const [newsIndex, setNewsIndex] = useState<number>(0);
  const [newsPaused, setNewsPaused] = useState<boolean>(false);
  const [newsHover, setNewsHover] = useState<boolean>(false);

  const canComunicados = hasPagePermission(user, 'comunicados');
  const canAgenda = hasPagePermission(user, 'agenda');
  const canAdmin = hasPagePermission(user, 'administracao');
  const canEstatisticas = hasPagePermission(user, 'estatisticas');
  const permsSignature = JSON.stringify(user.permissoesPaginas || []);

  useEffect(() => {
    let alive = true;
    if (!workspace) setLoading(true);
    setLoadError(null);
    void appQueryClient
      .fetchQuery({
        queryKey: freightQueryKeys.workspaceHome(user.id, period),
        queryFn: () => fetchWorkspaceHome(period),
        staleTime: 30_000,
      })
      .then((payload) => {
        if (!alive) return;
        setWorkspace(payload);
        setLoading(false);
      })
      .catch((err: any) => {
        if (!alive) return;
        setLoadError(err?.message || 'Falha ao atualizar os dados da página inicial.');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user.id, user.accessProfile, permsSignature, reloadTick]);

  const handleManualRefresh = useCallback(async () => {
    await appQueryClient.invalidateQueries({ queryKey: ['rodovar-workspace', user.id || 'anon', 'home'] });
    setReloadTick((t) => t + 1);
  }, [user.id]);

  useEffect(() => {
    const refreshAfterMutation = () => {
      void appQueryClient.invalidateQueries({ queryKey: ['rodovar-workspace', user.id || 'anon', 'home'] });
      setReloadTick((t) => t + 1);
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') refreshAfterMutation();
    };
    window.addEventListener(FREIGHTS_UPDATED_EVENT, refreshAfterMutation);
    window.addEventListener('rodovar:workspace-updated', refreshAfterMutation);
    window.addEventListener('focus', onFocusOrVisible);
    return () => {
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, refreshAfterMutation);
      window.removeEventListener('rodovar:workspace-updated', refreshAfterMutation);
      window.removeEventListener('focus', onFocusOrVisible);
    };
  }, [user.id]);

  const dispatchNavigation = useCallback(
    (target: WorkspaceNavigationTarget) => {
      if (navigateWorkspace) {
        navigateWorkspace(target);
        return;
      }
      navigate(target.section);
    },
    [navigate, navigateWorkspace]
  );

  // Central de ações
  const allActionItems = workspace?.actionCenter.items || [];
  const availableCategories = useMemo(() => {
    const map = new Map<WorkspaceActionCategory, string>();
    for (const item of allActionItems) if (!map.has(item.category)) map.set(item.category, item.categoryLabel);
    return Array.from(map.entries());
  }, [allActionItems]);
  const filteredActionItems = useMemo(
    () =>
      allActionItems.filter((item) => {
        if (severityFilter === 'open') {
          if (item.severity === 'concluido') return false;
        } else if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
        if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
        return true;
      }),
    [allActionItems, severityFilter, categoryFilter]
  );
  const visibleActionItems = showAllActions ? filteredActionItems : filteredActionItems.slice(0, ACTIONS_PREVIEW);

  // Comunicados
  const announcements = useMemo(() => {
    const raw = workspace?.announcements || [];
    return [...raw].filter((a) => !a.archived).sort((a, b) => compareInternalFirst(a, b));
  }, [workspace?.announcements]);
  const featuredIdx = newsIndex % Math.max(announcements.length, 1);
  const featured = announcements[featuredIdx];
  const latestUpdates = announcements.filter((a) => a.id !== featured?.id).slice(0, 3);

  useEffect(() => {
    if (
      newsPaused ||
      newsHover ||
      announcements.length < 2 ||
      (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    )
      return;
    const timer = window.setInterval(() => setNewsIndex((i) => i + 1), 8000);
    return () => window.clearInterval(timer);
  }, [newsPaused, newsHover, announcements.length]);

  const events = workspace?.events || [];
  // Só mostra atalhos de páginas que a pessoa pode abrir agora (atualiza junto com as permissões)
  const quickActions = (workspace?.quickActions || []).filter((qa) => hasPagePermission(user, qa.targetSection));
  const extraShortcuts = useMemo(() => {
    const used = new Set<string>(quickActions.map((qa) => qa.targetSection));
    if (canEstatisticas) used.add('estatisticas');
    return PAGE_SHORTCUTS.filter((p) => !used.has(p.section) && hasPagePermission(user, p.section));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspace, canEstatisticas]);
  // Guia rápido: atalhos do setor (vindos do servidor), depois Estatísticas e páginas liberadas — limitado a 6
  const guideItems = useMemo(() => {
    const items: { key: string; label: string; description: string; icon: React.ReactNode; onClick: () => void }[] = [];
    for (const qa of quickActions)
      items.push({ key: qa.id, label: qa.label, description: qa.description, icon: renderQuickActionIcon(qa.iconKey), onClick: () => dispatchNavigation({ section: qa.targetSection, actionHint: qa.actionHint }) });
    // Setor com Guia rápido padronizado: mostra exatamente a lista do setor
    if (quickActions.some((qa) => qa.id.startsWith('qg-'))) return items.slice(0, HOME_GUIDE_LIMIT);
    if (canEstatisticas)
      items.push({ key: 'estatisticas', label: 'Estatísticas', description: 'Indicadores e gráficos', icon: <BarChart3 size={22} />, onClick: () => dispatchNavigation({ section: 'estatisticas' }) });
    for (const { section, label, description, Icon } of extraShortcuts)
      items.push({ key: section, label, description, icon: <Icon size={22} aria-hidden="true" />, onClick: () => dispatchNavigation({ section }) });
    return items.slice(0, HOME_GUIDE_LIMIT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickActions, canEstatisticas, extraShortcuts]);
  const firstName = (user.name || '').split(' ')[0];

  const handleActionClick = (item: WorkspaceActionItem) =>
    dispatchNavigation({ section: item.targetSection, recordId: item.targetRecordId, actionHint: item.filterHint });

  const isUrgentAnnouncement = (a: Announcement) => a.priority === 'Urgente' || a.priority === 'Importante';

  return (
    <div className="home-workspace hp2" data-testid="rodovar-inicio">
      {/* 1. CAPA DE BOAS-VINDAS */}
      <section aria-label="Boas-vindas RODOVAR CONECTA">
        <WelcomeBannerCarousel
          systemConfig={config}
          userAccessLevel={user.accessLevel}
          compactWorkspace
          greetingName={firstName}
          sectorLabel={workspace?.profile.sectorLabel || user.department}
          adminLabel="Painel Admin & Liberação"
          onViewAnnouncements={() => navigate('comunicados')}
          onOpenAdminPanel={canAdmin ? () => navigate('administracao') : undefined}
        />
      </section>

      {loadError && (
        <div role="status" className="hp2-alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => void handleManualRefresh()}>
            <RefreshCw size={12} /> Tentar novamente
          </button>
        </div>
      )}

      {/* 2. GUIA RÁPIDO: no máximo 6 atalhos (os do setor primeiro). Não substitui o menu lateral. */}
      {guideItems.length > 0 && (
        <section aria-label="Guia rápido" className="hp2-guide">
          <div className="hp2-guide-head">
            <strong>Guia rápido</strong>
          </div>
          <div className={`hp2-shortcuts${user.accessLevel === 'ADMINISTRADOR' ? '' : ' hp2-shortcuts--mobile4'}`}>
            {guideItems.map((it) => (
              <button key={it.key} type="button" className="hp2-shortcut" onClick={it.onClick}>
                <span className="hp2-shortcut-icon">{it.icon}</span>
                <strong>{it.label}</strong>
                <small>{it.description}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 3. COMUNICADO EM DESTAQUE (grande) */}
      {canComunicados && (
        <section aria-label="Comunicado em destaque" className="hp2-featured">
          {featured ? (
            <div
              className="hp2-featured-card"
              onMouseEnter={() => setNewsHover(true)}
              onMouseLeave={() => setNewsHover(false)}
              onFocusCapture={() => setNewsHover(true)}
              onBlurCapture={() => setNewsHover(false)}
            >
              <div className="hp2-featured-media">
                <img src={coverFor(featured, featuredIdx)} alt="" />
                <span className="hp2-featured-kicker">
                  <Megaphone size={14} /> Comunicado em destaque
                </span>
              </div>
              <div className="hp2-featured-body">
                <span className={'hp2-tag' + (isUrgentAnnouncement(featured) ? ' is-urgent' : '')}>
                  {featured.priority === 'Normal' ? featured.category : featured.priority}
                </span>
                <h2>{featured.title}</h2>
                <p className="hp2-featured-meta">
                  {featured.dateFormatted} · {featured.authorName}
                  {featured.department ? ` · ${featured.department}` : ''}
                </p>
                <p className="hp2-featured-summary">{featured.summary}</p>
                <div className="hp2-featured-actions">
                  <button type="button" className="hp2-btn-primary" onClick={() => openAnnouncement(featured)}>
                    Ler comunicado <ChevronRight size={16} />
                  </button>
                  <button type="button" className="hp2-btn-ghost" onClick={() => navigate('comunicados')}>
                    Ver todos
                  </button>
                </div>
                {announcements.length > 1 && (
                  <div className="hp2-dots">
                    <button
                      type="button"
                      aria-label="Comunicado anterior"
                      onClick={() => setNewsIndex((i) => (i + announcements.length - 1) % announcements.length)}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    {announcements.slice(0, 8).map((a, i) => (
                      <button
                        key={a.id}
                        type="button"
                        aria-label={`Exibir comunicado ${i + 1}`}
                        aria-pressed={featuredIdx === i}
                        onClick={() => setNewsIndex(i)}
                        className={'hp2-dot' + (featuredIdx === i ? ' is-on' : '')}
                      />
                    ))}
                    <button type="button" aria-label="Próximo comunicado" onClick={() => setNewsIndex((i) => i + 1)}>
                      <ChevronRight size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label={newsPaused ? 'Retomar carrossel' : 'Pausar carrossel'}
                      onClick={() => setNewsPaused((v) => !v)}
                    >
                      {newsPaused ? <Play size={14} /> : <Pause size={14} />}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="hp2-empty">{loading ? 'Carregando comunicados…' : 'Nenhum comunicado publicado ainda.'}</div>
          )}
        </section>
      )}

      {/* 4. ÚLTIMAS ATUALIZAÇÕES (cartões com imagem) */}
      {canComunicados && latestUpdates.length > 0 && (
        <section aria-label="Últimas atualizações" className="hp2-section">
          <div className="hp2-section-head">
            <h2>
              <Newspaper size={20} /> Últimas atualizações
            </h2>
            <button type="button" className="hp2-link" onClick={() => navigate('comunicados')}>
              Ver mural completo <ChevronRight size={14} />
            </button>
          </div>
          <div className="hp2-news-grid">
            {latestUpdates.map((a, i) => (
              <button key={a.id} type="button" className="hp2-news-card" onClick={() => openAnnouncement(a)}>
                <span className="hp2-news-media">
                  <img src={coverFor(a, i + 1)} alt="" loading="lazy" />
                  <span className={'hp2-tag hp2-tag--overlay' + (isUrgentAnnouncement(a) ? ' is-urgent' : '')}>
                    {a.priority === 'Normal' ? a.category : a.priority}
                  </span>
                </span>
                <span className="hp2-news-body">
                  <strong>{a.title}</strong>
                  <small>
                    {a.dateFormatted} · {a.department || a.category}
                  </small>
                  {a.summary && <span className="hp2-news-summary">{a.summary}</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 5. CENTRAL DE AÇÕES (resumida) + PRÓXIMOS EVENTOS */}
      <section className="hp2-bottom">
        <div className="hp2-card">
          <div className="hp2-card-head">
            <div>
              <h2>
                <ShieldAlert size={19} /> Minha Central de Ações
              </h2>
              <p>Pendências do seu fluxo, das mais urgentes para as demais</p>
            </div>
            <div className="hp2-counters">
              <button
                type="button"
                aria-pressed={severityFilter === 'urgente'}
                className={'hp2-counter is-red' + (severityFilter === 'urgente' ? ' is-on' : '')}
                onClick={() => setSeverityFilter((p) => (p === 'urgente' ? 'open' : 'urgente'))}
              >
                <b>{workspace?.actionCenter.urgentCount ?? 0}</b> Urgentes
              </button>
              <button
                type="button"
                aria-pressed={severityFilter === 'pendente'}
                className={'hp2-counter is-yellow' + (severityFilter === 'pendente' ? ' is-on' : '')}
                onClick={() => setSeverityFilter((p) => (p === 'pendente' ? 'open' : 'pendente'))}
              >
                <b>{workspace?.actionCenter.pendingCount ?? 0}</b> Pendentes
              </button>
              <button
                type="button"
                aria-pressed={severityFilter === 'concluido'}
                className={'hp2-counter is-green' + (severityFilter === 'concluido' ? ' is-on' : '')}
                onClick={() => setSeverityFilter((p) => (p === 'concluido' ? 'open' : 'concluido'))}
              >
                <b>{workspace?.actionCenter.completedTodayCount ?? 0}</b> Hoje
              </button>
            </div>
          </div>

          {availableCategories.length > 1 && (
            <select
              aria-label="Filtrar por frente"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as 'ALL' | WorkspaceActionCategory);
                setShowAllActions(false);
              }}
              className="hp2-select"
            >
              <option value="ALL">Todas as frentes</option>
              {availableCategories.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          )}

          {loading && !workspace ? (
            <div className="hp2-skeletons">
              {[1, 2, 3].map((i) => (
                <div key={i} />
              ))}
            </div>
          ) : visibleActionItems.length === 0 ? (
            <div className="hp2-empty hp2-empty--ok">
              <CheckCircle2 size={22} />
              <strong>Tudo em dia por aqui</strong>
              <span>Nenhuma pendência neste filtro.</span>
            </div>
          ) : (
            <div className="hp2-actions">
              {visibleActionItems.map((item) => (
                <button key={item.id} type="button" className="hp2-action" data-severity={item.severity} onClick={() => handleActionClick(item)}>
                  <span className="hp2-action-badge" data-severity={item.severity}>
                    {renderSeverityIcon(item.severity)}
                    {SEVERITY_LABEL[item.severity]}
                  </span>
                  <span className="hp2-action-main">
                    <strong>{item.title}</strong>
                    <small>
                      {item.categoryLabel} · {item.subtitle}
                    </small>
                  </span>
                  <span className="hp2-action-date">{item.dateFormatted}</span>
                  <ChevronRight size={15} className="hp2-action-arrow" />
                </button>
              ))}
              {filteredActionItems.length > ACTIONS_PREVIEW && (
                <button type="button" className="hp2-more" onClick={() => setShowAllActions((v) => !v)}>
                  {showAllActions ? 'Mostrar menos' : `Ver todas as ${filteredActionItems.length} ações`}
                </button>
              )}
            </div>
          )}
        </div>

        <aside className="hp2-card" aria-label="Próximos eventos">
          <div className="hp2-card-head">
            <div>
              <h2>
                <CalendarDays size={19} /> Próximos eventos
              </h2>
              <p>Agenda corporativa (horário da Bahia)</p>
            </div>
            {canAgenda && (
              <button type="button" className="hp2-link" onClick={() => navigate('agenda')}>
                Agenda <ChevronRight size={14} />
              </button>
            )}
          </div>
          {!canAgenda ? (
            <div className="hp2-empty">Agenda corporativa não habilitada para este perfil.</div>
          ) : events.length === 0 ? (
            <div className="hp2-empty">{loading ? 'Carregando agenda…' : 'Nenhum evento próximo cadastrado.'}</div>
          ) : (
            <div className="hp2-events">
              {events.slice(0, 5).map((ev) => {
                const d = new Date(`${ev.dateIso}T12:00:00-03:00`);
                const month = d
                  .toLocaleDateString('pt-BR', { month: 'short', timeZone: 'America/Bahia' })
                  .replace('.', '')
                  .toUpperCase();
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className="hp2-event"
                    onClick={() => dispatchNavigation({ section: 'agenda', recordId: ev.id })}
                  >
                    <span className="hp2-event-date">
                      <b>{ev.dateIso.slice(8)}</b>
                      <small>{month}</small>
                    </span>
                    <span className="hp2-event-main">
                      <strong>{ev.title}</strong>
                      <small>
                        {ev.department || ev.organizer || 'Corporativo'} ·{' '}
                        {ev.allDay ? 'Dia inteiro' : ev.start || 'Horário a definir'}
                      </small>
                    </span>
                    <span className="hp2-event-tag">{ev.category || ev.badgeLabel || 'Evento'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </section>
    </div>
  );
}
