import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

test('Chat: notificação por mensagem, apagar mensagem e excluir conversa', async () => {
  process.env.RODOVAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-actions-'));
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const { registerDirectMessages } = await import('../src/server/directMessages');
  const user = (id: string, name: string) => ({
    id,
    name,
    accessProfile: 'EXPEDICAO',
    department: 'Logística',
    roleTitle: 'Expedição',
    accessLevel: 'FUNCIONARIO',
    active: true,
    approvalStatus: 'APROVADO',
    email: '',
    avatar: '',
  });
  const users: any[] = [user('ana', 'Ana'), user('bia', 'Bia')];
  const auth = (req: any, _res: any, next: any) => {
    req.sessionUser = users.find((u) => u.id === req.headers['x-user']);
    next();
  };
  const app = express();
  app.use(express.json());
  registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  registerDirectMessages(app, auth, () => users);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  const call = async (u: string, p: string, method = 'GET', body?: any) => {
    const r = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-user': u },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: (await r.json()) as any };
  };
  const dmNotifs = async (u: string) =>
    ((await call(u, '/api/meus-fretes/notifications')).data.notifications || []).filter(
      (n: any) => n.type === 'mensagem'
    );

  try {
    // Ana envia duas mensagens para Bia -> Bia recebe uma notificação por mensagem
    const m1 = await call('ana', '/api/mensagens/com/bia', 'POST', { texto: 'Oi Bia, tudo certo com o RDV-011?', chave: 'k1' });
    assert.equal(m1.status, 201);
    const m2 = await call('ana', '/api/mensagens/com/bia', 'POST', { texto: 'Me avisa quando sair.', chave: 'k2' });
    assert.equal(m2.status, 201);
    let notifs = await dmNotifs('bia');
    assert.equal(notifs.length, 2, 'uma notificação por mensagem');
    assert.equal(notifs[0].targetSection, 'mensagens');
    assert.equal(notifs[0].targetId, 'ana');
    assert.match(notifs[0].title, /Nova mensagem de Ana/);
    assert.equal((await dmNotifs('ana')).length, 0, 'quem envia não é notificado');

    // Bia abre a conversa (marca como lida) -> notificações ficam lidas
    await call('bia', '/api/mensagens/com/ana/lidas', 'POST', {});
    notifs = await dmNotifs('bia');
    assert.ok(notifs.every((n: any) => n.read), 'notificações marcadas como lidas ao abrir a conversa');

    // Só quem enviou apaga a mensagem; os dois veem "apagada"
    const msgId = m1.data.message.id;
    assert.equal((await call('bia', `/api/mensagens/com/ana/mensagens/${msgId}`, 'DELETE')).status, 403);
    const del = await call('ana', `/api/mensagens/com/bia/mensagens/${msgId}`, 'DELETE');
    assert.equal(del.status, 200);
    const biaThread = await call('bia', '/api/mensagens/com/ana');
    const deleted = biaThread.data.messages.find((m: any) => m.id === msgId);
    assert.ok(deleted.deletedAtIso);
    assert.equal(deleted.text, '', 'texto removido');

    // Bia exclui a conversa: some só para ela; Ana continua vendo
    const clear = await call('bia', '/api/mensagens/com/ana', 'DELETE');
    assert.equal(clear.status, 200);
    assert.equal((await call('bia', '/api/mensagens/com/ana')).data.messages.length, 0);
    assert.ok(!(await call('bia', '/api/mensagens/conversas')).data.conversations.some((c: any) => c.other.id === 'ana'));
    assert.equal((await call('ana', '/api/mensagens/com/bia')).data.messages.length, 2);

    // Mensagem nova depois de excluir: a conversa volta para Bia só com a nova
    await new Promise((r) => setTimeout(r, 5));
    await call('ana', '/api/mensagens/com/bia', 'POST', { texto: 'Saiu agora!', chave: 'k3' });
    const back = await call('bia', '/api/mensagens/com/ana');
    assert.equal(back.data.messages.length, 1);
    assert.equal(back.data.messages[0].text, 'Saiu agora!');

    // Anexos: PDF e mensagem de voz (sem texto)
    const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nteste de anexo\n%%EOF').toString('base64');
    const sentPdf = await call('ana', '/api/mensagens/com/bia', 'POST', { texto: 'Segue o CT-e', chave: 'k4', anexo: { dataUrl: pdf, fileName: 'cte.pdf' } });
    assert.equal(sentPdf.status, 201, JSON.stringify(sentPdf.data));
    assert.equal(sentPdf.data.message.attachment.kind, 'arquivo');
    const webm = 'data:audio/webm;base64,' + Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]).toString('base64');
    const sentVoice = await call('ana', '/api/mensagens/com/bia', 'POST', { texto: '', chave: 'k5', anexo: { dataUrl: webm, fileName: 'mensagem-de-voz.webm', voz: true, duracaoSeg: 7 } });
    assert.equal(sentVoice.status, 201, JSON.stringify(sentVoice.data));
    assert.equal(sentVoice.data.message.attachment.kind, 'audio');
    assert.equal(sentVoice.data.message.attachment.durationSec, 7);
    const convs = (await call('bia', '/api/mensagens/conversas')).data.conversations;
    assert.equal(convs.find((c: any) => c.other.id === 'ana').lastMessage.text, 'Mensagem de voz');

    // Página da web disfarçada de PDF é recusada
    const fake = 'data:application/pdf;base64,' + Buffer.from('<!doctype html><html><script>x</script></html>').toString('base64');
    assert.equal((await call('ana', '/api/mensagens/com/bia', 'POST', { texto: 'x', chave: 'k6', anexo: { dataUrl: fake, fileName: 'x.pdf' } })).status, 400);

    // Download: participantes conseguem; terceiros não
    users.push(user('caio', 'Caio'));
    const attId = sentPdf.data.message.attachment.id;
    const dl = await fetch(`${base}/api/mensagens/anexos/${attId}`, { headers: { 'x-user': 'bia' } });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/pdf');
    assert.ok((await dl.text()).startsWith('%PDF'));
    assert.equal((await fetch(`${base}/api/mensagens/anexos/${attId}`, { headers: { 'x-user': 'caio' } })).status, 404);

    // Apagar a mensagem remove o arquivo
    await call('ana', `/api/mensagens/com/bia/mensagens/${sentPdf.data.message.id}`, 'DELETE');
    assert.equal((await fetch(`${base}/api/mensagens/anexos/${attId}`, { headers: { 'x-user': 'bia' } })).status, 404);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
