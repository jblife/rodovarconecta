export type AccessProfile = 'RH' | 'DIRETORIA' | 'MONITORAMENTO' | 'COMERCIAL' | 'EXPEDICAO' | 'EMISSAO' | 'FINANCEIRO' | 'PAINEL_TV';
export const BUSINESS_MODULES = ['inicio', 'comunicados', 'fretes_ativos', 'solicitacoes', 'financeiro', 'agenda', 'documentos', 'diretorio'];
/**
 * Páginas padrão de cada setor (definição da RODOVAR em 29/11/2026).
 * O que não está aqui só entra se o Administrador liberar manualmente.
 * - Comercial: sem Estatísticas, Fretes Expedição, Autorizações de Coleta, Frota, Administração e Painel TV.
 * - Expedição: sem Estatísticas, Fretes Comercial, Autorizações de Coleta, Frota, Administração e Painel TV.
 * - Operador/Monitoramento: sem Administração, Painel TV, Fretes Comercial e Fretes Expedição.
 * - Painel TV: só o painel (conta para a TV do galpão).
 */
const COMMON = ['inicio', 'comunicados', 'solicitacoes', 'agenda', 'documentos', 'diretorio', 'clientes', 'motoristas_bloqueados'];
export const PROFILE_MODULES: Record<AccessProfile, readonly string[]> = {
  RH: ['solicitacoes', 'rh_pessoas'],
  DIRETORIA: [...BUSINESS_MODULES, 'estatisticas', 'clientes', 'roteirizacao', 'frota_rodovar', 'autorizacoes_coleta', 'motoristas_bloqueados', 'escritorio_gerente', 'centro_logistico', 'rh_pessoas', 'monitora_2xr'],
  MONITORAMENTO: [...COMMON, 'estatisticas', 'fretes_ativos', 'roteirizacao', 'frota_rodovar', 'autorizacoes_coleta', 'financeiro', 'centro_logistico', 'monitora_2xr'],
  COMERCIAL: [...COMMON, 'fretes_comercial', 'fretes_ativos', 'roteirizacao'],
  EXPEDICAO: [...COMMON, 'fretes_expedicao', 'fretes_ativos', 'roteirizacao', 'centro_logistico'],
  // Emissão de Documentos: emite CT-e, MDF-e e CIOT depois que o caminhão carrega
  EMISSAO: [...COMMON, 'emissao_documentos', 'fretes_ativos'],
  FINANCEIRO: ['financeiro', 'financeiro_confirmar', 'solicitacoes', 'fretes_ativos'],
  PAINEL_TV: ['painel_tv'],
};

/** Páginas que cada setor NÃO vê por padrão (só com liberação manual do Administrador). */
export const PROFILE_BLOCKED_PAGES: Partial<Record<AccessProfile, readonly string[]>> = {
  COMERCIAL: ['estatisticas', 'fretes_expedicao', 'autorizacoes_coleta', 'frota_rodovar', 'painel_tv'],
  EXPEDICAO: ['estatisticas', 'fretes_comercial', 'autorizacoes_coleta', 'frota_rodovar', 'painel_tv'],
  MONITORAMENTO: ['painel_tv', 'fretes_comercial', 'fretes_expedicao'],
};
export const AUTHORIZED_ROSTER: { name: string; profile: AccessProfile }[] = [
  {name:'Vitor', profile:'DIRETORIA'},
  {name:'Alexandre', profile:'DIRETORIA'},
  {name:'Ricardo', profile:'DIRETORIA'},
  {name:'Petrônio', profile:'FINANCEIRO'},
  {name:'Juliane Vitória Silva de Aquino', profile:'RH'},
  {name:'Ana Caroline Araújo Xavier Dia', profile:'RH'},
  {name:'Priscila Sousa dos Santos', profile:'EXPEDICAO'},
  {name:'Ana Claudia Anunciação da Silva', profile:'EXPEDICAO'},
  {name:'Augusto César Brito da Cruz', profile:'EXPEDICAO'},
  {name:'Jairo Bahia dos Santos e Santos', profile:'MONITORAMENTO'},
  {name:'Monica Nery', profile:'COMERCIAL'},
  {name:'Marival Jerônimo Chagas Filho', profile:'COMERCIAL'},
  {name:'Jeise Ribeiro de Souza', profile:'COMERCIAL'},
  {name:'Elinete', profile:'COMERCIAL'},
  {name:'Suellen Aranda', profile:'COMERCIAL'},
  {name:'Mariane', profile:'COMERCIAL'},
];
