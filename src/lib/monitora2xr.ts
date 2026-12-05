// MONITORA 2XR: programação de chapa e munk, lembretes e alertas do frete em monitoramento.
// Gravado no próprio frete (campo `monitora`), por isso aparece na hora no Painel TV e no Fretes Ativos.

export type ProgTipo = 'chapa' | 'munk';
export type ProgStatus = 'SOLICITAR' | 'AGENDADO' | 'CONFIRMADO' | 'CONCLUIDO' | 'CANCELADO';
export type ProgLocal = 'COLETA' | 'ENTREGA';
export type Prioridade = 'NORMAL' | 'ALTA' | 'URGENTE';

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
  lembretes?: Lembrete[];
  prioridade?: Prioridade;
}

export const PROG_STATUS: ProgStatus[] = ['SOLICITAR', 'AGENDADO', 'CONFIRMADO', 'CONCLUIDO', 'CANCELADO'];
export const PROG_STATUS_LABEL: Record<ProgStatus, string> = {
  SOLICITAR: 'Precisa agendar',
  AGENDADO: 'Agendado',
  CONFIRMADO: 'Confirmado',
  CONCLUIDO: 'Concluído',
  CANCELADO: 'Cancelado',
};
export const PROG_TIPO_LABEL: Record<ProgTipo, string> = { chapa: 'Chapa', munk: 'Munk' };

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
  kind: 'ATRASO' | 'SEM_POSICAO' | 'LEMBRETE' | 'CHAPA' | 'MUNK' | 'OCORRENCIA' | 'OFICINA';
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
  for (const tipo of ['chapa', 'munk'] as ProgTipo[]) {
    const it = f.monitora?.[tipo];
    if (!it || it.status === 'CONCLUIDO' || it.status === 'CANCELADO') continue;
    const kind = tipo === 'chapa' ? 'CHAPA' : 'MUNK';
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
  const qtd = Math.round(Number(body?.quantidade) || 0);
  const val = Math.round(Number(body?.valorCentavos) || 0);
  return {
    status,
    local,
    quandoIso,
    quantidade: qtd > 0 ? Math.min(qtd, 99) : undefined,
    fornecedor: txt(body?.fornecedor, 120),
    contato: txt(body?.contato, 60),
    valorCentavos: val > 0 ? val : undefined,
    obs: txt(body?.obs, 400),
    atualizadoEm: nowFormatted,
    atualizadoPor: actorName,
  };
}
