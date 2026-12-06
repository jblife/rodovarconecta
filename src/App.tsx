import {HomePremium, type WorkspaceNavigationTarget} from './components/HomePremium';
import { createPollGate, getEmployeesMeta, setEmployeesMeta } from './lib/employeeDirectory';
import { loadOperationalUnits } from './lib/operationalUnits';
import { requestOpenConversation } from './lib/collaboratorProfileEvents';
import {clearPrivateFreightCache} from './lib/freightQueryCache';
import {validatePortalBackup} from './lib/adminBackup';
import {portalLoading} from './lib/portalLoading';
import {usePortalInitialized, useAuthenticatedPanelLoading} from './components/GlobalLoading';
import {notificationUrl,notificationRecord,notificationMatches,orderedNotifications} from './lib/notificationNavigation';
import './components/NotificationsClean.css';
import { GlobalToastViewport, emitPortalToast } from './components/ui/GlobalToastViewport';
import { OpeningAnnouncementGate } from './components/mural/OpeningAnnouncementGate';
import { OfflineStatusBar } from './components/OfflineStatusBar';
import { clearOfflineCache, setOfflineUser } from './lib/offlineSync';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useState, useRef } from 'react';
import { FirstAccessPassword } from './components/FirstAccessPassword';
import {
  Activity,
  FileCheck2,
  Bell,
  BarChart3,
  Building2,
  Monitor,
  Briefcase,
  Radar,
  Warehouse,
  Ban,
  UserCheck,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  Download,
  FileText,
  Folder,
  HelpCircle,
  Home,
  Leaf,
  Link2,
  LogIn,
  Megaphone,
  MessageSquare,
  Phone,
  Route,
  Search,
  Shield,
  ShieldCheck,
  Truck,
  User,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { RodovarLogo } from './components/RodovarLogo';
import { UserProfileMenu } from './components/UserProfileMenu';
import { LoginScreen } from './components/LoginScreen';
const MobileDeviceView = lazy(() =>
  import('./components/MobileSimulatorModal').then((m) => ({ default: m.MobileDeviceView }))
);
const SectorNotificationFlowView = lazy(() =>
  import('./components/SectorNotificationFlowView').then((m) => ({
    default: m.SectorNotificationFlowView,
  }))
);
// Mural em pacote próprio (leve): não depende de baixar o módulo grande ModulesView
const loadMuralModule = () => import('./components/MuralPremium');
const MotoristasBloqueadosView = lazy(() => import('./components/MotoristasBloqueadosView').then((m) => ({ default: m.MotoristasBloqueadosView })));
const Monitora2xrView = lazy(() => import('./components/monitora/Monitora2xrView').then((m) => ({ default: m.Monitora2xrView })));
const RhPessoasView = lazy(() => import('./components/rh/RhPessoasView').then((m) => ({ default: m.RhPessoasView })));
const EscritorioGerenteView = lazy(() => import('./components/EscritorioGerenteView').then((m) => ({ default: m.EscritorioGerenteView })));
const TvBoardView = lazy(() => import('./components/TvBoardView').then((m) => ({ default: m.TvBoardView })));
const ClientesView = lazy(() => import('./components/ClientesView').then((m) => ({ default: m.ClientesView })));
const MuralPremiumView = lazy(() => loadMuralModule().then((m) => ({ default: m.MuralPremium })));
const ModulesView = lazy(() =>
  import('./components/ModulesView').then((m) => ({ default: m.ModulesView }))
);
const FinanceiroFretesView = lazy(() =>
  import('./components/FinanceiroFretesView').then((m) => ({
    default: m.FinanceiroFretesView,
  }))
);
const FretesAtivosView = lazy(() =>
  import('./components/FretesAtivosView').then((m) => ({ default: m.FretesAtivosView }))
);
const MeusFretesComercialView = lazy(() =>
  import('./components/MeusFretesComercialView').then((m) => ({
    default: m.MeusFretesComercialView,
  }))
);
const MeusFretesExpedicaoView = lazy(() =>
  import('./components/MeusFretesExpedicaoView').then((m) => ({
    default: m.MeusFretesExpedicaoView,
  }))
);
const RoteirizacaoInteligenteView = lazy(() =>
  import('./components/RoteirizacaoInteligenteView').then((m) => ({
    default: m.RoteirizacaoInteligenteView,
  }))
);
const FrotaRodovarView = lazy(() =>
  import('./components/FrotaRodovarView').then((m) => ({
    default: m.FrotaRodovarView,
  }))
);
const RhServiceDesk = lazy(() =>
  import('./components/RhServiceDesk').then((m) => ({
    default: m.RhServiceDesk,
  }))
);
const EstatisticasView = lazy(() =>
  import('./components/EstatisticasView').then((m) => ({
    default: m.EstatisticasView,
  }))
);
const CentroLogisticoView = lazy(() =>
  import('./components/centro/CentroLogisticoView').then((m) => ({
    default: m.CentroLogisticoView,
  }))
);
const EmissaoDocumentosView = lazy(() =>
  import('./components/EmissaoDocumentosView').then((m) => ({
    default: m.EmissaoDocumentosView,
  }))
);
const AutorizacoesColetaView = lazy(() =>
  import('./components/AutorizacoesColetaView').then((m) => ({
    default: m.AutorizacoesColetaView,
  }))
);
import {
  hasFreightAlertAudience,
  hasPagePermission,
  permittedHome,
  getDefaultPermissionsForDepartment,
  normalizePortalNotificationPreferences,
  shouldUserReceiveNotification,
} from './lib/permissions';
import {
  INITIAL_FREIGHTS,
  loadFreightsFromStorage,
  saveFreightsToStorage,
} from './lib/freightDatabase';
import {
  useOnlineStatus,
  usePWAInstall,
  useServiceWorkerUpdate,
  clearSensitiveDataOnLogout,
} from './hooks/usePWA';
import { PWAInstallModal } from './components/PWAInstallModal';
import {
  INITIAL_ANNOUNCEMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_DOCUMENTS,
  INITIAL_EVENTS,
  INITIAL_INVITES,
  INITIAL_NOTIFICATIONS,
  INITIAL_REQUESTS,
} from './data/initialData';
import {
  Announcement,
  AuditLog,
  ChatThread,
  CollectionAuthorizationRecord,
  CorporateDocument,
  CorporateEvent,
  CorporateNotification,
  Department,
  Employee,
  EmployeeInvite,
  FreightRecord,
  InternalRequest,
  MenuSection,
  RequestStatus,
  SystemConfig,
  UserRole,
} from './types';
import {
  apiFetchSession,
  apiFetchNeonHealth,
  apiFetchSystemConfig,
  apiFetchAdminAccessRequests,
  apiFetchAdminAuditLogs,
  apiFetchFreightNotifications,
  apiMarkFreightNotificationRead,
  apiMarkAllFreightNotificationsRead,
  apiDeleteFreightNotification,
  apiFetchEconomicMode,
  apiUpdateEconomicMode,
  apiLogout,
  withRevisionParam,
  getAuthHeaders,
  apiDmUnread,
  apiListCorporateDocuments,
  apiSaveCorporateDocument,
  apiDeleteCorporateDocument,
} from './lib/serverApi';
import { WelcomeBannerCarousel } from './components/WelcomeBannerCarousel';
import { subscribeRealtime } from './lib/realtimeEvents';
import {
  SharedReceiptDraft,
  getSavedSessionDraft,
  readSharedReceiptFromIdb,
  saveSharedDraftToDevice,
  clearSharedReceiptDraft,
  clearOfflinePendingReceiptsForUser,
} from './lib/pwaShareTarget';

const UNAUTHENTICATED_FALLBACK_USER: Employee = {
  id: '',
  name: '',
  email: '',
  roleTitle: '',
  department: 'Operacional',
  accessLevel: 'FUNCIONARIO',
  avatar: '/assets/default-avatar.png',
  hasCustomAvatar: false,
  approvalStatus: 'PENDENTE',
  phoneExt: '',
  joinedAt: '',
  active: false,
};

const SECTION_TO_PATH: Record<MenuSection, string> = {
  inicio: '/',
  estatisticas: '/estatisticas',
  clientes: '/clientes',
  painel_tv: '/painel-tv',
  motoristas_bloqueados: '/motoristas-bloqueados',
  escritorio_gerente: '/escritorio-gerente',
  atendimento_rh: '/atendimento-rh',
  rh_pessoas: '/rh',
  monitora_2xr: '/monitora-2xr',
  comunicados: '/comunicados',
  fretes_comercial: '/comercial',
  fretes_expedicao: '/expedicao',
  fretes_ativos: '/fretes-ativos',
  roteirizacao: '/roteirizacao',
  frota_rodovar: '/frota',
  autorizacoes_coleta: '/autorizacoes-coleta',
  emissao_documentos: '/emissao-documentos',
  centro_logistico: '/centro-logistico',
  solicitacoes: '/solicitacoes',
  financeiro: '/financeiro',
  agenda: '/agenda',
  documentos: '/documentos',
  diretorio: '/diretorio',
  mensagens: '/mensagens',
  perfil: '/perfil',
  administracao: '/administracao',
  ajuda: '/ajuda',
  fluxo_notificacoes: '/fluxo-notificacoes',
};

function getSectionFromPathname(pathname: string): MenuSection | null {
  const clean = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (clean === '/') return 'inicio';
  if (clean === '/estatisticas') return 'estatisticas';
  if (clean === '/clientes') return 'clientes';
  if (clean === '/painel-tv' || clean === '/tv') return 'painel_tv';
  if (clean === '/motoristas-bloqueados') return 'motoristas_bloqueados';
  if (clean === '/escritorio-gerente') return 'escritorio_gerente';
  if (clean === '/atendimento-rh') return 'atendimento_rh';
  if (clean === '/rh' || clean === '/rh-pessoas') return 'rh_pessoas';
  if (clean === '/monitora-2xr' || clean === '/monitora') return 'monitora_2xr';
  if (clean === '/comunicados') return 'comunicados';
  if (clean === '/comercial' || clean === '/fretes-comercial') return 'fretes_comercial';
  if (clean === '/expedicao' || clean === '/fretes-expedicao') return 'fretes_expedicao';
  if (clean === '/fretes-ativos') return 'fretes_ativos';
  if (clean === '/roteirizacao') return 'roteirizacao';
  if (clean === '/frota' || clean === '/frota-rodovar') return 'frota_rodovar';
  if (clean === '/autorizacoes-coleta' || clean === '/coletas') return 'autorizacoes_coleta';
  if (clean === '/emissao-documentos' || clean === '/emissao') return 'emissao_documentos';
  if (clean === '/centro-logistico' || clean === '/galpao') return 'centro_logistico';
  if (clean === '/solicitacoes') return 'solicitacoes';
  if (clean === '/financeiro' || clean === '/receber-comprovante') return 'financeiro';
  if (clean === '/agenda') return 'agenda';
  if (clean === '/documentos') return 'documentos';
  if (clean === '/grupos') return 'mensagens';
  if (clean === '/diretorio') return 'diretorio';
  if (clean === '/mensagens') return 'mensagens';
  if (clean === '/perfil') return 'perfil';
  if (clean === '/administracao' || clean === '/liberacao') return 'administracao';
  if (clean === '/ajuda') return 'ajuda';
  if (clean === '/fluxo-notificacoes' || clean === '/notificacoes') return 'fluxo_notificacoes';
  return null;
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

export default function App() {
  const isMobile = useIsMobile();
  const readNotifIdsRef = useRef<Set<string>>(new Set());
  const dismissedNotifIdsRef = useRef<Set<string>>(new Set());
  const activeNotifUserIdRef = useRef<string>('');

  const persistNotifSets = React.useCallback((uid: string) => {
    if (!uid) return;
    try {
      localStorage.setItem(
        `rodovar_notif_read_v2_${uid}`,
        JSON.stringify(Array.from(readNotifIdsRef.current))
      );
      localStorage.setItem(
        `rodovar_notif_dismissed_v2_${uid}`,
        JSON.stringify(Array.from(dismissedNotifIdsRef.current))
      );
    } catch {
      // ignore quota errors
    }
  }, []);

  const mergeIncomingNotifications = React.useCallback(
    (
      prev: CorporateNotification[],
      incoming: CorporateNotification[],
      options?: {
        replaceTypes?: CorporateNotification['type'][];
        replaceIdPrefix?: string;
      }
    ): CorporateNotification[] => {
      const replaceSet = new Set(options?.replaceTypes || []);
      const prefix = options?.replaceIdPrefix;
      const prevById = new Map(prev.map((n) => [n.id, n]));
      const base = prev.filter((n) => {
        if (prefix && n.id.startsWith(prefix)) return false;
        if (replaceSet.size > 0 && replaceSet.has(n.type)) return false;
        return true;
      });
      const merged = new Map<string, CorporateNotification>();
      for (const item of base) {
        if (dismissedNotifIdsRef.current.has(item.id)) continue;
        const isStickyRead = Boolean(item.read || readNotifIdsRef.current.has(item.id));
        merged.set(item.id, isStickyRead && !item.read ? { ...item, read: true } : item);
      }
      for (const item of incoming) {
        if (!item || !item.id || dismissedNotifIdsRef.current.has(item.id)) continue;
        const prevItem = prevById.get(item.id) || merged.get(item.id);
        const stickyRead = Boolean(
          prevItem?.read || item.read || readNotifIdsRef.current.has(item.id)
        );
        if (stickyRead) readNotifIdsRef.current.add(item.id);
        merged.set(item.id, { ...item, read: stickyRead });
      }
      return Array.from(merged.values());
    },
    []
  );

  useEffect(() => {
    const receive = (event: Event) => {
      const notices = (event as CustomEvent).detail;
      if (Array.isArray(notices)) {
        setNotifications((prev) =>
          mergeIncomingNotifications(prev, notices as CorporateNotification[], {
            replaceIdPrefix: 'agenda:',
          })
        );
      }
    };
    window.addEventListener('rodovar:agenda-notifications', receive);
    return () => window.removeEventListener('rodovar:agenda-notifications', receive);
  }, [mergeIncomingNotifications]);
  // Navigation & View Mode
  const [activeSection, setActiveSection] = useState<MenuSection>(() => {
    if (typeof window !== 'undefined') {
      const initialSection = getSectionFromPathname(window.location.pathname);
      if (initialSection && initialSection !== 'inicio') {
        try {
          sessionStorage.setItem('rodovar_intended_section_v1', initialSection);
        } catch {
          // ignore
        }
        return initialSection;
      }
    }
    return 'inicio';
  });
  const [economicMode, setEconomicMode] = useState<boolean>(true);
  // Pré-carrega o código do Mural quando o navegador fica ocioso, para abrir na hora
  useEffect(() => {
    const w = window as any;
    const run = () => void loadMuralModule().catch(() => undefined);
    const id = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 4000 }) : setTimeout(run, 2500);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  useEffect(() => {
    let isMounted = true;
    apiFetchEconomicMode().then((res) => {
      if (isMounted) setEconomicMode(res.economicMode);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleToggleEconomicMode = async () => {
    const next = !economicMode;
    setEconomicMode(next);
    await apiUpdateEconomicMode(next);
  };

  const [preparingAuthenticatedPanel, setPreparingAuthenticatedPanel] = useState(false);
  const authenticatedPanelRelease = useRef<(() => void) | null>(null);
  useAuthenticatedPanelLoading(preparingAuthenticatedPanel, authenticatedPanelRelease);
  const [featuredIndex, setFeaturedIndex] = useState<number>(0);
  const [pendingSharedDraft, setPendingSharedDraft] = useState<SharedReceiptDraft | null>(null);
  const [pendingRoutingAuth, setPendingRoutingAuth] = useState<CollectionAuthorizationRecord | null>(
    null
  );

  // Portal Session Gate State (Neon / Node backend authoritative session)
  const [portalInitialized, setPortalInitialized] = useState(false);
  usePortalInitialized(portalInitialized);
  const [sessionChecking, setSessionChecking] = useState<boolean>(true);
  const [bootApiError, setBootApiError] = useState<string | null>(null);
  const [authSessionNotice, setAuthSessionNotice] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const systemConfigRevisionRef = useRef<number>(0);
  useEffect(() => {
    systemConfigRevisionRef.current = systemConfig?.revision ?? 0;
  }, [systemConfig?.revision]);
  const [pendingAccessRequestsCount, setPendingAccessRequestsCount] = useState<number>(0);
  const [notificationNavigationError,setNotificationNavigationError]=useState('');
  const [selectedNotificationFreightId, setSelectedNotificationFreightId] = useState<string | null>(
    new URLSearchParams(window.location.search).get('registro')
  );

  // Stateful Corporate Data (with persisted credentials & guaranteed Master Admin)
  const [employees, setEmployees] = useState<Employee[]>([]);
  const normalizeYearStr = (str?: string): string => {
    if (!str) return '';
    return str.replace(/\b(2024|2025|2026)\b/g, '2027');
  };

  const normalizeAnnouncementTo2027 = (ann: Announcement): Announcement => {
    const safeAnn = ann && typeof ann === 'object' ? ann : ({} as Announcement);
    const upperTitle = String(safeAnn.title || '').toUpperCase();
    let pdfUrl = safeAnn.pdfUrl;
    let defaultAttName = '01_Comunicados_e_Testes_2027.pdf';
    let defaultAttSize = '420 KB';

    if (safeAnn.id === 'ann-1' || upperTitle.includes('RECESSO')) {
      pdfUrl = '/assets/aistudio/02_Recesso_e_Continuidade_2027_ffe95a1d.pdf';
      defaultAttName = '02_Recesso_e_Continuidade_2027.pdf';
      defaultAttSize = '1.4 MB';
    } else if (safeAnn.id === 'ann-2' || upperTitle.includes('DIREÇÃO DEFENSIVA') || upperTitle.includes('DIRECAO DEFENSIVA')) {
      pdfUrl = '/assets/aistudio/03_Direcao_Defensiva_2027_500e5359.pdf';
      defaultAttName = '03_Direcao_Defensiva_2027.pdf';
      defaultAttSize = '3.2 MB';
    } else if (safeAnn.id === 'ann-3' || upperTitle.includes('MANUAL') || upperTitle.includes('BENEFÍCIOS')) {
      pdfUrl = '/assets/aistudio/07_Funcoes_Profissionais_2027_461a1f82.pdf';
      defaultAttName = '07_Funcoes_Profissionais_2027.pdf';
      defaultAttSize = '2.1 MB';
    } else {
      pdfUrl = pdfUrl || '/assets/aistudio/01_Comunicados_e_Testes_2027_4d007e46.pdf';
      defaultAttName = '01_Comunicados_e_Testes_2027.pdf';
      defaultAttSize = '420 KB';
    }

    const cleanTitle = normalizeYearStr(safeAnn.title);
    return {
      ...safeAnn,
      title: cleanTitle,
      summary: normalizeYearStr(safeAnn.summary),
      content: normalizeYearStr(safeAnn.content),
      dateFormatted: normalizeYearStr(safeAnn.dateFormatted || '27/10/2027'),
      createdAtIso: normalizeYearStr(safeAnn.createdAtIso),
      pdfUrl,
      likes: Array.isArray(safeAnn.likes) ? safeAnn.likes : [],
      readReceipts: (Array.isArray(safeAnn.readReceipts) ? safeAnn.readReceipts : [])
        .filter((r) => r && typeof r === 'object')
        .map((r) => ({
          ...r,
          confirmedAt: normalizeYearStr(r.confirmedAt),
        })),
      comments: (Array.isArray(safeAnn.comments) ? safeAnn.comments : [])
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          ...c,
          createdAt: normalizeYearStr(c.createdAt),
        })),
      attachments: [
        {
          name: defaultAttName,
          size: defaultAttSize,
          type: 'PDF',
          url: pdfUrl,
        },
      ],
    };
  };

  const normalizeEventTo2027 = (evt: CorporateEvent): CorporateEvent => {
    const safeEvt = evt && typeof evt === 'object' ? evt : ({} as CorporateEvent);
    const upper = String(safeEvt.title || '').toUpperCase();
    let pdfUrl = safeEvt.pdfUrl;
    if (safeEvt.id === 'evt-1' || upper.includes('RECESSO')) {
      pdfUrl = '/assets/aistudio/02_Recesso_e_Continuidade_2027_ffe95a1d.pdf';
    } else if (safeEvt.id === 'evt-2' || upper.includes('SEGURANÇA') || upper.includes('SEGURANCA')) {
      pdfUrl = '/assets/aistudio/04_Seguranca_Treinamentos_e_Agenda_2027_c075105a.pdf';
    } else {
      pdfUrl = pdfUrl || '/assets/aistudio/05_Reunioes_e_Planejamento_2027_14c8d18b.pdf';
    }
    const baseTitle = normalizeYearStr(safeEvt.title);
    const titleWithYear = baseTitle.includes('2027') ? baseTitle : `${baseTitle} 2027`;
    return {
      ...safeEvt,
      title: titleWithYear,
      dateIso: normalizeYearStr(safeEvt.dateIso || '2027-01-15'),
      description: normalizeYearStr(safeEvt.description),
      pdfUrl,
    };
  };

  const normalizeDocumentsTo2027 = (docs: CorporateDocument[]): CorporateDocument[] => {
    const initialMap = new Map(INITIAL_DOCUMENTS.map((d) => [d.id, d]));
    const updatedExisting = (Array.isArray(docs) ? docs : [])
      .filter((d): d is CorporateDocument => Boolean(d && typeof d === 'object' && d.id))
      .map((d) => {
        const canonical = initialMap.get(d.id);
        if (canonical) {
          return {
            ...d,
            title: canonical.title,
            category: canonical.category,
            version: canonical.version,
            updatedAt: canonical.updatedAt,
            fileType: 'PDF' as const,
            size: canonical.size,
            description: canonical.description,
            contentPreview: canonical.contentPreview,
            pdfUrl: canonical.pdfUrl,
          };
        }
        return {
          ...d,
          title: normalizeYearStr(d.title),
          updatedAt: normalizeYearStr(d.updatedAt),
          fileType: 'PDF' as const,
          pdfUrl: d.pdfUrl || '/assets/aistudio/06_Comprovantes_e_Guias_de_Trabalho_2027_d375a1ec.pdf',
        };
      });
    const existingIds = new Set(updatedExisting.map((d) => d.id));
    const missingInitial = INITIAL_DOCUMENTS.filter((d) => !existingIds.has(d.id));
    return [...updatedExisting, ...missingInitial];
  };

  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_announcements_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((x): x is Announcement => Boolean(x && typeof x === 'object'));
          if (valid.length > 0) return valid.map(normalizeAnnouncementTo2027);
        }
      }
    } catch (err) {
      console.debug('Announcements storage load info:', err);
    }
    return INITIAL_ANNOUNCEMENTS.map(normalizeAnnouncementTo2027);
  });
  const [notifications, setNotifications] = useState<CorporateNotification[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_notifications_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((x): x is CorporateNotification => Boolean(x && typeof x === 'object' && x.id));
        }
      }
    } catch (err) {
      console.debug('Notifications storage load info:', err);
    }
    return INITIAL_NOTIFICATIONS;
  });
  const [events, setEvents] = useState<CorporateEvent[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_events_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((x): x is CorporateEvent => Boolean(x && typeof x === 'object'));
          if (valid.length > 0) return valid.map(normalizeEventTo2027);
        }
      }
    } catch (err) {
      console.debug('Events storage load info:', err);
    }
    return INITIAL_EVENTS.map(normalizeEventTo2027);
  });
  const [requests, setRequests] = useState<InternalRequest[]>([]);

  const [documents, setDocuments] = useState<CorporateDocument[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_documents_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeDocumentsTo2027(parsed);
        }
      }
    } catch (err) {
      console.debug('Documents storage load info:', err);
    }
    return normalizeDocumentsTo2027(INITIAL_DOCUMENTS);
  });
  const [chats, setChats] = useState<ChatThread[]>(() => {
    // Chat antigo desativado (substituído por mensagens diretas no perfil). Limpa a cópia local antiga.
    try {
      localStorage.removeItem('rodovar_conecta_chats_v1');
    } catch {
      /* sem storage */
    }
    return [];
  });
  const [invites, setInvites] = useState<EmployeeInvite[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_invites_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((x): x is EmployeeInvite => Boolean(x && typeof x === 'object' && x.id));
        }
      }
    } catch (err) {
      console.debug('Invites storage load info:', err);
    }
    return INITIAL_INVITES;
  });
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => {
    try {
      const saved = localStorage.getItem('rodovar_conecta_audit_logs_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((x): x is AuditLog => Boolean(x && typeof x === 'object' && x.id));
        }
      }
    } catch (err) {
      console.debug('AuditLogs storage load info:', err);
    }
    return INITIAL_AUDIT_LOGS;
  });
  const [freights, setFreights] = useState<FreightRecord[]>(() => loadFreightsFromStorage());

  // Interactive Modals on Dashboard
  const [selectedAnnouncementModal, setSelectedAnnouncementModal] =
    useState<Announcement | null>(null);
  const [showProfileDropdown, setShowProfileDropdown] = useState<boolean>(false);
  const [profileInitialTab, setProfileInitialTab] = useState<'social' | 'settings'>('social');
  const [profileTabRequestKey, setProfileTabRequestKey] = useState<number>(0);
  const [showNotificationsPopover, setShowNotificationsPopover] = useState<boolean>(false);
  const [showNotificationsCenterModal, setShowNotificationsCenterModal] = useState<boolean>(false);
  const [notifCenterFilter, setNotifCenterFilter] = useState<string>('todas');
  const [openRequestModalOnLoad, setOpenRequestModalOnLoad] = useState<boolean>(false);
  const [quickAccessModal, setQuickAccessModal] = useState<{
    title: string;
    subtitle: string;
    body: string;
  } | null>(null);

  // Fase 8: Global Command Palette (Ctrl+K), PWA Install & Offline Resilience
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [globalSearchFilter, setGlobalSearchFilter] = useState<
    'tudo' | 'comunicados' | 'solicitacoes' | 'funcionarios' | 'documentos' | 'agenda'
  >('tudo');
  const [showPWAInstallGuideModal, setShowPWAInstallGuideModal] = useState<boolean>(false);
  const {
    canPromptInstall,
    isInstalled,
    isIOS,
    isAndroid,
    isSafariIOS,
    isInAppBrowser,
    inAppBrowserName,
    isInIframe,
    installOutcome,
    install: triggerPWAInstall,
    postponeInstall,
    resetInstallOutcome,
  } = usePWAInstall();
  const { updateAvailable, isUpdating, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();
  const isOnline = useOnlineStatus();

  const resolvedCurrentUser = employees.find((e) => e && e.id === currentUserId);
  // Modo offline: cópia local e fila de ações separadas por usuário
  useEffect(() => {
    if (isAuthenticated && currentUserId) setOfflineUser(currentUserId);
  }, [isAuthenticated, currentUserId]);
  const currentUser = resolvedCurrentUser || UNAUTHENTICATED_FALLBACK_USER;

  // Unidades (filiais) cadastradas: usadas nos fretes e no cabeçalho da Ordem de Coleta
  useEffect(() => {
    if (currentUserId) void loadOperationalUnits(true);
  }, [currentUserId]);

  // Hydrate per-user sticky read & permanently dismissed notification tombstones
  useEffect(() => {
    const uid = currentUserId;
    activeNotifUserIdRef.current = uid;
    if (!uid) {
      readNotifIdsRef.current = new Set();
      dismissedNotifIdsRef.current = new Set();
      return;
    }
    try {
      const rawRead = localStorage.getItem(`rodovar_notif_read_v2_${uid}`);
      const rawDismissed = localStorage.getItem(`rodovar_notif_dismissed_v2_${uid}`);
      readNotifIdsRef.current = new Set(rawRead ? JSON.parse(rawRead) : []);
      dismissedNotifIdsRef.current = new Set(rawDismissed ? JSON.parse(rawDismissed) : []);
    } catch {
      readNotifIdsRef.current = new Set();
      dismissedNotifIdsRef.current = new Set();
    }
    setNotifications((prev) =>
      prev
        .filter((n) => !dismissedNotifIdsRef.current.has(n.id))
        .map((n) => (readNotifIdsRef.current.has(n.id) ? { ...n, read: true } : n))
    );
  }, [currentUserId]);

  // Global keyboard shortcut Ctrl+K / Cmd+K for Unified Corporate Search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowCommandPalette(false);
        setShowNotificationsPopover(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Persist employees (stripping any plaintext password) in localStorage
  useEffect(() => {
    try {
      const sanitized = employees
        .filter((e) => e && typeof e === 'object' && e.id)
        .map(({ password: _pw, ...rest }) => rest);
      localStorage.setItem('rodovar_conecta_employees_v1', JSON.stringify(sanitized));
    } catch (err) {
      console.debug('Employees storage save info:', err);
    }
  }, [employees]);

  const mergeEmployees = (incoming: Employee[]) => {
    setEmployees((prev) => {
      const map = new Map<string, Employee>();
      for (const e of incoming) if (e && e.id) map.set(e.id, e);
      for (const e of prev) if (e && e.id && !map.has(e.id)) map.set(e.id, e);
      return Array.from(map.values());
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem('rodovar_conecta_announcements_v1', JSON.stringify(announcements));
      localStorage.setItem('rodovar_conecta_notifications_v1', JSON.stringify(notifications));
      localStorage.setItem('rodovar_conecta_events_v1', JSON.stringify(events));
      // Legacy browser requests are preserved for administrator review, never overwritten by a filtered queue.
      localStorage.setItem('rodovar_conecta_documents_v1', JSON.stringify(documents));
      localStorage.setItem('rodovar_conecta_invites_v1', JSON.stringify(invites));
      localStorage.setItem('rodovar_conecta_audit_logs_v1', JSON.stringify(auditLogs));
    } catch (err) {
      console.debug('Corporate collections storage save info:', err);
    }
  }, [announcements, notifications, events, requests, documents, chats, invites, auditLogs]);

  useEffect(() => {
    saveFreightsToStorage(freights);
  }, [freights]);

  // 0. Restore & Validate Corporate Session and System Config from Server
  const verifySessionAndConfig = React.useCallback(async (isRetry = false) => {
    setSessionChecking(true);
    if (isRetry) {
      setBootApiError(null);
    }
    try {
      const [cfgResult, sessionResult] = await Promise.allSettled([
        apiFetchSystemConfig(),
        apiFetchSession(),
      ]);

      if (cfgResult.status === 'fulfilled' && cfgResult.value?.systemConfig) {
        setSystemConfig(cfgResult.value.systemConfig);
      }

      if (sessionResult.status === 'fulfilled') {
        const sessionRes = sessionResult.value;
        if (sessionRes.apiError) {
          setIsAuthenticated(false);
          setBootApiError(sessionRes.apiError);
        } else {
          setBootApiError(null);
          if (sessionRes.authenticated && sessionRes.user) {
            setAuthSessionNotice(null);
            if (sessionRes.systemConfig) {
              setSystemConfig(sessionRes.systemConfig);
            }
            if (typeof sessionRes.pendingAccessRequestsCount === 'number') {
              setPendingAccessRequestsCount(sessionRes.pendingAccessRequestsCount);
            }
            const serverUser = sessionRes.user;
            setEmployees((prev) => {
              const exists = prev.some((e) => e.id === serverUser.id);
              if (exists) {
                return prev.map((e) => (e.id === serverUser.id ? { ...e, ...serverUser } : e));
              }
              return [serverUser, ...prev];
            });
            setCurrentUserId(serverUser.id);
            setIsAuthenticated(true);

            try {
              const restoreSection =
                sessionStorage.getItem('rodovar_restore_section_after_publish') ||
                sessionStorage.getItem('rodovar_intended_section_v1');
              if (restoreSection) {
                sessionStorage.removeItem('rodovar_restore_section_after_publish');
                sessionStorage.removeItem('rodovar_intended_section_v1');
                const targetSec = restoreSection as MenuSection;
                if (
                  targetSec === 'inicio' ||
                  targetSec === 'perfil' ||
                  targetSec === 'ajuda' ||
                  hasPagePermission(serverUser, targetSec)
                ) {
                  setActiveSection(targetSec);
                }
              } else {
                const pathSec = getSectionFromPathname(window.location.pathname);
                if (pathSec && (pathSec === 'inicio' || pathSec === 'perfil' || pathSec === 'ajuda' || hasPagePermission(serverUser, pathSec))) {
                  setActiveSection(pathSec);
                } else {
                  setActiveSection(permittedHome(serverUser) as MenuSection);
                }
              }
            } catch {
              // ignore
            }

            if (serverUser.accessLevel === 'ADMINISTRADOR') {
              void apiFetchAdminAccessRequests()
                .then((adminData) => {
                  if (adminData.ok) {
                    setPendingAccessRequestsCount(adminData.pendingCount);
                    mergeEmployees(adminData.accounts);
                    if (Array.isArray(adminData.auditLogs) && adminData.auditLogs.length > 0) {
                      setAuditLogs((prev) => {
                        const map = new Map<string, AuditLog>();
                        for (const item of adminData.auditLogs!) {
                          if (item?.id) map.set(item.id, item as AuditLog);
                        }
                        for (const item of prev) {
                          if (item?.id && !map.has(item.id)) map.set(item.id, item);
                        }
                        return Array.from(map.values()).slice(0, 400);
                      });
                    }
                  }
                })
                .catch(() => {});
            } else {
              void fetch('/api/employees', { headers: getAuthHeaders() })
                .then(async (r) => {
                  if (r.ok) {
                    const data = await r.json();
                    setEmployeesMeta(data);
                    if (Array.isArray(data?.employees) && data.employees.length > 0) {
                      mergeEmployees(data.employees);
                    }
                  }
                })
                .catch(() => {});
            }
          } else {
            setIsAuthenticated(false);
          }
        }
      } else {
        setIsAuthenticated(false);
        setBootApiError(
          'Não foi possível comunicar com o servidor para verificar a sessão. Verifique sua conexão e tente novamente.'
        );
        void apiFetchNeonHealth(isRetry)
          .then((neonDiag) => {
            if (neonDiag?.serverOnline && !neonDiag.connected && neonDiag.reason) {
              setBootApiError(neonDiag.reason);
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      console.debug('Server session check info:', err);
      setIsAuthenticated(false);
      setBootApiError(
        'Não foi possível comunicar com o servidor para verificar a sessão. Verifique sua conexão e tente novamente.'
      );
      void apiFetchNeonHealth(isRetry)
        .then((neonDiag) => {
          if (neonDiag?.serverOnline && !neonDiag.connected && neonDiag.reason) {
            setBootApiError(neonDiag.reason);
          }
        })
        .catch(() => {});
    } finally {
      setSessionChecking(false);
      setPortalInitialized(true);
    }
  }, []);

  useEffect(() => {
    void verifySessionAndConfig(false);
  }, [verifySessionAndConfig]);

  // Synchronize URL pathname & browser Back button (popstate) in standalone PWA & browser
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (event: PopStateEvent) => {
      const stateSec = event.state?.section as MenuSection | undefined;
      const pathSec = getSectionFromPathname(window.location.pathname);
      const nextSec = stateSec || pathSec || 'inicio';
      setActiveSection(nextSec);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !isAuthenticated) return;
    const currentPath = window.location.pathname;
    if (currentPath === '/receber-comprovante' && pendingSharedDraft) {
      return;
    }
    const targetPath = SECTION_TO_PATH[activeSection] || '/';
    if (currentPath !== targetPath) {
      try {
        window.history.pushState({ section: activeSection }, '', targetPath);
      } catch {
        // ignore in restricted environments
      }
    }
  }, [activeSection, isAuthenticated, pendingSharedDraft]);

  const canAccessAgendaModule = hasPagePermission(currentUser, 'agenda');
  const canAccessSolicitacoesModule = hasPagePermission(currentUser, 'solicitacoes');

  // Agenda notifications sync (only if user has agenda permission)
  useEffect(() => {
    if (!isAuthenticated || currentUser.mustChangePassword || !canAccessAgendaModule) return;
    const controller = new AbortController();
    const update = async () => {
      try {
        const response = await fetch('/api/agenda', { headers: getAuthHeaders(), signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) {
          window.dispatchEvent(new CustomEvent('rodovar:agenda-notifications', { detail: data.notifications }));
        }
      } catch { /* Existing notification state remains available on network failure. */ }
    };
    void update();
    if (!economicMode) {
      const gate = createPollGate();
      const interval = setInterval(() => {
        if (document.visibilityState === 'visible' && gate()) void update();
      }, 20000);
      return () => { controller.abort(); clearInterval(interval); };
    }
    return () => { controller.abort(); };
  }, [isAuthenticated, currentUser.id, currentUser.mustChangePassword, canAccessAgendaModule, economicMode]);

  // The server owns the user directory; browser caches cannot restore deleted accounts.
  useEffect(() => {
    if (!isAuthenticated || currentUser.mustChangePassword) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch('/api/employees', { headers: getAuthHeaders(), signal: controller.signal });
        if (response.ok) {
          const data = await response.json();
          if (!controller.signal.aborted) { setEmployeesMeta(data); setEmployees(data.employees); }
        }
      } catch {}
    };
    load();
    if (!economicMode) {
      // Lista de colaboradores: em empresas grandes, a cada 5 min (10 x 30 s)
      let employeesTick = 0;
      const timer = setInterval(() => {
        employeesTick++;
        if (getEmployeesMeta().truncated && employeesTick % 10 !== 0) return;
        if (document.visibilityState === 'visible') void load();
      }, 30000);
      return () => { controller.abort(); clearInterval(timer); };
    }
    return () => { controller.abort(); };
  }, [isAuthenticated, currentUserId, currentUser.mustChangePassword, economicMode]);

  // Poll systemConfig revision & freight notifications periodically (standard mode only for background polling)
  useEffect(() => {
    if (!isAuthenticated) return;
    const loadConfigAndNotifs = async () => {
      try {
        const res = await fetch('/api/system-config/version', { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (
            data &&
            typeof data.revision === 'number' &&
            systemConfigRevisionRef.current > 0 &&
            data.revision > systemConfigRevisionRef.current
          ) {
            const fresh = await apiFetchSystemConfig();
            if (fresh?.systemConfig) {
              setSystemConfig(fresh.systemConfig);
            }
          }
        }
      } catch {
        // ignore network hiccup
      }
      try {
        const fNotifs = await apiFetchFreightNotifications();
        if (Array.isArray(fNotifs.notifications)) {
          setNotifications((prev) =>
            mergeIncomingNotifications(prev, fNotifs.notifications, {
              replaceIdPrefix: 'fnotif-',
            })
          );
        }
      } catch {
        // ignore
      }
    };
    void loadConfigAndNotifs();
    // Mesmo no modo econômico o sino precisa receber avisos novos (só com intervalo maior)
    const notifGate = createPollGate();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && notifGate()) void loadConfigAndNotifs();
    }, economicMode ? 60000 : 20000);
    const onFocus = () => void loadConfigAndNotifs();
    window.addEventListener('focus', onFocus);
    // Tempo real: o servidor avisa na hora em que nasce um aviso para esta pessoa
    let rtTimer: number | undefined;
    const onRealtime = () => {
      window.clearTimeout(rtTimer);
      rtTimer = window.setTimeout(() => void loadConfigAndNotifs(), 250);
    };
    const offNotif = subscribeRealtime('notificacao', onRealtime);
    const offReady = subscribeRealtime('pronto', onRealtime);
    return () => {
      clearInterval(interval);
      window.clearTimeout(rtTimer);
      offNotif();
      offReady();
      window.removeEventListener('focus', onFocus);
    };
  }, [isAuthenticated, economicMode]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const checkSession = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const session = await apiFetchSession();
        if (session.authenticated === false) {
          setIsAuthenticated(false);
          setAuthSessionNotice('Sua sessão expirou ou foi encerrada. Faça login novamente para continuar.');
        } else if (session.authenticated && session.user) {
          const freshUser = session.user;
          setEmployees((prev) =>
            prev.map((e) => (e.id === freshUser.id ? { ...e, ...freshUser } : e))
          );
        }
      } catch {
        /* A temporary connection failure does not revoke the server session. */
      }
    };
    const sessionGate = createPollGate();
    const timer = setInterval(() => { if (sessionGate()) void checkSession(); }, economicMode ? 120000 : 30000);
    return () => clearInterval(timer);
  }, [isAuthenticated, economicMode]);

  useEffect(() => {
    if (!isAuthenticated || currentUser.mustChangePassword || !canAccessSolicitacoesModule) {
      setRequests([]);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch('/api/requests', { headers: getAuthHeaders() });
        if (r.ok) {
          const d = await r.json();
          if (!cancelled) {
            setRequests(d.requests);
            const incomingQueue = Array.isArray(d.notifications)
              ? d.notifications.map((n: any) => ({
                  id: 'queue:' + n.id,
                  type: 'solicitacao' as const,
                  dotColor: 'blue' as const,
                  title: n.title,
                  subtitle: 'Atualização no atendimento interno',
                  timeLabel: 'Solicitações',
                  read: Boolean(n.read),
                  targetSection: 'solicitacoes' as const,
                  targetId: n.targetId,
                  recipientId: n.recipientId,
                  publicationId: 'queue:' + n.id,
                  createdAtIso: n.createdAtIso,
                }))
              : [];
            setNotifications((prev) =>
              mergeIncomingNotifications(prev, incomingQueue, {
                replaceIdPrefix: 'queue:',
              })
            );
          }
        }
      } catch {}
    };
    void load();
    const intervalMs = activeSection === 'solicitacoes' ? 10000 : economicMode ? 60000 : 20000;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, intervalMs);
    return () => { cancelled = true; clearInterval(timer); };
  }, [isAuthenticated, currentUser.id, currentUser.accessProfile, currentUser.mustChangePassword, canAccessSolicitacoesModule, economicMode, activeSection]);

  useEffect(() => {
    if (!isAuthenticated || currentUser.accessLevel !== 'ADMINISTRADOR' || activeSection !== 'administracao') {
      return;
    }
    let cancelled = false;
    void apiFetchAdminAuditLogs()
      .then((res) => {
        if (!cancelled && res.ok && Array.isArray(res.auditLogs) && res.auditLogs.length > 0) {
          setAuditLogs((prev) => {
            const map = new Map<string, AuditLog>();
            for (const item of res.auditLogs) {
              if (item?.id) map.set(item.id, item as AuditLog);
            }
            for (const item of prev) {
              if (item?.id && !map.has(item.id)) map.set(item.id, item);
            }
            return Array.from(map.values()).slice(0, 400);
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, currentUser.accessLevel, activeSection]);

  // Redirecionamento automático caso a página ativa seja desabilitada nas permissões do colaborador
  useEffect(() => {
    if (activeSection === 'administracao' || activeSection === 'fluxo_notificacoes') {
      if (
        !hasPagePermission(currentUser, 'administracao')
      ) {
        setActiveSection(permittedHome(currentUser) as MenuSection);
      }
      return;
    }
    if (activeSection !== 'perfil' && activeSection !== 'ajuda') {
      if (!hasPagePermission(currentUser, activeSection)) {
        setActiveSection(permittedHome(currentUser) as MenuSection);
      }
    }
  }, [currentUser, activeSection, economicMode]);

  // Helper to record Audit Logs locally and persist to Cloud Firestore when Admin
  const recordAuditLog = async (
    action: string,
    details: string,
    customActor?: string,
    customRole?: UserRole
  ) => {
    const logId = `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const timestamp = new Date().toLocaleString('pt-BR');
    const actor = customActor || currentUser.name;
    const role = customRole || currentUser.accessLevel;

    setAuditLogs((prev) => [
      {
        id: logId,
        timestamp,
        actor,
        role,
        action,
        details,
      },
      ...prev,
    ]);
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    const uid = activeNotifUserIdRef.current || currentUser.id;
    const targetItem = notifications.find((n) => n.id === notifId);
    const matchingIds = new Set<string>([notifId]);
    if (targetItem) {
      for (const n of notifications) {
        if (
          n.type === targetItem.type &&
          n.targetSection === targetItem.targetSection &&
          (n.targetId || '') === (targetItem.targetId || '') &&
          n.title.trim() === targetItem.title.trim() &&
          n.subtitle.trim() === targetItem.subtitle.trim()
        ) {
          matchingIds.add(n.id);
        }
      }
    }
    matchingIds.forEach((id) => readNotifIdsRef.current.add(id));
    persistNotifSets(uid);

    // Optimistic sticky read update so viewed notifications never revert to unread
    setNotifications((prev) =>
      prev.map((item) => (matchingIds.has(item.id) ? { ...item, read: true } : item))
    );

    if (notifId.startsWith('agenda:')) {
      await fetch('/api/agenda/read', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ids: [notifId] }),
      }).catch(() => {});
    }
    if (notifId.startsWith('mural:')) {
      await fetch('/api/mural/notifications/read', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ids: [notifId] }),
      }).catch(() => {});
    }
    if (notifId.startsWith('queue:')) {
      if (targetItem?.targetId) {
        await fetch('/api/requests/' + targetItem.targetId + '/read', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: '{}',
        }).catch(() => {});
      }
    }
    if (notifId.startsWith('fnotif-')) {
      await apiMarkFreightNotificationRead(notifId).catch(() => {});
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const uid = activeNotifUserIdRef.current || currentUser.id;
    notifications.forEach((n) => {
      if (n?.id) readNotifIdsRef.current.add(n.id);
    });
    persistNotifSets(uid);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));

    await Promise.allSettled([
      apiMarkAllFreightNotificationsRead(),
      fetch('/api/mural/notifications/read-all', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: '{}',
      }),
      fetch('/api/agenda/notifications/read-all', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: '{}',
      }),
      fetch('/api/requests/notifications/read-all', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: '{}',
      }),
    ]);

    emitPortalToast({
      type: 'success',
      title: 'Notificações Lidas',
      message: 'Todas as notificações foram marcadas como lidas.',
    });
  };

  const handleAccessNotification = (n: CorporateNotification) => {
    const url = notificationUrl(n, SECTION_TO_PATH);
    if (!url || !hasPagePermission(currentUser, n.targetSection)) {
      const errMsg = 'Este aviso não possui um registro acessível vinculado.';
      setNotificationNavigationError(errMsg);
      emitPortalToast({ type: 'error', title: 'Aviso indisponível', message: errMsg });
      return;
    }
    setNotificationNavigationError('');
    void handleMarkNotificationRead(n.id);
    // Notificação de mensagem: abre direto a conversa com quem enviou
    if (n.targetSection === 'mensagens' && n.targetId) {
      requestOpenConversation(n.targetId);
    }
    window.history.pushState({ section: n.targetSection }, '', url);
    if (n.targetSection.startsWith('fretes_')) {
      setSelectedNotificationFreightId(notificationRecord(n) || null);
    }
    setActiveSection(n.targetSection);
    window.dispatchEvent(new Event('rodovar:record'));
    setShowNotificationsPopover(false);
    setShowNotificationsCenterModal(false);
  };

  const handleDeleteNotification = async (notifId: string) => {
    const uid = activeNotifUserIdRef.current || currentUser.id;
    const targetItem = notifications.find((n) => n.id === notifId);
    const idsToDelete = new Set<string>([notifId]);
    if (targetItem) {
      for (const n of notifications) {
        if (
          n.type === targetItem.type &&
          n.targetSection === targetItem.targetSection &&
          (n.targetId || '') === (targetItem.targetId || '') &&
          n.title.trim() === targetItem.title.trim() &&
          n.subtitle.trim() === targetItem.subtitle.trim()
        ) {
          idsToDelete.add(n.id);
        }
      }
    }
    idsToDelete.forEach((id) => dismissedNotifIdsRef.current.add(id));
    persistNotifSets(uid);

    // Permanently remove from local state immediately
    setNotifications((prev) => prev.filter((n) => !idsToDelete.has(n.id)));

    if (notifId.startsWith('fnotif-')) {
      await apiDeleteFreightNotification(notifId).catch(() => {});
    } else if (notifId.startsWith('mural:')) {
      await fetch('/api/mural/notifications/read', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ids: Array.from(idsToDelete), dismiss: true }),
      }).catch(() => {});
    } else if (notifId.startsWith('agenda:')) {
      await fetch('/api/agenda/read', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ ids: Array.from(idsToDelete), dismiss: true }),
      }).catch(() => {});
    } else if (notifId.startsWith('queue:') && targetItem?.targetId) {
      await fetch('/api/requests/' + targetItem.targetId + '/read', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ dismiss: true, notificationId: notifId }),
      }).catch(() => {});
    }
  };

  // Server-Validated Credential Login Handler
  const handleServerAuthenticated = async (
    userOrPayload:
      | Employee
      | {
          user: Employee;
          systemConfig?: SystemConfig;
          pendingAccessRequestsCount?: number;
        },
    _rememberMe?: boolean,
    configArg?: SystemConfig
  ) => {
    const emp =
      userOrPayload && 'user' in userOrPayload ? userOrPayload.user : (userOrPayload as Employee);
    if (!emp || !emp.id) return;
    setBootApiError(null);
    setAuthSessionNotice(null);
    // Called only after server-validated authentication.
    authenticatedPanelRelease.current?.();
    authenticatedPanelRelease.current = portalLoading.begin();
    setPreparingAuthenticatedPanel(true);
    try {
      const resolvedConfig =
        userOrPayload && 'user' in userOrPayload ? userOrPayload.systemConfig : configArg;
      if (resolvedConfig) {
        setSystemConfig(resolvedConfig);
      }
      if (
        userOrPayload &&
        'user' in userOrPayload &&
        typeof userOrPayload.pendingAccessRequestsCount === 'number'
      ) {
        setPendingAccessRequestsCount(userOrPayload.pendingAccessRequestsCount);
      }

      setEmployees((prev) => {
        const cleanPrev = prev.filter((e) => e && typeof e === 'object' && e.id);
        const exists = cleanPrev.some((e) => e.id === emp.id);
        return exists
          ? cleanPrev.map((e) => (e.id === emp.id ? { ...e, ...emp } : e))
          : [emp, ...cleanPrev];
      });
      if (emp.id !== currentUserId) {
        clearPrivateFreightCache();
      }
      setCurrentUserId(emp.id);
      setIsAuthenticated(true);

      let nextSection: MenuSection = permittedHome(emp) as MenuSection;
      try {
        const intended = sessionStorage.getItem('rodovar_intended_section_v1') as MenuSection | null;
        if (intended) {
          sessionStorage.removeItem('rodovar_intended_section_v1');
          if (
            intended === 'inicio' ||
            intended === 'perfil' ||
            intended === 'ajuda' ||
            hasPagePermission(emp, intended)
          ) {
            nextSection = intended;
          }
        }
      } catch {
        // ignore
      }
      setActiveSection(nextSection);

      if (emp.accessLevel === 'ADMINISTRADOR') {
        void apiFetchAdminAccessRequests()
          .then((adminData) => {
            if (adminData.ok) {
              setPendingAccessRequestsCount(adminData.pendingCount);
              mergeEmployees(adminData.accounts);
              if (Array.isArray(adminData.auditLogs) && adminData.auditLogs.length > 0) {
                setAuditLogs((prev) => {
                  const map = new Map<string, AuditLog>();
                  for (const item of adminData.auditLogs!) {
                    if (item?.id) map.set(item.id, item as AuditLog);
                  }
                  for (const item of prev) {
                    if (item?.id && !map.has(item.id)) map.set(item.id, item);
                  }
                  return Array.from(map.values()).slice(0, 400);
                });
              }
            }
          })
          .catch(() => {});
      } else {
        void fetch('/api/employees', { headers: getAuthHeaders() })
          .then(async (r) => {
            if (r.ok) {
              const data = await r.json();
              setEmployeesMeta(data);
              if (Array.isArray(data?.employees) && data.employees.length > 0) {
                mergeEmployees(data.employees);
              }
            }
          })
          .catch(() => {});
      }

      void recordAuditLog(
        'LOGIN_CREDENCIAL_CORPORATIVA',
        `Acesso autenticado via servidor (${emp.email} • ${emp.department}).`,
        emp.name,
        emp.accessLevel
      );
    } finally {
      setPreparingAuthenticatedPanel(false);
    }
  };

  const handleLogout = async () => {
    const logoutUserId = currentUser.id;
    try {
      clearPrivateFreightCache();
      await apiLogout();
      await clearSensitiveDataOnLogout();
      await clearOfflineCache();
      setOfflineUser(null);
      await clearSharedReceiptDraft();
      if (logoutUserId) {
        clearOfflinePendingReceiptsForUser(logoutUserId);
      }
      setPendingSharedDraft(null);
    } catch (err) {
      console.debug('Session clear info:', err);
    }
    setIsAuthenticated(false);
    setCurrentUserId('');
    setEmployees([]);
    setRequests([]);
    setNotifications([]);
    setPendingAccessRequestsCount(0);
    setActiveSection('inicio');
    setShowProfileDropdown(false);
    setShowNotificationsPopover(false);
    try {
      localStorage.removeItem('rodovar_conecta_employees_v1');
      localStorage.removeItem('rodovar_conecta_notifications_v1');
      sessionStorage.removeItem('rodovar_intended_section_v1');
      sessionStorage.removeItem('rodovar_restore_section_after_publish');
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    } catch {
      // ignore
    }
  };

  // Deduplicated and newest-first sorted notifications (Requirement 10 + per-user notification preferences)
  const canSeeFreightDeadlineAlerts = hasFreightAlertAudience(currentUser);
  const sortedUniqueNotifications = orderedNotifications(notifications, currentUser.id).filter(
    (n) => {
      if (!hasPagePermission(currentUser, n.targetSection)) return false;
      if (!shouldUserReceiveNotification(currentUser, n)) return false;
      const isFreightDeadlineAlert = Boolean(
        n.type === 'alerta_sla' ||
          n.financialDeadlineMeta ||
          n.dedupeKey?.startsWith('findeadline:') ||
          n.dedupeKey?.startsWith('finance-installment:') ||
          /adiantamento.*6h|saldo.*24h|pend[êe]ncia de saldo/i.test(n.title || '')
      );
      if (isFreightDeadlineAlert && !canSeeFreightDeadlineAlerts) return false;
      return true;
    }
  );

  // Derived Badges
  const unreadAnnouncementsCount = announcements.filter(
    (a) =>
      !a.archived &&
      a.requireReadConfirmation &&
      !a.readReceipts.some((r) => r.userId === currentUser.id)
  ).length;

  const openRequestsCount = requests.filter(
    (r) =>
      r.status !== 'Concluída' &&
      r.status !== 'Cancelada'
  ).length;

  const unreadNotificationsCount = sortedUniqueNotifications.filter((n) => !n.read).length;

  const featuredAnnouncement =
    announcements[featuredIndex % Math.max(1, announcements.length)] ||
    INITIAL_ANNOUNCEMENTS[0];

  // Handlers with Cloud Firestore Persistence
  const handleConfirmRead = async (annId: string) => {
    const nowStr = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        if (a.readReceipts.some((r) => r.userId === currentUser.id)) return a;
        return {
          ...a,
          readReceipts: [
            ...a.readReceipts,
            {
              userId: currentUser.id,
              userName: currentUser.name,
              department: currentUser.department,
              confirmedAt: nowStr,
            },
          ],
        };
      })
    );

    if (selectedAnnouncementModal?.id === annId) {
      setSelectedAnnouncementModal((prev) =>
        prev
          ? {
              ...prev,
              readReceipts: [
                ...prev.readReceipts,
                {
                  userId: currentUser.id,
                  userName: currentUser.name,
                  department: currentUser.department,
                  confirmedAt: nowStr,
                },
              ],
            }
          : null
      );
    }

  };

  const handleToggleLike = async (annId: string) => {
    const targetAnn = announcements.find((a) => a.id === annId);
    const alreadyLiked = targetAnn?.likes.includes(currentUser.id);

    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        const exists = a.likes.includes(currentUser.id);
        return {
          ...a,
          likes: exists
            ? a.likes.filter((id) => id !== currentUser.id)
            : [...a.likes, currentUser.id],
        };
      })
    );

  };

  const handleAddComment = async (annId: string, text: string) => {
    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const commentId = `c-${Date.now()}`;
    const createdAtFormatted = `Hoje às ${nowStr}`;

    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        return {
          ...a,
          comments: [
            ...a.comments,
            {
              id: commentId,
              authorId: currentUser.id,
              authorName: currentUser.name,
              authorRole: currentUser.roleTitle,
              authorAvatar: currentUser.avatar,
              content: text,
              createdAt: createdAtFormatted,
            },
          ],
        };
      })
    );

  };

  const handleDeleteComment = async (annId: string, commentId: string) => {
    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        return {
          ...a,
          comments: a.comments.filter((c) => c.id !== commentId),
        };
      })
    );

  };

  const handleUpdateAnnouncement = async (
    annId: string,
    updates: Partial<Announcement>,
    editNote: string
  ) => {
    const nowStr = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        const newEntry = {
          id: `ed-${Date.now()}`,
          editedAt: nowStr,
          editorName: currentUser.name,
          editorRole: currentUser.accessLevel,
          note: editNote,
        };
        return {
          ...a,
          ...updates,
          editHistory: [newEntry, ...(a.editHistory || [])],
        };
      })
    );

    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: nowStr,
        actor: currentUser.name,
        role: currentUser.accessLevel,
        action: 'EDICAO_COMUNICADO',
        details: `Editou comunicado "${updates.title || annId}": ${editNote}`,
      },
      ...prev,
    ]);

  };

  const handleTogglePinAnnouncement = async (annId: string) => {
    let nextPinned = false;
    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        nextPinned = !a.pinned;
        return { ...a, pinned: nextPinned };
      })
    );

  };

  const handleToggleArchiveAnnouncement = async (annId: string) => {
    let nextArchived = false;
    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== annId) return a;
        nextArchived = !a.archived;
        return { ...a, archived: nextArchived };
      })
    );

  };

  const handleDeleteAnnouncement = async (annId: string) => {
    const target = announcements.find((a) => a.id === annId);
    setAnnouncements((prev) => prev.filter((a) => a.id !== annId));
    if (selectedAnnouncementModal?.id === annId) {
      setSelectedAnnouncementModal(null);
    }
    if (target) {
      await recordAuditLog(
        'EXCLUSAO_COMUNICADO',
        `Excluiu o comunicado oficial: "${target.title}"`
      );
    }
  };

  const handleCreateAnnouncement = async (
    newAnn: Omit<
      Announcement,
      'id' | 'likes' | 'comments' | 'readReceipts' | 'createdAtIso' | 'dateFormatted'
    >
  ) => {
    const now = new Date();
    const annId = `ann-${Date.now()}`;
    const dateFormatted = now.toLocaleDateString('pt-BR');

    const created: Announcement = {
      ...newAnn,
      id: annId,
      dateFormatted,
      createdAtIso: now.toISOString(),
      likes: [],
      comments: [],
      readReceipts: [],
    };
    setAnnouncements((prev) => {
      if (prev.some((a) => a.id === created.id || a.title.trim() === created.title.trim())) {
        return prev;
      }
      return [created, ...prev];
    });
    setNotifications((prev) => {
      const pubId = `pub-ann-${created.id}`;
      if (prev.some((n) => n.publicationId === pubId || n.targetId === created.id)) {
        return prev;
      }
      return [
        {
          id: `not-${created.id}`,
          type: 'comunicado',
          dotColor: 'red',
          title: 'Novo comunicado publicado',
          subtitle: created.title,
          timeLabel: 'Agora',
          read: false,
          targetSection: 'comunicados',
          targetId: created.id,
          recipientId: currentUser.id,
          publicationId: pubId,
          createdAtIso: now.toISOString(),
        },
        ...prev,
      ];
    });
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: now.toLocaleString('pt-BR'),
        actor: currentUser.name,
        role: currentUser.accessLevel,
        action: 'PUBLICACAO_COMUNICADO',
        details: `Publicou comunicado oficial: "${created.title}"`,
      },
      ...prev,
    ]);

  };

  const handleCreateRequest = async (reqData: {
    targetDepartment: Department;
    subject: string;
    description: string;
    priority: 'Baixa' | 'Média' | 'Alta' | 'Urgente';
    attachmentName?: string;
  }) => {
    const now = new Date();
    const due48h = new Date(now.getTime() + 48 * 3600 * 1000);
    const nextProtocolNum = 1026 + requests.length;
    const protocol = `#${nextProtocolNum}`;
    const reqId = `req-${nextProtocolNum}`;

    const newReq: InternalRequest = {
      id: reqId,
      protocol,
      requesterId: currentUser.id,
      requesterName: currentUser.name,
      requesterDepartment: currentUser.department,
      targetDepartment: reqData.targetDepartment,
      subject: reqData.subject,
      description: reqData.description,
      priority: reqData.priority,
      status: 'Aberta',
      createdAtIso: now.toISOString(),
      originalDueAtIso: due48h.toISOString(),
      currentDueAtIso: due48h.toISOString(),
      attachmentName: reqData.attachmentName,
      history: [
        {
          id: `h-${Date.now()}`,
          timestamp: 'Agora',
          actorName: currentUser.name,
          action: `Solicitação aberta com protocolo ${protocol} e prazo automático de 48h corridas.`,
        },
      ],
    };

    setRequests((prev) => [newReq, ...prev]);
    setNotifications((prev) => {
      const pubId = `pub-req-${newReq.id}`;
      if (prev.some((n) => n.publicationId === pubId || n.targetId === newReq.id)) {
        return prev;
      }
      return [
        {
          id: `not-${newReq.id}`,
          type: 'solicitacao',
          dotColor: 'blue',
          title: 'Nova solicitação registrada',
          subtitle: `Protocolo ${protocol} • Prazo 48h`,
          timeLabel: 'Agora',
          read: false,
          targetSection: 'solicitacoes',
          targetId: newReq.id,
          recipientId: currentUser.id,
          publicationId: pubId,
          createdAtIso: now.toISOString(),
        },
        ...prev,
      ];
    });

  };

  const handleUpdateRequestStatus = async (
    reqId: string,
    status: RequestStatus,
    note?: string
  ) => {
    setRequests((prev) =>
      prev.map((r) => {
        if (r.id !== reqId) return r;
        return {
          ...r,
          status,
          history: [
            ...r.history,
            {
              id: `h-${Date.now()}`,
              timestamp: 'Agora',
              actorName: `${currentUser.name} (${currentUser.department})`,
              action: `Status atualizado para ${status}`,
              note,
            },
          ],
        };
      })
    );

  };

  const handleExtendRequestDeadline = async (
    reqId: string,
    extraHours: number,
    justification: string
  ) => {
    let updatedDueIso = '';
    setRequests((prev) =>
      prev.map((r) => {
        if (r.id !== reqId) return r;
        updatedDueIso = new Date(
          new Date(r.currentDueAtIso).getTime() + extraHours * 3600 * 1000
        ).toISOString();
        return {
          ...r,
          currentDueAtIso: updatedDueIso,
          history: [
            ...r.history,
            {
              id: `h-${Date.now()}`,
              timestamp: 'Agora',
              actorName: currentUser.name,
              action: `Prazo prorrogado em +${extraHours}h (Prazo original preservado)`,
              note: justification,
            },
          ],
        };
      })
    );

  };

  const handleAddRequestResponse = async (reqId: string, responseNote: string) => {
    const histId = `h-${Date.now()}`;
    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const timestamp = `Hoje às ${nowStr}`;

    setRequests((prev) =>
      prev.map((r) => {
        if (r.id !== reqId) return r;
        return {
          ...r,
          history: [
            ...r.history,
            {
              id: histId,
              timestamp,
              actorName: `${currentUser.name} (${currentUser.department})`,
              action: 'Parecer / Acompanhamento registrado no protocolo',
              note: responseNote,
            },
          ],
        };
      })
    );

  };

  const handleEscalateRequestToDiretoria = async (reqId: string, reason: string) => {
    const histId = `h-${Date.now()}`;
    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });

    setRequests((prev) =>
      prev.map((r) => {
        if (r.id !== reqId) return r;
        return {
          ...r,
          targetDepartment: 'Diretoria',
          priority: 'Urgente',
          status: 'Em análise',
          history: [
            ...r.history,
            {
              id: histId,
              timestamp: `Hoje às ${nowStr}`,
              actorName: `${currentUser.name} (${currentUser.accessLevel})`,
              action: 'Solicitação escalonada oficialmente para a Diretoria Executiva',
              note: reason,
            },
          ],
        };
      })
    );

    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toLocaleString('pt-BR'),
        actor: currentUser.name,
        role: currentUser.accessLevel,
        action: 'ESCALONAMENTO_DIRETORIA',
        details: `Escalonou chamado ${reqId} para a Diretoria: ${reason}`,
      },
      ...prev,
    ]);

  };

  const handleDeleteRequest = async (reqId: string) => {
    const target = requests.find((r) => r.id === reqId);
    setRequests((prev) => prev.filter((r) => r.id !== reqId));
    if (target) {
      await recordAuditLog(
        'EXCLUSAO_PROTOCOLO_SLA',
        `Excluiu protocolo interno ${target.protocol} ("${target.subject}")`
      );
    }
  };

  const handleRestorePortalDefaults = async () => {
    // Account records are restored only through an authenticated server operation.
    setAnnouncements(INITIAL_ANNOUNCEMENTS);
    setNotifications(INITIAL_NOTIFICATIONS);
    setEvents(INITIAL_EVENTS);
    setRequests(INITIAL_REQUESTS);
    setDocuments(INITIAL_DOCUMENTS);
    setChats([]);
    setInvites(INITIAL_INVITES);
    setFreights(INITIAL_FREIGHTS);
    await recordAuditLog(
      'RESTAURACAO_PADRAO_PORTAL',
      'Restaurou o conteúdo demonstrativo original do portal preservando o Administrador Master.'
    );
  };

  const handleAddFreight = async (newFreight: FreightRecord) => {
    setFreights((prev) => [newFreight, ...prev]);
    await recordAuditLog(
      'SOLICITACAO_PAGAMENTO_FRETE',
      `Registrou frete ${newFreight.code} (${newFreight.cliente}) • Rota ${newFreight.origem} ➔ ${newFreight.destino} • Total R$ ${newFreight.valorTotal.toFixed(2)}`
    );
  };

  const handleUpdateFreight = async (updatedFreight: FreightRecord, auditDescription: string) => {
    setFreights((prev) =>
      prev.map((f) => (f.id === updatedFreight.id ? updatedFreight : f))
    );
    await recordAuditLog('ATUALIZACAO_FINANCEIRO_FRETE', auditDescription);
  };

  const handleImportPortalBackup = (backupData: Record<string, unknown>): boolean => {
    if(currentUser.id!=='emp-admin-master'||currentUser.accessLevel!=='ADMINISTRADOR'||!validatePortalBackup(backupData).valid)return false;
    try {
      if (Array.isArray(backupData.employees) && backupData.employees.length > 0) {
        const importedEmps = backupData.employees as Employee[];
        const masterAdmin = employees.find(e=>e.id===currentUser.id)||currentUser;
        setEmployees([masterAdmin,...importedEmps.filter(e=>e.id!==masterAdmin.id)]);
      }
      if (Array.isArray(backupData.announcements)) {
        setAnnouncements(backupData.announcements as Announcement[]);
      }
      if (Array.isArray(backupData.events)) {
        setEvents(backupData.events as CorporateEvent[]);
      }
      if (Array.isArray(backupData.requests)) {
        setRequests(backupData.requests as InternalRequest[]);
      }
      if (Array.isArray(backupData.documents)) {
        setDocuments(backupData.documents as CorporateDocument[]);
      }
      if (Array.isArray(backupData.chats)) {
        setChats(backupData.chats as ChatThread[]);
      }
      if (Array.isArray(backupData.invites)) {
        setInvites(backupData.invites as EmployeeInvite[]);
      }
      if (Array.isArray(backupData.auditLogs)) {
        setAuditLogs(previous=>[...new Map([...previous,...backupData.auditLogs as AuditLog[]].map(log=>[log.id,log])).values()]);
      }
      void recordAuditLog(
        'IMPORTACAO_BACKUP_JSON',
        'Importou pacote completo de backup (.JSON) restaurando dados corporativos.'
      );
      return true;
    } catch (err) {
      console.debug('Backup import error:', err);
      return false;
    }
  };

  const handleSendMessage = async (
    threadId: string,
    text: string,
    attachment?: string,
    attachmentSize?: string,
    extra?: {
      mediaType?: 'image' | 'video' | 'audio' | 'document';
      mediaUrl?: string;
      audioDuration?: string;
      forwardedFrom?: string;
    }
  ) => {
    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const msgId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== threadId) return c;
        return {
          ...c,
          unreadCount: 0,
          messages: [
            ...c.messages,
            {
              id: msgId,
              senderId: currentUser.id,
              senderName: currentUser.name,
              senderRole: currentUser.roleTitle,
              text,
              timestamp: nowStr,
              status: 'delivered',
              attachment,
              attachmentSize,
              mediaType: extra?.mediaType,
              mediaUrl: extra?.mediaUrl,
              audioDuration: extra?.audioDuration,
              forwardedFrom: extra?.forwardedFrom,
            },
          ],
        };
      })
    );

  };

  const handleMarkThreadRead = (threadId: string) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== threadId || c.unreadCount === 0) return c;
        return {
          ...c,
          unreadCount: 0,
          messages: c.messages.map((m) => ({ ...m, status: 'read' })),
        };
      })
    );
  };

  const handleCreateGroupChat = async (groupData: {
    name: string;
    department: Department | 'Todos';
    roleOrDept: string;
    pinnedNotice?: string;
    participantIds: string[];
  }) => {
    const grpId = `grp-${Date.now()}`;
    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const uniqueParticipants = Array.from(
      new Set([currentUser.id, ...groupData.participantIds])
    );

    const newGroup: ChatThread = {
      id: grpId,
      isGroup: true,
      name: groupData.name,
      roleOrDept: `${groupData.roleOrDept} • ${uniqueParticipants.length} membros`,
      department: groupData.department,
      unreadCount: 0,
      participantsCount: uniqueParticipants.length,
      participantIds: uniqueParticipants,
      pinnedNotice: groupData.pinnedNotice || undefined,
      messages: [
        {
          id: `gm-${Date.now()}`,
          senderId: currentUser.id,
          senderName: currentUser.name,
          senderRole: currentUser.roleTitle,
          text: `Grupo corporativo "${groupData.name}" criado oficialmente no RODOVAR CONECTA.`,
          timestamp: nowStr,
          status: 'read',
        },
      ],
    };

    setChats((prev) => [newGroup, ...prev]);
    setAuditLogs((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toLocaleString('pt-BR'),
        actor: currentUser.name,
        role: currentUser.accessLevel,
        action: 'CRIACAO_GRUPO_CORPORATIVO',
        details: `Criou grupo "${groupData.name}" (${uniqueParticipants.length} participantes)`,
      },
      ...prev,
    ]);

  };

  const handleUpdateThreadPinnedNotice = async (threadId: string, pinnedNotice: string) => {
    setChats((prev) =>
      prev.map((c) => (c.id === threadId ? { ...c, pinnedNotice } : c))
    );

  };

  const handleTogglePinMessage = async (threadId: string, messageId: string) => {
    let pinnedText = '';
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== threadId) return c;
        const updatedMessages = c.messages.map((m) => {
          if (m.id !== messageId) return m;
          const nextPinned = !m.pinned;
          if (nextPinned) pinnedText = `${m.senderName}: ${m.text}`;
          return { ...m, pinned: nextPinned };
        });
        return {
          ...c,
          pinnedNotice: pinnedText || c.pinnedNotice,
          messages: updatedMessages,
        };
      })
    );
  };

  const handleDeleteMessage = async (threadId: string, messageId: string) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== threadId) return c;
        return {
          ...c,
          messages: c.messages.filter((m) => m.id !== messageId),
        };
      })
    );

  };

  const handleManageGroupParticipants = async (
    threadId: string,
    participantIds: string[]
  ) => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== threadId) return c;
        const baseDept = c.roleOrDept.split('•')[0].trim();
        return {
          ...c,
          participantIds,
          participantsCount: participantIds.length,
          roleOrDept: `${baseDept} • ${participantIds.length} membros`,
        };
      })
    );

  };

  const handleToggleEventRsvp = async (eventId: string) => {
    const targetEvt = events.find((e) => e.id === eventId);
    const alreadyAttending = targetEvt?.attendees.includes(currentUser.id);

    setEvents((prev) =>
      prev.map((evt) => {
        if (evt.id !== eventId) return evt;
        const attending = evt.attendees.includes(currentUser.id);
        return {
          ...evt,
          attendees: attending
            ? evt.attendees.filter((id) => id !== currentUser.id)
            : [...evt.attendees, currentUser.id],
        };
      })
    );

  };

  const handleCreateEvent = async (newEvt: Omit<CorporateEvent, 'id' | 'attendees'>) => {
    const evtId = `evt-${Date.now()}`;
    setEvents((prev) => [
      ...prev,
      {
        ...newEvt,
        id: evtId,
        attendees: [currentUser.id],
      },
    ]);

  };

  const handleUpdateEvent = async (
    eventId: string,
    updates: Partial<CorporateEvent>
  ) => {
    setEvents((prev) =>
      prev.map((evt) => (evt.id === eventId ? { ...evt, ...updates } : evt))
    );
    await recordAuditLog(
      'EDICAO_EVENTO_AGENDA',
      `Atualizou evento da agenda corporativa: "${updates.title || eventId}"`
    );
  };

  const handleDeleteEvent = async (eventId: string) => {
    const target = events.find((e) => e.id === eventId);
    setEvents((prev) => prev.filter((e) => e.id !== eventId));
    if (target) {
      await recordAuditLog(
        'EXCLUSAO_EVENTO_AGENDA',
        `Removeu evento da agenda: "${target.title}"`
      );
    }
  };

  const handleUploadDocument = async (
    newDoc: Omit<CorporateDocument, 'id' | 'updatedAt'>
  ) => {
    // Catálogo único no servidor: o documento passa a valer para todos os colaboradores
    const res = await apiSaveCorporateDocument(newDoc);
    if (!res.ok || !res.document) {
      emitPortalToast({ type: 'error', title: 'Documento não salvo', message: res.error || 'Não foi possível adicionar o documento.' });
      return;
    }
    setDocuments((prev) => [res.document!, ...prev.filter((d) => d.id !== res.document!.id)]);
    emitPortalToast({ type: 'success', title: 'Documento adicionado', message: `"${res.document.title}" já está disponível para a equipe.` });
  };

  // Carrega o catálogo de documentos do servidor (substitui a lista guardada no navegador)
  useEffect(() => {
    if (!currentUser?.id) return;
    let alive = true;
    void apiListCorporateDocuments().then((r) => {
      if (alive && r.ok) setDocuments(normalizeDocumentsTo2027(r.documents));
    });
    return () => {
      alive = false;
    };
  }, [currentUser?.id]);

  const handleUpdateDocumentVersion = async (
    docId: string,
    newVersion: string,
    newDescription: string,
    newContentPreview?: string
  ) => {
    const today = new Date().toLocaleDateString('pt-BR');
    let nextPreview = newContentPreview || '';
    let nextDescription = newDescription;

    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        nextDescription = newDescription.trim() || d.description;
        nextPreview =
          newContentPreview && newContentPreview.trim()
            ? newContentPreview
            : `${d.contentPreview}\n\n[REVISÃO ${newVersion} — ${today} por ${currentUser.name}]\n${newDescription}`;
        return {
          ...d,
          version: newVersion,
          updatedAt: today,
          description: nextDescription,
          contentPreview: nextPreview,
        };
      })
    );

    const saved = await apiSaveCorporateDocument(
      { version: newVersion, description: nextDescription, contentPreview: nextPreview },
      docId
    );
    if (!saved.ok) {
      emitPortalToast({ type: 'error', title: 'Versão não salva no servidor', message: saved.error || 'Tente novamente.' });
    }
    await recordAuditLog(
      'ATUALIZACAO_VERSAO_DOCUMENTO',
      `Publicou revisão ${newVersion} para o documento ${docId}: ${newDescription}`
    );
  };

  const handleDeleteDocument = async (docId: string) => {
    const target = documents.find((d) => d.id === docId);
    const res = await apiDeleteCorporateDocument(docId);
    if (!res.ok) {
      emitPortalToast({ type: 'error', title: 'Documento não removido', message: res.error || 'Não foi possível remover o documento.' });
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    if (target) {
      emitPortalToast({ type: 'success', title: 'Documento removido', message: `"${target.title}" foi removido para todos.` });
    }
  };

  const handleCreateInvite = async (
    inv: Omit<EmployeeInvite, 'id' | 'token' | 'expiresAt' | 'status'>
  ) => {
    const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
    const token = `RDV-${Math.floor(1000 + Math.random() * 9000)}-${randomPart}-2025`;
    const invId = `inv-${Date.now()}`;

    setInvites((prev) => [
      {
        ...inv,
        id: invId,
        token,
        expiresAt: '24 horas (Uso Único)',
        status: 'Pendente',
      },
      ...prev,
    ]);
    await recordAuditLog(
      'GERACAO_CONVITE_SEGURO',
      `Emitiu convite token único (${token}) para ${inv.email}`
    );

  };

  const handleActivateInviteToken = async (tokenInput: string): Promise<boolean> => {
    const targetInv = invites.find(
      (i) => i.token.toUpperCase() === tokenInput.trim().toUpperCase() && i.status === 'Pendente'
    );
    if (!targetInv) return false;

    setInvites((prev) =>
      prev.map((i) => (i.id === targetInv.id ? { ...i, status: 'Ativado' } : i))
    );

    const newEmp: Employee = {
      id: `emp-${Date.now()}`,
      name: targetInv.fullName,
      email: targetInv.email,
      roleTitle: targetInv.roleTitle,
      role: targetInv.roleTitle,
      department: targetInv.department,
      accessLevel: targetInv.accessLevel,
      avatar: '/assets/avatar-joao.jpg',
      phoneExt: '71 9 9920-2476',
      phone: '71 9 9920-2476',
      location: 'Matriz Rodovar',
      joinedAt: new Date().toLocaleDateString('pt-BR'),
      active: true,
    };

    setEmployees((prev) => [newEmp, ...prev]);
    await recordAuditLog(
      'ATIVACAO_CONVITE_TOKEN',
      `Ativou conta corporativa com token de uso único ${targetInv.token}`,
      targetInv.fullName,
      targetInv.accessLevel
    );

    return true;
  };

  const handleToggleEmployeeActive = async (empId: string): Promise<{ ok: boolean; error?: string }> => {
    const target = employees.find((e) => e.id === empId);
    if (!target) {
      return { ok: false, error: 'Colaborador não encontrado.' };
    }
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(empId)}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify({ active: !target.active }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = json?.error || 'Não foi possível atualizar o status do colaborador no servidor.';
        setAuthSessionNotice(message);
        return { ok: false, error: message };
      }
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === empId
            ? json.user
              ? { ...e, ...json.user }
              : { ...e, active: !e.active }
            : e
        )
      );
      await recordAuditLog(
        target.active ? 'DESATIVACAO_CONTA' : 'REATIVACAO_CONTA',
        `${target.active ? 'Desativou' : 'Reativou'} o acesso de ${target.name} (${target.email})`
      );
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha de comunicação com o servidor.';
      setAuthSessionNotice(message);
      return { ok: false, error: message };
    }
  };

  const handleCreateEmployeeDirect = async (data: {
    name: string;
    email: string;
    login: string;
    password: string;
    mustChangePassword: boolean;
    roleTitle: string;
    department: Department;
    accessLevel: UserRole;
    phoneExt: string;
    permissoesPaginas?: string[];
  }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify(data),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.user) {
        const message = json?.error || 'Não foi possível criar o colaborador no servidor.';
        setAuthSessionNotice(message);
        return { ok: false, error: message };
      }
      setEmployees((prev) => [json.user, ...prev]);
      await recordAuditLog(
        'CRIACAO_LOGIN_ACESSO',
        `Criou login de acesso para ${json.user.name} (${json.user.login} • ${json.user.accessLevel})`
      );
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha de comunicação ao criar colaborador.';
      setAuthSessionNotice(message);
      return { ok: false, error: message };
    }
  };

  const handleUpdateEmployeeAdmin = async (
    empId: string,
    updates: {
      name?: string;
      email?: string;
      login?: string;
      password?: string;
      mustChangePassword?: boolean;
      roleTitle: string;
      department: Department;
      accessLevel: UserRole;
      phoneExt?: string;
      permissoesPaginas?: string[];
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(empId)}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify(updates),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = json?.error || 'Não foi possível salvar as alterações do colaborador.';
        setAuthSessionNotice(message);
        emitPortalToast({ type: 'error', title: 'Erro ao atualizar colaborador', message });
        return { ok: false, error: message };
      }

      const target = employees.find((e) => e.id === empId);
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === empId
            ? json.user
              ? { ...e, ...json.user }
              : {
                  ...e,
                  name: updates.name?.trim() || e.name,
                  email: updates.email?.trim().toLowerCase() || e.email,
                  login: updates.login?.trim().toLowerCase() || e.login || e.email,
                  mustChangePassword:
                    typeof updates.mustChangePassword === 'boolean'
                      ? updates.mustChangePassword
                      : e.mustChangePassword,
                  roleTitle: updates.roleTitle,
                  role: updates.roleTitle,
                  department: updates.department,
                  accessLevel: updates.accessLevel,
                  phoneExt: updates.phoneExt ?? e.phoneExt,
                  permissoesPaginas: updates.permissoesPaginas ?? e.permissoesPaginas,
                }
            : e
        )
      );
      if (target) {
        await recordAuditLog(
          'ALTERACAO_LOGIN_PERFIL_ADMIN',
          `Atualizou login/credenciais de ${updates.name || target.name}: Login ${updates.login || target.email} • ${updates.roleTitle} (${updates.accessLevel})`
        );
      }
      emitPortalToast({
        type: 'success',
        title: 'Colaborador atualizado',
        message: `Alterações de ${updates.name || target?.name || 'colaborador'} salvas.`,
      });
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha de comunicação ao atualizar colaborador.';
      setAuthSessionNotice(message);
      emitPortalToast({ type: 'error', title: 'Erro de conexão', message });
      return { ok: false, error: message };
    }
  };

  const handleUpdateMyProfile = async (updates: Partial<Employee>) => {
    setEmployees((prev) =>
      prev.map((e) => {
        if (e.id !== currentUser.id) return e;
        return {
          ...e,
          name: updates.name ?? e.name,
          phoneExt: updates.phoneExt ?? e.phoneExt,
          avatar:
            typeof updates.hasCustomAvatar === 'boolean'
              ? updates.avatar ?? e.avatar
              : updates.avatar || e.avatar,
          hasCustomAvatar:
            typeof updates.hasCustomAvatar === 'boolean'
              ? updates.hasCustomAvatar
              : Boolean(updates.avatar || e.hasCustomAvatar),
          email: updates.email ? updates.email.trim().toLowerCase() : e.email,
          login: updates.login ? updates.login.trim().toLowerCase() : e.login || e.email,
          notificationPreferences: updates.notificationPreferences
            ? normalizePortalNotificationPreferences(updates.notificationPreferences)
            : e.notificationPreferences,
          ...(updates.coverUrl !== undefined ? { coverUrl: updates.coverUrl } : {}),
          mustChangePassword: false,
        };
      })
    );

    if (updates.notificationPreferences) {
      void apiFetchFreightNotifications()
        .then((fNotifs) => {
          if (Array.isArray(fNotifs.notifications)) {
            setNotifications((prev) =>
              mergeIncomingNotifications(prev, fNotifs.notifications, {
                replaceIdPrefix: 'fnotif-',
              })
            );
          }
        })
        .catch(() => {});
    }

    await recordAuditLog(
      'ALTERACAO_PROPRIO_PERFIL',
      `Titular ${updates.name || currentUser.name} atualizou seus dados/foto/preferências de perfil (${updates.login || currentUser.email}).`
    );
  };

  // Mensagens diretas: abre a conversa com o colaborador na página Mensagens
  const handleStartDirectChat = async (emp: Employee) => {
    requestOpenConversation(emp.id);
    setActiveSection('mensagens');
  };

  // Mensagens não lidas (selo no menu)
  const [dmUnreadTotal, setDmUnreadTotal] = useState(0);
  // Aviso na tela quando chega mensagem nova (fora da página Mensagens)
  const dmUnreadPrevRef = useRef<number | null>(null);
  const activeSectionRef = useRef(activeSection);
  activeSectionRef.current = activeSection;
  const refreshDmUnread = React.useCallback(() => {
    void apiDmUnread()
      .then((r) => {
        const prev = dmUnreadPrevRef.current;
        dmUnreadPrevRef.current = r.total;
        setDmUnreadTotal(r.total);
        if (prev !== null && r.total > prev && activeSectionRef.current !== 'mensagens') {
          const novas = r.total - prev;
          emitPortalToast({
            type: 'info',
            title: 'Nova mensagem',
            message:
              novas > 1
                ? `Você recebeu ${novas} novas mensagens. Abra Mensagens para ler.`
                : 'Você recebeu uma nova mensagem. Abra Mensagens para ler.',
          });
        }
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!currentUser) return;
    refreshDmUnread();
    const dmGate = createPollGate();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && dmGate()) refreshDmUnread();
    }, 20000);
    return () => window.clearInterval(t);
  }, [currentUser?.id, refreshDmUnread]);

  // Navegação a partir dos cartões do Início e da página Estatísticas
  const handleWorkspaceNavigate = ({ section, recordId, actionHint }: WorkspaceNavigationTarget) => {
    if (!currentUser || !hasPagePermission(currentUser, section)) return;
    const basePath = SECTION_TO_PATH[section] || '/';
    const searchParams = new URLSearchParams();
    if (recordId) searchParams.set('registro', recordId);
    if (actionHint === 'new-freight') searchParams.set('acao', 'novo');
    if (actionHint === 'cte' || actionHint === 'cte=pendente') {
      searchParams.set('cte', 'pendente');
    }
    const qs = searchParams.toString();
    const targetUrl = qs ? `${basePath}?${qs}` : basePath;
    window.history.pushState({ section }, '', targetUrl);

    if (recordId && section.startsWith('fretes_')) {
      setSelectedNotificationFreightId(recordId);
    } else {
      setSelectedNotificationFreightId(null);
    }

    setActiveSection(section);

    setTimeout(() => {
      if (recordId) window.dispatchEvent(new Event('rodovar:record'));
      if (actionHint === 'new-freight') {
        window.dispatchEvent(new Event('rodovar:new-freight'));
      }
      if (actionHint === 'cte' || actionHint === 'cte=pendente') {
        window.dispatchEvent(new CustomEvent('rodovar:cte-filter', { detail: 'pendente' }));
      }
    }, 60);
  };

  // Outras telas (ex.: cartão de frete no chat) pedem navegação até um registro por evento
  const workspaceNavigateRef = useRef(handleWorkspaceNavigate);
  workspaceNavigateRef.current = handleWorkspaceNavigate;
  useEffect(() => {
    const onNavigateRequest = (ev: Event) => {
      const detail = (ev as CustomEvent<WorkspaceNavigationTarget>).detail;
      if (detail?.section) workspaceNavigateRef.current(detail);
    };
    window.addEventListener('rodovar:workspace-navigate', onNavigateRequest);
    return () => window.removeEventListener('rodovar:workspace-navigate', onNavigateRequest);
  }, []);

  // Sidebar Menu Items matching Section 4 & Reference Screenshot
  const sidebarItems: {
    id: MenuSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    adminOnly?: boolean;
  }[] = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'estatisticas', label: 'Estatísticas', icon: BarChart3 },
    { id: 'comunicados', label: 'Mural de Comunicados', icon: Megaphone },
    { id: 'fretes_comercial', label: 'Fretes Comercial', icon: Truck },
    { id: 'fretes_expedicao', label: 'Fretes Expedição', icon: Truck },
    { id: 'fretes_ativos', label: 'Fretes Ativos', icon: Truck },
    { id: 'monitora_2xr', label: 'MONITORA 2XR', icon: Radar },
    { id: 'emissao_documentos', label: 'Emissão de Documentos', icon: FileCheck2 },
    { id: 'centro_logistico', label: 'Centro Logístico', icon: Warehouse },
    { id: 'clientes', label: 'Clientes', icon: Building2 },
    { id: 'painel_tv', label: 'Painel TV', icon: Monitor },
    { id: 'escritorio_gerente', label: 'Escritório do Gerente', icon: Briefcase },
    { id: 'rh_pessoas', label: 'RH · Gestão de Pessoas', icon: Users },
    { id: 'motoristas_bloqueados', label: 'Motoristas Bloqueados', icon: Ban },
    { id: 'roteirizacao', label: 'Roteirização', icon: Route },
    { id: 'frota_rodovar', label: 'Frota Rodovar', icon: Truck },
    { id: 'autorizacoes_coleta', label: 'Autorizações de Coleta', icon: ClipboardCheck },
    { id: 'atendimento_rh', label: 'Atendimento RH', icon: UserCheck },
    {
      id: 'solicitacoes',
      label: 'Minhas Solicitações',
      icon: FileText,
      badge: openRequestsCount,
    },
    {
      id: 'financeiro',
      label: 'Financeiro',
      icon: Wallet,
    },
    { id: 'agenda', label: 'Agenda', icon: Calendar },
    { id: 'mensagens', label: 'Mensagens', icon: MessageSquare, badge: dmUnreadTotal || undefined },
    { id: 'diretorio', label: 'Colaboradores', icon: Users },
    { id: 'perfil', label: 'Meu Perfil', icon: User },
    {
      id: 'administracao',
      label: 'Administração',
      icon: Shield,
      adminOnly: true,
      badge: pendingAccessRequestsCount || undefined,
    },
    { id: 'ajuda', label: 'Ajuda', icon: HelpCircle },
  ];

  // Detect Web Share Target (/receber-comprovante or ?shared=1) and preserve across login
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const isShareRoute =
      url.pathname === '/receber-comprovante' || url.searchParams.get('shared') === '1';
    const swShareId = url.searchParams.get('shareId');
    const serverShareId = url.searchParams.get('serverShareId');

    async function loadIncomingShare() {
      if (serverShareId) {
        try {
          const res = await fetch(
            `/api/pagamentos/shared-staging/${encodeURIComponent(serverShareId)}`,
            { headers: getAuthHeaders(), credentials: 'include' }
          );
          if (res.ok) {
            const data = await res.json();
            if (data.stagedShare) {
              const s = data.stagedShare;
              const mime = s.mimeType || 'application/pdf';
              const draft: SharedReceiptDraft = {
                id: s.id,
                createdAtIso: s.createdAtIso,
                textOnly: Boolean(s.textOnly),
                fileName: s.fileName,
                mimeType: mime,
                sizeBytes: s.sizeBytes,
                fileBase64: s.fileBase64,
                dataUrl: s.fileBase64 ? `data:${mime};base64,${s.fileBase64}` : undefined,
                sharedTitle: s.sharedTitle,
                sharedText: s.sharedText,
                sharedUrl: s.sharedUrl,
                errorMessage: s.errorMessage,
                origin: 'COMPARTILHAMENTO',
              };
              await saveSharedDraftToDevice(draft);
              setPendingSharedDraft(draft);
              return;
            }
          }
        } catch {
          // fallback to IDB
        }
      }

      if (swShareId || isShareRoute) {
        const idbDraft = await readSharedReceiptFromIdb(swShareId);
        if (idbDraft) {
          await saveSharedDraftToDevice(idbDraft);
          setPendingSharedDraft(idbDraft);
          return;
        }
        const sessionDraft = getSavedSessionDraft();
        if (sessionDraft) {
          setPendingSharedDraft(sessionDraft);
          return;
        }
        if (isShareRoute) {
          // Opened /receber-comprovante directly
          setPendingSharedDraft({
            id: `direct-${Date.now()}`,
            createdAtIso: new Date().toISOString(),
            textOnly: false,
            origin: 'COMPARTILHAMENTO',
          });
        }
      }
    }

    void loadIncomingShare();
    const handleReCheckShare = () => {
      const current = new URL(window.location.href);
      if (
        current.pathname === '/receber-comprovante' ||
        current.searchParams.get('shared') === '1' ||
        current.searchParams.has('shareId') ||
        current.searchParams.has('serverShareId')
      ) {
        void loadIncomingShare();
      }
    };
    window.addEventListener('focus', handleReCheckShare);
    window.addEventListener('popstate', handleReCheckShare);
    return () => {
      window.removeEventListener('focus', handleReCheckShare);
      window.removeEventListener('popstate', handleReCheckShare);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && pendingSharedDraft) {
      setActiveSection('financeiro');
    }
  }, [isAuthenticated, pendingSharedDraft]);

  // If user is not authenticated in the portal session, render the Main Corporate Login Screen
  if (isAuthenticated && currentUser.mustChangePassword) {
    return (
      <>
        <FirstAccessPassword user={currentUser} onLogout={handleLogout} onComplete={user => {
          setEmployees(prev => prev.map(emp => emp.id === user.id ? user : emp));
          setActiveSection(permittedHome(user) as MenuSection);
        }} />
        <GlobalToastViewport />
      </>
    );
  }
  if (!isAuthenticated || !resolvedCurrentUser) {
    return (
      <div className="min-h-dvh flex flex-col bg-[#080B0D]">
        <GlobalToastViewport />
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="bg-[#080B0D] border-b border-[#FFD400] px-4 py-2.5 text-xs font-extrabold text-[#FFD400] flex items-center justify-center gap-2 z-50"
          >
            <WifiOff className="w-4 h-4 text-[#E5252A] shrink-0" />
            <span>Você está sem conexão. Algumas funções precisam de internet.</span>
          </div>
        )}
        {updateAvailable && (
          <div className="bg-[#15191D] border-b border-[#FFD400]/60 px-4 py-2.5 text-xs text-white flex flex-wrap items-center justify-center gap-3 z-50">
            <span className="font-bold text-[#FFD400]">Uma nova versão está disponível.</span>
            <button
              type="button"
              onClick={applyUpdate}
              disabled={isUpdating}
              className="bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold px-3 py-1 rounded-lg cursor-pointer transition"
            >
              {isUpdating ? 'Atualizando...' : 'Atualizar agora'}
            </button>
          </div>
        )}
        {bootApiError && (
          <div
            role="alert"
            className="bg-[#1B1214] border-b border-[#E5252A]/60 px-4 py-2.5 text-xs text-white flex flex-wrap items-center justify-center gap-3 z-50"
          >
            <span className="font-semibold text-[#FCA5A5]">{bootApiError}</span>
            <button
              type="button"
              onClick={() => void verifySessionAndConfig(true)}
              disabled={sessionChecking}
              className="bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold px-3 py-1 rounded-lg cursor-pointer transition disabled:opacity-60"
            >
              {sessionChecking ? 'Verificando...' : 'Tentar novamente'}
            </button>
          </div>
        )}
        {authSessionNotice && !bootApiError && (
          <div
            role="status"
            className="bg-[#15191D] border-b border-[#FFD400]/50 px-4 py-2 text-xs text-[#FFD400] font-semibold text-center z-50"
          >
            {authSessionNotice}
          </div>
        )}
        {pendingSharedDraft && (
          <div className="bg-[#FFD400] text-[#080B0D] px-4 py-3 text-xs font-extrabold text-center shadow-md z-50">
            Comprovante bancário recebido e preservado com segurança no celular (
            {pendingSharedDraft.fileName || 'Aguardando anexo'}). Faça login com sua conta
            aprovada para validar o frete de destino e salvar no servidor.
          </div>
        )}
        <div className="flex-1">
          <LoginScreen
            onAuthenticated={handleServerAuthenticated}
            onOpenInstallModal={() => {
              resetInstallOutcome();
              setShowPWAInstallGuideModal(true);
            }}
            isInstalled={isInstalled}
            canPromptInstall={canPromptInstall}
          />
        </div>
        <PWAInstallModal
          isOpen={showPWAInstallGuideModal}
          onClose={() => setShowPWAInstallGuideModal(false)}
          onPostpone={() => {
            postponeInstall();
            setShowPWAInstallGuideModal(false);
          }}
          canPromptInstall={canPromptInstall}
          isInstalled={isInstalled}
          isIOS={isIOS}
          isAndroid={isAndroid}
          isSafariIOS={isSafariIOS}
          isInAppBrowser={isInAppBrowser}
          inAppBrowserName={inAppBrowserName}
          isInIframe={isInIframe}
          installOutcome={installOutcome}
          onTriggerInstall={triggerPWAInstall}
          onResetOutcome={resetInstallOutcome}
        />
      </div>
    );
  }

  const sectionLoadingFallback = (
    <div className="space-y-4 animate-pulse" role="status" aria-label="Carregando módulo">
      <div className="h-24 rounded-2xl bg-white/80 border border-gray-200" />
      <div className="h-48 sm:h-64 rounded-2xl bg-gradient-to-r from-amber-50 to-yellow-100/70 border border-amber-100" />
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-white/80 border border-gray-200" />
        ))}
      </div>
      <div className="space-y-2 rounded-2xl bg-white/80 border border-gray-200 p-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-gray-100" />
        ))}
      </div>
      <span className="sr-only">Carregando módulo...</span>
    </div>
  );

  const renderActiveSection = () => (
    <Suspense fallback={sectionLoadingFallback}>
      {activeSection === 'fluxo_notificacoes' ? (
        <SectorNotificationFlowView
          currentUser={currentUser}
          onNavigate={(s) => setActiveSection(s)}
          economicMode={economicMode}
          onToggleEconomicMode={handleToggleEconomicMode}
          realNotifications={sortedUniqueNotifications}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onAccessNotification={handleAccessNotification}
        />
      ) : activeSection === 'fretes_comercial' ? (
        <MeusFretesComercialView
          currentUser={currentUser}
          selectedFreightIdFromNotification={selectedNotificationFreightId}
          onClearSelectedNotificationFreight={() => setSelectedNotificationFreightId(null)}
          onSwitchToExpedicao={() => setActiveSection('fretes_expedicao')}
        />
      ) : activeSection === 'fretes_expedicao' ? (
        <MeusFretesExpedicaoView
          currentUser={currentUser}
          selectedFreightIdFromNotification={selectedNotificationFreightId}
          onClearSelectedNotificationFreight={() => setSelectedNotificationFreightId(null)}
          onSwitchToComercial={() => setActiveSection('fretes_comercial')}
        />
      ) : activeSection === 'fretes_ativos' ? (
        <FretesAtivosView
          currentUser={currentUser}
          financialFreights={freights}
          selectedFreightIdFromNotification={selectedNotificationFreightId}
          onClearSelectedNotificationFreight={() => setSelectedNotificationFreightId(null)}
          onSwitchToExpedicao={() => setActiveSection('fretes_expedicao')}
          onSwitchToComercial={() => setActiveSection('fretes_comercial')}
          onSyncNewFreightToFinanceiro={(item) => {
            const total = item.valorFreteMotorista || 6000;
            const adiant = Number((total * 0.7).toFixed(2));
            const saldo = Number((total - adiant).toFixed(2));
            handleAddFreight({
              id: `frete-${Date.now()}`,
              code: item.code,
              createdAtDate: item.createdAtDate,
              createdAtIso: new Date().toISOString(),
              empresaMarca: item.empresaMarca,
              dataCarregamento: item.dataCarregamento,
              unidadeOperacional: item.unidadeOperacional,
              comercialResponsavel: item.comercialResponsavel,
              expedicaoResponsavel: item.expedicaoResponsavel,
              cliente: item.cliente,
              telefoneCliente: item.telefoneCliente,
              motoristaNome: item.motoristaNome,
              motoristaTelefone: item.motoristaTelefone,
              emergenciaNome: item.emergenciaNome,
              emergenciaTelefone: item.emergenciaTelefone,
              origem: item.origem,
              destino: item.destino,
              dataColeta: item.dataColeta,
              dataEntrega: item.dataPrevisaoOuEntrega,
              valorFreteEmpresa: item.valorFreteEmpresa,
              valorFreteMotorista: total,
              regraTipo: '70_30',
              regraLabel: '70% / 30%',
              percentualAdiantamento: 70,
              percentualSaldo: 30,
              valorTotal: total,
              valorAdiantamento: adiant,
              valorSaldo: saldo,
              favorecido: item.favorecido,
              banco: item.banco,
              agencia: '0001',
              conta: '18670000-5',
              tipoChavePix: item.tipoChavePix,
              chavePix: item.chavePix,
              status: 'Pendente Adiantamento',
              adiantamentoPago: false,
              entregaConfirmada: item.stage === 'Entrega Concluída',
              saldoPago: false,
              solicitanteNome: `${currentUser.name} (${currentUser.department})`,
              docs: {},
            });
          }}
        />
      ) : activeSection === 'motoristas_bloqueados' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando…</div>}>
          <MotoristasBloqueadosView currentUser={currentUser} />
        </Suspense>
      ) : activeSection === 'monitora_2xr' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando…</div>}>
          <Monitora2xrView currentUser={currentUser} onNavigate={(s) => setActiveSection(s)} />
        </Suspense>
      ) : activeSection === 'rh_pessoas' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando…</div>}>
          <RhPessoasView currentUser={currentUser} />
        </Suspense>
      ) : activeSection === 'escritorio_gerente' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando…</div>}>
          <EscritorioGerenteView currentUser={currentUser} />
        </Suspense>
      ) : activeSection === 'painel_tv' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando painel…</div>}>
          <TvBoardView />
        </Suspense>
      ) : activeSection === 'clientes' ? (
        <Suspense fallback={<div className="p-8 text-sm text-slate-500">Carregando clientes…</div>}>
          <ClientesView currentUser={currentUser} />
        </Suspense>
      ) : activeSection === 'estatisticas' ? (
        <EstatisticasView user={currentUser} navigateWorkspace={handleWorkspaceNavigate} />
      ) : activeSection === 'atendimento_rh' ? (
        <RhServiceDesk currentUser={currentUser} />
      ) : activeSection === 'roteirizacao' ? (
        <RoteirizacaoInteligenteView
          currentUser={currentUser}
          prefillAuthorization={pendingRoutingAuth}
          onConsumePrefill={() => setPendingRoutingAuth(null)}
        />
      ) : activeSection === 'frota_rodovar' ? (
        <FrotaRodovarView
          currentUser={currentUser}
          onNavigate={(section) => setActiveSection(section)}
        />
      ) : activeSection === 'emissao_documentos' ? (
        <EmissaoDocumentosView currentUser={currentUser} />
      ) : activeSection === 'centro_logistico' ? (
        <CentroLogisticoView currentUser={currentUser} />
      ) : activeSection === 'autorizacoes_coleta' ? (
        <AutorizacoesColetaView
          currentUser={currentUser}
          onNavigateToRoutingWithAuth={(auth) => {
            setPendingRoutingAuth(auth);
            setActiveSection('roteirizacao');
          }}
        />
      ) : activeSection === 'financeiro' ? (
        <FinanceiroFretesView
          onHydrateFreights={(records) =>
            setFreights((prev) =>
              JSON.stringify(prev) === JSON.stringify(records) ? prev : records
            )
          }
          freights={freights}
          currentUser={currentUser}
          onAddFreight={handleAddFreight}
          onUpdateFreight={handleUpdateFreight}
          initialSharedDraft={pendingSharedDraft}
          onClearInitialSharedDraft={() => setPendingSharedDraft(null)}
        />
      ) : activeSection === 'comunicados' ? (
        <MuralPremiumView
          currentUser={currentUser}
          initial={announcements}
          economicMode={economicMode}
          onHydrated={(records, notices) => {
            setAnnouncements(records);
            setNotifications((prev) =>
              mergeIncomingNotifications(prev, notices as CorporateNotification[], {
                replaceIdPrefix: 'mural:',
              })
            );
          }}
        />
      ) : activeSection !== 'inicio' ? (
        <ModulesView
          onMuralHydrated={(records, notices) => {
            setAnnouncements(records);
            setNotifications((prev) =>
              mergeIncomingNotifications(prev, notices as CorporateNotification[], {
                replaceIdPrefix: 'mural:',
              })
            );
          }}
          economicMode={economicMode}
          activeSection={activeSection}
          currentUser={currentUser}
          employees={employees}
          announcements={announcements}
          requests={requests}
          events={events}
          documents={documents}
          chats={chats}
          invites={invites}
          auditLogs={auditLogs}
          systemConfig={systemConfig || undefined}
          pendingAccessRequestsCount={pendingAccessRequestsCount}
          onPendingCountChange={setPendingAccessRequestsCount}
          onAccountsUpdated={setEmployees}
          onSystemConfigPublished={setSystemConfig}
          onConfirmRead={handleConfirmRead}
          onToggleLike={handleToggleLike}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onCreateAnnouncement={handleCreateAnnouncement}
          onUpdateAnnouncement={handleUpdateAnnouncement}
          onTogglePinAnnouncement={handleTogglePinAnnouncement}
          onToggleArchiveAnnouncement={handleToggleArchiveAnnouncement}
          onDeleteAnnouncement={handleDeleteAnnouncement}
          onCreateRequest={handleCreateRequest}
          onUpdateRequestStatus={handleUpdateRequestStatus}
          onExtendRequestDeadline={handleExtendRequestDeadline}
          onAddRequestResponse={handleAddRequestResponse}
          onEscalateRequestToDiretoria={handleEscalateRequestToDiretoria}
          onDeleteRequest={handleDeleteRequest}
          onSendMessage={handleSendMessage}
          onMarkThreadRead={handleMarkThreadRead}
          onCreateGroupChat={handleCreateGroupChat}
          onUpdateThreadPinnedNotice={handleUpdateThreadPinnedNotice}
          onTogglePinMessage={handleTogglePinMessage}
          onDeleteMessage={handleDeleteMessage}
          onManageGroupParticipants={handleManageGroupParticipants}
          onToggleEventRsvp={handleToggleEventRsvp}
          onCreateEvent={handleCreateEvent}
          onUpdateEvent={handleUpdateEvent}
          onDeleteEvent={handleDeleteEvent}
          onUploadDocument={handleUploadDocument}
          onUpdateDocumentVersion={handleUpdateDocumentVersion}
          onDeleteDocument={handleDeleteDocument}
          onCreateInvite={handleCreateInvite}
          onActivateInviteToken={handleActivateInviteToken}
          onToggleEmployeeActive={handleToggleEmployeeActive}
          onCreateEmployeeDirect={handleCreateEmployeeDirect}
          onUpdateEmployeeAdmin={handleUpdateEmployeeAdmin}
          onUpdateMyProfile={handleUpdateMyProfile}
          onRestorePortalDefaults={handleRestorePortalDefaults}
          onImportPortalBackup={handleImportPortalBackup}
          onStartDirectChat={handleStartDirectChat}
          onDmUnreadChange={refreshDmUnread}
          onNavigate={setActiveSection}
          initialOpenRequestModal={openRequestModalOnLoad}
          onClearInitialModal={() => setOpenRequestModalOnLoad(false)}
          profileInitialTab={profileInitialTab}
          profileTabRequestKey={profileTabRequestKey}
        />
      ) : (
        <HomePremium
          user={currentUser}
          config={systemConfig}
          notifications={sortedUniqueNotifications}
          navigate={setActiveSection}
          navigateWorkspace={handleWorkspaceNavigate}
          openAnnouncement={setSelectedAnnouncementModal}
          openNotifications={() => setShowNotificationsCenterModal(true)}
          accessNotification={handleAccessNotification}
          openContacts={() =>
            setQuickAccessModal({
              title: 'Contatos Oficiais RODOVAR',
              subtitle: 'Central de Atendimento RODOVAR • Sua Carga em Primeiro Lugar!',
              body: '• Telefone / WhatsApp Oficial: 71 9 9920-2476\n• Instagram Oficial: @rodovartransportadora\n• Site Institucional: www.rodovar.com.br\n• Recursos Humanos (Folha e Benefícios): Telefone: 71 9 9920-2476 | rh@rodovar.com.br\n• Plantão Operacional e Tráfego 24h: Telefone: 71 9 9920-2476 | operacoes@rodovar.com.br\n• Engenharia de Segurança do Trabalho (SST): Telefone: 71 9 9920-2476 | seguranca@rodovar.com.br\n• Financeiro e Faturamento: Telefone: 71 9 9920-2476 | financeiro@rodovar.com.br',
            })
          }
        />
      )}
    </Suspense>
  );

  const handleOpenProfilePage = () => {
    setProfileInitialTab('social');
    setProfileTabRequestKey((k) => k + 1);
    setActiveSection('perfil');
  };

  const handleOpenPreferencesPage = () => {
    setProfileInitialTab('settings');
    setProfileTabRequestKey((k) => k + 1);
    setActiveSection('perfil');
  };

  return (
    <div className="min-h-dvh bg-black text-[#15191D] flex flex-col">
      {isMobile ? (
        /* =====================================================================
            MOBILE NATIVE VIEWPORT (< 768px)
        ===================================================================== */
        <div>
          <Suspense fallback={sectionLoadingFallback}>
            <MobileDeviceView
              onNavigate={setActiveSection}
              onOpenAnnouncement={(ann) => setSelectedAnnouncementModal(ann)}
              featuredAnnouncement={featuredAnnouncement}
              notifications={sortedUniqueNotifications}
              unreadAnnouncementsCount={unreadAnnouncementsCount}
              openRequestsCount={openRequestsCount}
              unreadNotificationsCount={unreadNotificationsCount}
              pendingAccessRequestsCount={pendingAccessRequestsCount}
              activeSection={activeSection}
              isEmbedded={false}
              currentUser={currentUser}
              systemConfig={systemConfig || undefined}
              onLogout={handleLogout}
              onOpenProfile={handleOpenProfilePage}
              onOpenPreferences={handleOpenPreferencesPage}
              onOpenSearch={() => {
                setGlobalSearchQuery('');
                setShowCommandPalette(true);
              }}
              onOpenNotificationsCenter={() => setShowNotificationsCenterModal(true)}
              onAccessNotification={handleAccessNotification}
              onOpenInstallModal={() => {
                resetInstallOutcome();
                setShowPWAInstallGuideModal(true);
              }}
              isInstalled={isInstalled}
              canPromptInstall={canPromptInstall}
            >
              {renderActiveSection()}
            </MobileDeviceView>
          </Suspense>
        </div>
      ) : (
        /* =====================================================================
            DESKTOP & TABLET VIEWPORT (>= 768px)
        ===================================================================== */
        <div className="flex flex-col min-h-dvh max-w-[1600px] w-full mx-auto relative">
        {/* 1. TOP PANORAMIC HEADER */}
        <header
          className={`relative h-[112px] w-full flex items-center justify-between px-4 lg:px-6 select-none shrink-0 ${
            showProfileDropdown || showNotificationsPopover ? 'z-50' : 'z-30'
          }`}
        >
          {/* Panoramic Header Background from SystemConfig */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <img
              src={withRevisionParam(
                !systemConfig?.topHeader.imageUrl ||
                  systemConfig.topHeader.imageUrl === '/assets/banner-rodovar-conecta-highway.png'
                  ? '/assets/header-sunset.jpg'
                  : systemConfig.topHeader.imageUrl,
                systemConfig?.revision
              )}
              alt="Cabeçalho Institucional RODOVAR CONECTA"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              style={{
                objectPosition: `${systemConfig?.topHeader.focusX ?? 50}% ${systemConfig?.topHeader.focusY ?? 50}%`,
              }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/assets/header-sunset.jpg';
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, #000000 0%, #000000 22%, rgba(0,0,0,0.48) 36%, rgba(0,0,0,0.06) 56%, rgba(0,0,0,0.58) 78%, #000000 92%, #000000 100%)',
              }}
            />
          </div>

          {/* Left Zone: RODOVAR CONECTA Logo + 4 Institutional Pillars */}
          <div className="relative z-10 flex items-center gap-5 lg:gap-7 shrink-0">
            <RodovarLogo size="lg" onClick={() => setActiveSection('inicio')} />

            <div className="hidden lg:flex flex-col text-[11px] font-semibold text-white/90 tracking-[0.08em] leading-[1.45] uppercase border-l border-white/15 pl-5">
              <span>COMUNICAÇÃO</span>
              <span>PESSOAS</span>
              <span>PROCESSOS</span>
              <span>RESULTADOS</span>
            </div>
          </div>

          {/* Right Zone: Institutional Motto + Search + Notification Bell + User Profile */}
          <div className="relative z-10 flex items-center gap-3 lg:gap-5">
            {/* Motto */}
            <div className="hidden xl:flex flex-col items-start leading-[1.15] mr-2">
              <span className="text-[13.5px] font-extrabold text-white tracking-wide uppercase">
                JUNTOS
              </span>
              <span className="text-[13.5px] font-extrabold text-white tracking-wide uppercase">
                LEVANDO
              </span>
              <span className="text-[13.5px] font-extrabold text-white tracking-wide uppercase">
                O BRASIL
              </span>
              <span className="text-[13.5px] font-extrabold text-white tracking-wide uppercase">
                MAIS LONGE
              </span>
              <div className="w-10 h-[3px] bg-[#FFD400] mt-1.5 rounded-full" />
            </div>

            {/* Global Search Trigger (Ctrl+K) */}
            <button
              onClick={() => {
                setGlobalSearchQuery('');
                setShowCommandPalette(true);
              }}
              className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-gray-200 hover:text-[#FFD400] transition cursor-pointer"
              title="Busca Global RODOVAR (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-[#FFD400]" />
              <span className="font-medium">Buscar...</span>
              <kbd className="text-[10px] font-mono bg-black/50 text-gray-300 px-1.5 py-0.5 rounded border border-white/10">
                Ctrl+K
              </kbd>
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowNotificationsPopover(!showNotificationsPopover);
                  setShowProfileDropdown(false);
                }}
                className="relative p-2 text-white hover:text-[#FFD400] transition-colors cursor-pointer"
                aria-label="Notificações"
              >
                <Bell className="w-6 h-6 fill-white" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 bg-[#E5252A] text-white text-[11px] font-extrabold w-5 h-5 rounded-full flex items-center justify-center shadow-md">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>

              {showNotificationsPopover && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-transparent"
                    onClick={() => setShowNotificationsPopover(false)}
                  />
                  <div className="nc-popover absolute right-0 mt-2 w-88 bg-white rounded-xl shadow-2xl border border-gray-200 p-3 z-50">
                    <div className="flex items-center justify-between pb-2 border-b border-gray-100 gap-2">
                      <span className="text-xs font-extrabold text-[#15191D]">
                        Central de Notificações
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleMarkAllNotificationsRead}
                          className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Marcar todas como lidas
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowNotificationsPopover(false)}
                          className="p-1 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-800 cursor-pointer"
                          title="Fechar central rápida"
                          aria-label="Fechar central rápida"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {notificationNavigationError&&<p role="alert" className="nc-error">{notificationNavigationError}</p>}
                    <div className="divide-y divide-gray-100 max-h-72 overflow-y-auto mt-1">
                      {sortedUniqueNotifications.length === 0 ? (
                        <div className="py-6 text-center text-xs text-gray-400">
                          Nenhuma notificação no momento.
                        </div>
                      ) : (
                        sortedUniqueNotifications.map((n) => {
                          const isFinAlert = Boolean(
                            n.financialDeadlineMeta ||
                              n.type === 'alerta_sla' ||
                              n.dedupeKey?.startsWith('findeadline:') ||
                              n.dedupeKey?.startsWith('finance-installment:')
                          );
                          const isAdvAlert =
                            /adiantamento/i.test(n.title || '') ||
                            /adiantamento/i.test(n.financialDeadlineMeta?.installmentLabel || '');
                          const redBadgeLabel = isFinAlert
                            ? isAdvAlert
                              ? 'ALERTA • ADIANTAMENTO > 6H'
                              : 'ALERTA • SALDO > 48H'
                            : 'IMPORTANTE';
                          return (
                          <div
                            key={n.id}
                            data-unread={!n.read}
                            data-tone={n.dotColor || 'blue'}
                            className="nc-notice w-full py-2.5 px-2 flex items-start justify-between gap-2 rounded-lg group transition-colors hover:bg-gray-50"
                          >
                            <button
                              onClick={() => {
                                handleAccessNotification(n);
                              }}
                              className="flex-1 text-left flex items-start gap-2 cursor-pointer min-w-0"
                            >
                              <span
                                className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                                  n.dotColor === 'red'
                                    ? 'bg-[#C81E1E]'
                                    : n.dotColor === 'yellow'
                                    ? 'bg-[#EAB308]'
                                    : 'bg-[#2563EB]'
                                }`}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                  {n.dotColor === 'red' && (
                                    <span data-alert-badge="red" className="nc-badge-red">
                                      {redBadgeLabel}
                                    </span>
                                  )}
                                  {n.dotColor === 'yellow' && (
                                    <span data-alert-badge="yellow" className="nc-badge-yellow">
                                      PENDÊNCIA DE SALDO
                                    </span>
                                  )}
                                  {n.read ? (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-600 bg-white/80 border border-slate-200 px-1.5 py-0.5 rounded">
                                      ✓ Lida
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                                      ● Nova
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-500 tabular-nums">
                                    {n.timeLabel}
                                  </span>
                                </div>
                                <p
                                  className={`nc-title text-xs ${
                                    n.read ? 'font-semibold text-gray-700' : 'font-extrabold text-[#15191D]'
                                  }`}
                                >
                                  {n.title}
                                </p>
                                <p className="nc-sub text-[11px] text-gray-600 line-clamp-2">
                                  {n.subtitle}
                                </p>
                              </div>
                            </button>
                            <div className="flex flex-col items-end gap-1 shrink-0 pt-0.5">
                              {!n.read && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMarkNotificationRead(n.id);
                                  }}
                                  title="Marcar lida"
                                  className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  Lida
                                </button>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteNotification(n.id);
                                }}
                                title="Remover"
                                className="text-[10px] font-semibold text-gray-400 hover:text-[#E5252A] cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                          );
                        })
                      )}
                    </div>
                    <div className="pt-2 mt-1 border-t border-gray-100 text-center">
                      <button
                        onClick={() => {
                          setShowNotificationsPopover(false);
                          setShowNotificationsCenterModal(true);
                        }}
                        className="text-xs font-extrabold text-[#080B0D] bg-[#FFD400] hover:bg-[#ffdf33] w-full py-1.5 rounded-lg cursor-pointer"
                      >
                        Abrir Central de Notificações Completa
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* User Profile Premium Menu */}
            <UserProfileMenu
              variant="desktop"
              currentUser={currentUser}
              systemConfig={systemConfig}
              unreadNotificationsCount={unreadNotificationsCount}
              pendingAccessRequestsCount={pendingAccessRequestsCount}
              canAccessAdmin={hasPagePermission(currentUser, 'administracao')}
              isOpen={showProfileDropdown}
              onToggle={() => {
                setShowProfileDropdown((prev) => !prev);
                setShowNotificationsPopover(false);
              }}
              onClose={() => setShowProfileDropdown(false)}
              onOpenProfile={handleOpenProfilePage}
              onOpenPreferences={handleOpenPreferencesPage}
              onOpenNotifications={() => setShowNotificationsCenterModal(true)}
              onOpenAdmin={() => setActiveSection('administracao')}
              onLogout={handleLogout}
            />
          </div>
        </header>

        {/* 2. BODY CONTAINER: LEFT DARK SIDEBAR + MAIN LIGHT WORKSPACE */}
        <div className="flex-1 flex px-3 pb-4 gap-0">
          {/* LEFT SIDEBAR */}
          <aside className="w-[235px] shrink-0 pr-3 flex flex-col justify-between select-none">
            {/* Navigation Menu */}
            <nav className="space-y-1 pt-2">
              {sidebarItems
                .filter((item) => {
                  if (item.adminOnly) {
                    return hasPagePermission(currentUser, 'administracao');
                  }
                  if (item.id === 'perfil' || item.id === 'ajuda') {
                    return true;
                  }
                  return hasPagePermission(currentUser, item.id);
                })
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        if (item.id === 'perfil') {
                          handleOpenProfilePage();
                        } else {
                          setActiveSection(item.id);
                        }
                      }}
                      className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-[13.5px] transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#FFD400] text-[#080B0D] font-extrabold shadow-[0_4px_14px_rgba(255,212,0,0.28)]'
                          : 'text-gray-200 hover:text-white hover:bg-white/5 font-medium'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-[18px] h-[18px] shrink-0 ${
                            isActive ? 'text-[#080B0D] stroke-[2.4]' : 'text-gray-300'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.badge && item.badge > 0 ? (
                        <span className="bg-[#E5252A] text-white text-[11px] font-extrabold w-5 h-5 rounded-full flex items-center justify-center shrink-0">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
            </nav>

            {/* Bottom Institutional Sidebar Poster (6:7 ratio, contain) + Separate "Instalar App" Button */}
            <div className="mt-6">
              {systemConfig?.sidebarPoster.imageUrl &&
              systemConfig.sidebarPoster.imageUrl !== '/assets/aistudio/DSC00515_18c5e319.JPG' ? (
                <div className="relative rounded-2xl overflow-hidden bg-[#0B0E11] border border-white/10 shadow-lg aspect-[6/7] w-full flex items-center justify-center">
                  <img
                    src={withRevisionParam(
                      systemConfig.sidebarPoster.imageUrl,
                      systemConfig.revision
                    )}
                    alt="Pôster institucional lateral RODOVAR"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src =
                        '/assets/aistudio/DSC00515_18c5e319.JPG';
                    }}
                  />
                </div>
              ) : (
                <div className="relative rounded-2xl overflow-hidden bg-[#0B0E11] border border-white/10 shadow-lg">
                  <div className="relative h-[126px] w-full">
                    <img
                      src={withRevisionParam(
                        systemConfig?.sidebarPoster.imageUrl ||
                          '/assets/aistudio/DSC00515_18c5e319.JPG',
                        systemConfig?.revision
                      )}
                      alt="Pátio e Operação Logística RODOVAR"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#0B0E11]/45 to-[#0B0E11]" />
                  </div>
                  <div className="px-4 pb-4 -mt-3 relative z-10 flex items-end justify-between">
                    <div>
                      <div className="text-[14px] font-bold text-white leading-[1.22] tracking-wide uppercase">
                        <p>TRANSPORTE</p>
                        <p>LOGÍSTICA</p>
                        <p>PESSOAS</p>
                        <p>RESULTADOS</p>
                      </div>
                      <div className="w-14 h-[3.5px] bg-[#FFD400] my-2.5 rounded-full" />
                      <div className="text-[16px] font-black text-[#FFD400] leading-[1.15] tracking-wide uppercase">
                        <p>É O QUE</p>
                        <p>NOS MOVE</p>
                      </div>
                    </div>
                    <img
                      src="/assets/aistudio/Sua_carga_em_primeiro_lugar_-removebg-preview_24a085fb.png"
                      alt="Mascote Oficial RODOVAR"
                      className="w-[74px] h-[74px] object-contain drop-shadow-[0_8px_14px_rgba(0,0,0,0.75)] -mr-1 -mb-1 select-none pointer-events-none"
                    />
                  </div>
                </div>
              )}

              <div className="mt-3 px-2 flex items-center justify-between text-[11px] text-gray-400 leading-tight">
                <div>
                  <p className="font-semibold text-gray-300">RODOVAR CONECTA</p>
                  <p className="text-gray-500">Portal Corporativo Oficial</p>
                </div>
                {!isInstalled && (
                  <button
                    onClick={() => {
                      resetInstallOutcome();
                      setShowPWAInstallGuideModal(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FFD400]/15 hover:bg-[#FFD400]/30 text-[#FFD400] text-[10px] font-bold transition cursor-pointer"
                    title="Instalar Aplicativo Corporativo RODOVAR CONECTA"
                  >
                    <Download className="w-3 h-3" />
                    <span>{canPromptInstall ? 'Instalar aplicativo' : 'Como instalar'}</span>
                  </button>
                )}
              </div>
            </div>
          </aside>

          {/* MAIN WORKSPACE */}
          <div className="flex-1 flex items-start gap-4 min-w-0">
            <main className="flex-1 bg-[#F3F5F7] rounded-[22px] p-4 lg:p-5 shadow-2xl min-w-0">
              {renderActiveSection()}
            </main>
          </div>
        </div>
      </div>
      )}

      {/* =====================================================================
          MODAL: CENTRAL DE NOTIFICAÇÕES INTELIGENTES COMPLETA (FASE 7)
      ===================================================================== */}
      {showNotificationsCenterModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Central de Notificações" className="nc-center bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl max-h-[88dvh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFD400] flex items-center justify-center text-[#080B0D]">
                  <Bell className="w-5 h-5 fill-[#080B0D]" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#15191D]">
                    Central de Notificações
                  </h3>
                  <p className="text-xs text-gray-500">
                    Comunicados, eventos, solicitações e atualizações operacionais
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowNotificationsCenterModal(false)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter Tabs & Mark All Read */}
            <div className="py-3 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100">
              <div className="flex flex-wrap gap-1">
                {[
                  { id: 'todas', label: 'Todas' },
                  { id: 'nao_lidas', label: `Não lidas (${unreadNotificationsCount})` },
                  { id: 'comunicado', label: 'Comunicados' },
                  { id: 'solicitacao', label: 'Solicitações / Prazo 48h' },
                  { id: 'frete', label: 'Fretes' },
                  { id: 'evento', label: 'Eventos' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setNotifCenterFilter(tab.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      notifCenterFilter === tab.id
                        ? 'bg-[#080B0D] text-[#FFD400]'
                        : 'bg-[#F3F5F7] text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Marcar todas como lidas
              </button>
            </div>

            {notificationNavigationError&&<p role="alert" className="nc-error">{notificationNavigationError}</p>}
            {/* Notifications List */}
            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 my-2">
              {sortedUniqueNotifications.filter((n) => notificationMatches(n, notifCenterFilter)).length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-500">
                  {notifCenterFilter === 'nao_lidas'
                    ? 'Nenhuma notificação não lida (0 pendências).'
                    : 'Nenhuma notificação encontrada neste filtro.'}
                </div>
              ) : (
                sortedUniqueNotifications
                  .filter(n => notificationMatches(n,notifCenterFilter))
                  .map((n) => {
                  const isFinAlert = Boolean(
                    n.financialDeadlineMeta ||
                      n.type === 'alerta_sla' ||
                      n.dedupeKey?.startsWith('findeadline:') ||
                      n.dedupeKey?.startsWith('finance-installment:')
                  );
                  const isAdvAlert =
                    /adiantamento/i.test(n.title || '') ||
                    /adiantamento/i.test(n.financialDeadlineMeta?.installmentLabel || '');
                  const redBadgeLabel = isFinAlert
                    ? isAdvAlert
                      ? 'ALERTA VERMELHO • ADIANTAMENTO > 6H'
                      : 'ALERTA VERMELHO • SALDO > 48H'
                    : 'IMPORTANTE';
                  return (
                  <div
                    key={n.id}
                    data-unread={!n.read}
                    data-tone={n.dotColor || 'blue'}
                    className="nc-notice py-3 px-3 flex items-center justify-between gap-3 rounded-xl transition-colors hover:bg-gray-50"
                  >
                    <button
                      onClick={() => {
                        handleAccessNotification(n);
                      }}
                      className="flex items-start gap-3 text-left flex-1 cursor-pointer min-w-0"
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${
                          n.dotColor === 'red'
                            ? 'bg-[#C81E1E]'
                            : n.dotColor === 'yellow'
                            ? 'bg-[#EAB308]'
                            : 'bg-[#2563EB]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          {n.dotColor === 'red' && (
                            <span data-alert-badge="red" className="nc-badge-red">
                              {redBadgeLabel}
                            </span>
                          )}
                          {n.dotColor === 'yellow' && (
                            <span data-alert-badge="yellow" className="nc-badge-yellow">
                              PENDÊNCIA DE SALDO
                            </span>
                          )}
                          {n.read ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 bg-white/85 border border-slate-200 px-1.5 py-0.5 rounded-md">
                              ✓ Lida
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded-md">
                              ● Não lida
                            </span>
                          )}
                          <span className="text-[10px] text-slate-500 tabular-nums">{n.timeLabel}</span>
                        </div>
                        <p
                          className={`nc-title text-xs ${
                            n.read ? 'font-semibold text-gray-700' : 'font-extrabold text-[#15191D]'
                          }`}
                        >
                          {n.title}
                        </p>
                        <p className="nc-sub text-xs text-gray-600 mt-0.5 line-clamp-2">
                          {n.subtitle}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => {
                          handleAccessNotification(n);
                        }}
                        className="text-[11px] font-bold bg-[#FFD400] text-[#080B0D] px-2.5 py-1 rounded-lg hover:bg-[#ffdf33] cursor-pointer"
                      >
                        Acessar
                      </button>
                      {!n.read && (
                        <button
                          onClick={() => handleMarkNotificationRead(n.id)}
                          className="text-[11px] font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 px-2.5 py-1 rounded-lg cursor-pointer"
                        >
                          Marcar lida
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteNotification(n.id)}
                        className="text-[11px] font-bold text-gray-500 hover:text-[#E5252A] px-2 py-1 cursor-pointer"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                  );
                }))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: FEATURED ANNOUNCEMENT READER + MANDATORY READ CONFIRMATION
      ===================================================================== */}
      {selectedAnnouncementModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Comunicado" onClick={(e) => { if (e.target === e.currentTarget) setSelectedAnnouncementModal(null); }}>
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-contain">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="bg-[#E5252A] text-white text-xs font-bold px-2.5 py-0.5 rounded">
                    {selectedAnnouncementModal.category}
                  </span>
                  <span className="text-xs text-gray-500">
                    {selectedAnnouncementModal.dateFormatted} •{' '}
                    {selectedAnnouncementModal.department}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#15191D] mt-1.5 uppercase break-words">
                  {selectedAnnouncementModal.title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Fechar comunicado"
                onClick={() => setSelectedAnnouncementModal(null)}
                className="p-2 -m-1 shrink-0 text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-gray-700 whitespace-pre-line leading-relaxed max-h-80 overflow-y-auto">
              {selectedAnnouncementModal.content}
            </div>

            <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
              {selectedAnnouncementModal.requireReadConfirmation ? (
                selectedAnnouncementModal.readReceipts.some(
                  (r) => r.userId === currentUser.id
                ) ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-lg">
                    <CheckCircle2 className="w-4 h-4" />
                    Leitura Confirmada Registrada
                  </span>
                ) : (
                  <button
                    onClick={() => handleConfirmRead(selectedAnnouncementModal.id)}
                    className="bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-extrabold px-5 py-2.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    Confirmar leitura obrigatória
                  </button>
                )
              ) : (
                <span className="text-xs text-gray-400">Comunicado informativo</span>
              )}

              <button
                onClick={() => {
                  setSelectedAnnouncementModal(null);
                  setActiveSection('comunicados');
                }}
                className="text-xs font-bold text-gray-600 hover:text-[#15191D] px-3 py-2 cursor-pointer"
              >
                Abrir no Mural Completo →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: QUICK ACCESS CONTACTS
      ===================================================================== */}
      {quickAccessModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-base font-extrabold text-[#15191D]">
                  {quickAccessModal.title}
                </h3>
                <p className="text-xs text-gray-500">{quickAccessModal.subtitle}</p>
              </div>
              <button onClick={() => setQuickAccessModal(null)}>
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>
            <div className="mt-4 bg-[#F3F5F7] p-4 rounded-xl text-xs text-gray-700 whitespace-pre-line leading-relaxed">
              {quickAccessModal.body}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setQuickAccessModal(null)}
                className="bg-[#FFD400] text-[#080B0D] text-xs font-extrabold px-4 py-2 rounded-lg cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          FASE 8: BUSCA CORPORATIVA UNIFICADA — COMMAND PALETTE (CTRL+K)
      ===================================================================== */}
      {showCommandPalette && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-14 p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden border border-gray-200 flex flex-col max-h-[80dvh]">
            {/* Search Input Bar */}
            <div className="p-4 bg-[#080B0D] text-white flex items-center gap-3">
              <Search className="w-5 h-5 text-[#FFD400] shrink-0" />
              <input
                type="text"
                autoFocus
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                placeholder="O que você procura?"
                className="w-full bg-transparent text-sm text-white placeholder-gray-400 focus:outline-none"
              />
              {globalSearchQuery && (
                <button
                  type="button"
                  onClick={() => setGlobalSearchQuery('')}
                  title="Limpar texto"
                  aria-label="Limpar texto"
                  className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCommandPalette(false)}
                title="Fechar busca (Esc)"
                aria-label="Fechar busca (Esc)"
                className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Category Filters */}
            <div className="px-4 py-2.5 bg-[#F3F5F7] border-b border-gray-200 flex flex-wrap gap-1.5">
              {[
                { id: 'tudo', label: 'Tudo' },
                { id: 'comunicados', label: `Comunicados (${announcements.length})` },
                { id: 'solicitacoes', label: `Solicitações (Prazo 48h) (${requests.length})` },
                { id: 'funcionarios', label: `Colaboradores (${employees.length})` },
                { id: 'documentos', label: `Documentos (${documents.length})` },
                { id: 'agenda', label: `Agenda (${events.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() =>
                    setGlobalSearchFilter(
                      tab.id as
                        | 'tudo'
                        | 'comunicados'
                        | 'solicitacoes'
                        | 'funcionarios'
                        | 'documentos'
                        | 'agenda'
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    globalSearchFilter === tab.id
                      ? 'bg-[#FFD400] text-[#080B0D]'
                      : 'bg-white text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Results Body */}
            <div className="p-4 overflow-y-auto space-y-4 text-xs flex-1">
              {/* 1. Comunicados */}
              {(globalSearchFilter === 'tudo' || globalSearchFilter === 'comunicados') && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 mb-2">
                    Mural de Comunicados Oficiais
                  </p>
                  <div className="space-y-1.5">
                    {announcements
                      .filter(
                        (a) =>
                          !globalSearchQuery.trim() ||
                          a.title.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          a.summary.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          a.department.toLowerCase().includes(globalSearchQuery.toLowerCase())
                      )
                      .slice(0, 4)
                      .map((a) => (
                        <button
                          key={a.id}
                          onClick={() => {
                            setShowCommandPalette(false);
                            setSelectedAnnouncementModal(a);
                          }}
                          className="w-full text-left p-2.5 rounded-xl hover:bg-[#F3F5F7] flex items-center justify-between gap-3 border border-gray-100 cursor-pointer"
                        >
                          <div>
                            <p className="font-extrabold text-[#15191D]">{a.title}</p>
                            <p className="text-[11px] text-gray-500">
                              {a.category} • {a.department} • {a.dateFormatted}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold bg-[#FFD400]/30 text-[#080B0D] px-2 py-0.5 rounded shrink-0">
                            Ler Comunicado →
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* 2. Solicitações Internas (Prazo 48h) */}
              {(globalSearchFilter === 'tudo' || globalSearchFilter === 'solicitacoes') && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 mb-2">
                    Solicitações Internas & Protocolos (Prazo 48h)
                  </p>
                  <div className="space-y-1.5">
                    {requests
                      .filter(
                        (r) =>
                          !globalSearchQuery.trim() ||
                          r.protocol.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          r.subject.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          r.targetDepartment.toLowerCase().includes(globalSearchQuery.toLowerCase())
                      )
                      .slice(0, 4)
                      .map((r) => (
                        <button
                          key={r.id}
                          onClick={() => {
                            setShowCommandPalette(false);
                            setActiveSection('solicitacoes');
                          }}
                          className="w-full text-left p-2.5 rounded-xl hover:bg-[#F3F5F7] flex items-center justify-between gap-3 border border-gray-100 cursor-pointer"
                        >
                          <div>
                            <p className="font-extrabold text-[#15191D]">
                              <span className="font-mono text-[#080B0D] bg-[#FFD400] px-1.5 py-0.5 rounded mr-1.5">
                                {r.protocol}
                              </span>
                              {r.subject}
                            </p>
                            <p className="text-[11px] text-gray-500 mt-0.5">
                              Destino: {r.targetDepartment} • Status: {r.status}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-blue-600 shrink-0">
                            Ver Chamado →
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* 3. Diretório de Colaboradores */}
              {(globalSearchFilter === 'tudo' || globalSearchFilter === 'funcionarios') && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 mb-2">
                    Diretório de Colaboradores RODOVAR
                  </p>
                  <div className="space-y-1.5">
                    {employees
                      .filter(
                        (emp) =>
                          !globalSearchQuery.trim() ||
                          emp.name.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          emp.roleTitle.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          emp.department.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          emp.phoneExt.toLowerCase().includes(globalSearchQuery.toLowerCase())
                      )
                      .slice(0, 4)
                      .map((emp) => (
                        <div
                          key={emp.id}
                          className="p-2.5 rounded-xl hover:bg-[#F3F5F7] flex items-center justify-between gap-3 border border-gray-100"
                        >
                          <div>
                            <p className="font-extrabold text-[#15191D]">{emp.name}</p>
                            <p className="text-[11px] text-gray-500">
                              {emp.roleTitle} • {emp.department} • {emp.phoneExt}
                            </p>
                          </div>
                          <button
                            onClick={() => {
                              setShowCommandPalette(false);
                              handleStartDirectChat(emp);
                            }}
                            className="bg-[#080B0D] text-[#FFD400] text-[10px] font-bold px-2.5 py-1 rounded-lg cursor-pointer"
                          >
                            Enviar Mensagem
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* 4. Documentos & Guias de Trabalho */}
              {(globalSearchFilter === 'tudo' || globalSearchFilter === 'documentos') && (
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 mb-2">
                    Biblioteca de Documentos & Guias de Trabalho
                  </p>
                  <div className="space-y-1.5">
                    {documents
                      .filter(
                        (d) =>
                          !globalSearchQuery.trim() ||
                          d.title.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                          d.category.toLowerCase().includes(globalSearchQuery.toLowerCase())
                      )
                      .slice(0, 3)
                      .map((d) => (
                        <button
                          key={d.id}
                          onClick={() => {
                            setShowCommandPalette(false);
                            setActiveSection('documentos');
                          }}
                          className="w-full text-left p-2.5 rounded-xl hover:bg-[#F3F5F7] flex items-center justify-between gap-3 border border-gray-100 cursor-pointer"
                        >
                          <div>
                            <p className="font-extrabold text-[#15191D]">
                              {d.title}{' '}
                              <span className="font-mono text-[10px] text-gray-400">
                                ({d.version})
                              </span>
                            </p>
                            <p className="text-[11px] text-gray-500">
                              {d.category} • {d.fileType} ({d.size})
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-gray-600 shrink-0">
                            Abrir Documento →
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* Estado Vazio de Busca */}
              {globalSearchQuery.trim() &&
                !announcements.some(
                  (a) =>
                    a.title.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    a.summary.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    a.department.toLowerCase().includes(globalSearchQuery.toLowerCase())
                ) &&
                !requests.some(
                  (r) =>
                    r.protocol.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    r.subject.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    r.targetDepartment.toLowerCase().includes(globalSearchQuery.toLowerCase())
                ) &&
                !employees.some(
                  (emp) =>
                    emp.name.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    emp.roleTitle.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    emp.department.toLowerCase().includes(globalSearchQuery.toLowerCase())
                ) &&
                !documents.some(
                  (d) =>
                    d.title.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
                    d.category.toLowerCase().includes(globalSearchQuery.toLowerCase())
                ) && (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-sm font-extrabold text-[#15191D]">
                      Nenhum resultado encontrado para "{globalSearchQuery}"
                    </p>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                      Verifique a digitação ou tente pesquisar por termos mais gerais, como nome de colaborador, comunicado ou guia.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalSearchQuery('');
                        setGlobalSearchFilter('tudo');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFD400] text-[#080B0D] text-xs font-extrabold hover:bg-[#ffdf33] cursor-pointer"
                    >
                      Limpar pesquisa e tentar novamente
                    </button>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL DE INSTALAÇÃO DO APLICATIVO CORPORATIVO (PWA)
      ===================================================================== */}
      <PWAInstallModal
        isOpen={showPWAInstallGuideModal}
        onClose={() => setShowPWAInstallGuideModal(false)}
        onPostpone={() => {
          postponeInstall();
          setShowPWAInstallGuideModal(false);
        }}
        canPromptInstall={canPromptInstall}
        isInstalled={isInstalled}
        isIOS={isIOS}
        isAndroid={isAndroid}
        isSafariIOS={isSafariIOS}
        isInAppBrowser={isInAppBrowser}
        inAppBrowserName={inAppBrowserName}
        isInIframe={isInIframe}
        installOutcome={installOutcome}
        onTriggerInstall={triggerPWAInstall}
        onResetOutcome={resetInstallOutcome}
      />

      {/* =====================================================================
          AVISO CONTROLADO DE NOVA VERSÃO (SERVICE WORKER)
      ===================================================================== */}
      {updateAvailable && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-[#080B0D] border-2 border-[#FFD400] p-4 text-xs text-white shadow-2xl flex items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <p className="font-extrabold text-[#FFD400]">Uma nova versão está disponível.</p>
            <p className="text-[11px] text-gray-300">
              Atualize quando concluir sua tarefa atual.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={applyUpdate}
              disabled={isUpdating}
              className="bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold px-3.5 py-2 rounded-xl cursor-pointer transition"
            >
              {isUpdating ? 'Atualizando...' : 'Atualizar agora'}
            </button>
            <button
              type="button"
              onClick={dismissUpdate}
              className="p-1.5 text-gray-400 hover:text-white rounded-lg cursor-pointer"
              aria-label="Adiar atualização"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          INDICADOR DE CONEXÃO OFFLINE
      ===================================================================== */}
      <OfflineStatusBar />

      <OpeningAnnouncementGate
        userId={resolvedCurrentUser.id}
        onOpenMural={(id) => {
          window.history.pushState({ section: 'comunicados' }, '', `/comunicados?registro=${encodeURIComponent(id)}`);
          setActiveSection('comunicados' as MenuSection);
          window.dispatchEvent(new Event('rodovar:record'));
        }}
      />
      <GlobalToastViewport />
    </div>
  );
}

