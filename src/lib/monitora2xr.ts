// MONITORA 2XR: programação de chapa, munk e guindaste, lembretes e alertas do frete em monitoramento.
// Gravado no próprio frete (campo `monitora`), por isso aparece na hora no Painel TV e no Fretes Ativos.

export type ProgTipo = 'chapa' | 'munk' | 'guindaste';
/** Tudo que o Monitoramento programa no frete, na ordem em que aparece. */
export const PROG_TIPOS: ProgTipo[] = ['chapa', 'munk', 'guindaste'];
export type ProgStatus = 'SOLICITAR' | 'AGENDADO' | 'CONFIRMADO' | 'CONCLUIDO' | 'CANCELADO';
export type ProgLocal = 'COLETA' | 'ENTREGA';
export type Prioridade = 'NORMAL' | 'ALTA' | 'URGENTE';
/** Chapa + ajudantes: uma pessoa recebe por todos, ou cada um recebe o seu valor. */
export type PagamentoModo = 'UM_RECEBE' | 'CADA_UM';
export type FuncaoApoio = 'CHAPA' | 'AJUDANTE';

export interface RecebedorApoio {
  id: string;
  nome: string;
  funcao: FuncaoApoio;
  valorCentavos: number;
  pix?: string;
}

export interface ProgItem {
  status: ProgStatus;
  local: ProgLocal;
  /** Data e hora combinadas (ISO). */
  quandoIso?: string;
  quantidade?: number;
  fornecedor?: string;
  contato?: string;
  valorCentavos?: number;
  obs?: string;
  /** Chapa: quantidade de ajudantes e valor de cada chapa/ajudante. */
  ajudantes?: number;
  valorChapaCentavos?: number;
  valorAjudanteCentavos?: number;
  /** Quem recebe: uma pessoa por todos (padrão) ou cada um separado. */
  pagamentoModo?: PagamentoModo;
  recebedorNome?: string;
  recebedorPix?: string;
  recebedores?: RecebedorApoio[];
  atualizadoEm: string;
  atualizadoPor: string;
}

export interface Lembrete {
  id: string;
  texto: string;
  quandoIso: string;
  feito?: boolean;
  feitoEm?: string;
  feitoPor?: string;
  criadoPor: string;
  criadoEm: string;
}

export interface FreightMonitora {
  chapa?: ProgItem;
  munk?: ProgItem;
  /** Guindaste (içamento pesado), programado como o munk. */
  guindaste?: ProgItem;
  lembretes?: Lembrete[];
  prioridade?: Prioridade;
  /** Monitoramento confirmou que mandou CT-e, MDF-e e CIOT ao motorista. */
  docsEnviadosMotoristaEm?: string;
  docsEnviadosMotoristaPor?: string;
}

export const PROG_STATUS: ProgStatus[] = ['SOLICITAR', 'AGENDADO', 'CONFIRMADO', 'CONCLUIDO', 'CANCELADO'];
export const PROG_STATUS_LABEL: Record<ProgStatus, string> = {
  SOLICITAR: 'Precisa agendar',
  AGENDADO: 'Agendado',
  CONFIRMADO: 'Confirmado',
  CONCLUIDO: 'Concluído',
  CANCELADO: 'Cancelado',
};
export const PROG_TIPO_LABEL: Record<ProgTipo, string> = { chapa: 'Chapa', munk: 'Munk', guindaste: 'Guindaste' };

/** Fila do monitoramento, na ordem da operação. */
export const FILA_ETAPAS = ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO', 'CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE'] as const;

const hhmm = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
};

export type Tone = 'red' | 'amber' | 'blue' | 'green' | 'slate';

/** Selo curto para cartões, Painel TV e Fretes Ativos (ex.: "Chapa 03/12 14:00"). */
export function progBadge(tipo: ProgTipo, item?: ProgItem): { label: string; tone: Tone } | null {
  if (!item || item.status === 'CANCELADO') return null;
  const nome = PROG_TIPO_LABEL[tipo];
  if (item.status === 'CONCLUIDO') return { label: `${nome} ✓`, tone: 'green' };
  if (item.status === 'SOLICITAR') return { label: `${nome}: agendar`, tone: 'red' };
  const quando = hhmm(item.quandoIso);
  return { label: `${nome} ${quando || PROG_STATUS_LABEL[item.status].toLowerCase()}`.trim(), tone: item.status === 'CONFIRMADO' ? 'blue' : 'amber' };
}

export interface MonitoraAlert {
  kind: 'ATRASO' | 'SEM_POSICAO' | 'LEMBRETE' | 'CHAPA' | 'MUNK' | 'GUINDASTE' | 'OCORRENCIA' | 'OFICINA';
  label: string;
  severity: 'alta' | 'media';
}

interface AlertInput {
  situacaoMonitoramento?: string;
  dataEntregaPrevistaIso?: string;
  ultimaLocalizacaoAtualizadaEmIso?: string;
  ocorrenciasAbertasCount?: number;
  veiculoSituacao?: string;
  monitora?: FreightMonitora;
}

const EM_ROTA = new Set(['EM_DESLOCAMENTO_COLETA', 'CARREGADO_EM_TRANSPORTE']);
const ENTREGUE = new Set(['ENTREGUE', 'FINALIZADO', 'CANCELADO']);

/** Alertas do frete, do mais grave para o menos grave. `hojeIso` = AAAA-MM-DD no fuso da operação. */
export function monitoraAlerts(f: AlertInput, now = new Date(), hojeIso = now.toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' })): MonitoraAlert[] {
  const out: MonitoraAlert[] = [];
  const st = f.situacaoMonitoramento || '';
  const prev = String(f.dataEntregaPrevistaIso || '').slice(0, 10);
  if (prev && !ENTREGUE.has(st) && prev < hojeIso) out.push({ kind: 'ATRASO', label: 'Entrega atrasada', severity: 'alta' });
  if (f.veiculoSituacao) out.push({ kind: 'OFICINA', label: 'Veículo na oficina', severity: 'alta' });
  if (Number(f.ocorrenciasAbertasCount || 0) > 0) out.push({ kind: 'OCORRENCIA', label: `${f.ocorrenciasAbertasCount} ocorrência(s) aberta(s)`, severity: 'alta' });
  if (EM_ROTA.has(st)) {
    const t = Date.parse(f.ultimaLocalizacaoAtualizadaEmIso || '');
    if (!t || now.getTime() - t > 4 * 3600_000) out.push({ kind: 'SEM_POSICAO', label: 'Sem posição há mais de 4 h', severity: 'media' });
  }
  for (const l of f.monitora?.lembretes || []) {
    if (!l.feito && Date.parse(l.quandoIso) <= now.getTime()) out.push({ kind: 'LEMBRETE', label: `Lembrete: ${l.texto}`, severity: 'media' });
  }
  for (const tipo of PROG_TIPOS) {
    const it = f.monitora?.[tipo];
    if (!it || it.status === 'CONCLUIDO' || it.status === 'CANCELADO') continue;
    const kind = tipo === 'chapa' ? 'CHAPA' : tipo === 'munk' ? 'MUNK' : 'GUINDASTE';
    if (it.status === 'SOLICITAR') out.push({ kind, label: `${PROG_TIPO_LABEL[tipo]} ainda não agendado`, severity: 'alta' });
    else {
      const t = Date.parse(it.quandoIso || '');
      if (t && t < now.getTime()) out.push({ kind, label: `${PROG_TIPO_LABEL[tipo]}: horário passou, confirme se foi feito`, severity: 'media' });
      else if (t && t - now.getTime() <= 2 * 3600_000 && it.status !== 'CONFIRMADO') out.push({ kind, label: `${PROG_TIPO_LABEL[tipo]} em até 2 h sem confirmação`, severity: 'media' });
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'alta' ? -1 : 1));
}

/** Confere e normaliza o que vem da tela (servidor). */
export function sanitizeProg(body: any, actorName: string, nowFormatted: string): ProgItem | { error: string } {
  const status = String(body?.status || '') as ProgStatus;
  if (!PROG_STATUS.includes(status)) return { error: 'Situação inválida.' };
  const local: ProgLocal = body?.local === 'ENTREGA' ? 'ENTREGA' : 'COLETA';
  let quandoIso: string | undefined;
  if (body?.quandoIso) {
    const t = Date.parse(String(body.quandoIso));
    if (!t) return { error: 'Data e hora inválidas.' };
    quandoIso = new Date(t).toISOString();
  }
  if ((status === 'AGENDADO' || status === 'CONFIRMADO') && !quandoIso) return { error: 'Informe a data e a hora combinadas.' };
  const txt = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n) || undefined;
  const int = (v: unknown, max: number) => Math.min(Math.max(Math.round(Number(v) || 0), 0), max);
  const money = (v: unknown) => int(v, 100_000_000);
  const qtd = int(body?.quantidade, 99);
  const ajudantes = int(body?.ajudantes, 99);
  const valorChapaCentavos = money(body?.valorChapaCentavos);
  const valorAjudanteCentavos = money(body?.valorAjudanteCentavos);
  const pagamentoModo: PagamentoModo = body?.pagamentoModo === 'CADA_UM' ? 'CADA_UM' : 'UM_RECEBE';
  let recebedores: RecebedorApoio[] | undefined;
  let val = money(body?.valorCentavos);
  if (pagamentoModo === 'CADA_UM') {
    const list = Array.isArray(body?.recebedores) ? body.recebedores.slice(0, 30) : [];
    recebedores = list
      .map((r: any, i: number) => ({
        id: String(r?.id || `r${i + 1}`).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || `r${i + 1}`,
        nome: String(r?.nome ?? '').trim().slice(0, 80),
        funcao: (r?.funcao === 'AJUDANTE' ? 'AJUDANTE' : 'CHAPA') as FuncaoApoio,
        valorCentavos: money(r?.valorCentavos),
        pix: txt(r?.pix, 120),
      }))
      .filter((r: RecebedorApoio) => r.nome.length >= 2 && r.valorCentavos > 0);
    const ids = new Set<string>();
    recebedores!.forEach((r, i) => { if (ids.has(r.id)) r.id = `${r.id}-${i + 1}`; ids.add(r.id); });
    if (!recebedores!.length) return { error: 'Cada um recebe separado: informe o nome e o valor de cada pessoa.' };
    val = recebedores!.reduce((a, r) => a + r.valorCentavos, 0);
  } else if (!val) {
    val = qtd * valorChapaCentavos + ajudantes * valorAjudanteCentavos;
  }
  return {
    status,
    local,
    quandoIso,
    quantidade: qtd > 0 ? qtd : undefined,
    fornecedor: txt(body?.fornecedor, 120),
    contato: txt(body?.contato, 60),
    valorCentavos: val > 0 ? val : undefined,
    obs: txt(body?.obs, 400),
    ajudantes: ajudantes > 0 ? ajudantes : undefined,
    valorChapaCentavos: valorChapaCentavos > 0 ? valorChapaCentavos : undefined,
    valorAjudanteCentavos: valorAjudanteCentavos > 0 ? valorAjudanteCentavos : undefined,
    pagamentoModo,
    recebedorNome: pagamentoModo === 'UM_RECEBE' ? txt(body?.recebedorNome, 80) : undefined,
    recebedorPix: pagamentoModo === 'UM_RECEBE' ? txt(body?.recebedorPix, 120) : undefined,
    recebedores,
    atualizadoEm: nowFormatted,
    atualizadoPor: actorName,
  };
}

export interface ApoioPaymentLeg {
  key: string;
  tipo: 'CHAPA' | 'AJUDANTE' | 'MUNK' | 'GUINDASTE' | 'EQUIPE';
  label: string;
  favorecido: string;
  pix?: string;
  cents: number;
}

/**
 * Pagamentos separados de chapa, ajudantes e munk programados no MONITORA 2XR.
 * Cada um vira um pagamento no Financeiro (quem chama decide o momento: só depois de Entregue).
 */
export function apoioPaymentLegs(mon?: FreightMonitora): ApoioPaymentLeg[] {
  const out: ApoioPaymentLeg[] = [];
  const chapa = mon?.chapa;
  if (chapa && chapa.status !== 'CANCELADO') {
    if (chapa.pagamentoModo === 'CADA_UM' && chapa.recebedores?.length) {
      for (const r of chapa.recebedores) {
        if (r.valorCentavos > 0) out.push({ key: `chapa-${r.id}`, tipo: r.funcao, label: `${r.funcao === 'AJUDANTE' ? 'Ajudante' : 'Chapa'} · ${r.nome}`, favorecido: r.nome, pix: r.pix, cents: r.valorCentavos });
      }
    } else if (Number(chapa.valorCentavos) > 0) {
      const partes = [chapa.quantidade ? `${chapa.quantidade} chapa(s)` : 'Chapa', chapa.ajudantes ? `${chapa.ajudantes} ajudante(s)` : ''].filter(Boolean).join(' + ');
      const nome = chapa.recebedorNome || chapa.fornecedor || 'Chapa';
      out.push({ key: 'chapa', tipo: chapa.ajudantes ? 'EQUIPE' : 'CHAPA', label: `${partes} · recebe ${nome}`, favorecido: nome, pix: chapa.recebedorPix, cents: Number(chapa.valorCentavos) });
    }
  }
  const munk = mon?.munk;
  if (munk && munk.status !== 'CANCELADO' && Number(munk.valorCentavos) > 0) {
    const nome = munk.recebedorNome || munk.fornecedor || 'Munk';
    out.push({ key: 'munk', tipo: 'MUNK', label: `Munk · ${nome}`, favorecido: nome, pix: munk.recebedorPix, cents: Number(munk.valorCentavos) });
  }
  const gd = mon?.guindaste;
  if (gd && gd.status !== 'CANCELADO' && Number(gd.valorCentavos) > 0) {
    const nome = gd.recebedorNome || gd.fornecedor || 'Guindaste';
    out.push({ key: 'guindaste', tipo: 'GUINDASTE', label: `Guindaste · ${nome}`, favorecido: nome, pix: gd.recebedorPix, cents: Number(gd.valorCentavos) });
  }
  return out;
}
