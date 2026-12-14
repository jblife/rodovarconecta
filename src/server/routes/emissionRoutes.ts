// Emissão de Documentos: fila de fretes carregados aguardando CT-e, MDF-e e CIOT.
// Fluxo: Expedição ➔ Monitoramento (carregou) ➔ Emissão ➔ Monitoramento (viagem) ➔ Financeiro.
// Depois da entrega a própria Emissão encerra o MDF-e e dá baixa no CT-e (aba "Baixas pendentes").
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { EmissionDocType, Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canOperateEmission } from '../../lib/permissions.ts';
import {
  EMISSION_DOC_LABEL,
  EMISSION_DOC_TYPES,
  emissionPendingDocs,
  emissionWaitMinutes,
  isEmissionComplete,
  needsBaixa,
  validateEmissionInput,
} from '../../lib/documentEmission.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import { applyMerchandiseCheck } from '../merchandiseCheck.ts';
import { lerDocumentoFiscal, type FiscalDocCampos } from '../fiscalDocumentReader.ts';

type NfAnexo = { id: string; fileName: string; em: string; por: string };
function emissionRow(f: UnifiedFreightRecord, nfAnexos: NfAnexo[] = []) {
  const e = f.emissaoDocumentos!;
  return {
    id: f.id,
    protocol: f.protocol,
    empresaMarca: f.empresaMarca,
    cliente: f.clienteNomeFantasia || f.cliente,
    clienteCnpj: f.clienteCnpj || '',
    origem: f.origemCidadeUf,
    destino: f.destinoCidadeUf,
    enderecoColeta: f.enderecoColeta || '',
    enderecoEntrega: f.enderecoEntrega || '',
    tipoCarga: f.tipoCarga || '',
    pesoKg: Number(f.pesoKg || 0),
    motorista: f.motoristaNome || '',
    motoristaCpf: f.motoristaCpf || '',
    motoristaTelefone: f.motoristaTelefone || '',
    placa: f.placaVeiculo || '',
    placaCarreta: f.placaCarreta || '',
    modalidade: f.modalidadeExecucao || '',
    transportador: (f as any).transportadorNome || (f as any).proprietarioNome || '',
    monitoramento: f.situacaoMonitoramento || '',
    monitoramentoResponsavel: f.monitoramentoResponsavelNome || '',
    entregaPrevistaIso: f.dataEntregaPrevistaIso || '',
    emissao: e,
    pendentes: emissionPendingDocs(e),
    esperaMin: emissionWaitMinutes(e),
    baixaPendente: needsBaixa(e, f.situacaoMonitoramento),
    viagemProtocolo: f.viagemProtocolo || '',
    propostaNumero: f.propostaNumero || '',
    propostaValorMercadoriaCentavos: f.propostaValorMercadoriaCentavos || 0,
    valorNotaFiscalCentavos: f.valorNotaFiscalCentavos || 0,
    divergenciaMercadoria: f.divergenciaMercadoria || null,
    notasFiscaisAnexos: nfAnexos,
  };
}

type Conferencia = { item: string; lido: string; esperado: string; ok: boolean | null };
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const reais = (c?: number) => (c ? (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '');

/** Confere o que foi lido no documento com o que o sistema tem do frete. ok=null: só informativo. */
function conferirComFrete(doc: EmissionDocType, c: FiscalDocCampos, f: UnifiedFreightRecord): Conferencia[] {
  const out: Conferencia[] = [];
  const placaFrete = String(f.placaVeiculo || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (c.placa) {
    const placasFrete = [placaFrete, String(f.placaCarreta || '').replace(/[^A-Z0-9]/gi, '').toUpperCase()].filter(Boolean);
    out.push({ item: 'Placa', lido: c.placa, esperado: placaFrete || '(sem placa no frete)', ok: placasFrete.length ? placasFrete.includes(c.placa.toUpperCase()) : null });
  }
  const cpfFrete = String(f.motoristaCpf || '').replace(/\D/g, '');
  if (c.motoristaCpf && cpfFrete) {
    out.push({ item: 'CPF do motorista', lido: c.motoristaCpf, esperado: f.motoristaCpf || '', ok: c.motoristaCpf.replace(/\D/g, '') === cpfFrete });
  } else if (c.motoristaNome) {
    const a = semAcento(c.motoristaNome);
    const b = semAcento(f.motoristaNome || '');
    out.push({ item: 'Motorista', lido: c.motoristaNome, esperado: f.motoristaNome || '(sem motorista no frete)', ok: b ? a === b || a.includes(b) || b.includes(a) : null });
  }
  const cteNum = f.emissaoDocumentos?.docs.CTE.status === 'EMITIDO' ? String(Number(f.emissaoDocumentos.docs.CTE.numero)) : '';
  if (doc !== 'CTE' && c.ctes?.length) {
    out.push({ item: 'CT-e vinculado', lido: c.ctes.join(', '), esperado: cteNum || '(CT-e ainda não registrado)', ok: cteNum ? c.ctes.includes(cteNum) : null });
  }
  if (doc === 'CTE') {
    const nfsFrete = (String(f.emissaoDocumentos?.notasFiscais || '').match(/\d{3,9}/g) || []).map((n) => String(Number(n)));
    if (c.notasFiscais?.length || nfsFrete.length) {
      const faltam = nfsFrete.filter((n) => !(c.notasFiscais || []).includes(n));
      out.push({ item: 'Notas fiscais', lido: (c.notasFiscais || []).join(', ') || '(nenhuma)', esperado: nfsFrete.join(', ') || '(Monitoramento não informou os números)', ok: nfsFrete.length ? faltam.length === 0 : null });
    }
    if (c.tomador) out.push({ item: 'Tomador', lido: c.tomador, esperado: f.clienteNomeFantasia || f.cliente || '', ok: null });
    if (c.origem || c.destino) out.push({ item: 'Rota', lido: [c.origem, c.destino].filter(Boolean).join(' → '), esperado: [f.origemCidadeUf, f.destinoCidadeUf].filter(Boolean).join(' → '), ok: null });
  }
  if ((doc === 'RPA' || doc === 'CIOT') && c.valorFreteCentavos) {
    const contratado = Number(f.valorContratadoCentavos || 0);
    // Viagem consolidada: o RPA/CIOT cobre a viagem inteira, não dá para comparar com um frete só
    out.push({ item: 'Valor do frete (motorista)', lido: reais(c.valorFreteCentavos), esperado: contratado ? reais(contratado) + (f.viagemId ? ' (só este frete)' : '') : '(sem valor no frete)', ok: contratado && !f.viagemId ? contratado === c.valorFreteCentavos : null });
  }
  if (doc === 'RPA' && (c.adiantamentoCentavos || c.saldoCentavos)) {
    out.push({ item: 'Adiantamento / saldo', lido: `${reais(c.adiantamentoCentavos) || '—'} / ${reais(c.saldoCentavos) || '—'}`, esperado: f.condicoesPagamento || '', ok: null });
  }
  if (doc === 'CTE' && c.valorFreteCentavos) out.push({ item: 'Valor do serviço (CT-e)', lido: reais(c.valorFreteCentavos), esperado: f.valorCobradoClienteCentavos ? reais(Number(f.valorCobradoClienteCentavos)) : '', ok: null });
  return out;
}

export function registerEmissionRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, getOrCreateSubDoc, appendHistoryEntry, persistFreightAndSubDoc, pushFreightNotification, getAllServerUsers } = ctx;
  const nfOf = (f: UnifiedFreightRecord): NfAnexo[] =>
    (getOrCreateSubDoc(f.id).anexos || [])
      .filter((a) => a.category === 'NOTA_FISCAL')
      .map((a) => ({ id: a.id, fileName: a.fileName, em: a.uploadedAtFormatted, por: a.uploadedByName }));
  const rowOf = (f: UnifiedFreightRecord) => emissionRow(f, nfOf(f));

  // Fila: pendentes (mais antigo primeiro) e concluídos nas últimas 48 h
  app.get('/api/emissao/fila', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canOperateEmission(user)) {
      res.status(403).json({ error: 'Sem permissão para a Emissão de Documentos.' });
      return;
    }
    const cutoff = Date.now() - 48 * 3600_000;
    const rows = Array.from(freightsIndex.values() as Iterable<UnifiedFreightRecord>)
      .filter((f) => f.emissaoDocumentos && f.situacaoOperacional !== 'CANCELADO')
      .filter(
        (f) =>
          !f.emissaoDocumentos!.concluidaEmIso ||
          Date.parse(f.emissaoDocumentos!.concluidaEmIso) >= cutoff ||
          needsBaixa(f.emissaoDocumentos, f.situacaoMonitoramento)
      )
      .map(rowOf)
      .sort(
        (a, b) =>
          (a.pendentes.length ? 0 : a.baixaPendente ? 1 : 2) - (b.pendentes.length ? 0 : b.baixaPendente ? 1 : 2) ||
          a.emissao.solicitadaEmIso.localeCompare(b.emissao.solicitadaEmIso)
      );
    res.json({ ok: true, rows, geradoEmIso: new Date().toISOString() });
  });

  // Baixa depois da entrega: quem emitiu encerra o MDF-e e dá baixa no CT-e
  app.post('/api/emissao/:id/baixa', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canOperateEmission(user)) {
      res.status(403).json({ error: 'Só o setor Emissão de Documentos dá baixa no CT-e e encerra o MDF-e.' });
      return;
    }
    const freight = freightsIndex.get(String(req.params.id)) as UnifiedFreightRecord | undefined;
    const e = freight?.emissaoDocumentos;
    if (!freight || !e) {
      res.status(404).json({ error: 'Frete sem documentos emitidos pela Emissão.' });
      return;
    }
    if (e.baixa) {
      res.json({ ok: true, row: rowOf(freight) });
      return;
    }
    if (!isEmissionComplete(e)) {
      res.status(409).json({ error: 'Os documentos ainda não foram todos emitidos.' });
      return;
    }
    if (!needsBaixa(e, freight.situacaoMonitoramento)) {
      res.status(409).json({ error: 'A baixa só é feita depois que o Monitoramento marca a carga como entregue.' });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const observacao = String(req.body?.observacao || '').trim().slice(0, 300) || undefined;
    e.baixa = { feitaEmIso: sp.iso, feitaEmFormatado: sp.formatted, feitaPorId: user.id, feitaPorNome: user.name, observacao };
    freight.updatedAtIso = sp.iso;
    freight.updatedAtFormatted = sp.formatted;
    freight.revision += 1;
    const docs = [
      e.docs.MDFE.status === 'EMITIDO' ? `MDF-e nº ${e.docs.MDFE.numero} encerrado` : '',
      e.docs.CTE.status === 'EMITIDO' ? `baixa no CT-e nº ${e.docs.CTE.numero}` : '',
    ].filter(Boolean);
    const sub = getOrCreateSubDoc(freight.id);
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: 'Emissão',
      eventType: 'EMISSAO_DOCUMENTO',
      summary: `${docs.join(' e ')} por ${user.name}.${observacao ? ` Obs: ${observacao}` : ''}`,
    });
    persistFreightAndSubDoc(freight, sub);
    // Auditoria 04/12/2026: a baixa fecha o ciclo fiscal; Monitoramento, Comercial e Financeiro ficam sabendo
    const baixaTitle = `Baixa registrada — ${freight.protocol}`;
    const baixaSub = `${docs.join(' e ')} por ${user.name} (Emissão). Ciclo fiscal do frete encerrado.`;
    const ativos = new Set(getAllServerUsers().filter((u) => u.active).map((u) => u.id));
    if (freight.monitoramentoResponsavelId && ativos.has(freight.monitoramentoResponsavelId)) pushFreightNotification({ recipientId: freight.monitoramentoResponsavelId, title: baixaTitle, subtitle: baixaSub, targetSection: 'fretes_ativos', targetId: freight.id, dedupeKey: `baixa:${freight.id}:mon` });
    if (freight.comercialResponsavelId && ativos.has(freight.comercialResponsavelId)) pushFreightNotification({ recipientId: freight.comercialResponsavelId, title: baixaTitle, subtitle: baixaSub, targetSection: 'fretes_comercial', targetId: freight.id, dedupeKey: `baixa:${freight.id}:com` });
    for (const u of getAllServerUsers()) if (u.active && u.approvalStatus === 'APROVADO' && String(u.accessProfile || '').toUpperCase() === 'FINANCEIRO') pushFreightNotification({ recipientId: u.id, title: baixaTitle, subtitle: baixaSub, targetSection: 'financeiro', targetId: freight.id, dedupeKey: `baixa:${freight.id}:fin:${u.id}` });
    res.json({ ok: true, row: rowOf(freight) });
  });

  // Assumir o frete (fica com o nome de quem está emitindo)
  app.post('/api/emissao/:id/assumir', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canOperateEmission(user)) {
      res.status(403).json({ error: 'Sem permissão para a Emissão de Documentos.' });
      return;
    }
    const freight = freightsIndex.get(String(req.params.id)) as UnifiedFreightRecord | undefined;
    if (!freight?.emissaoDocumentos) {
      res.status(404).json({ error: 'Frete não está na fila da Emissão.' });
      return;
    }
    const dono = freight.emissaoDocumentos.responsavelId;
    if (dono && dono !== user.id && user.accessLevel !== 'ADMINISTRADOR' && emissionPendingDocs(freight.emissaoDocumentos).length > 0) {
      res.status(409).json({ error: `Em tratamento por ${freight.emissaoDocumentos.responsavelNome || 'outra pessoa'}. Só ela pode emitir os documentos deste frete.`, code: 'EMISSION_LOCKED' });
      return;
    }
    const sp = formatSaoPauloDateTime();
    freight.emissaoDocumentos.responsavelId = user.id;
    freight.emissaoDocumentos.responsavelNome = user.name;
    freight.updatedAtIso = sp.iso;
    freight.updatedAtFormatted = sp.formatted;
    freight.revision += 1;
    const sub = getOrCreateSubDoc(freight.id);
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: 'Emissão',
      eventType: 'EMISSAO_DOCUMENTO',
      summary: `${user.name} assumiu a emissão dos documentos do frete ${freight.protocol}.`,
    });
    persistFreightAndSubDoc(freight, sub);
    res.json({ ok: true, row: rowOf(freight) });
  });

  /** Fecha a alteração de um documento: conclusão da emissão, histórico, gravação e aviso ao Monitoramento. */
  const commitDocChange = (f: UnifiedFreightRecord, user: Employee, summary: string, sp: ReturnType<typeof formatSaoPauloDateTime>) => {
    const em = f.emissaoDocumentos!;
    if (!em.responsavelId) {
      em.responsavelId = user.id;
      em.responsavelNome = user.name;
    }
    const pendentes = emissionPendingDocs(em);
    const justCompleted = pendentes.length === 0 && !em.concluidaEmIso;
    if (justCompleted) {
      em.concluidaEmIso = sp.iso;
      em.concluidaEmFormatado = sp.formatted;
      em.concluidaPorNome = user.name;
    }
    f.updatedAtIso = sp.iso;
    f.updatedAtFormatted = sp.formatted;
    f.revision += 1;
    const sub = getOrCreateSubDoc(f.id);
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: 'Emissão',
      eventType: 'EMISSAO_DOCUMENTO',
      summary: justCompleted ? `${summary} Todos os documentos prontos: viagem pode ser liberada pelo Monitoramento.` : summary,
    });
    persistFreightAndSubDoc(f, sub);

    if (justCompleted) {
      // Devolve para o Monitoramento liberar a viagem
      const recipients = new Set<string>([f.monitoramentoResponsavelId || '', em.solicitadaPorId || ''].filter(Boolean));
      for (const id of recipients) {
        if (!getAllServerUsers().some((u) => u.id === id && u.active)) continue;
        pushFreightNotification({
          recipientId: id,
          title: `Documentos emitidos — liberar viagem ${f.protocol}`,
          subtitle: `CT-e ${em.docs.CTE.numero || '(dispensado)'} • MDF-e ${em.docs.MDFE.numero || '(dispensado)'} • CIOT ${em.docs.CIOT.numero || '(dispensado)'} • RPA ${em.docs.RPA?.status === 'EMITIDO' ? (em.docs.RPA.origem === 'SISTEMA' ? 'do sistema' : `nº ${em.docs.RPA.numero}`) : '(dispensado)'}. Baixe os documentos no MONITORA 2XR, envie ao motorista e avance para "Em transporte".`,
          dotColor: 'blue',
          targetSection: 'monitora_2xr',
          targetId: f.id,
          dedupeKey: `emissao-ok:${f.id}:${em.concluidaEmIso}`,
        });
      }
    }
  };

  // Leitura automática do arquivo anexado: número, série, chave (e valor da carga no CT-e).
  // Só lê e devolve os dados: quem confirma a emissão continua sendo a pessoa da Emissão.
  app.post('/api/emissao/:id/ler-documento', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canOperateEmission(user)) {
      res.status(403).json({ error: 'Sem permissão para a Emissão de Documentos.' });
      return;
    }
    const freight = freightsIndex.get(String(req.params.id)) as UnifiedFreightRecord | undefined;
    if (!freight?.emissaoDocumentos) {
      res.status(404).json({ error: 'Frete não está na fila da Emissão.' });
      return;
    }
    const doc = String(req.body?.doc || '') as EmissionDocType;
    const dataUrl = String(req.body?.dataUrl || '');
    if (!EMISSION_DOC_TYPES.includes(doc) || !dataUrl) {
      res.status(400).json({ error: 'Documento ou arquivo inválido.' });
      return;
    }
    const leitura = await lerDocumentoFiscal(doc, String(req.body?.fileName || ''), dataUrl);
    res.json({ ...leitura, conferencia: leitura.ok ? conferirComFrete(doc, leitura.campos, freight) : [] });
  });

  // Emitir, dispensar ou reabrir um documento
  app.post('/api/emissao/:id/documento', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canOperateEmission(user)) {
      res.status(403).json({ error: 'Sem permissão para a Emissão de Documentos.' });
      return;
    }
    const freight = freightsIndex.get(String(req.params.id)) as UnifiedFreightRecord | undefined;
    const e = freight?.emissaoDocumentos;
    if (!freight || !e) {
      res.status(404).json({ error: 'Frete não está na fila da Emissão.' });
      return;
    }
    if (freight.situacaoOperacional === 'CANCELADO' || freight.situacaoOperacional === 'CONCLUIDO') {
      res.status(409).json({ error: 'Frete encerrado: documentos não podem mais ser alterados aqui.' });
      return;
    }
    if (e.responsavelId && e.responsavelId !== user.id && user.accessLevel !== 'ADMINISTRADOR') {
      res.status(409).json({ error: `Em tratamento por ${e.responsavelNome || 'outra pessoa'}. Só ela pode alterar os documentos deste frete.`, code: 'EMISSION_LOCKED' });
      return;
    }
    const doc = String(req.body?.doc || '') as EmissionDocType;
    const acao = String(req.body?.acao || '');
    if (!EMISSION_DOC_TYPES.includes(doc) || !['EMITIR', 'DISPENSAR', 'REABRIR'].includes(acao)) {
      res.status(400).json({ error: 'Documento ou ação inválida.' });
      return;
    }
    const label = EMISSION_DOC_LABEL[doc];
    const sp = formatSaoPauloDateTime();
    let summary = '';
    if (acao === 'EMITIR') {
      const numero = String(req.body?.numero || '').trim();
      const serie = String(req.body?.serie || '').trim();
      const chave = String(req.body?.chave || '').replace(/\D/g, '');
      const err = validateEmissionInput(doc, { numero, serie, chave });
      if (err) {
        res.status(400).json({ error: err });
        return;
      }
      e.docs[doc] = {
        status: 'EMITIDO',
        numero,
        serie: serie || undefined,
        chave: chave || undefined,
        origem: doc === 'RPA' ? (req.body?.origem === 'SISTEMA' ? 'SISTEMA' : 'ARQUIVO') : undefined,
        emitidoEmIso: sp.iso,
        emitidoEmFormatado: sp.formatted,
        emitidoPorId: user.id,
        emitidoPorNome: user.name,
      };
      // O CT-e também alimenta o controle fiscal que o Financeiro e os filtros já usam
      if (doc === 'CTE') {
        freight.cteControle = {
          ...(freight.cteControle || { statusFiscal: 'PENDENTE' }),
          numero,
          serie: serie || freight.cteControle?.serie,
          chaveAcesso44: chave || freight.cteControle?.chaveAcesso44,
          dataEmissaoIso: sp.iso.slice(0, 10),
          statusFiscal: freight.cteControle?.statusFiscal && freight.cteControle.statusFiscal !== 'PENDENTE' ? freight.cteControle.statusFiscal : 'VINCULADO',
          ultimaAtualizacaoEm: sp.formatted,
          atualizadoPorId: user.id,
          atualizadoPorNome: user.name,
        };
      }
      summary = `${label} nº ${numero}${serie ? ` série ${serie}` : ''} emitido por ${user.name}.`;
      // Valor da carga do CT-e (soma das notas): confere com o valor da mercadoria da proposta
      const valorCarga = Math.round(Number(req.body?.valorCargaCentavos) || 0);
      if (doc === 'CTE' && valorCarga > 0) {
        freight.valorNotaFiscalCentavos = valorCarga;
        const div = applyMerchandiseCheck(freight, valorCarga, 'EMISSAO', user, { pushFreightNotification, getAllServerUsers });
        if (div) summary += ` ${div}`;
      }
    } else if (acao === 'DISPENSAR') {
      const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
      if (motivo.length < 5) {
        res.status(400).json({ error: 'Informe o motivo da dispensa (mínimo 5 caracteres).' });
        return;
      }
      e.docs[doc] = { status: 'DISPENSADO', motivo, emitidoEmIso: sp.iso, emitidoEmFormatado: sp.formatted, emitidoPorId: user.id, emitidoPorNome: user.name };
      summary = `${label} dispensado por ${user.name}. Motivo: ${motivo}.`;
    } else {
      if (freight.situacaoMonitoramento !== 'AGUARDANDO_EMISSAO') {
        res.status(409).json({ error: 'A viagem já foi liberada: não é possível reabrir o documento.' });
        return;
      }
      e.docs[doc] = { status: 'PENDENTE' };
      // Substituição: o arquivo antigo sai dos documentos da viagem (fica no frete como "substituído", para auditoria)
      for (const a of getOrCreateSubDoc(freight.id).anexos || []) {
        if (a.category !== doc) continue;
        a.category = 'OUTRO';
        a.label = `Substituído — ${a.label || a.fileName}`;
      }
      e.concluidaEmIso = undefined;
      e.concluidaEmFormatado = undefined;
      e.concluidaPorNome = undefined;
      summary = `${label} reaberto para substituição por ${user.name} (o arquivo anterior saiu dos documentos da viagem).`;
    }
    commitDocChange(freight, user, summary, sp);

    // Viagem consolidada: um MDF-e só para a viagem inteira (o manifesto agrupa os CT-es)
    const aplicadoEm: string[] = [];
    if (doc === 'MDFE' && acao === 'EMITIR' && freight.viagemId) {
      const mdfe = e.docs.MDFE;
      for (const sib of freightsIndex.values() as Iterable<UnifiedFreightRecord>) {
        if (sib.id === freight.id || sib.viagemId !== freight.viagemId) continue;
        const se = sib.emissaoDocumentos;
        if (!se || sib.situacaoMonitoramento !== 'AGUARDANDO_EMISSAO' || se.docs.MDFE.status !== 'PENDENTE') continue;
        se.docs.MDFE = { ...mdfe };
        if (!se.responsavelId) {
          se.responsavelId = user.id;
          se.responsavelNome = user.name;
        }
        commitDocChange(sib, user, `MDF-e único da viagem ${freight.viagemProtocolo}: nº ${mdfe.numero} aplicado (emitido no frete ${freight.protocol}) por ${user.name}.`, sp);
        aplicadoEm.push(sib.protocol);
      }
    }
    res.json({ ok: true, row: rowOf(freight), mdfeAplicadoEm: aplicadoEm });
  });
}
