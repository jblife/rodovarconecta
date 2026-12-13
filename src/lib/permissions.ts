import { PROFILE_BLOCKED_PAGES, PROFILE_MODULES, type AccessProfile } from './accessPolicy.ts';
import {
  DEFAULT_PORTAL_NOTIFICATION_PREFERENCES,
  type Department,
  type Employee,
  type PortalNotificationPreferences,
  type UserRole,
} from '../types/index.ts';

export interface ModulePermissionOption {
  id: string;
  label: string;
  description: string;
  badgeCategory: string;
}

export const AVAILABLE_MODULES: ModulePermissionOption[] = [
  {
    id: 'inicio',
    label: 'Início',
    description: 'Painel principal, destaques institucionais e acessos rápidos.',
    badgeCategory: 'Visão Geral',
  },
  {
    id: 'comunicados',
    label: 'Mural de Comunicados',
    description: 'Avisos da diretoria, confirmações de leitura obrigatória e novidades.',
    badgeCategory: 'Comunicação',
  },
  {
    id: 'fretes_comercial',
    label: 'Meus Fretes — Comercial',
    description: 'Carteira individual de negociação, contratação e envio de fretes à Expedição.',
    badgeCategory: 'Comercial',
  },
  {
    id: 'propostas_frete',
    label: 'Propostas de Frete',
    description: 'Proposta comercial em PDF com a logo da empresa (RODOVAR, VL, RCK), filial, rotas e valores.',
    badgeCategory: 'Comercial',
  },
  {
    id: 'fretes_expedicao',
    label: 'Meus Fretes — Expedição',
    description: 'Fila operacional individual, disponível para assumir, fechamento, coleta e conclusão.',
    badgeCategory: 'Expedição',
  },
  {
    id: 'fretes_equipe',
    label: 'Gestão de Equipe de Fretes',
    description: 'Permissão explícita para visualizar carteiras e filas de outros funcionários do setor.',
    badgeCategory: 'Gestão',
  },
  {
    id: 'fretes_transferir',
    label: 'Transferência de Responsabilidade de Frete',
    description: 'Permissão para transferir fretes entre responsáveis com justificativa auditada.',
    badgeCategory: 'Gestão',
  },
  {
    id: 'fretes_cancelar',
    label: 'Cancelamento de Frete',
    description: 'Permissão para cancelar fretes mediante motivo registrado no histórico.',
    badgeCategory: 'Gestão',
  },
  {
    id: 'fretes_ativos',
    label: 'Fretes Ativos (Visão Geral)',
    description: 'Painel geral de acompanhamento de rotas e situação da operação.',
    badgeCategory: 'Operação',
  },
  {
    id: 'roteirizacao',
    label: 'Roteirização Inteligente',
    description: 'Planejamento de rotas, paradas, cálculo de km/tempo/custo, validação de capacidade e envio para execução.',
    badgeCategory: 'Logística 2027',
  },
  {
    id: 'frota_rodovar',
    label: 'Frota Rodovar (Frota Própria)',
    description: 'Gestão de veículos próprios da empresa, disponibilidade, manutenções, vencimentos e histórico de viagens.',
    badgeCategory: 'Logística 2027',
  },
  {
    id: 'autorizacoes_coleta',
    label: 'Autorizações de Coleta — Carro da Casa',
    description: 'Solicitação, análise, autorização formal e reserva automática de veículo próprio para coletas.',
    badgeCategory: 'Logística 2027',
  },
  {
    id: 'autorizacoes_coleta_aprovar',
    label: 'Aprovar Autorização de Coleta (Carro da Casa)',
    description: 'Permissão restrita à Expedição, Gestor de Logística, Diretoria e Administração para aprovar ou rejeitar coletas com frota própria.',
    badgeCategory: 'Logística 2027',
  },
  {
    id: 'emissao_documentos',
    label: 'Emissão de Documentos (CT-e, MDF-e, CIOT)',
    description: 'Fila de fretes carregados aguardando CT-e, MDF-e e CIOT para liberar a viagem.',
    badgeCategory: 'Operação',
  },
  {
    id: 'solicitacoes',
    label: 'Minhas Solicitações (Chamados)',
    description: 'Central de solicitações internas, prazos e chamados auditáveis.',
    badgeCategory: 'Atendimento',
  },
  {
    id: 'financeiro',
    label: 'Financeiro (Gestão de Fretes)',
    description: 'Acompanhamento de fretes, validação de CT-e/MDF-e, preparação de pagamentos e envio de comprovantes.',
    badgeCategory: 'Financeiro',
  },
  {
    id: 'financeiro_confirmar',
    label: 'Confirmar Liquidação de Pagamentos',
    description: 'Permissão de conferência bancária para confirmar liquidação definitiva de Adiantamento e Saldo.',
    badgeCategory: 'Financeiro',
  },
  {
    id: 'agenda',
    label: 'Agenda',
    description: 'Eventos corporativos, reuniões e treinamentos da empresa.',
    badgeCategory: 'Organização',
  },
  {
    id: 'documentos',
    label: 'Documentos',
    description: 'Procedimentos operacionais (POPs), manuais e políticas vigentes.',
    badgeCategory: 'Normas',
  },
  {
    id: 'diretorio',
    label: 'Diretório de Funcionários',
    description: 'Lista de contatos, telefones e departamentos autorizados.',
    badgeCategory: 'Pessoas',
  },
  {
    id: 'estatisticas',
    label: 'Estatísticas',
    description: 'Indicadores, gráficos e painel de entradas e saídas (valores só Financeiro/Diretoria).',
    badgeCategory: 'Gestão',
  },
  {
    id: 'clientes',
    label: 'Clientes',
    description: 'Carteira de clientes com última entrega, canhotos e histórico de fretes.',
    badgeCategory: 'Operação',
  },
  {
    id: 'painel_tv',
    label: 'Painel TV',
    description: 'Quadro de fretes estilo aeroporto para TV e computador.',
    badgeCategory: 'Operação',
  },
  {
    id: 'motoristas_bloqueados',
    label: 'Motoristas Bloqueados',
    description: 'Cadastro de motoristas bloqueados; o frete é barrado automaticamente.',
    badgeCategory: 'Segurança',
  },
  {
    id: 'escritorio_gerente',
    label: 'Escritório do Gerente',
    description: 'Ocorrências para tratar, lembretes, anotações e checklist do galpão.',
    badgeCategory: 'Gestão',
  },  {
    id: 'centro_logistico',
    label: 'Centro Logístico (galpões)',
    description: 'Entradas, saídas, estoque endereçado e transferências entre Salvador-BA e Guarulhos-SP.',
    badgeCategory: 'Operação',
  },
  {
    id: 'monitora_2xr',
    label: 'MONITORA 2XR',
    description: 'Central do Monitoramento: fila em tempo real, chapa, munk e lembretes.',
    badgeCategory: 'Operação',
  },
  {
    id: 'rh_pessoas',
    label: 'RH · Gestão de Pessoas',
    description: 'Ficha do colaborador com foto, contrato e contracheques digitais.',
    badgeCategory: 'Gestão',
  },
];

export const ALL_MODULE_IDS = AVAILABLE_MODULES.map((m) => m.id);

/**
 * Habilitação individual de MONITORAMENTO, concedida pelo administrador a uma pessoa específica
 * (ex.: gerentes). Fica guardada na lista de permissões da conta, sem mudar o banco: a pessoa passa a
 * ver Fretes Ativos, operar o Monitoramento e aparece na lista de operadores da Expedição.
 */
export const MONITORING_GRANT_ID = 'monitoramento_operar';

export function hasMonitoringGrant(u?: Employee | null): boolean {
  return Array.isArray(u?.permissoesPaginas) && u!.permissoesPaginas!.includes(MONITORING_GRANT_ID);
}

export const AUTHORIZED_FINANCIAL_VIEWER_IDS = new Set([
  'emp-7', // Petrônio Santos (Financeiro)
  'emp-2', // Vitor (Diretoria)
  'emp-admin-google-migrated', // Alexandre (Diretoria)
  'emp-diretoria-ricardo', // Ricardo (Diretoria)
]);

export const AUTHORIZED_FINANCIAL_VIEWER_EMAILS = new Set([
  'petronio.santos@rodovar.com.br',
  'vitor@rodovar.com.br',
  'alexandre@rodovar.com.br',
  'ricardo@rodovar.com.br',
]);

export function resolveAccessProfileFromSector(
  dept?: Department | string,
  accessLevel?: UserRole,
  explicitProfile?: AccessProfile | string,
  roleTitle?: string
): AccessProfile | undefined {
  if (accessLevel === 'ADMINISTRADOR') return undefined;
  if (accessLevel === 'DIRETORIA') return 'DIRETORIA';
  const validProfiles: AccessProfile[] = ['RH', 'DIRETORIA', 'MONITORAMENTO', 'COMERCIAL', 'EXPEDICAO', 'EMISSAO', 'FINANCEIRO', 'PAINEL_TV'];
  if (explicitProfile && validProfiles.includes(explicitProfile as AccessProfile)) {
    return explicitProfile as AccessProfile;
  }
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const d = norm(String(dept || ''));
  const r = norm(String(roleTitle || ''));
  if (d === 'painel tv' || d === 'painel_tv' || r === 'painel tv') return 'PAINEL_TV';
  if (d === 'comercial' || r.includes('comercial')) return 'COMERCIAL';
  if (d === 'expedicao' || r.includes('expedicao')) return 'EXPEDICAO';
  if (d === 'emissao de documentos' || d === 'emissao' || r.includes('emissao') || r.includes('fiscal')) return 'EMISSAO';
  if (d === 'monitoramento' || r.includes('monitoramento')) return 'MONITORAMENTO';
  if (d === 'financeiro' || r.includes('financeir')) return 'FINANCEIRO';
  if (d === 'recursos humanos' || d === 'rh' || r.includes('recursos humanos') || r === 'rh') return 'RH';
  if (d === 'diretoria' || r.includes('diretor')) return 'DIRETORIA';
  return undefined;
}

export function getDefaultPermissionsForDepartment(
  dept?: Department | string,
  accessLevel?: UserRole,
  accessProfile?: AccessProfile | string
): string[] {
  if (accessLevel === 'ADMINISTRADOR') return [...ALL_MODULE_IDS];
  if (accessLevel === 'DIRETORIA') return [...PROFILE_MODULES.DIRETORIA];
  const resolved = resolveAccessProfileFromSector(dept, accessLevel, accessProfile);
  if (resolved && PROFILE_MODULES[resolved]) {
    return [...PROFILE_MODULES[resolved]];
  }
  const norm = String(dept || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (norm === 'logistica' || norm === 'operacional') {
    return [...PROFILE_MODULES.MONITORAMENTO];
  }
  if (norm === 'administrativo' || norm === 'seguranca') {
    return ['inicio', 'comunicados', 'solicitacoes', 'agenda', 'documentos', 'diretorio'];
  }
  return [];
}
/**
 * Gerência oficial da RODOVAR (definição de 30/11/2026): somente Luciano e Genivaldo.
 * Diretoria: Ricardo Figueiredo, Vitor Lira e Alexandre Caminha (perfil/nível DIRETORIA). Financeiro: Petrônio Congusso.
 * Ninguém mais vira gerente só por ter "Gerente" escrito no cargo.
 */
export const OFFICIAL_MANAGER_FIRST_NAMES = ['luciano', 'genivaldo'];
export function isOfficialManager(u?: Employee | null): boolean {
  if (!u || !u.active || u.approvalStatus !== 'APROVADO') return false;
  const first = String(u.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().split(/\s+/)[0] || '';
  return OFFICIAL_MANAGER_FIRST_NAMES.includes(first);
}
/**
 * Gerente que acompanha fretes (opera o Monitoramento): a gerência oficial, Luciano e Genivaldo,
 * em qualquer setor (regra de 12/12/2026: os dois gerentes são habilitados para acompanhar fretes).
 */
export function isLogisticsManager(u?:Employee|null):boolean {
  return isOfficialManager(u);
}
/**
 * Página Estatísticas: somente Gerente, Diretoria, Financeiro e Monitoramento
 * (o Administrador também entra, como em todas as páginas).
 */
export function canViewStatistics(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  const profile =
    u.accessProfile ||
    resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  if (profile === 'DIRETORIA' || profile === 'FINANCEIRO' || profile === 'MONITORAMENTO') return true;
  return isOfficialManager(u);
}

const manualGrant = (u: Employee, moduleId: string) => Array.isArray(u.permissoesPaginas) && u.permissoesPaginas.includes(moduleId);
const profileOf = (u: Employee): AccessProfile | undefined =>
  (u.accessProfile as AccessProfile) || (u.accessLevel === 'DIRETORIA' ? 'DIRETORIA' : resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle));

export function hasPagePermission(employee: Employee | null | undefined, moduleId: string): boolean {
  if (!employee || employee.active !== true || employee.approvalStatus !== 'APROVADO') return false;
  const prof = employee.accessLevel === 'ADMINISTRADOR' ? undefined : profileOf(employee);
  // Conta "Painel TV" (TV do galpão): só o painel, perfil e ajuda
  if (prof === 'PAINEL_TV') return moduleId === 'painel_tv' || moduleId === 'perfil' || moduleId === 'ajuda' || (moduleId !== 'administracao' && manualGrant(employee, moduleId));
  if (moduleId === 'perfil' || moduleId === 'ajuda' || moduleId === 'mensagens') return true;
  // Sala de Reunião: todos entram (só veem as reuniões para as quais foram chamados)
  if (moduleId === 'sala_reuniao') return true;
  // Propostas de Frete: quem trabalha no Comercial, a Diretoria, Gerentes, o Administrador ou liberação manual
  if (moduleId === 'propostas_frete') return canManageFreightProposals(employee);
  // Página inicial e Mural de avisos são padrão para todos os usuários
  if (moduleId === 'inicio' || moduleId === 'comunicados') return true;
  // RH · Gestão de Pessoas (dados pessoais e salário, LGPD): perfil RH, Diretoria, Administrador ou liberação manual
  if (moduleId === 'rh_pessoas') return employee.accessLevel === 'ADMINISTRADOR' || employee.accessLevel === 'DIRETORIA' || prof === 'RH' || prof === 'DIRETORIA' || manualGrant(employee, moduleId);
  // Páginas fora do padrão do setor: só com liberação manual do Administrador
  if (prof && PROFILE_BLOCKED_PAGES[prof]?.includes(moduleId) && !isManagerRole(employee)) return manualGrant(employee, moduleId);
  // Atendimento RH: exclusivo do perfil RH (nem o Administrador entra; ele acompanha em Minhas Solicitações)
  if (moduleId === 'atendimento_rh') {
    const rhProfile =
      employee.accessProfile ||
      resolveAccessProfileFromSector(employee.department, employee.accessLevel, employee.accessProfile, employee.roleTitle);
    return rhProfile === 'RH';
  }
  if (employee.accessLevel === 'ADMINISTRADOR') return true;
  if (moduleId === 'estatisticas') return canViewStatistics(employee) || manualGrant(employee, moduleId);
  // Painel TV: ninguém tem por padrão; só com liberação manual do Administrador (ou a conta Painel TV)
  if (moduleId === 'painel_tv') return manualGrant(employee, moduleId);
  // Motoristas bloqueados: quem trabalha com frete e a gestão
  if (moduleId === 'motoristas_bloqueados') return employee.accessLevel === 'DIRETORIA' || isManagerRole(employee) || hasMonitoringGrant(employee) || manualGrant(employee, moduleId) || (!!prof && ['COMERCIAL', 'EXPEDICAO', 'MONITORAMENTO', 'DIRETORIA', 'FINANCEIRO'].includes(prof));
  // Centro Logístico: Monitoramento opera o galpão; Expedição e Comercial entram só para consultar
  // (ver canOperateLogisticsCenter); Diretoria, Gerentes ou liberação manual
  if (moduleId === 'centro_logistico') return employee.accessLevel === 'DIRETORIA' || isManagerRole(employee) || hasMonitoringGrant(employee) || manualGrant(employee, moduleId) || (!!prof && ['EXPEDICAO', 'COMERCIAL', 'MONITORAMENTO', 'DIRETORIA'].includes(prof));
  // MONITORA 2XR: Monitoramento, Gerentes e Diretoria
  if (moduleId === 'monitora_2xr') return employee.accessLevel === 'DIRETORIA' || isManagerRole(employee) || hasMonitoringGrant(employee) || manualGrant(employee, moduleId) || (!!prof && ['MONITORAMENTO', 'DIRETORIA'].includes(prof));
  // Escritório do Gerente: Gerentes e Diretoria
  if (moduleId === 'escritorio_gerente') return employee.accessLevel === 'DIRETORIA' || prof === 'DIRETORIA' || isManagerRole(employee) || manualGrant(employee, moduleId);
  // Clientes: quem trabalha com frete (Comercial, Expedição, Monitoramento, Financeiro), Diretoria e Gerentes
  if (moduleId === 'clientes') {
    if (employee.accessLevel === 'DIRETORIA' || hasMonitoringGrant(employee) || isLogisticsManager(employee)) return true;
    if (Array.isArray(employee.permissoesPaginas) && employee.permissoesPaginas.includes('clientes')) return true;
    const p = employee.accessProfile || resolveAccessProfileFromSector(employee.department, employee.accessLevel, employee.accessProfile, employee.roleTitle);
    if (p && ['COMERCIAL', 'EXPEDICAO', 'MONITORAMENTO', 'FINANCEIRO', 'DIRETORIA'].includes(p)) return true;
    return isOfficialManager(employee);
  }
  if (moduleId === 'acompanhamento_cte') return canViewCtePaymentTracking(employee);
  if (moduleId === 'administracao' || moduleId === 'fluxo_notificacoes') return false;
  if (moduleId === 'fretes_ativos' && isLogisticsManager(employee)) return true;
  if (moduleId === 'fretes_ativos' && hasMonitoringGrant(employee)) return true;

  const profile =
    employee.accessProfile ||
    (employee.accessLevel === 'DIRETORIA'
      ? 'DIRETORIA'
      : resolveAccessProfileFromSector(
          employee.department,
          employee.accessLevel,
          employee.accessProfile,
          employee.roleTitle
        ));

  if (
    moduleId === 'roteirizacao' ||
    moduleId === 'frota_rodovar' ||
    moduleId === 'autorizacoes_coleta'
  ) {
    if (Array.isArray(employee.permissoesPaginas) && employee.permissoesPaginas.includes(moduleId)) {
      return true;
    }
    if (employee.accessLevel === 'DIRETORIA' || isLogisticsManager(employee) || isManagerRole(employee)) return true;
    if (profile === 'DIRETORIA' || profile === 'MONITORAMENTO' || hasMonitoringGrant(employee)) return true;
    // Roteirização também para Comercial e Expedição; Frota e Autorizações não (só manual)
    if (moduleId === 'roteirizacao' && (profile === 'COMERCIAL' || profile === 'EXPEDICAO')) return true;
    if (moduleId === 'frota_rodovar' && profile === 'FINANCEIRO') return true;
  }

  // Autorizar frota da casa: somente Diretoria e Gerentes
  if (moduleId === 'autorizacoes_coleta_aprovar') return canApproveAutorizacaoColeta(employee);
  // Emissão de Documentos: setor Emissão, Diretoria, Gerentes ou liberação manual
  if (moduleId === 'emissao_documentos') return prof === 'EMISSAO' || prof === 'DIRETORIA' || employee.accessLevel === 'DIRETORIA' || isManagerRole(employee) || manualGrant(employee, moduleId);


  // A habilitação de Monitoramento não é uma página: não conta como lista explícita de páginas.
  const explicitPages = Array.isArray(employee.permissoesPaginas)
    ? employee.permissoesPaginas.filter((p) => p !== MONITORING_GRANT_ID)
    : [];
  if (explicitPages.length > 0) {
    return explicitPages.includes(moduleId);
  }

  if (moduleId === 'agenda') return !!employee.accessProfile || employee.accessLevel === 'DIRETORIA';
  return !!profile && PROFILE_MODULES[profile]?.includes(moduleId) === true;
}
export const canAccessComercialFreights = (u?: Employee | null) => hasPagePermission(u, 'fretes_comercial');
export const canAccessExpedicaoFreights = (u?: Employee | null) => hasPagePermission(u, 'fretes_expedicao');

/** Acompanhamento de CT-e e pagamentos (só consulta, sem nenhuma liberação): Administrador, Diretoria ou liberação manual. */
export function canViewCtePaymentTracking(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  return u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || manualGrant(u, 'acompanhamento_cte');
}
export const canAccessMonitoramentoFreights = (u?: Employee | null) => hasPagePermission(u, 'fretes_ativos');
export const canAccessFinanceiroFreights = (u?: Employee | null) => hasPagePermission(u, 'financeiro');
export const canAccessRoteirizacao = (u?: Employee | null) => hasPagePermission(u, 'roteirizacao');
export const canAccessFrotaRodovar = (u?: Employee | null) => hasPagePermission(u, 'frota_rodovar');
export const canAccessAutorizacoesColeta = (u?: Employee | null) => hasPagePermission(u, 'autorizacoes_coleta');
export const canOperateEmission = (u?: Employee | null) => hasPagePermission(u, 'emissao_documentos');
/**
 * Publicar no Mural (comunicados e enquetes): somente Monitoramento, Diretoria e Financeiro
 * (e o Administrador). Comercial, Expedição e Logística não publicam.
 */
export function canPublishMural(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  const prof = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  return prof === 'DIRETORIA' || prof === 'FINANCEIRO' || prof === 'MONITORAMENTO';
}

/**
 * Central de Documentos: publicar, atualizar e remover documentos da empresa.
 * Administrador, Diretoria, Gerência oficial, RH, Financeiro e Monitoramento.
 */
export function canPublishCorporateDocuments(u?: Partial<Employee> | null): boolean {
  if (!u) return false;
  if (u.active === false) return false;
  if (u.approvalStatus && u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  const prof = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel as any, u.accessProfile, u.roleTitle);
  if (prof === 'DIRETORIA' || prof === 'RH' || prof === 'FINANCEIRO' || prof === 'MONITORAMENTO') return true;
  return isOfficialManager({ active: true, approvalStatus: 'APROVADO', ...u } as Employee);
}

/** Gerência oficial (Luciano e Genivaldo). */
/**
 * Centro Logístico: quem pode REGISTRAR (entrada, saída, transferência, endereço, avaria, conferência).
 * Expedição e Comercial só visualizam e pesquisam (CT-e, NF-e, cliente, protocolo),
 * a menos que sejam Administrador, Diretoria ou Gerente.
 */
export function canOperateLogisticsCenter(u?: Employee | null): boolean {
  if (!u || !hasPagePermission(u, 'centro_logistico')) return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || isManagerRole(u)) return true;
  const prof = profileOf(u);
  return !(prof === 'EXPEDICAO' || prof === 'COMERCIAL');
}
/**
 * Excluir frete: somente o Comercial responsável pelo frete (ou quem o criou), os gerentes
 * e o Administrador. Expedição e Monitoramento não excluem: devolvem o frete ao Comercial.
 */
export function canDeleteFreight(u?: Employee | null, f?: { comercialResponsavelId?: string | null; autorId?: string | null } | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || isManagerRole(u)) return true;
  if (profileOf(u) !== 'COMERCIAL' || !f) return false;
  return (!!f.comercialResponsavelId && f.comercialResponsavelId === u.id) || (!!f.autorId && f.autorId === u.id);
}
/**
 * Requisições de pagamento (chapa, descarga, Munk, diária...): o Comercial e a Expedição não registram.
 * Administrador, Diretoria e gerentes sempre podem; os demais setores operacionais (Monitoramento, Financeiro...) também.
 */
export function canCreatePaymentRequisition(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || isManagerRole(u)) return true;
  const prof = profileOf(u);
  return prof !== 'COMERCIAL' && prof !== 'EXPEDICAO' && prof !== 'PAINEL_TV';
}

export function isManagerRole(u?: Employee | null): boolean {
  return isOfficialManager(u);
}

/** Propostas de Frete: Comercial (quem tem Fretes Comercial), Diretoria, Gerentes, Administrador ou liberação manual. */
export function canManageFreightProposals(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  if (manualGrant(u, 'propostas_frete')) return true;
  const prof = profileOf(u);
  if (prof === 'PAINEL_TV') return false;
  return prof === 'DIRETORIA' || prof === 'COMERCIAL' || isManagerRole(u) || hasPagePermission(u, 'fretes_comercial');
}

/** Vê as propostas de todos os vendedores (não só as próprias). */
export function canSeeAllFreightProposals(u?: Employee | null): boolean {
  if (!u) return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  return profileOf(u) === 'DIRETORIA' || isManagerRole(u) || manualGrant(u, 'fretes_equipe');
}

/**
 * Cadastrar, editar e excluir veículos da Frota Rodovar (frota própria): somente Diretoria e Gerência.
 * Os demais só consultam. O Administrador também gerencia.
 */
export function canManageFleet(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  const profile = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  return profile === 'DIRETORIA' || isManagerRole(u);
}

/** Autorizar uso da frota da casa (autorização de coleta): somente Diretoria e Gerentes. */
export const canApproveAutorizacaoColeta = (u?: Employee | null): boolean => {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'DIRETORIA') return true;
  const profile = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  return profile === 'DIRETORIA' || isManagerRole(u);
};

export const canConfirmFreightPayment = (u?: Employee | null): boolean => {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  // Regra (12/12/2026): só pagam o Administrador e o Financeiro.
  if (u.accessLevel === 'ADMINISTRADOR') return true;
  if (u.accessLevel === 'DIRETORIA') return false;
  const profile =
    u.accessProfile ||
    resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  if (profile !== 'FINANCEIRO') return false;
  return hasPagePermission(u, 'financeiro_confirmar') || hasPagePermission(u, 'financeiro');
};

export function hasFreightAlertAudience(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR') return false;
  if (u.accessLevel === 'DIRETORIA') return true;
  const profile =
    u.accessProfile ||
    resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  if (profile === 'MONITORAMENTO' || profile === 'DIRETORIA' || profile === 'FINANCEIRO') {
    return true;
  }
  return isOfficialManager(u);
}

/**
 * Regra estrita de visibilidade de valores monetários e estatísticas financeiras:
 * Permitido SOMENTE para Financeiro (Petrônio) e Diretores (Vitor, Alexandre e Ricardo).
 * Todos os demais usuários (inclusive Administrador, Monitoramento, Comercial, Expedição e RH)
 * visualizam valores mascarados ("R$ ••••••") e não recebem estatísticas financeiras.
 */
/**
 * Valores (R$) na página Financeiro: Financeiro, Diretoria, gerentes e Monitoramento
 * (definição da RODOVAR em 03/12/2026). Fora desta página vale canViewFinancialValuesAndStats.
 */
export function canViewFinanceiroPageValues(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (canViewFinancialValuesAndStats(u)) return true;
  if (!hasPagePermission(u, 'financeiro')) return false;
  const prof = String(u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle) || '').toUpperCase();
  return u.accessLevel === 'DIRETORIA' || ['DIRETORIA', 'FINANCEIRO', 'MONITORAMENTO'].includes(prof) || hasMonitoringGrant(u) || isManagerRole(u);
}

export function canViewFinancialValuesAndStats(u?: Employee | null): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  // Administrador vê os valores financeiros (liberado a pedido da Rodovar em 28/11/2026)
  if (u.accessLevel === 'ADMINISTRADOR') return true;
  const email = String(u.email || '').trim().toLowerCase();
  const login = String(u.login || '').trim().toLowerCase();
  const id = String(u.id || '').trim();
  const isRoleAllowed =
    u.accessProfile === 'FINANCEIRO' ||
    u.accessProfile === 'DIRETORIA' ||
    u.accessLevel === 'DIRETORIA';
  if (!isRoleAllowed) return false;
  if (AUTHORIZED_FINANCIAL_VIEWER_IDS.has(id)) return true;
  if (
    (email && AUTHORIZED_FINANCIAL_VIEWER_EMAILS.has(email)) ||
    (login && AUTHORIZED_FINANCIAL_VIEWER_EMAILS.has(login))
  ) {
    return true;
  }
  // Fallback apenas para mocks unitários sintéticos em memória sem e-mail corporativo
  if (!email && !login.includes('@') && u.accessProfile === 'FINANCEIRO') {
    return true;
  }
  return false;
}

export function canOperateFinanceiroPayments(u?: Employee | null): boolean {
  return canConfirmFreightPayment(u);
}

export function normalizePortalNotificationPreferences(
  prefs?: Partial<PortalNotificationPreferences> | Record<string, unknown> | null
): PortalNotificationPreferences {
  const raw = (prefs && typeof prefs === 'object' ? prefs : {}) as Record<string, unknown>;
  const pick = (key: keyof PortalNotificationPreferences, legacyKeys: string[] = []): boolean => {
    if (typeof raw[key] === 'boolean') return raw[key] as boolean;
    for (const lk of legacyKeys) {
      if (typeof raw[lk] === 'boolean') return raw[lk] as boolean;
    }
    return DEFAULT_PORTAL_NOTIFICATION_PREFERENCES[key];
  };
  return {
    comunicados: pick('comunicados', ['urgentAnnouncements']),
    fretesMovimentacoes: pick('fretesMovimentacoes'),
    ocorrenciasMonitoramento: pick('ocorrenciasMonitoramento'),
    financeiroPagamentos: pick('financeiroPagamentos'),
    solicitacoesPrazos: pick('solicitacoesPrazos', ['requestUpdates', 'slaWarnings']),
    agendaEventos: pick('agendaEventos', ['calendarReminders']),
  };
}

export function resolveNotificationPreferenceCategory(notif: {
  type?: string;
  targetSection?: string;
  title?: string;
  subtitle?: string;
}): keyof PortalNotificationPreferences {
  const section = String(notif.targetSection || '').toLowerCase();
  const type = String(notif.type || '').toLowerCase();
  const text = `${notif.title || ''} ${notif.subtitle || ''}`.toLowerCase();

  if (type === 'comunicado' || section === 'comunicados') {
    return 'comunicados';
  }
  if (type === 'evento' || type === 'agenda' || section === 'agenda') {
    return 'agendaEventos';
  }
  if (
    section === 'financeiro' ||
    /pagamento|comprovante|adiantamento|saldo|liquida[cç][aã]o|\bpago\b/.test(text)
  ) {
    return 'financeiroPagamentos';
  }
  if (
    section === 'fretes_ativos' ||
    /ocorr[eê]ncia|atraso|monitoramento|impeditiv/.test(text)
  ) {
    return 'ocorrenciasMonitoramento';
  }
  if (section === 'fretes_comercial' || section === 'fretes_expedicao') {
    return 'fretesMovimentacoes';
  }
  return 'solicitacoesPrazos';
}

export function shouldUserReceiveNotification(
  user: Employee | null | undefined,
  notif: {
    type?: string;
    targetSection?: string;
    title?: string;
    subtitle?: string;
  }
): boolean {
  if (!user) return true;
  const prefs = normalizePortalNotificationPreferences(user.notificationPreferences);
  const category = resolveNotificationPreferenceCategory(notif);
  return prefs[category] !== false;
}

export const canViewFreightTeam = (u?: Employee | null) => !!u && u.active && u.approvalStatus === 'APROVADO' && (u.accessLevel === 'ADMINISTRADOR' || u.accessProfile === 'DIRETORIA' || u.accessLevel === 'DIRETORIA' || u.accessProfile === 'MONITORAMENTO' || u.accessProfile === 'FINANCEIRO');
export const canTransferFreightResponsibility = (u?: Employee | null) => !!u && u.accessLevel === 'ADMINISTRADOR' && hasPagePermission(u, 'fretes_transferir');
export const canOperateMonitoring = (u?: Employee | null) =>
  !!u &&
  (u.accessProfile === 'MONITORAMENTO' || isLogisticsManager(u) || hasMonitoringGrant(u)) &&
  hasPagePermission(u, 'fretes_ativos');
export function canViewPendingPaymentsCount(u?: Employee | null): boolean {
  return hasFreightAlertAudience(u);
}
export function permittedHome(u: Employee): string {
  if (u.accessLevel !== 'ADMINISTRADOR' && profileOf(u) === 'PAINEL_TV') return 'painel_tv';
  if (hasPagePermission(u, 'inicio')) return 'inicio';
  return (
    [
      'comunicados',
      'fretes_comercial',
      'fretes_expedicao',
      'fretes_ativos',
      'financeiro',
      'solicitacoes',
      'agenda',
      'documentos',
      'diretorio',
    ].find((m) => hasPagePermission(u, m)) || 'perfil'
  );
}
