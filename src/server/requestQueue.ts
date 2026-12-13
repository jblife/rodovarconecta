import fs from 'node:fs';
import { pruneModuleNotifications } from './notificationPrune.ts';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { Employee, InternalRequest, RequestAttachment, RequestStatus } from '../types/index.ts';
import { hasPagePermission, shouldUserReceiveNotification } from '../lib/permissions.ts';
import { resolveDataRoot } from './dataRoot.ts';
import { persistStateSnapshotToNeon, persistRequestToNeon, deleteRequestFromNeon, persistSystemAssetToNeon, getSystemAssetFromNeon, flushPendingNeonWrites } from '../../neon.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';

const DESTINATIONS = ['Recursos Humanos', 'Administrativo', 'Financeiro'];
const STATUSES: RequestStatus[] = ['Aberta', 'Em análise', 'Em andamento', 'Aguardando funcionário', 'Concluída', 'Cancelada'];
const terminal = (r: InternalRequest) => ['Concluída', 'Cancelada'].includes(r.status);
interface QueueNotification { id: string; recipientId: string; targetId: string; title: string; read: boolean; dismissed?: boolean; createdAtIso: string }
interface QueueState { requests: InternalRequest[]; notifications: QueueNotification[]; keys: Record<string, string> }

let activeQueueState: QueueState | null = null;
export function hydrateRequestQueueFromPayload(payload: any): void {
  if (!activeQueueState || !payload || typeof payload !== 'object') return;
  if (Array.isArray(payload.requests)) activeQueueState.requests = payload.requests;
  if (Array.isArray(payload.notifications)) activeQueueState.notifications = payload.notifications;
  if (payload.keys && typeof payload.keys === 'object') activeQueueState.keys = payload.keys;
}

/** Chamados do RH ainda em aberto (para o resumo do fluxo entre setores). */
export function countOpenRhRequests(): number {
  if (!activeQueueState) return 0;
  return activeQueueState.requests.filter((r) => r.targetDepartment === 'Recursos Humanos' && !terminal(r)).length;
}

export function canHandleRequest(u: Employee, r: InternalRequest): boolean {
  return u.active && u.approvalStatus === 'APROVADO' && (u.accessLevel === 'ADMINISTRADOR' ||
    u.accessProfile === 'RH' ||
    (u.accessProfile === 'FINANCEIRO' && r.targetDepartment === 'Financeiro'));
}

export function registerRequestQueue(app: Express, guard: any, users: () => Employee[], initial: InternalRequest[] = []) {
  const directory = path.join(resolveDataRoot(), 'data');
  const file = path.join(directory, 'requests-server.json');
  const attachmentsDir = path.join(directory, 'request-attachments');
  const state: QueueState = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) :
    { requests: structuredClone(initial), notifications: [], keys: {} };
  activeQueueState = state;
  const notifIds = new Set<string>(state.notifications.map((n: any) => n.id));
  const save = (skipNeon = false) => {
    const pruned = pruneModuleNotifications(state.notifications as any[]);
    if (pruned !== state.notifications) { state.notifications = pruned as any; notifIds.clear(); for (const n of state.notifications) notifIds.add(n.id); }
    try {
      scheduleJsonFileWrite(file, () => state);
    } catch (err) {
      console.warn('requestQueue local save notice:', (err as Error).message);
    }
    if (!skipNeon) {
      void persistStateSnapshotToNeon('rodovar-requests-state', state);
    }
  };
  const visible = (u: Employee, r: InternalRequest) => r.requesterId === u.id || canHandleRequest(u, r);
  const notify = (r: InternalRequest, recipientId: string, title: string, eventId: string) => {
    const id = `${eventId}:${recipientId}`;
    if (notifIds.has(id)) return;
    notifIds.add(id);
    state.notifications.push({ id, recipientId, targetId: r.id, title, read: false, createdAtIso: new Date().toISOString() });
  };
  const history = (r: InternalRequest, u: Employee, action: string, note?: string) => {
    const id = crypto.randomUUID();
    r.history.push({ id, timestamp: new Date().toISOString(), actorName: u.name, action, ...(note ? { note } : {}) });
    return id;
  };
  const attachmentPayload = (input: any): { name: string; mimeType: string; bytes: Buffer } | undefined => {
    if (!input) return;
    if (typeof input.dataUrl !== 'string' || typeof input.name !== 'string') throw Error('Anexo inválido.');
    const match = /^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(input.dataUrl);
    if (!match) throw Error('Envie PDF, PNG ou JPEG.');
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length < 8 || bytes.length > 5 * 1024 * 1024) throw Error('O anexo deve ter até 5 MB.');
    const valid = match[1] === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-' :
      match[1] === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!valid) throw Error('O conteúdo do arquivo não corresponde ao formato informado.');
    return { name: input.name.replace(/[\r\n<>"/\\]/g, '_').slice(0, 160), mimeType: match[1], bytes };
  };
  const addAttachment = (r: InternalRequest, u: Employee, parsed: ReturnType<typeof attachmentPayload>) => {
    if (!parsed) return;
    fs.mkdirSync(attachmentsDir, { recursive: true });
    const attachment: RequestAttachment = { id: crypto.randomUUID(), name: parsed.name, mimeType: parsed.mimeType, size: parsed.bytes.length, uploadedById: u.id, createdAtIso: new Date().toISOString() };
    fs.writeFileSync(path.join(attachmentsDir, attachment.id), parsed.bytes);
    void persistSystemAssetToNeon({
      id: attachment.id,
      slot: 'request-attachment',
      mimeType: parsed.mimeType,
      dataBase64: parsed.bytes.toString('base64'),
    });
    (r.attachments ||= []).push(attachment);
    r.attachmentName ||= attachment.name;
  };
  const fail = (res: any, message: string, status = 400) => res.status(status).json({ error: message });
  if (!fs.existsSync(file)) save(true);

  // Equipe ativa do RH/Financeiro em cache (empresas grandes: evita varrer todas as contas a cada abertura)
  let teamCache: { at: number; len: number; rh: any[]; financeCount: number } | null = null;
  const getTeams = () => {
    const all = users();
    if (teamCache && teamCache.len === all.length && Date.now() - teamCache.at < 20_000) return teamCache;
    const active = all.filter(person => person.active && person.approvalStatus === 'APROVADO');
    teamCache = { at: Date.now(), len: all.length, rh: active.filter(person => person.accessProfile === 'RH'), financeCount: active.filter(person => person.accessProfile === 'FINANCEIRO').length };
    return teamCache;
  };
  app.get('/api/requests', guard, (req: any, res) => {
    const u = req.sessionUser;
    if (!hasPagePermission(u, 'solicitacoes')) return fail(res, 'Sem acesso à fila.', 403);
    res.setHeader('Cache-Control', 'no-store');
    const teams = getTeams();
    // Atendentes do RH: só quem o usuário precisa ver (RH vê a equipe até 300; os demais, só quem já atende suas solicitações)
    const rhAll = teams.rh;
    const assignedIds = new Set(state.requests.filter(r => visible(u, r)).map((r: any) => r.assignedToId || r.assigneeId).filter(Boolean));
    const handlerList = (u.accessProfile === 'RH' || u.accessLevel === 'ADMINISTRADOR') ? rhAll.slice(0, 300) : rhAll.filter(p => assignedIds.has(p.id)).slice(0, 50);
    for (const p of rhAll) if (assignedIds.has(p.id) && !handlerList.includes(p)) handlerList.push(p);
    res.json({ handlers: handlerList.map(person => ({id:person.id,name:person.name})), requests: state.requests.filter(r => visible(u, r)), notifications: state.notifications.filter(n => n.recipientId === u.id && !n.dismissed && shouldUserReceiveNotification(u, { type: 'solicitacao', targetSection: 'solicitacoes', title: n.title })), routing: {
      rhActive: teams.rh.length,
      financeActive: teams.financeCount,
    } });
  });
  app.post('/api/requests', guard, async (req: any, res) => {
    const u = req.sessionUser;
    if (!hasPagePermission(u, 'solicitacoes')) return fail(res, 'Sem acesso.', 403);
    const { subject, description, targetDepartment, priority, attachment } = req.body || {};
    const key = String(req.headers['x-idempotency-key'] || (req.body && req.body.idempotencyKey) || `auto-${Date.now()}`);
    if (key.length > 160) return fail(res, 'Identificador de envio obrigatório.');
    const composite = u.id + ':' + key;
    if (state.keys[composite]) return res.json({ request: state.requests.find(r => r.id === state.keys[composite]) });
    if (!DESTINATIONS.includes(targetDepartment) || typeof subject !== 'string' || !subject.trim() || subject.length > 200 || typeof description !== 'string' || !description.trim() || description.length > 3000) return fail(res, 'Preencha destino, assunto e descrição.');
    let parsed: ReturnType<typeof attachmentPayload>;
    try { parsed = attachmentPayload(attachment); } catch (e) { return fail(res, (e as Error).message); }
    const id = crypto.randomUUID(), now = new Date(), due = new Date(now.getTime() + 48 * 3600000).toISOString();
    const maxProtocol = state.requests.reduce((max, r) => Math.max(max, /^#\d+$/.test(r.protocol) ? Number(r.protocol.slice(1)) : 0), 1025);
    const record: InternalRequest = { id, protocol: '#' + (maxProtocol + 1), requesterId: u.id, requesterName: u.name, requesterDepartment: u.department, targetDepartment, subject: subject.trim(), description: description.trim(), priority: ['Baixa', 'Média', 'Alta', 'Urgente'].includes(priority) ? priority : 'Média', status: 'Aberta', createdAtIso: now.toISOString(), originalDueAtIso: due, currentDueAtIso: due, history: [] };
    history(record, u, 'Solicitação aberta', 'Prazo inicial de 48 horas corridas.');
    addAttachment(record, u, parsed);
    state.requests.unshift(record); state.keys[composite] = id;
    for (const recipient of users().filter(r => r.active && r.approvalStatus === 'APROVADO' && hasPagePermission(r, 'solicitacoes') && (targetDepartment === 'Financeiro' ? r.accessProfile === 'FINANCEIRO' : r.accessProfile === 'RH'))) notify(record, recipient.id, 'Nova solicitação ' + record.protocol, id);
    save(); void persistRequestToNeon(record); await flushPendingNeonWrites(); res.status(201).json({ request: record });
  });
  app.get('/api/requests/:id/attachments/:attachmentId', guard, async (req: any, res) => {
    const u = req.sessionUser, r = state.requests.find(r => r.id === req.params.id);
    if (!hasPagePermission(u, 'solicitacoes') || !r || !visible(u, r)) return fail(res, 'Arquivo não encontrado.', 404);
    const attachment = r.attachments?.find(a => a.id === req.params.attachmentId);
    if (!attachment) return fail(res, 'Arquivo não encontrado.', 404);
    const storedPath = path.join(attachmentsDir, attachment.id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', attachment.mimeType);
    if (fs.existsSync(storedPath)) {
      return res.attachment(attachment.name).sendFile(storedPath);
    }
    const neonAsset = await getSystemAssetFromNeon(attachment.id);
    if (neonAsset) {
      try {
        fs.mkdirSync(attachmentsDir, { recursive: true });
        fs.writeFileSync(storedPath, neonAsset.buffer);
      } catch {}
      return res.attachment(attachment.name).send(neonAsset.buffer);
    }
    return fail(res, 'Arquivo indisponível no servidor.', 404);
  });
  app.post('/api/requests/notifications/read-all', guard, async (req: any, res) => {
    const u = req.sessionUser;
    if (!hasPagePermission(u, 'solicitacoes')) return fail(res, 'Sem acesso à fila.', 403);
    let changed = false;
    for (const n of state.notifications) {
      if (n.recipientId === u.id && !n.read) {
        n.read = true;
        changed = true;
      }
    }
    if (changed) {
      save();
      await flushPendingNeonWrites();
    }
    res.json({ ok: true });
  });

  app.post('/api/requests/:id/:action', guard, async (req: any, res) => {
    const u = req.sessionUser, r = state.requests.find(r => r.id === req.params.id);
    if (!hasPagePermission(u, 'solicitacoes') || !r || !visible(u, r)) return fail(res, 'Solicitação não encontrada.', 404);
    const action = req.params.action, isHandler = canHandleRequest(u, r), assigned = r.assignedToId === u.id;
    const actionKey = String(req.headers['x-idempotency-key'] || '');
    if (actionKey.length > 160) return fail(res, 'Identificador de envio inválido.');
    const composite = [u.id, r.id, action, actionKey].join(':');
    if (actionKey && state.keys[composite]) return res.json({ request: r });
    if (action === 'read') {
      const targetNotifId = typeof req.body?.notificationId === 'string' ? req.body.notificationId.replace(/^queue:/, '') : '';
      for (const n of state.notifications) {
        if (n.targetId === r.id && n.recipientId === u.id && (!targetNotifId || n.id === targetNotifId)) {
          n.read = true;
          if (req.body?.dismiss) n.dismissed = true;
        }
      }
      save(); await flushPendingNeonWrites(); return res.json({ request: r });
    }
    if (terminal(r)) return fail(res, 'Protocolo encerrado. O histórico permanece disponível.', 409);
    if (action === 'assign') {
      if (!(u.accessProfile === 'RH' || u.accessLevel === 'ADMINISTRADOR')) return fail(res, 'Atribuição não autorizada.', 403);
      if (r.assignedToId && !assigned && u.accessLevel !== 'ADMINISTRADOR') return fail(res, 'Somente a responsável atual pode transferir.', 409);
      const target = users().find(person => person.id === req.body?.assignedToId && person.accessProfile === 'RH' && canHandleRequest(person,r));
      if (!target) return fail(res, 'Responsável RH inválida.', 400);
      r.assignedToId=target.id; r.assignedToName=target.name;
      if(r.status==='Aberta')r.status='Em análise';
      const event=history(r,u,'Atendimento atribuído a '+target.name);
      notify(r,target.id,'Atendimento atribuído: '+r.protocol,event);
    } else if (action === 'claim') {
      if (!isHandler) return fail(res, 'Somente o setor responsável pode assumir.', 403);
      // No await between checking the owner and persisting in this single Node process.
      if (r.assignedToId && !assigned) return fail(res, 'Atendimento já assumido por ' + r.assignedToName, 409);
      if (assigned) return res.json({ request: r });
      r.assignedToId = u.id; r.assignedToName = u.name;
      if (r.status === 'Aberta') r.status = 'Em análise';
      history(r, u, 'Atendimento assumido');
    } else if (action === 'response') {
      if (!(u.id === r.requesterId || (isHandler && assigned))) return fail(res, 'Apenas o solicitante e o responsável podem responder.', 403);
      const note = String(req.body?.note || '').trim();
      if (!note || note.length > 3000) return fail(res, 'Informe uma resposta de até 3.000 caracteres.');
      let parsed: ReturnType<typeof attachmentPayload>;
      try { parsed = attachmentPayload(req.body?.attachment); } catch (e) { return fail(res, (e as Error).message); }
      addAttachment(r, u, parsed);
      const event = history(r, u, 'Resposta no atendimento', note);
      const recipients = new Set([r.requesterId, r.assignedToId, ...users().filter(person => canHandleRequest(person, r) && person.accessProfile === 'RH').map(person => person.id)]);
      for (const uid of recipients) if (uid && uid !== u.id) notify(r, uid, 'Nova resposta em ' + r.protocol, event);
    } else {
      if (!isHandler || !assigned) return fail(res, 'Assuma o atendimento antes de atualizar.', 403);
      if (action === 'status') {
        if (!STATUSES.includes(req.body?.status)) return fail(res, 'Situação inválida.');
        if (r.status === req.body.status) return res.json({ request: r });
        r.status = req.body.status;
        if (terminal(r)) r.completedAtIso = new Date().toISOString();
        const event = history(r, u, 'Situação: ' + r.status, String(req.body?.note || '').trim().slice(0, 3000));
        notify(r, r.requesterId, r.protocol + ' — ' + r.status, event);
      } else if (action === 'extend') {
        const hours = Number(req.body?.hours), note = String(req.body?.note || '').trim();
        if (!Number.isInteger(hours) || hours < 1 || hours > 168 || note.length < 5 || note.length > 3000) return fail(res, 'Informe de 1 a 168 horas e uma justificativa.');
        r.currentDueAtIso = new Date(Date.parse(r.currentDueAtIso) + hours * 3600000).toISOString();
        const event = history(r, u, `Prazo prorrogado em ${hours}h`, note);
        notify(r, r.requesterId, 'Prazo atualizado em ' + r.protocol, event);
      } else if (action === 'escalate') {
        const note = String(req.body?.note || '').trim();
        if (note.length < 5 || note.length > 3000) return fail(res, 'Informe o motivo do alerta.');
        if (r.escalatedToDiretoria) return res.json({ request: r });
        r.escalatedToDiretoria = true;
        history(r, u, 'Alerta registrado para revisão administrativa', note);
        for (const admin of users().filter(person => person.active && person.accessLevel === 'ADMINISTRADOR')) notify(r, admin.id, 'Revisão administrativa: ' + r.protocol, 'escalate:' + r.id);
      } else return fail(res, 'Ação inválida.', 404);
    }
    if (actionKey) state.keys[composite] = r.id;
    save(); void persistRequestToNeon(r); await flushPendingNeonWrites(); res.json({ request: r });
  });
  app.delete('/api/requests/:id', guard, async (req: any, res) => {
    const u = req.sessionUser;
    const idx = state.requests.findIndex(r => r.id === req.params.id);
    if (!hasPagePermission(u, 'solicitacoes') || idx < 0) return fail(res, 'Solicitação não encontrada.', 404);
    const r = state.requests[idx];
    if (!(r.requesterId === u.id || canHandleRequest(u, r))) {
      return fail(res, 'Permissão negada para excluir esta solicitação.', 403);
    }
    state.requests.splice(idx, 1);
    for (const att of (r.attachments || [])) {
      try {
        const safePath = path.join(attachmentsDir, path.basename(String(att.id)));
        if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
      } catch {}
    }
    state.notifications = state.notifications.filter(n => n.targetId !== r.id);
    save();
    void deleteRequestFromNeon(r.id);
    await flushPendingNeonWrites();
    res.json({ ok: true, deletedId: r.id });
  });
}

export function getRequestsSnapshot(u: Employee): InternalRequest[] {
  if (!activeQueueState || !hasPagePermission(u, 'solicitacoes')) return [];
  return activeQueueState.requests.filter((r) => r.requesterId === u.id || canHandleRequest(u, r));
}
