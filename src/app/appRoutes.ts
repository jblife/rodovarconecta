// Endereços das páginas (URL ↔ seção do menu), usuário vazio antes do login e detecção de celular.
// Extraído do App.tsx (divisão em módulos, dez/2026). Mesma lógica.
import { useEffect, useState } from 'react';
import type { Employee, MenuSection } from '../types';

export const UNAUTHENTICATED_FALLBACK_USER: Employee = {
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

export const SECTION_TO_PATH: Record<MenuSection, string> = {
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
  propostas_frete: '/propostas',
  fretes_expedicao: '/expedicao',
  acompanhamento_cte: '/acompanhamento-cte',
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
  sala_reuniao: '/sala-de-reuniao',
  perfil: '/perfil',
  administracao: '/administracao',
  ajuda: '/ajuda',
  fluxo_notificacoes: '/fluxo-notificacoes',
};

export function getSectionFromPathname(pathname: string): MenuSection | null {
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
  if (clean === '/propostas' || clean === '/propostas-frete') return 'propostas_frete';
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
  if (clean === '/sala-de-reuniao' || clean === '/reuniao' || clean === '/reunioes') return 'sala_reuniao';
  if (clean === '/perfil') return 'perfil';
  if (clean === '/administracao' || clean === '/liberacao') return 'administracao';
  if (clean === '/ajuda') return 'ajuda';
  if (clean === '/fluxo-notificacoes' || clean === '/notificacoes') return 'fluxo_notificacoes';
  return null;
}

export function useIsMobile() {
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
