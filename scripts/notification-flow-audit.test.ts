// Auditoria do fluxo completo e dos avisos: Comercial → Expedição → Monitoramento → Emissão →
// Monitoramento → Entrega → Baixa (Emissão) → Financeiro. Em cada passo confere quem foi avisado.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

test('Auditoria: fluxo completo e avisos de cada setor', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-audit-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any, department: string): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile });
  const users = [user('com', 'COMERCIAL', 'Comercial'), user('exp', 'EXPEDICAO', 'Expedição'), user('exp2', 'EXPEDICAO', 'Expedição'), user('mon', 'MONITORAMENTO', 'Monitoramento'), user('emi', 'EMISSAO', 'Emissão de Documentos'), user('fin', 'FINANCEIRO', 'Financeiro')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  const { registerPaymentReceiptRoutes } = await import('../src/server/paymentReceiptsEngine');
  registerPaymentReceiptRoutes(app, auth, () => {});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any, method = 'POST') => {
    const r = await fetch(base + p, { method: body ? method : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'k' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any, step: string) => { assert.ok(r.status < 300, `${step}: ${JSON.stringify(r.body)}`); return r.body; };
  const seen = new Map<string, Set<string>>();
  const report: string[] = [];
  /** Avisos novos de cada pessoa desde o passo anterior. */
  const novos = async (step: string, fid: string) => {
    const got: Record<string, string[]> = {};
    for (const u of users) {
      const list = ok(await call(u.id, '/api/meus-fretes/notifications'), 'avisos').notifications.filter((n: any) => n.targetId === fid);
      const s = seen.get(u.id) || new Set();
      const fresh = list.filter((n: any) => !s.has(n.id));
      fresh.forEach((n: any) => s.add(n.id));
      seen.set(u.id, s);
      if (fresh.length) got[u.id] = fresh.map((n: any) => `${n.title} → ${n.targetSection}`);
    }
    report.push(`\n■ ${step}`);
    for (const [k, v] of Object.entries(got)) for (const t of v) report.push(`   ${k.padEnd(4)} ${t}`);
    if (!Object.keys(got).length) report.push('   (ninguém avisado)');
    return got;
  };
  const expectTo = (got: Record<string, string[]>, who: string[], step: string) => {
    for (const w of who) assert.ok(got[w]?.length, `${step}: ${w} deveria ser avisado. Avisos: ${JSON.stringify(got)}`);
  };
  try {
    const f = ok(await call('com', '/api/meus-fretes', { cliente: 'Cliente Auditoria', clienteCnpj: '11.222.333/0001-81', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Carga', valorCobradoClienteCentavos: 1000000, pesoKg: 100, volumes: 1, veiculoNecessario: 'Truck', modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO', confirmAndSendToExpedicao: true }), 'criar').freight;
    const fid = f.id;
    expectTo(await novos('1. Comercial cria e envia para a Expedição', fid), ['exp', 'exp2'], '1');

    ok(await call('exp', `/api/meus-fretes/${fid}/claim`, {}), 'assumir');
    expectTo(await novos('2. Expedição assume', fid), ['com'], '2');

    ok(await call('exp', `/api/meus-fretes/${fid}/operational`, { motoristaNome: 'Motorista', motoristaCpf: '52998224725', motoristaTelefone: '71987654321', transportadorNome: 'Transportes Teste', placaVeiculo: 'ABC1D23', valorContratadoCentavos: 600000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Conferidas', checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true } }, 'PUT'), 'operacional');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: PNG }), 'cnh');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: PNG }), 'video');
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight;
      ok(await call('exp', `/api/meus-fretes/${fid}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }), action);
    }
    expectTo(await novos('3. Expedição libera para o Monitoramento', fid), ['mon', 'com'], '3');

    const adv = async (targetStage: string, extra: any = {}) => ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage, ...extra }), targetStage);
    await adv('EM_DESLOCAMENTO_COLETA');
    await novos('4. Monitoramento: indo para a coleta', fid);
    ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: 'Av. Industrial, 200, Recife - PE' }), 'endereco');
    await adv('NO_LOCAL_COLETA');
    await novos('5. Monitoramento: chegou na coleta', fid);
    ok(await call('mon', `/api/meus-fretes/${fid}/attachments`, { category: 'NOTA_FISCAL', label: 'NF-e 41000', fileName: 'nf-41000.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nNota fiscal de teste\n%%EOF').toString('base64') }), 'nota fiscal');
    await adv('AGUARDANDO_EMISSAO', { notasFiscais: 'NF-e 41000' });
    expectTo(await novos('6. Carregado: aguardando documentos', fid), ['emi', 'com'], '6');

    ok(await call('emi', `/api/emissao/${fid}/assumir`, {}), 'assumir emissão');
    await novos('7. Emissão assume', fid);
    const digits = (n: number, s: number) => Array.from({ length: n }, (_, i) => String((i * 7 + s) % 10)).join('');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'CTE', acao: 'EMITIR', numero: '5600', serie: '1', chave: digits(44, 1) }), 'cte');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'MDFE', acao: 'EMITIR', numero: '320', serie: '1', chave: digits(44, 2) }), 'mdfe');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'CIOT', acao: 'EMITIR', numero: `${digits(12, 3)}/${digits(4, 4)}` }), 'ciot');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'RPA', acao: 'EMITIR', numero: 'SISTEMA', origem: 'SISTEMA' }), 'rpa');
    expectTo(await novos('8. Emissão emite CT-e, MDF-e e CIOT', fid), ['mon'], '8');

    await adv('CARREGADO_EM_TRANSPORTE', { ultimaLocalizacaoInformada: 'BR-101' });
    expectTo(await novos('9. Monitoramento libera a viagem (em transporte)', fid), ['com'], '9');
    await adv('NO_LOCAL_ENTREGA');
    expectTo(await novos('10. No local de entrega', fid), ['com'], '10');
    await adv('ENTREGUE');
    expectTo(await novos('11. Entregue', fid), ['com', 'emi'], '11');

    const att = ok(await call('mon', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_ENTREGA', label: 'Canhoto', fileName: 'canhoto.pdf', dataUrl: PDF }), 'canhoto');
    ok(await call('mon', `/api/meus-fretes/${fid}/attachments/${att.attachment.id}/verify`, {}), 'verificar');
    await adv('FINALIZADO');
    expectTo(await novos('12. Finalizado (canhoto conferido)', fid), ['com'], '12');

    ok(await call('emi', `/api/emissao/${fid}/baixa`, { observacao: 'MDF-e encerrado' }), 'baixa');
    expectTo(await novos('13. Emissão encerra MDF-e e dá baixa no CT-e', fid), ['mon', 'com', 'fin'], '13');

    const fin = ok(await call('fin', '/api/pagamentos/fretes'), 'financeiro').freights.find((x: any) => x.id === fid);
    assert.ok(fin, 'frete chega ao Financeiro');
    report.push(`\n■ 14. Financeiro vê o frete: ${fin ? 'sim' : 'NÃO'}`);
    fs.writeFileSync(path.join(process.env.AUDIT_OUT || root, 'auditoria-avisos.txt'), report.join('\n'));
    console.log(report.join('\n'));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
