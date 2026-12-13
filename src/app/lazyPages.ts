// Páginas carregadas sob demanda: cada uma só é baixada quando alguém abre (lazy loading).
// Extraído do App.tsx (divisão em módulos, dez/2026). Mesma lógica.
import { lazy } from 'react';

export const loadMuralModule = () => import('../components/MuralPremium');

export const MobileDeviceView = lazy(() =>
  import('../components/MobileSimulatorModal').then((m) => ({ default: m.MobileDeviceView }))
);
export const SectorNotificationFlowView = lazy(() =>
  import('../components/SectorNotificationFlowView').then((m) => ({
    default: m.SectorNotificationFlowView,
  }))
);
export const MotoristasBloqueadosView = lazy(() => import('../components/MotoristasBloqueadosView').then((m) => ({ default: m.MotoristasBloqueadosView })));
export const Monitora2xrView = lazy(() => import('../components/monitora/Monitora2xrView').then((m) => ({ default: m.Monitora2xrView })));
export const PropostasFreteView = lazy(() => import('../components/comercial/PropostasFreteView').then((m) => ({ default: m.PropostasFreteView })));
export const SalaReuniaoView = lazy(() => import('../components/reuniao/SalaReuniaoView').then((m) => ({ default: m.SalaReuniaoView })));
export const RhPessoasView = lazy(() => import('../components/rh/RhPessoasView').then((m) => ({ default: m.RhPessoasView })));
export const EscritorioGerenteView = lazy(() => import('../components/EscritorioGerenteView').then((m) => ({ default: m.EscritorioGerenteView })));
export const TvBoardView = lazy(() => import('../components/TvBoardView').then((m) => ({ default: m.TvBoardView })));
export const ClientesView = lazy(() => import('../components/ClientesView').then((m) => ({ default: m.ClientesView })));
export const MuralPremiumView = lazy(() => loadMuralModule().then((m) => ({ default: m.MuralPremium })));
export const ModulesView = lazy(() =>
  import('../components/ModulesView').then((m) => ({ default: m.ModulesView }))
);
export const FinanceiroFretesView = lazy(() =>
  import('../components/FinanceiroFretesView').then((m) => ({
    default: m.FinanceiroFretesView,
  }))
);
export const FretesAtivosView = lazy(() =>
  import('../components/FretesAtivosView').then((m) => ({ default: m.FretesAtivosView }))
);
export const MeusFretesComercialView = lazy(() =>
  import('../components/MeusFretesComercialView').then((m) => ({
    default: m.MeusFretesComercialView,
  }))
);
export const MeusFretesExpedicaoView = lazy(() =>
  import('../components/MeusFretesExpedicaoView').then((m) => ({
    default: m.MeusFretesExpedicaoView,
  }))
);
export const CteTrackingView = lazy(() =>
  import('../components/expedicao/CteTrackingView').then((m) => ({
    default: m.CteTrackingView,
  }))
);
export const RoteirizacaoInteligenteView = lazy(() =>
  import('../components/RoteirizacaoInteligenteView').then((m) => ({
    default: m.RoteirizacaoInteligenteView,
  }))
);
export const FrotaRodovarView = lazy(() =>
  import('../components/FrotaRodovarView').then((m) => ({
    default: m.FrotaRodovarView,
  }))
);
export const RhServiceDesk = lazy(() =>
  import('../components/RhServiceDesk').then((m) => ({
    default: m.RhServiceDesk,
  }))
);
export const EstatisticasView = lazy(() =>
  import('../components/EstatisticasView').then((m) => ({
    default: m.EstatisticasView,
  }))
);
export const CentroLogisticoView = lazy(() =>
  import('../components/centro/CentroLogisticoView').then((m) => ({
    default: m.CentroLogisticoView,
  }))
);
export const EmissaoDocumentosView = lazy(() =>
  import('../components/EmissaoDocumentosView').then((m) => ({
    default: m.EmissaoDocumentosView,
  }))
);
export const AutorizacoesColetaView = lazy(() =>
  import('../components/AutorizacoesColetaView').then((m) => ({
    default: m.AutorizacoesColetaView,
  }))
);
