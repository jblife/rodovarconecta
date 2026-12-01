// Cadastro de motoristas (liberados, em análise e BLOQUEADOS).
// O frete é barrado automaticamente quando o CPF ou a placa pertencem a um motorista bloqueado.
import crypto from 'node:crypto';
import type { Express } from 'express';
import { hasMonitoringGrant, hasPagePermission, isManagerRole, resolveAccessProfileFromSector } from '../lib/permissions.ts';

export const normalizeDriverCpf = (value: string) => String(value || '').replace(/\D/g, '');
export const normalizePlate = (value: string) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const BLOCK_CATEGORIES = [
  'Roubo ou desvio de carga',
  'Avaria ou extravio de carga',
  'Documentação irregular',
  'Conduta ou comportamento',
  'Atrasos e descumprimento de prazo',
  'Fraude ou golpe',
  'Outro motivo',
];

/** Cadastrar, bloquear e desbloquear: Administrador, Diretoria, Gerentes e Monitoramento. */
export function canManageBlockedDrivers(u: any): boolean {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA') return true;
  const prof = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  return prof === 'DIRETORIA' || prof === 'MONITORAMENTO' || hasMonitoringGrant(u) || isManagerRole(u);
}

/** Procura bloqueio por CPF ou por qualquer placa informada. */
export function findBlockedDriver(drivers: any[], cpf?: string, plates: string[] = []) {
  const c = normalizeDriverCpf(cpf || '');
  const ps = plates.map(normalizePlate).filter((p) => p.length >= 6);
  return (
    drivers.find(
      (d) =>
        d.status === 'BLOQUEADO' &&
        ((c.length === 11 && d.cpf === c) || (ps.length > 0 && (d.plates || []).some((p: string) => ps.includes(normalizePlate(p)))))
    ) || null
  );
}

export function registerDrivers(app: Express, guard: any, _adminGuard: any, db: any, save: () => void) {
  db.drivers ||= [];
  db.driverAudit ||= [];
  const admin = (u: any) => u?.accessLevel === 'ADMINISTRADOR';
  const canView = (u: any) => admin(u) || hasPagePermission(u, 'motoristas_bloqueados') || ['COMERCIAL', 'EXPEDICAO'].includes(u?.accessProfile);
  const audit = (u: any, driver: any, action: string, note: string, publicEvent = false) => {
    const event = { id: crypto.randomUUID(), at: new Date().toISOString(), actorId: u.id, actorName: u.name, action, note, public: publicEvent };
    driver.history ||= [];
    driver.history.push(event);
    db.driverAudit.push({ ...event, driverId: driver.id });
  };
  const view = (d: any, u: any) => {
    if (canManageBlockedDrivers(u)) return d;
    return {
      id: d.id,
      name: d.name,
      cpf: '***.***.***-' + String(d.cpf || '').slice(-2),
      phone: d.phone,
      plates: d.plates || [],
      status: d.status,
      categoria: d.categoria || '',
      reason: d.status === 'BLOQUEADO' ? d.reason : '',
      blockedAt: d.blockedAt || '',
      blockedByName: d.blockedByName || '',
      highlight: d.highlight && d.status !== 'BLOQUEADO',
      avatar: d.avatar || '',
      history: (d.history || []).filter((h: any) => h.public === true).map((h: any) => ({ at: h.at, action: h.action })),
    };
  };
  const cleanAvatar = (raw: any) => {
    const s = String(raw || '');
    if (!s) return '';
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(s);
    if (!m) throw new Error('Foto inválida (use JPG, PNG ou WEBP).');
    if (Buffer.from(m[2], 'base64').length > 2 * 1024 * 1024) throw new Error('Foto acima de 2 MB.');
    return s;
  };

  app.get('/api/drivers', guard, (req: any, res) => {
    const u = req.sessionUser;
    if (!canView(u)) return res.status(403).json({ error: 'Consulta de motoristas não autorizada.' });
    const q = String(req.query.q || '').trim().toLowerCase();
    const cpf = normalizeDriverCpf(q);
    const plate = normalizePlate(q);
    const onlyBlocked = String(req.query.status || '') === 'BLOQUEADO';
    res.setHeader('Cache-Control', 'no-store');
    const list = db.drivers.filter(
      (d: any) =>
        (!onlyBlocked || d.status === 'BLOQUEADO') &&
        (!q ||
          d.name.toLowerCase().includes(q) ||
          (cpf.length >= 3 && (d.cpf.includes(cpf) || normalizeDriverCpf(d.phone).includes(cpf))) ||
          (plate.length >= 3 && (d.plates || []).some((p: string) => normalizePlate(p).includes(plate))))
    );
    res.json({
      canManage: canManageBlockedDrivers(u),
      categorias: BLOCK_CATEGORIES,
      metrics: {
        LIBERADO: db.drivers.filter((d: any) => d.status === 'LIBERADO').length,
        BLOQUEADO: db.drivers.filter((d: any) => d.status === 'BLOQUEADO').length,
        DESTAQUE: db.drivers.filter((d: any) => d.highlight && d.status !== 'BLOQUEADO').length,
        EM_ANALISE: db.drivers.filter((d: any) => d.status === 'EM_ANALISE').length,
      },
      drivers: list
        .sort((a: any, b: any) => Number(b.status === 'BLOQUEADO') - Number(a.status === 'BLOQUEADO') || String(b.blockedAt || '').localeCompare(String(a.blockedAt || '')))
        .map((d: any) => view(d, u)),
    });
  });

  // Verificação rápida usada no cadastro do frete (CPF e/ou placa)
  app.get('/api/drivers/verificar', guard, (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const plates = String(req.query.placa || '').split(/[,;\s]+/).filter(Boolean);
    const d = findBlockedDriver(db.drivers, String(req.query.cpf || ''), plates);
    if (!d) return res.json({ ok: true, blocked: false });
    res.json({ ok: true, blocked: true, driver: { name: d.name, categoria: d.categoria || '', reason: d.reason || '', blockedAt: d.blockedAt || '', blockedByName: d.blockedByName || '', plates: d.plates || [] } });
  });

  app.post('/api/drivers', guard, (req: any, res) => {
    const u = req.sessionUser;
    if (!canManageBlockedDrivers(u)) return res.status(403).json({ error: 'Somente Diretoria, Gerentes e Monitoramento cadastram motoristas.' });
    const b = req.body || {};
    const cpf = normalizeDriverCpf(b.cpf);
    if (!/^\d{11}$/.test(cpf) || !String(b.name || '').trim() || String(b.name).length > 160 || !['LIBERADO', 'BLOQUEADO', 'EM_ANALISE'].includes(b.status) || String(b.reason || '').trim().length < 5)
      return res.status(400).json({ error: 'Informe nome, CPF com 11 dígitos, situação e justificativa de pelo menos 5 caracteres.' });
    if (db.drivers.some((d: any) => d.cpf === cpf)) return res.status(409).json({ error: 'CPF já cadastrado. Consulte e revise o cadastro existente.' });
    let avatar = '';
    try {
      avatar = cleanAvatar(b.avatar);
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
    const nowIso = new Date().toISOString();
    const d: any = {
      id: crypto.randomUUID(),
      cpf,
      name: String(b.name).trim(),
      phone: String(b.phone || '').slice(0, 40),
      cnh: String(b.cnh || '').replace(/\D/g, '').slice(0, 15),
      plates: String(Array.isArray(b.plates) ? b.plates.join(',') : b.plates || '').split(/[,;\s]+/).filter(Boolean).slice(0, 10).map((v: string) => normalizePlate(v).slice(0, 10)),
      status: b.status,
      categoria: BLOCK_CATEGORIES.includes(b.categoria) ? b.categoria : b.status === 'BLOQUEADO' ? 'Outro motivo' : '',
      highlight: !!b.highlight,
      reason: String(b.reason).trim().slice(0, 3000),
      avatar,
      history: [],
      documents: [],
      createdAt: nowIso,
      createdByName: u.name,
      ...(b.status === 'BLOQUEADO' ? { blockedAt: nowIso, blockedByName: u.name } : {}),
    };
    audit(u, d, b.status === 'BLOQUEADO' ? 'CADASTRO_BLOQUEADO' : 'CADASTRO', d.reason, true);
    db.drivers.push(d);
    save();
    res.status(201).json({ driver: d });
  });

  app.post('/api/drivers/:id/action', guard, (req: any, res) => {
    const u = req.sessionUser;
    if (!canManageBlockedDrivers(u)) return res.status(403).json({ error: 'Somente Diretoria, Gerentes e Monitoramento alteram motoristas.' });
    const d = db.drivers.find((r: any) => r.id === req.params.id);
    const b = req.body || {};
    if (!d) return res.status(404).json({ error: 'Motorista não encontrado.' });
    if (String(b.reason || '').trim().length < 5 || String(b.reason).length > 3000) return res.status(400).json({ error: 'Justificativa obrigatória (5 a 3000 caracteres).' });
    if (!['BLOCK', 'UNBLOCK', 'HIGHLIGHT', 'REMOVE_HIGHLIGHT', 'REVIEW'].includes(b.action)) return res.status(400).json({ error: 'Ação inválida.' });
    if (b.action === 'UNBLOCK' && b.confirm !== true) return res.status(400).json({ error: 'Confirme o desbloqueio.' });
    const nowIso = new Date().toISOString();
    if (b.action === 'BLOCK') {
      d.status = 'BLOQUEADO';
      d.blockedAt = nowIso;
      d.blockedByName = u.name;
      if (BLOCK_CATEGORIES.includes(b.categoria)) d.categoria = b.categoria;
    }
    if (b.action === 'UNBLOCK') {
      d.status = 'LIBERADO';
      d.unblockedAt = nowIso;
      d.unblockedByName = u.name;
    }
    if (b.action === 'HIGHLIGHT') d.highlight = true;
    if (b.action === 'REMOVE_HIGHLIGHT') d.highlight = false;
    if (b.action === 'REVIEW') {
      if (b.name) d.name = String(b.name).trim().slice(0, 160);
      if (b.phone !== undefined) d.phone = String(b.phone).slice(0, 40);
      if (b.plates !== undefined) d.plates = String(Array.isArray(b.plates) ? b.plates.join(',') : b.plates).split(/[,;\s]+/).filter(Boolean).slice(0, 10).map((v: string) => normalizePlate(v));
      if (b.cnh !== undefined) d.cnh = String(b.cnh).replace(/\D/g, '').slice(0, 15);
      if (BLOCK_CATEGORIES.includes(b.categoria)) d.categoria = b.categoria;
      if (b.avatar !== undefined) {
        try {
          d.avatar = cleanAvatar(b.avatar);
        } catch (e) {
          return res.status(400).json({ error: (e as Error).message });
        }
      }
    }
    d.reason = String(b.reason).trim().slice(0, 3000);
    audit(u, d, b.action, d.reason, b.action === 'BLOCK' || b.action === 'UNBLOCK');
    save();
    res.json({ driver: d });
  });

  app.post('/api/drivers/:id/document', guard, (req: any, res) => {
    if (!canManageBlockedDrivers(req.sessionUser)) return res.status(403).json({ error: 'Sem permissão.' });
    const driver = db.drivers.find((d: any) => d.id === req.params.id);
    if (!driver) return res.status(404).json({ error: 'Motorista não encontrado.' });
    const b = req.body || {};
    const match = /^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(String(b.dataUrl || ''));
    if (!match) return res.status(400).json({ error: 'Formato inválido.' });
    const bytes = Buffer.from(match[2], 'base64');
    const ok =
      bytes.length <= 5 * 1024 * 1024 &&
      (match[1] === 'application/pdf'
        ? bytes.subarray(0, 5).toString() === '%PDF-'
        : match[1] === 'image/png'
        ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes[0] === 255 && bytes[1] === 216);
    if (!ok) return res.status(400).json({ error: 'Arquivo inválido ou acima de 5 MB.' });
    driver.documents.push({ id: crypto.randomUUID(), name: String(b.name || 'Documento').slice(0, 160), dataUrl: b.dataUrl });
    audit(req.sessionUser, driver, 'DOCUMENTO', 'Documento comprobatório adicionado');
    save();
    res.json({ driver });
  });

  // Barreira no frete: CPF ou placa de motorista bloqueado não entra em nenhum frete
  const check = (req: any, res: any, next: any) => {
    if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
    const b = req.body || {};
    if (b.motoristaCpf === undefined && b.placaVeiculo === undefined && b.placaCarreta === undefined) return next();
    const driver = findBlockedDriver(db.drivers, b.motoristaCpf, [b.placaVeiculo, b.placaCarreta].filter(Boolean));
    if (!driver) return next();
    if (req.sessionUser) audit(req.sessionUser, driver, 'VINCULO_BLOQUEADO', 'Tentativa de vínculo bloqueada em ' + req.path);
    save();
    res.status(409).json({
      error: `Motorista bloqueado: ${driver.name}${driver.categoria ? ` (${driver.categoria})` : ''}. Não é possível usar este motorista/placa no frete. Fale com a Gerência ou o Monitoramento.`,
      code: 'DRIVER_BLOCKED',
      driver: { name: driver.name, status: 'BLOQUEADO', categoria: driver.categoria || '' },
    });
  };
  app.locals.checkDriverBinding = (req: any, res: any, cpf: string) => {
    const body = req.body;
    req.body = { ...body, motoristaCpf: cpf };
    let permitted = false;
    check(req, res, () => {
      permitted = true;
    });
    req.body = body;
    return permitted;
  };

  app.delete('/api/drivers/:id', guard, async (req: any, res) => {
    const u = req.sessionUser;
    if (!admin(u)) return res.status(403).json({ error: 'Somente o Administrador exclui cadastros de motoristas.' });
    const confirmPassword = String(req.body?.confirmPassword || '');
    if (!confirmPassword) return res.status(400).json({ error: 'Informe sua senha para confirmar a exclusão do motorista.', code: 'PASSWORD_REQUIRED' });
    const verify = req.app?.locals?.verifyUserPassword;
    if (typeof verify === 'function' && !(await verify(u.id, confirmPassword))) return res.status(403).json({ error: 'Senha incorreta. Exclusão do motorista não autorizada.', code: 'INVALID_PASSWORD' });
    const idx = db.drivers.findIndex((d: any) => d.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Motorista não encontrado.' });
    const [removed] = db.drivers.splice(idx, 1);
    const spNow = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    db.driverAudit.push({ id: crypto.randomUUID(), at: new Date().toISOString(), actorId: u.id, actorName: u.name, action: 'EXCLUSAO_MOTORISTA', note: `Motorista ${removed.name} (CPF ***${String(removed.cpf || '').slice(-2)}) excluído.`, driverId: removed.id });
    db.auditLogs ||= [];
    db.auditLogs.unshift({ id: `aud-drv-del-${Date.now()}`, timestampIso: new Date().toISOString(), timestampFormatted: spNow, timestamp: spNow, actorId: u.id, actorName: u.name, actor: u.name, actorRole: u.accessLevel || 'ADMINISTRADOR', action: 'EXCLUSAO_MOTORISTA', details: `Excluiu o cadastro do motorista ${removed.name} (Placas: ${(removed.plates || []).join(', ') || '—'}).`, ip: req.ip });
    save();
    res.json({ ok: true, deletedId: removed.id });
  });

  app.use('/api/meus-fretes', guard, check);
  return { check };
}
