// MONITORA 2XR: central do Monitoramento. Fila em tempo real com todos os dados do frete,
// programação de chapa e munk e lembretes. Tudo é gravado no próprio frete (campo `monitora`),
// então o Painel TV e o Fretes Ativos mostram a mudança na próxima atualização (10 a 15 s).
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canAccessComercialFreights, canAccessMonitoramentoFreights, hasPagePermission } from '../../lib/permissions.ts';
import { emissionPendingDocs } from '../../lib/documentEmission.ts';
import { deliveryDayIso } from '../../lib/deliveryDate.ts';
import { monitoraAlerts, sanitizeProg, PROG_STATUS_LABEL, PROG_TIPO_LABEL, type FreightMonitora, type Prioridade, type ProgTipo } from '../../lib/monitora2xr.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';

/** "dd/mm/aaaa hh:mm" (horário de Brasília) → ISO. */
export function brDateTimeToIso(s?: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return '';
  const t = Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-03:00`);
  return t ? new Date(t).toISOString() : '';
}

/** Momento em que o frete chegou ao Monitoramento (para a fila: o mais novo em primeiro). */
export function chegadaMonitoramentoIso(f: UnifiedFreightRecord): string {
  return f.liberadoMonitoramentoIso || brDateTimeToIso(f.liberadoMonitoramentoEm) || f.createdAtIso || '';
}

const HIDDEN = new Set(['NAO_LIBERADO', 'DEVOLVIDO_EXPEDICAO', 'CANCELADO', 'FINALIZADO']);

export function registerMonitora2xrRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, getOrCreateSubDoc, appendHistoryEntry, persistFreightAndSubDoc } = ctx;

  // Motoristas já usados em fretes (Consultar Motorista do Comercial). Nome, telefone, placas e
  // contato de emergência vêm de todos os fretes; dados de pagamento só dos fretes do próprio usuário
  // (ou de todos, para Administrador e Diretoria).
  app.get('/api/comercial/motoristas', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canAccessComercialFreights(user)) {
      res.status(403).json({ error: 'Sem acesso aos fretes do Comercial.' });
      return;
    }
    const seesAllPayments = user.accessLevel === 'ADMINISTRADOR' || user.accessLevel === 'DIRETORIA';
    const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
    const map = new Map<string, any>();
    const all = [...freightsIndex.values()].sort((a: any, b: any) => String(b.dataColetaIso || '').localeCompare(String(a.dataColetaIso || '')));
    for (const f of all as any[]) {
      const nome = String(f.motoristaNome || '').trim();
      if (!nome || f.situacaoComercial === 'CANCELADO') continue;
      const key = norm(nome);
      const d = map.get(key) || { nome, usos: 0 };
      d.usos += 1;
      const fill = (k: string, v: unknown) => {
        const val = String(v ?? '').trim();
        if (val && !d[k]) d[k] = val.slice(0, 160);
      };
      fill('telefone', f.motoristaTelefone);
      fill('emergenciaNome', f.emergenciaNome);
      fill('emergenciaTelefone', f.emergenciaTelefone);
      fill('placa', [f.placaVeiculo, f.placaCarreta].filter(Boolean).join(' + '));
      fill('transportador', f.transportadorNome);
      fill('ultimaRota', [f.origemCidadeUf, f.destinoCidadeUf].filter(Boolean).join(' → '));
      fill('ultimaData', f.dataColetaIso);
      if (seesAllPayments || f.comercialResponsavelId === user.id) {
        fill('favorecidoPagamento', f.favorecidoPagamento);
        fill('tipoChavePix', f.tipoChavePix);
        fill('chavePix', f.chavePix);
        fill('bancoPagamento', f.bancoPagamento);
      }
      map.set(key, d);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ motoristas: [...map.values()].slice(0, 400) });
  });
  const allowed = (u: Employee) => hasPagePermission(u, 'monitora_2xr') && (canAccessMonitoramentoFreights(u) || u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA');
  const guard = (req: any, res: any, next: any) => (allowed(req.sessionUser) ? next() : res.status(403).json({ error: 'MONITORA 2XR é exclusivo do Monitoramento e da gestão.' }));

  const visible = (f: UnifiedFreightRecord, cutoff: string) => {
    if (f.situacaoOperacional === 'CANCELADO') return false;
    const st = f.situacaoMonitoramento || 'NAO_LIBERADO';
    if (HIDDEN.has(st)) return false;
    if (st === 'ENTREGUE' || f.situacaoOperacional === 'CONCLUIDO') return deliveryDayIso(f) >= cutoff;
    return true;
  };

  const row = (f: UnifiedFreightRecord, now: Date) => {
    const posIso = brDateTimeToIso(f.ultimaLocalizacaoAtualizadaEm);
    const sub = getOrCreateSubDoc(f.id);
    return {
      id: f.id,
      protocol: f.protocol,
      empresaMarca: f.empresaMarca,
      situacaoMonitoramento: f.situacaoMonitoramento || '',
      cliente: f.clienteNomeFantasia || f.cliente,
      clienteContato: f.clienteContato || f.clienteResponsavel || '',
      clienteTelefone: f.clienteTelefone || (/\d{8,}/.test(String(f.clienteContato || '').replace(/\D/g, '')) ? f.clienteContato : '') || '',
      origem: f.origemCidadeUf,
      destino: f.destinoCidadeUf,
      enderecoColeta: f.enderecoColeta || '',
      enderecoEntrega: f.enderecoEntrega || '',
      dataColetaIso: f.dataColetaIso || '',
      janelaColeta: [f.janelaColetaInicio, f.janelaColetaFim].filter(Boolean).join(' – '),
      entregaPrevistaIso: f.dataEntregaPrevistaIso || '',
      janelaEntrega: [f.janelaEntregaInicio, f.janelaEntregaFim].filter(Boolean).join(' – '),
      entregaComprovadaEm: f.entregaComprovadaEm || '',
      tipoCarga: f.tipoCarga || '',
      pesoKg: Number(f.pesoKg || 0),
      volumes: Number(f.volumes || 0),
      veiculoNecessario: f.veiculoNecessario || '',
      motorista: f.motoristaNome || '',
      motoristaTelefone: f.motoristaTelefone || '',
      placa: f.placaVeiculo || '',
      placaCarreta: f.placaCarreta || '',
      transportador: f.transportadorNome || '',
      responsavel: f.monitoramentoResponsavelNome || '',
      responsavelId: f.monitoramentoResponsavelId || '',
      comercial: f.comercialResponsavelNome || '',
      orientacoes: f.orientacoesMotorista || f.instrucoesColetaEntrega || '',
      ultimaLocalizacao: f.ultimaLocalizacaoInformada || '',
      ultimaLocalizacaoEm: f.ultimaLocalizacaoAtualizadaEm || '',
      ocorrenciasAbertas: Number(f.ocorrenciasAbertasCount || 0),
      veiculoSituacao: f.veiculoSituacao || '',
      viagemProtocolo: f.viagemProtocolo || '',
      documentosPendentes: f.situacaoMonitoramento === 'AGUARDANDO_EMISSAO' ? emissionPendingDocs(f.emissaoDocumentos) : [],
      valorContratadoCentavos: Number(f.valorContratadoCentavos || 0),
      documentosViagem: (sub.anexos || [])
        .filter((a) => a.category === 'CTE' || a.category === 'MDFE' || a.category === 'CIOT' || a.category === 'RPA')
        .map((a) => ({ id: a.id, category: a.category, fileName: a.fileName, em: a.uploadedAtFormatted })),
      emissaoConcluida: Boolean(f.emissaoDocumentos?.concluidaEmIso),
      chegadaMonitoramentoIso: chegadaMonitoramentoIso(f),
      chegadaMonitoramentoEm: f.liberadoMonitoramentoEm || '',
      chegadaExpedicaoEm: f.chegadaExpedicaoEm || '',
      monitora: f.monitora || {},
      alertas: monitoraAlerts({ ...f, ultimaLocalizacaoAtualizadaEmIso: posIso }, now),
      historico: (sub.historico || []).slice(0, 6).map((h) => ({ em: h.timestampFormatted, por: h.actorName, texto: h.summary })),
      atualizadoEm: f.updatedAtIso || '',
      revision: f.revision,
    };
  };

  app.get('/api/monitora2xr', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const now = new Date();
    const cutoff = new Date(now.getTime() - 24 * 3600_000).toISOString().slice(0, 10);
    const list = [...freightsIndex.values()]
      .filter((f) => visible(f, cutoff))
      .sort((a, b) => chegadaMonitoramentoIso(b).localeCompare(chegadaMonitoramentoIso(a)));
    let latest = '';
    for (const f of list) if (String(f.updatedAtIso || '') > latest) latest = String(f.updatedAtIso || '');
    // A cada minuto a versão muda, para os alertas de horário (lembrete vencido, chapa atrasada) aparecerem sozinhos
    const version = `${list.length}:${latest}:${Math.floor(now.getTime() / 60_000)}`;
    if (String(req.query?.versao || '') === version) {
      res.json({ ok: true, unchanged: true, version });
      return;
    }
    res.json({ ok: true, version, geradoEmIso: now.toISOString(), fretes: list.map((f) => row(f, now)) });
  });

  const load = (req: AuthenticatedRequest, res: any): UnifiedFreightRecord | null => {
    const f = freightsIndex.get(String(req.params.id));
    if (!f || f.situacaoOperacional === 'CANCELADO') {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return null;
    }
    return f;
  };

  const commit = (f: UnifiedFreightRecord, u: Employee, summary: string, mon: FreightMonitora) => {
    const sp = formatSaoPauloDateTime();
    f.monitora = mon;
    f.updatedAtIso = sp.iso;
    f.updatedAtFormatted = sp.formatted;
    f.revision = Number(f.revision || 0) + 1;
    const sub = getOrCreateSubDoc(f.id);
    appendHistoryEntry(sub, { actorId: u.id, actorName: u.name, actorSector: 'Monitoramento', eventType: 'REGISTRO_LOCALIZACAO', summary: `MONITORA 2XR · ${summary}` });
    persistFreightAndSubDoc(f, sub);
  };

  // Chapa, munk ou guindaste: solicitar, agendar, confirmar, concluir, cancelar (ou remover)
  app.post('/api/monitora2xr/:id/programacao/:tipo', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const tipo = String(req.params.tipo) as ProgTipo;
    if (tipo !== 'chapa' && tipo !== 'munk' && tipo !== 'guindaste') {
      res.status(400).json({ error: 'Tipo inválido.' });
      return;
    }
    const f = load(req, res);
    if (!f) return;
    const mon: FreightMonitora = { ...(f.monitora || {}) };
    if (req.body?.remover) {
      delete mon[tipo];
      commit(f, u, `${PROG_TIPO_LABEL[tipo]} removido da programação.`, mon);
      res.json({ ok: true, monitora: mon });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const item = sanitizeProg(req.body, u.name, sp.formatted);
    if ('error' in item) {
      res.status(400).json({ error: item.error });
      return;
    }
    mon[tipo] = item;
    const quando = item.quandoIso ? ` para ${new Date(item.quandoIso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '';
    commit(f, u, `${PROG_TIPO_LABEL[tipo]} (${item.local === 'COLETA' ? 'coleta' : 'entrega'}): ${PROG_STATUS_LABEL[item.status]}${quando}.`, mon);
    res.json({ ok: true, monitora: mon });
  });

  app.post('/api/monitora2xr/:id/lembretes', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const f = load(req, res);
    if (!f) return;
    const texto = String(req.body?.texto || '').trim().slice(0, 200);
    const t = Date.parse(String(req.body?.quandoIso || ''));
    if (texto.length < 2 || !t) {
      res.status(400).json({ error: 'Escreva o lembrete e escolha a data e a hora.' });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const mon: FreightMonitora = { ...(f.monitora || {}), lembretes: [...(f.monitora?.lembretes || [])] };
    mon.lembretes!.push({ id: `lb-${crypto.randomUUID()}`, texto, quandoIso: new Date(t).toISOString(), criadoPor: u.name, criadoEm: sp.formatted });
    mon.lembretes = mon.lembretes!.sort((a, b) => a.quandoIso.localeCompare(b.quandoIso)).slice(-30);
    commit(f, u, `Lembrete criado: ${texto}.`, mon);
    res.json({ ok: true, monitora: mon });
  });

  app.post('/api/monitora2xr/:id/lembretes/:lid', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const f = load(req, res);
    if (!f) return;
    const lembretes = [...(f.monitora?.lembretes || [])];
    const i = lembretes.findIndex((l) => l.id === req.params.lid);
    if (i < 0) {
      res.status(404).json({ error: 'Lembrete não encontrado.' });
      return;
    }
    const l = lembretes[i];
    if (req.body?.remover) lembretes.splice(i, 1);
    else lembretes[i] = req.body?.feito === false ? { ...l, feito: false, feitoEm: undefined, feitoPor: undefined } : { ...l, feito: true, feitoEm: formatSaoPauloDateTime().formatted, feitoPor: u.name };
    commit(f, u, req.body?.remover ? `Lembrete removido: ${l.texto}.` : `Lembrete ${req.body?.feito === false ? 'reaberto' : 'concluído'}: ${l.texto}.`, { ...(f.monitora || {}), lembretes });
    res.json({ ok: true });
  });

  app.post('/api/monitora2xr/:id/prioridade', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const f = load(req, res);
    if (!f) return;
    const p = String(req.body?.prioridade || 'NORMAL') as Prioridade;
    if (!['NORMAL', 'ALTA', 'URGENTE'].includes(p)) {
      res.status(400).json({ error: 'Prioridade inválida.' });
      return;
    }
    commit(f, u, `Prioridade: ${p}.`, { ...(f.monitora || {}), prioridade: p });
    res.json({ ok: true });
  });

  // Monitoramento confirma que mandou os documentos emitidos (CT-e, MDF-e, CIOT) ao motorista
  app.post('/api/monitora2xr/:id/docs-enviados', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const f = load(req, res);
    if (!f) return;
    if (!f.emissaoDocumentos?.concluidaEmIso) {
      res.status(409).json({ error: 'A Emissão ainda não concluiu os documentos deste frete.' });
      return;
    }
    const em = formatSaoPauloDateTime().formatted;
    commit(f, u, `Documentos (CT-e, MDF-e, CIOT) enviados ao motorista ${f.motoristaNome || ''} por ${u.name}.`, { ...(f.monitora || {}), docsEnviadosMotoristaEm: em, docsEnviadosMotoristaPor: u.name });
    res.json({ ok: true });
  });
}
