// PIX ou conta errado: o Financeiro avisa (Monitoramento, Expedição e Comercial), o Monitoramento corrige
// e o Financeiro confere. Tudo fica no histórico do frete e o pagamento só segue depois da conferência.
import type { Express, Response } from 'express';
import crypto from 'crypto';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import {
  canAccessComercialFreights,
  canAccessExpedicaoFreights,
  canAccessFinanceiroFreights,
  canAccessMonitoramentoFreights,
  canOperateFinanceiroPayments,
  isManagerRole,
} from '../../lib/permissions.ts';
import {
  describePixChange,
  diagnosePix,
  PIX_MOTIVOS,
  pixMotivoLabel,
  validatePixCorrection,
  type PixDados,
  type PixMotivo,
  type PixPendencia,
} from '../../lib/pixIssue.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';

const PART_SEPARATOR = '::';
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

const isBoss = (u: Employee) => u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA';
/** Quem opera pagamentos (perfil Financeiro), Diretoria e Administrador. Ver a página Financeiro não basta. */
export const canReportPix = (u: Employee) => isBoss(u) || canOperateFinanceiroPayments(u);
const canReport = canReportPix;
/** Quem corrige: Monitoramento (principal), Expedição, Comercial e gerentes. O Financeiro não corrige o próprio aviso. */
const canCorrect = (u: Employee) =>
  isBoss(u) ||
  (!canOperateFinanceiroPayments(u) &&
    (isManagerRole(u) || canAccessMonitoramentoFreights(u) || canAccessExpedicaoFreights(u) || canAccessComercialFreights(u)));

function sectorOf(u: Employee, f: UnifiedFreightRecord): string {
  if (f.monitoramentoResponsavelId === u.id) return 'Monitoramento';
  if (f.expedicaoResponsavelId === u.id) return 'Expedição';
  if (f.comercialResponsavelId === u.id) return 'Comercial';
  if (canAccessMonitoramentoFreights(u)) return 'Monitoramento';
  if (canAccessExpedicaoFreights(u)) return 'Expedição';
  if (canAccessComercialFreights(u)) return 'Comercial';
  if (canAccessFinanceiroFreights(u)) return 'Financeiro';
  return 'Gestão';
}

export const pixAtual = (f: UnifiedFreightRecord): PixDados => ({
  favorecido: f.favorecidoPagamento || f.motoristaNome || '',
  banco: f.bancoPagamento || '',
  tipoChavePix: f.tipoChavePix || '',
  chavePix: f.chavePix || '',
});

export function registerPixIssueRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    appendHistoryEntry,
    appendServerAuditLog,
    canUserAccessFreightRecord,
    freightsIndex,
    getAllServerUsers,
    getOrCreateSubDoc,
    persistFreightAndSubDoc,
    pushFreightNotification,
    requireApprovedSession,
    sanitizeFreightForUser,
  } = ctx;

  const findFreight = (req: any, res: Response, user: Employee): UnifiedFreightRecord | null => {
    const id = String(req.params.freightId || '').split(PART_SEPARATOR)[0];
    const f = freightsIndex.get(id);
    if (!f) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return null;
    }
    if (!isBoss(user) && !canAccessFinanceiroFreights(user) && !canUserAccessFreightRecord(f, user)) {
      res.status(403).json({ error: 'Sem permissão para este frete.' });
      return null;
    }
    return f;
  };

  const touch = (f: UnifiedFreightRecord) => {
    const sp = formatSaoPauloDateTime();
    f.updatedAtIso = sp.iso;
    f.updatedAtFormatted = sp.formatted;
    f.revision += 1;
    return sp;
  };

  const activeUsers = () => getAllServerUsers().filter((u) => u.active && u.approvalStatus === 'APROVADO');

  /** Monitoramento do frete; sem responsável, quem opera o monitoramento (até 15 pessoas). */
  const monitoringRecipients = (f: UnifiedFreightRecord, exceptId: string): string[] => {
    const users = activeUsers();
    if (f.monitoramentoResponsavelId && users.some((u) => u.id === f.monitoramentoResponsavelId)) {
      return f.monitoramentoResponsavelId === exceptId ? [] : [f.monitoramentoResponsavelId];
    }
    return users
      .filter((u) => u.id !== exceptId && canAccessMonitoramentoFreights(u) && !isBoss(u))
      .slice(0, 15)
      .map((u) => u.id);
  };

  // ------------------------------------------------------------------------
  // 0. Diagnóstico automático (antes de avisar): o que parece errado e quem será avisado
  // ------------------------------------------------------------------------
  app.get('/api/fretes/:freightId/pix-diagnostico', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canReport(user)) {
      res.status(403).json({ error: 'Somente o Financeiro usa o diagnóstico de PIX.' });
      return;
    }
    const f = findFreight(req, res, user);
    if (!f) return;
    const nameOf = (id?: string | null) => activeUsers().find((u) => u.id === id)?.name;
    const mon = monitoringRecipients(f, user.id);
    const avisar: { setor: string; nome: string }[] = [];
    if (f.monitoramentoResponsavelId && nameOf(f.monitoramentoResponsavelId)) avisar.push({ setor: 'Monitoramento', nome: nameOf(f.monitoramentoResponsavelId)! });
    else if (mon.length) avisar.push({ setor: 'Monitoramento', nome: `equipe (${mon.length} pessoa${mon.length > 1 ? 's' : ''})` });
    if (nameOf(f.expedicaoResponsavelId)) avisar.push({ setor: 'Expedição', nome: nameOf(f.expedicaoResponsavelId)! });
    if (nameOf(f.comercialResponsavelId)) avisar.push({ setor: 'Comercial', nome: nameOf(f.comercialResponsavelId)! });
    res.json({
      ok: true,
      protocolo: f.protocol,
      atual: pixAtual(f),
      motorista: { nome: f.motoristaNome || '', telefone: f.motoristaTelefone || '' },
      proprietario: f.transportadorNome || '',
      achados: diagnosePix({
        ...pixAtual(f),
        motoristaNome: f.motoristaNome,
        motoristaCpf: f.motoristaCpf,
        motoristaTelefone: f.motoristaTelefone,
        transportadorNome: f.transportadorNome,
        transportadorDocumento: f.transportadorDocumento,
      }),
      avisar,
      pixPendencia: f.pixPendencia || null,
    });
  });

  // ------------------------------------------------------------------------
  // 1. Financeiro informa: PIX ou conta errado
  // ------------------------------------------------------------------------
  app.post('/api/fretes/:freightId/pix-errado', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canReport(user)) {
      res.status(403).json({ error: 'Somente o Financeiro informa PIX ou conta errado.' });
      return;
    }
    const f = findFreight(req, res, user);
    if (!f) return;
    const body = req.body || {};
    const motivo = clean(body.motivo, 40) as PixMotivo;
    if (!PIX_MOTIVOS.some((m) => m.id === motivo)) {
      res.status(400).json({ error: 'Escolha o motivo do problema no PIX.' });
      return;
    }
    const detalhe = clean(body.detalhe, 600);
    if (motivo === 'OUTRO' && detalhe.length < 5) {
      res.status(400).json({ error: 'Descreva o problema no PIX.' });
      return;
    }
    if (f.pixPendencia && f.pixPendencia.status !== 'RESOLVIDA') {
      res.status(409).json({ error: 'Este frete já tem um aviso de PIX em andamento.', code: 'PIX_PENDENCIA_ABERTA' });
      return;
    }
    const parcela = body.parcela === 'SALDO' ? 'SALDO' : body.parcela === 'ADIANTAMENTO' ? 'ADIANTAMENTO' : undefined;
    const sp = touch(f);
    const diagnostico = diagnosePix({
      ...pixAtual(f),
      motoristaNome: f.motoristaNome,
      motoristaCpf: f.motoristaCpf,
      motoristaTelefone: f.motoristaTelefone,
      transportadorNome: f.transportadorNome,
      transportadorDocumento: f.transportadorDocumento,
    })
      .filter((a) => a.nivel !== 'ok')
      .map((a) => a.texto);
    const texto = `${pixMotivoLabel(motivo)}${parcela ? ` (${parcela === 'SALDO' ? 'saldo' : 'adiantamento'})` : ''}${detalhe ? `: ${detalhe}` : ''}`;
    const p: PixPendencia = {
      id: crypto.randomBytes(6).toString('hex'),
      status: 'ABERTA',
      motivo,
      detalhe: detalhe || undefined,
      parcela,
      abertaEmIso: sp.iso,
      abertaPorId: user.id,
      abertaPorNome: user.name,
      anterior: pixAtual(f),
      diagnostico,
      recusas: 0,
      eventos: [{ emIso: sp.iso, porNome: user.name, setor: 'Financeiro', acao: 'INFORMOU', texto }],
    };
    f.pixPendencia = p;

    const sub = getOrCreateSubDoc(f.id);
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: 'Financeiro',
      eventType: 'PIX_ERRADO',
      summary: `Financeiro informou PIX/conta errado: ${texto}. Chave atual: ${p.anterior.chavePix || '—'} (${p.anterior.tipoChavePix || '—'}).`,
    });
    persistFreightAndSubDoc(f, sub);

    const subtitle = `${texto}. Corrija o PIX do motorista ${f.motoristaNome || ''} e avise o Financeiro.`.replace(/\s+/g, ' ');
    const sent = new Set<string>();
    const send = (id: string | null | undefined, section: 'fretes_ativos' | 'fretes_expedicao' | 'fretes_comercial', title: string) => {
      if (!id || id === user.id || sent.has(id)) return;
      sent.add(id);
      pushFreightNotification({ recipientId: id, title, subtitle, dotColor: 'red', targetSection: section, targetId: f.id, dedupeKey: `pix-errado:${f.id}:${p.id}:${id}` });
    };
    for (const id of monitoringRecipients(f, user.id)) send(id, 'fretes_ativos', `PIX errado — corrigir — ${f.protocol}`);
    send(f.expedicaoResponsavelId, 'fretes_expedicao', `PIX errado no frete ${f.protocol}`);
    send(f.comercialResponsavelId, 'fretes_comercial', `PIX errado no frete ${f.protocol}`);
    appendServerAuditLog(user.id, user.name, user.accessLevel, 'PIX_ERRADO', `${f.protocol}: ${texto}`);

    res.json({ ok: true, avisados: sent.size, freight: sanitizeFreightForUser(f, user), pixPendencia: p });
  });

  // ------------------------------------------------------------------------
  // 2. Monitoramento corrige o PIX e avisa o Financeiro
  // ------------------------------------------------------------------------
  app.post('/api/fretes/:freightId/pix-correcao', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canCorrect(user)) {
      res.status(403).json({ error: 'Somente Monitoramento, Expedição ou Comercial corrigem o PIX do frete.' });
      return;
    }
    const f = findFreight(req, res, user);
    if (!f) return;
    const p = f.pixPendencia;
    if (!p || p.status !== 'ABERTA') {
      res.status(409).json({ error: 'Não há aviso de PIX errado aguardando correção neste frete.', code: 'SEM_PENDENCIA' });
      return;
    }
    const body = req.body || {};
    const nova: PixDados = {
      favorecido: clean(body.favorecido, 140),
      banco: clean(body.banco, 100),
      tipoChavePix: clean(body.tipoChavePix, 40),
      chavePix: clean(body.chavePix, 140),
    };
    const err = validatePixCorrection(p.anterior, nova);
    if (err) {
      res.status(400).json({ error: err, code: 'PIX_INVALIDO' });
      return;
    }
    const observacao = clean(body.observacao, 500);
    const setor = sectorOf(user, f);
    const sp = touch(f);
    f.favorecidoPagamento = nova.favorecido;
    f.bancoPagamento = nova.banco || undefined;
    f.tipoChavePix = nova.tipoChavePix;
    f.chavePix = nova.chavePix;
    const mudancas = describePixChange(p.anterior, nova);
    p.status = 'CORRIGIDA';
    p.nova = nova;
    p.corrigidaEmIso = sp.iso;
    p.corrigidaPorId = user.id;
    p.corrigidaPorNome = user.name;
    p.corrigidaPorSetor = setor;
    p.observacaoCorrecao = observacao || undefined;
    p.eventos.push({ emIso: sp.iso, porNome: user.name, setor, acao: 'CORRIGIU', texto: [...mudancas, observacao].filter(Boolean).join(' · ') });

    const sub = getOrCreateSubDoc(f.id);
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: setor,
      eventType: 'PIX_CORRIGIDO',
      summary: `${setor} corrigiu o PIX (${user.name}). ${mudancas.join('. ')}${observacao ? `. Obs.: ${observacao}` : ''}`,
    });
    persistFreightAndSubDoc(f, sub);

    const users = activeUsers();
    const reporterOk = users.some((u) => u.id === p.abertaPorId);
    const to = reporterOk ? [p.abertaPorId] : users.filter((u) => canOperateFinanceiroPayments(u)).slice(0, 15).map((u) => u.id);
    for (const id of to) {
      if (id === user.id) continue;
      pushFreightNotification({
        recipientId: id,
        title: `PIX corrigido — conferir — ${f.protocol}`,
        subtitle: `${user.name} (${setor}) corrigiu: ${nova.chavePix} (${nova.tipoChavePix}) · ${nova.favorecido}. Confira e libere o pagamento.`,
        dotColor: 'blue',
        targetSection: 'financeiro',
        targetId: f.id,
        dedupeKey: `pix-corrigido:${f.id}:${p.id}:${p.recusas}:${id}`,
      });
    }
    appendServerAuditLog(user.id, user.name, user.accessLevel, 'PIX_CORRIGIDO', `${f.protocol}: ${mudancas.join(' | ')}`);
    res.json({ ok: true, freight: sanitizeFreightForUser(f, user), pixPendencia: p });
  });

  // ------------------------------------------------------------------------
  // 3. Financeiro confere: libera o pagamento ou devolve ("ainda está errado")
  // ------------------------------------------------------------------------
  app.post('/api/fretes/:freightId/pix-conferencia', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canReport(user)) {
      res.status(403).json({ error: 'Somente o Financeiro confere a correção do PIX.' });
      return;
    }
    const f = findFreight(req, res, user);
    if (!f) return;
    const p = f.pixPendencia;
    if (!p || p.status !== 'CORRIGIDA') {
      res.status(409).json({ error: 'Não há correção de PIX aguardando conferência.', code: 'SEM_CORRECAO' });
      return;
    }
    const aprovado = req.body?.aprovado === true;
    const detalhe = clean(req.body?.detalhe, 600);
    if (!aprovado && detalhe.length < 5) {
      res.status(400).json({ error: 'Explique o que ainda está errado no PIX.' });
      return;
    }
    const sp = touch(f);
    const sub = getOrCreateSubDoc(f.id);
    if (aprovado) {
      p.status = 'RESOLVIDA';
      p.resolvidaEmIso = sp.iso;
      p.resolvidaPorNome = user.name;
      p.eventos.push({ emIso: sp.iso, porNome: user.name, setor: 'Financeiro', acao: 'CONFIRMOU', texto: 'PIX conferido. Pagamento liberado.' });
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Financeiro',
        eventType: 'PIX_CONFERIDO',
        summary: `Financeiro conferiu o PIX corrigido (${user.name}). Pagamento liberado para ${f.chavePix} (${f.tipoChavePix}).`,
      });
    } else {
      p.status = 'ABERTA';
      p.recusas += 1;
      p.anterior = pixAtual(f);
      p.detalhe = detalhe;
      p.eventos.push({ emIso: sp.iso, porNome: user.name, setor: 'Financeiro', acao: 'RECUSOU', texto: detalhe });
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Financeiro',
        eventType: 'PIX_ERRADO',
        summary: `Financeiro devolveu a correção do PIX (${user.name}): ${detalhe}`,
      });
    }
    persistFreightAndSubDoc(f, sub);

    if (!aprovado) {
      const ids = new Set([p.corrigidaPorId || '', ...monitoringRecipients(f, user.id)].filter((id) => id && id !== user.id));
      for (const id of ids) {
        pushFreightNotification({
          recipientId: id,
          title: `PIX ainda errado — ${f.protocol}`,
          subtitle: `Financeiro (${user.name}): ${detalhe}`,
          dotColor: 'red',
          targetSection: 'fretes_ativos',
          targetId: f.id,
          dedupeKey: `pix-recusa:${f.id}:${p.id}:${p.recusas}:${id}`,
        });
      }
    } else if (p.corrigidaPorId && p.corrigidaPorId !== user.id) {
      pushFreightNotification({
        recipientId: p.corrigidaPorId,
        title: `PIX conferido pelo Financeiro — ${f.protocol}`,
        subtitle: `${user.name} conferiu a sua correção. O pagamento foi liberado.`,
        dotColor: 'blue',
        targetSection: 'fretes_ativos',
        targetId: f.id,
        dedupeKey: `pix-ok:${f.id}:${p.id}`,
      });
    }
    appendServerAuditLog(user.id, user.name, user.accessLevel, aprovado ? 'PIX_CONFERIDO' : 'PIX_RECUSADO', `${f.protocol}${detalhe ? `: ${detalhe}` : ''}`);
    res.json({ ok: true, freight: sanitizeFreightForUser(f, user), pixPendencia: p });
  });
}
