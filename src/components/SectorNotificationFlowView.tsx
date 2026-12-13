import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Headphones,
  Building2,
  MapPin,
  Coins,
  ChevronRight,
  CheckCircle2,
  Clock,
  Truck,
  Zap,
  Info,
  Check,
  Leaf,
  ExternalLink,
  ShieldCheck,
  ListOrdered,
  Users,
  X,
  FileCheck2,
  Radio,
  ArrowRight,
} from 'lucide-react';
import type { Employee, MenuSection } from '../types';
import { RodovarLogo } from './RodovarLogo';
import { getAuthHeaders } from '../lib/serverApi';
import { onRealtimeStatus, subscribeRealtime, type RealtimeStatus } from '../lib/realtimeEvents';

interface FlowSummary {
  comercial: { emNegociacao: number };
  expedicao: { naFila: number; emPreparacao: number; devolvidos: number };
  monitoramento: { aguardandoColeta: number; emTransporte: number; ocorrenciasAbertas: number };
  emissao?: { aguardandoDocumentos: number; baixasPendentes: number };
  financeiro: { adiantamentosPendentes: number; saldosPendentes: number; requisicoesAbertas: number };
  diretoria: { autorizacoesPendentes: number };
  rh: { chamadosAbertos: number };
  concluidosHoje: number;
  geradoEmIso: string;
}

interface SectorCard {
  id: string;
  title: string;
  role: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  dark: string;
  bg: string;
  border: string;
  counts: { label: string; value: number; alert?: boolean }[];
  does: string[];
  notifies: string;
  sections: string[];
  target?: string;
  cta: string;
}

interface SectorNotificationFlowViewProps {
  currentUser?: Employee;
  economicMode: boolean;
  onToggleEconomicMode?: (newVal: boolean) => Promise<void> | void;
  onNavigate?: (section: MenuSection) => void;
  onNavigateSection?: (section: MenuSection) => void;
  onOpenNotifications?: () => void;
  realNotifications?: any[];
  onMarkAllRead?: () => void;
  onAccessNotification?: (n: any) => void;
}

export function SectorNotificationFlowView({
  currentUser,
  economicMode,
  onToggleEconomicMode,
  onNavigate,
  onNavigateSection,
  onOpenNotifications,
  realNotifications = [],
  onMarkAllRead,
  onAccessNotification,
}: SectorNotificationFlowViewProps) {
  const navigate = onNavigate || onNavigateSection || (() => {});
  const [isToggling, setIsToggling] = useState(false);
  const [toggleNotice, setToggleNotice] = useState<string | null>(null);
  const [showInfoBanner, setShowInfoBanner] = useState(true);
  const isAdmin = currentUser?.accessLevel === 'ADMINISTRADOR';

  const handleToggle = async () => {
    if (!onToggleEconomicMode || !isAdmin) return;
    setIsToggling(true);
    try {
      await onToggleEconomicMode(!economicMode);
      setToggleNotice(
        !economicMode
          ? 'Modo Econômico ativado: os avisos continuam ao vivo e a conferência extra passa a 1 minuto.'
          : 'Modo Econômico desativado pelo Administrador.'
      );
      setTimeout(() => setToggleNotice(null), 5000);
    } finally {
      setIsToggling(false);
    }
  };

  const unreadCount = realNotifications.filter((n) => !n.read).length;
  const previewNotifications = realNotifications.slice(0, 4);
  const unreadBySection = (sections: string[]) =>
    realNotifications.filter((n) => !n.read && sections.includes(String(n.targetSection || ''))).length;

  // Contagens reais por etapa (atualiza a cada minuto e ao voltar para a aba)
  const [flow, setFlow] = useState<FlowSummary | null>(null);
  const [flowError, setFlowError] = useState('');
  const loadFlow = useCallback(async () => {
    try {
      const res = await fetch('/api/fluxo-setores/resumo', { headers: getAuthHeaders() });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Não foi possível atualizar.');
      setFlow(json.summary);
      setFlowError('');
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Falha ao atualizar.');
    }
  }, []);
  useEffect(() => {
    void loadFlow();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadFlow();
    }, 60_000);
    const onFocus = () => void loadFlow();
    window.addEventListener('focus', onFocus);
    // Tempo real: qualquer frete que muda de etapa ou aviso novo atualiza os números na hora
    let rt: number | undefined;
    const onLive = () => {
      window.clearTimeout(rt);
      rt = window.setTimeout(() => void loadFlow(), 300);
    };
    const offFlow = subscribeRealtime('fluxo', onLive);
    const offNotif = subscribeRealtime('notificacao', onLive);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(rt);
      offFlow();
      offNotif();
      window.removeEventListener('focus', onFocus);
    };
  }, [loadFlow]);
  const [live, setLive] = useState<RealtimeStatus>('offline');
  useEffect(() => onRealtimeStatus(setLive), []);

  const f = flow;
  const sectors: SectorCard[] = [
    {
      id: 'comercial', title: 'Comercial', role: 'Fecha o frete com o cliente', icon: Headphones,
      color: '#2563EB', dark: '#1E3A8A', bg: '#EFF6FF', border: '#BFDBFE',
      counts: [{ label: 'em negociação', value: f?.comercial.emNegociacao || 0 }],
      does: ['Cadastra cliente, rota, carga e valor', 'Informa só a data da coleta', 'Escolhe quem da Expedição recebe'],
      notifies: 'Expedição (pessoa escolhida ou fila)', sections: ['fretes_comercial'], target: 'fretes_comercial', cta: 'Ver Fretes Comercial',
    },
    {
      id: 'expedicao', title: 'Expedição', role: 'Prepara e libera', icon: Building2,
      color: '#EAB308', dark: '#713F12', bg: '#FEFCE8', border: '#FEF08A',
      counts: [
        { label: 'na fila', value: f?.expedicao.naFila || 0 },
        { label: 'em preparação', value: f?.expedicao.emPreparacao || 0 },
        { label: 'devolvidos', value: f?.expedicao.devolvidos || 0, alert: true },
      ],
      does: ['Motorista, veículo, valor e previsão de entrega', 'Anexa CNH/CRLV/ANTT e faz a videochamada', 'Gera a ordem de coleta e libera'],
      notifies: 'Monitoramento e Financeiro (adiantamento)', sections: ['fretes_expedicao'], target: 'fretes_expedicao', cta: 'Ver Fretes Expedição',
    },
    {
      id: 'monitoramento', title: 'Monitoramento', role: 'Acompanha a viagem', icon: MapPin,
      color: '#16A34A', dark: '#14532D', bg: '#F0FDF4', border: '#BBF7D0',
      counts: [
        { label: 'aguardando coleta', value: f?.monitoramento.aguardandoColeta || 0 },
        { label: 'em transporte', value: f?.monitoramento.emTransporte || 0 },
        { label: 'ocorrências', value: f?.monitoramento.ocorrenciasAbertas || 0, alert: true },
      ],
      does: ['Atualiza localização e situação', 'Informa o CT-e e registra ocorrências', 'Anexa o canhoto e finaliza a entrega'],
      notifies: 'Emissão (carregado), Financeiro (saldo) e Comercial', sections: ['fretes_ativos'], target: 'fretes_ativos', cta: 'Ver Fretes Ativos',
    },
    {
      id: 'emissao', title: 'Emissão de Documentos', role: 'Emite e dá baixa', icon: FileCheck2,
      color: '#0891B2', dark: '#164E63', bg: '#ECFEFF', border: '#A5F3FC',
      counts: [
        { label: 'aguardando documentos', value: f?.emissao?.aguardandoDocumentos || 0, alert: true },
        { label: 'baixas pendentes', value: f?.emissao?.baixasPendentes || 0 },
      ],
      does: ['Emite CT-e, MDF-e e CIOT do frete carregado', 'Libera a viagem quando os documentos ficam prontos', 'Dá baixa no CT-e e encerra o MDF-e após a entrega'],
      notifies: 'Monitoramento (pode viajar) e Financeiro', sections: ['emissao_documentos'], target: 'emissao_documentos', cta: 'Ver Emissão',
    },
    {
      id: 'financeiro', title: 'Financeiro', role: 'Paga e conclui', icon: Coins,
      color: '#9333EA', dark: '#581C87', bg: '#FAF5FF', border: '#E9D5FF',
      counts: [
        { label: 'adiantamentos', value: f?.financeiro.adiantamentosPendentes || 0, alert: true },
        { label: 'saldos', value: f?.financeiro.saldosPendentes || 0 },
        { label: 'requisições', value: f?.financeiro.requisicoesAbertas || 0 },
      ],
      does: ['Paga adiantamento e saldo com comprovante', 'Paga requisições (Chapa, Munk, descarga…)', 'Acompanha entradas e saídas'],
      notifies: 'Quem solicitou o pagamento', sections: ['financeiro', 'solicitacoes'], target: 'financeiro', cta: 'Ver Financeiro',
    },
    {
      id: 'diretoria', title: 'Diretoria e Gerência', role: 'Autoriza e acompanha', icon: ShieldCheck,
      color: '#0F172A', dark: '#0F172A', bg: '#F8FAFC', border: '#E2E8F0',
      counts: [{ label: 'autorizações de frota', value: f?.diretoria.autorizacoesPendentes || 0, alert: true }],
      does: ['Autoriza o uso da frota da casa', 'Recebe alertas de pagamento atrasado', 'Vê estatísticas e valores'],
      notifies: 'Quem pediu a autorização', sections: ['autorizacoes_coleta', 'estatisticas'], target: 'autorizacoes_coleta', cta: 'Ver Autorizações',
    },
    {
      id: 'rh', title: 'RH e chamados', role: 'Atende os colaboradores', icon: Users,
      color: '#DB2777', dark: '#831843', bg: '#FDF2F8', border: '#FBCFE8',
      counts: [{ label: 'chamados abertos', value: f?.rh.chamadosAbertos || 0 }],
      does: ['Recebe chamados internos', 'Responde e conclui no prazo', 'Atendimento externo do RH'],
      notifies: 'Quem abriu o chamado', sections: ['solicitacoes', 'atendimento_rh'], target: 'solicitacoes', cta: 'Ver Solicitações',
    },
  ];

  return (
    <div className="w-full space-y-6 pb-12 animate-fadeIn">
      {/* 1. TOP HEADER BANNER (Identical to Visual Reference) */}
      <div className="bg-[#080B0D] rounded-2xl p-6 border border-gray-800 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-center gap-4 flex-wrap">
          <RodovarLogo size="md" />
          <div className="hidden sm:block w-0.5 h-10 bg-[#FFD400]" />
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              Fluxo de Notificações entre Setores
            </h1>
            <p className="text-xs sm:text-sm text-gray-400 font-medium">
              Avisos automáticos e ao vivo entre Comercial, Expedição, Monitoramento, Emissão, Financeiro, Diretoria e RH
            </p>
          </div>
        </div>

        {/* Economic Mode Badge with Toggle */}
        <div
          className={`flex items-center gap-4 rounded-2xl px-5 py-3 shrink-0 border ${
            economicMode
              ? 'bg-[#10B981]/15 border-[#10B981]/40'
              : 'bg-[#FFD400]/10 border-[#FFD400]/40'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              economicMode ? 'bg-[#10B981]/25 text-[#10B981]' : 'bg-[#FFD400]/20 text-[#FFD400]'
            }`}
          >
            <Leaf className={`w-5 h-5 ${economicMode ? 'fill-[#10B981]/30' : ''}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-white">
                {economicMode ? 'Modo Econômico Ativo' : 'Modo Padrão (Tempo Real)'}
              </span>
              <span
                className={`w-2 h-2 rounded-full animate-pulse ${
                  economicMode ? 'bg-[#10B981]' : 'bg-[#FFD400]'
                }`}
              />
            </div>
            <p className={`text-[11px] font-medium ${economicMode ? 'text-[#A7F3D0]' : 'text-[#FDE68A]'}`}>
              {economicMode
                ? 'Avisos chegam ao vivo; conferência extra a cada 1 minuto.'
                : 'Avisos chegam ao vivo; conferência extra a cada 20 segundos.'}
            </p>
          </div>

          {/* Toggle Switch */}
          <button
            type="button"
            onClick={handleToggle}
            disabled={!isAdmin || isToggling}
            className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              economicMode ? 'bg-[#FFD400]' : 'bg-gray-600'
            } ${!isAdmin ? 'opacity-85 cursor-not-allowed' : ''}`}
            title={
              isAdmin
                ? 'Alternar Modo Econômico'
                : 'Apenas administradores podem desativar o Modo Econômico'
            }
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                economicMode ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {toggleNotice && (
        <div className="bg-[#10B981]/10 border border-[#10B981]/30 rounded-xl p-3 text-xs font-bold text-[#065F46] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0" />
            <span>{toggleNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setToggleNotice(null)}
            className="p-1 rounded-lg hover:bg-[#10B981]/20 text-[#065F46] cursor-pointer shrink-0"
            title="Fechar aviso"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. SETORES COM CONTAGEM REAL (atualiza sozinho) */}
      <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FFFDEB] border border-[#FFD400]/50 flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-5 h-5 text-[#FFD400] fill-[#FFD400]" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-[#15191D] tracking-tight">Como o frete passa entre os setores</h2>
              <p className="text-xs sm:text-sm text-gray-500 font-medium mt-0.5">
                Cada ação avisa automaticamente o próximo setor. Os números mostram o que está em cada etapa agora.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-500">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-bold ${live === 'conectado' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : live === 'conectando' ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-gray-50 border-gray-200 text-gray-500'}`} title="Conexão em tempo real com o servidor">
              <Radio className={`w-3.5 h-3.5 ${live === 'conectado' ? 'animate-pulse' : ''}`} />
              {live === 'conectado' ? 'Ao vivo' : live === 'conectando' ? 'Conectando…' : 'Atualização a cada minuto'}
            </span>
            {flowError ? <span className="text-red-600">{flowError}</span> : flow ? <span>Atualizado às {new Date(flow.geradoEmIso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span> : <span>Carregando…</span>}
            <button type="button" onClick={() => void loadFlow()} className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 font-bold text-[#15191D]">Atualizar</button>
          </div>
        </div>

        {/* Trilha do frete com os números de agora */}
        <ol className="flex items-stretch gap-1.5 overflow-x-auto pb-1" aria-label="Caminho do frete entre os setores">
          {[
            { k: 'Comercial', v: f?.comercial.emNegociacao, c: '#2563EB', t: 'fretes_comercial' },
            { k: 'Expedição', v: f ? f.expedicao.naFila + f.expedicao.emPreparacao : undefined, c: '#CA8A04', t: 'fretes_expedicao' },
            { k: 'Coleta', v: f?.monitoramento.aguardandoColeta, c: '#16A34A', t: 'fretes_ativos' },
            { k: 'Emissão', v: f?.emissao?.aguardandoDocumentos, c: '#0891B2', t: 'emissao_documentos' },
            { k: 'Em viagem', v: f?.monitoramento.emTransporte, c: '#15803D', t: 'fretes_ativos' },
            { k: 'Financeiro', v: f ? f.financeiro.adiantamentosPendentes + f.financeiro.saldosPendentes : undefined, c: '#9333EA', t: 'financeiro' },
            { k: 'Concluídos hoje', v: f?.concluidosHoje, c: '#0F172A', t: '' },
          ].map((st, i, arr) => (
            <li key={st.k} className="flex items-center gap-1.5 shrink-0">
              <button type="button" disabled={!st.t} onClick={() => st.t && navigate(st.t as MenuSection)} className="min-w-[108px] text-left rounded-xl border border-gray-200 bg-white hover:border-gray-400 disabled:hover:border-gray-200 px-3 py-2 transition" style={{ boxShadow: `inset 0 3px 0 ${st.c}` }}>
                <span className="block text-[11px] font-bold text-gray-500">{st.k}</span>
                <strong className="block text-xl font-black tabular-nums" style={{ color: st.c }}>{flow ? st.v ?? 0 : '–'}</strong>
              </button>
              {i < arr.length - 1 && <ArrowRight className="w-4 h-4 text-gray-300 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ol>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {sectors.map((sec) => {
            const Icon = sec.icon;
            const unread = unreadBySection(sec.sections);
            return (
              <div key={sec.id} className="rounded-2xl p-5 relative flex flex-col justify-between hover:shadow-md transition border" style={{ background: sec.bg, borderColor: sec.border }}>
                {unread > 0 && (
                  <span className="absolute top-4 right-4 min-w-6 h-6 px-1.5 rounded-full bg-[#E5252A] text-white text-[11px] font-black flex items-center justify-center gap-0.5 shadow" title={`${unread} notificação(ões) não lida(s) para você neste setor`}>
                    <Bell className="w-3 h-3 fill-white" /> {unread}
                  </span>
                )}
                <div>
                  <div className="flex items-center gap-3 mb-3 pr-10">
                    <div className="w-12 h-12 rounded-full text-white flex items-center justify-center shadow-md shrink-0" style={{ background: sec.color }}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-black" style={{ color: sec.dark }}>{sec.title}</h3>
                      <p className="text-xs text-gray-600 font-semibold">{sec.role}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {sec.counts.map((c) => (
                      <span key={c.label} className={`inline-flex items-baseline gap-1 rounded-lg bg-white/80 border px-2 py-1 text-[11px] font-semibold ${c.alert && c.value > 0 ? 'border-red-300 text-red-700' : 'border-white text-gray-700'}`}>
                        <strong className="text-sm font-black tabular-nums">{flow ? c.value : '–'}</strong> {c.label}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1.5 text-xs font-semibold text-gray-700">
                    {sec.does.map((d) => (
                      <div key={d} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-px" />
                        <span>{d}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-[11px] text-gray-500 flex items-start gap-1.5">
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 mt-px" style={{ color: sec.color }} />
                    <span><strong>Avisa:</strong> {sec.notifies}</span>
                  </p>
                </div>
                {sec.target && (
                  <button
                    type="button"
                    onClick={() => navigate(sec.target as MenuSection)}
                    className="mt-4 w-full py-2 px-3 rounded-xl bg-white hover:bg-gray-50 border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ color: sec.dark, borderColor: sec.border }}
                  >
                    <span>{sec.cta}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. BOTTOM 3 COLUMNS (Identical to Visual Reference) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* COL 1 (Left 4 cols): Exemplo Prático do Processo */}
        <div className="lg:col-span-4 bg-white rounded-2xl p-6 border border-gray-200/90 shadow-sm flex flex-col justify-between h-full">
          <div>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <ListOrdered className="w-5 h-5 text-amber-600" />
              </div>
              <h3 className="text-base font-black text-[#15191D]">Exemplo de um frete (ilustrativo)</h3>
            </div>

            {/* Vertical timeline connected with dashed border */}
            <div className="relative pl-6 space-y-5 before:absolute before:left-3.5 before:top-3 before:bottom-3 before:w-0.5 before:border-l-2 before:border-dashed before:border-[#FFD400]">
              {[
                { n: '1. Comercial', h: '10:15', t: 'Frete RDV-4587 contratado; a Expedição recebe o aviso.', icon: Truck, cls: 'bg-blue-100 text-blue-600' },
                { n: '2. Expedição', h: '11:02', t: 'Motorista e documentos conferidos, frete liberado. Monitoramento e Financeiro (adiantamento) são avisados.', icon: Building2, cls: 'bg-amber-100 text-amber-600' },
                { n: '3. Monitoramento', h: '13:20', t: 'Caminhão carregado. A Emissão recebe o aviso para emitir CT-e, MDF-e e CIOT.', icon: MapPin, cls: 'bg-green-100 text-green-600' },
                { n: '4. Emissão de Documentos', h: '13:48', t: 'Documentos emitidos. O Monitoramento é avisado e a viagem começa.', icon: FileCheck2, cls: 'bg-cyan-100 text-cyan-700' },
                { n: '5. Monitoramento', h: '18:37', t: 'Canhoto anexado e entrega finalizada. Emissão (baixa) e Financeiro (saldo) são avisados.', icon: MapPin, cls: 'bg-green-100 text-green-600' },
                { n: '6. Financeiro', h: '19:10', t: 'Saldo pago com comprovante. Frete encerrado.', icon: Coins, cls: 'bg-purple-100 text-purple-600' },
              ].map((ev) => {
                const EvIcon = ev.icon;
                return (
                  <div key={ev.n} className="relative">
                    <div className={`absolute -left-6 top-0 w-7 h-7 rounded-full border-2 border-white flex items-center justify-center shadow-sm ${ev.cls}`}>
                      <EvIcon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-black text-[#15191D]">{ev.n}</span>
                      <span className="text-xs font-mono font-bold text-gray-400">{ev.h}</span>
                    </div>
                    <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">{ev.t}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-gray-100 text-[11px] text-gray-500 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-[#FFD400]" />
            <span>Fluxo contínuo com registro de horário exato e responsável.</span>
          </div>
        </div>

        {/* COL 2 (Center 4 cols): Notificações no sistema (Mockup visual idêntico) */}
        <div className="lg:col-span-4 bg-white rounded-2xl p-6 border border-gray-200/90 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
              <Bell className="w-5 h-5 text-amber-600" />
            </div>
            <h3 className="text-base font-black text-[#15191D]">Notificações no sistema</h3>
          </div>

          {/* Mini Mockup Window */}
          <div className="bg-[#080B0D] rounded-xl p-3.5 shadow-lg border border-gray-800 space-y-3">
            {/* Header with Bell and Avatar */}
            <div className="flex items-center justify-between text-white pb-2 border-b border-gray-800">
              <div className="relative">
                <Bell className="w-5 h-5 fill-white" />
                <span className="absolute -top-1.5 -right-1.5 bg-[#E5252A] text-white text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center">
                  {unreadCount}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-gray-300">
                  {currentUser?.name || 'Administrador Geral'}
                </span>
                <div className="w-7 h-7 rounded-full bg-[#15191D] border border-[#FFD400] flex items-center justify-center text-[10px] font-black text-[#FFD400]">
                  ROD
                </div>
              </div>
            </div>

            {/* Notifications List Card */}
            <div className="bg-white rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-[#15191D]">Notificações</span>
                  <span className="bg-[#E5252A] text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                    {unreadCount}
                  </span>
                </div>
                {onMarkAllRead && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Marcar todas como lidas
                  </button>
                )}
              </div>

              {/* Notification items */}
              <div className="space-y-2 divide-y divide-gray-100">
                {previewNotifications.length > 0 ? (
                  previewNotifications.map((notif) => {
                    const color =
                      notif.dotColor === 'green'
                        ? 'green'
                        : notif.dotColor === 'red' || notif.dotColor === 'yellow'
                        ? 'purple'
                        : 'blue';
                    const Icon =
                      notif.targetSection === 'financeiro'
                        ? Coins
                        : notif.targetSection === 'fretes_ativos'
                        ? MapPin
                        : notif.targetSection === 'solicitacoes' || notif.targetSection === 'atendimento_rh'
                        ? Users
                        : notif.targetSection === 'fretes_expedicao'
                        ? Building2
                        : notif.targetSection === 'mensagens' || notif.targetSection === 'comunicados'
                        ? Bell
                        : Truck;
                    return (
                      <div
                        key={notif.id}
                        onClick={() => {
                          if (onAccessNotification) onAccessNotification(notif);
                          else if (notif.targetSection) navigate(notif.targetSection);
                        }}
                        className="pt-2 first:pt-0 flex items-start gap-2.5 group cursor-pointer hover:bg-gray-50 rounded p-1 transition"
                      >
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            color === 'blue'
                              ? 'bg-blue-100 text-blue-600'
                              : color === 'green'
                              ? 'bg-green-100 text-green-600'
                              : 'bg-purple-100 text-purple-600'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-xs font-black text-[#15191D] group-hover:text-blue-600 truncate">
                              {notif.title}
                            </p>
                            <span className="text-[10px] font-mono text-gray-400 shrink-0">
                              {notif.timeLabel || 'Agora'}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 leading-snug line-clamp-2">
                            {notif.subtitle}
                          </p>
                        </div>
                        {!notif.read && (
                          <span className="w-2 h-2 rounded-full bg-[#FFD400] shrink-0 mt-1.5" />
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-gray-500 py-3 text-center">
                    Nenhuma notificação pendente no momento.
                  </p>
                )}
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={() => {
                  if (onOpenNotifications) onOpenNotifications();
                }}
                className="w-full mt-2 py-2 px-3 rounded-lg bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <span>Ver todas as notificações</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* COL 3 (Right 4 cols): Benefícios e Como a notificação funciona */}
        <div className="lg:col-span-4 space-y-4">
          {/* Card: Benefícios do modelo */}
          <div className="bg-white rounded-2xl p-6 border border-gray-200/90 shadow-sm space-y-3.5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <Zap className="w-5 h-5 text-amber-600 fill-amber-500" />
              </div>
              <h3 className="text-base font-black text-[#15191D]">Benefícios do modelo</h3>
            </div>

            <div className="space-y-2.5 text-xs font-semibold text-gray-700 pt-1">
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Comunicação automática entre setores</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Cada setor vê só o que é dele</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Baixo consumo do servidor</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Fluxo claro e organizado do frete</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Avisos em tempo real: chegam no sino no momento da ação</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Clique no aviso e vá direto ao frete, requisição ou chamado</span>
              </div>
            </div>
          </div>

          {/* Card: Como a notificação funciona? */}
          {showInfoBanner && (
            <div className="bg-[#EFF6FF] rounded-2xl p-5 border border-[#BFDBFE] space-y-2 relative">
              <div className="flex items-center justify-between gap-2 text-[#1E3A8A]">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0" />
                  <h4 className="text-xs font-black uppercase tracking-wider">
                    Como a notificação funciona?
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInfoBanner(false)}
                  className="p-1 rounded-lg hover:bg-blue-100 text-[#1E3A8A] cursor-pointer shrink-0"
                  title="Fechar informativo"
                  aria-label="Fechar informativo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-gray-700 leading-relaxed font-medium">
                A notificação é criada no momento da ação (contratar, liberar, carregar, emitir, finalizar, pagar, autorizar) e o servidor avisa o navegador na hora, por uma conexão ao vivo. Ela chega no sino de quem precisa agir e respeita as permissões de cada pessoa. Se a conexão cair, o sino confere sozinho a cada 20 segundos (ou 1 minuto no modo econômico).
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
