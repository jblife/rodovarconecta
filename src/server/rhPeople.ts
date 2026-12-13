// RH · Gestão de Pessoas: ficha do colaborador com foto, contrato, dados bancários e
// contracheques digitais (PDF) com autoatendimento. Dados pessoais e salário só para RH,
// Diretoria e Administração (LGPD); cada colaborador vê apenas os próprios contracheques.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { Employee } from '../types/index.ts';
import { hasPagePermission } from '../lib/permissions.ts';
import { firstInvalidDoc } from '../lib/brDocs.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import { pushPortalNotification } from './unifiedFreightEngine.ts';

export type RhStatus = 'ATIVO' | 'FERIAS' | 'AFASTADO' | 'DESLIGADO';
export type RhContrato = 'CLT' | 'PJ' | 'ESTAGIO' | 'TEMPORARIO' | 'AUTONOMO';

export interface RhEmployee {
  id: string;
  userId?: string;
  nome: string;
  fotoId?: string;
  cpf?: string;
  rg?: string;
  nascimento?: string; // AAAA-MM-DD
  telefone?: string;
  email?: string;
  endereco?: string;
  cargo?: string;
  setor?: string;
  unidade?: string;
  admissao?: string; // AAAA-MM-DD
  contrato: RhContrato;
  salarioCentavos?: number;
  banco?: string;
  pix?: string;
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  status: RhStatus;
  criadoEm: string;
  atualizadoEm: string;
  historico: { em: string; por: string; texto: string }[];
}

export interface RhPayslip {
  id: string;
  employeeId: string;
  competencia: string; // AAAA-MM
  fileId: string;
  fileName: string;
  bytes: number;
  enviadoEm: string;
  enviadoPor: string;
  visualizadoEm?: string;
}

interface RhStore {
  employees: RhEmployee[];
  payslips: RhPayslip[];
}

const STATUS: RhStatus[] = ['ATIVO', 'FERIAS', 'AFASTADO', 'DESLIGADO'];
const CONTRATOS: RhContrato[] = ['CLT', 'PJ', 'ESTAGIO', 'TEMPORARIO', 'AUTONOMO'];
const clean = (v: unknown, max = 160) => String(v ?? '').trim().slice(0, max);
const nowBr = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');

/** Campos que contam para "cadastro completo". */
const REQUIRED: (keyof RhEmployee)[] = ['nome', 'cpf', 'nascimento', 'telefone', 'email', 'endereco', 'cargo', 'setor', 'unidade', 'admissao', 'fotoId'];
export const completeness = (e: RhEmployee, temFotoConta = false) =>
  Math.round((REQUIRED.filter((k) => (k === 'fotoId' && temFotoConta) || String(e[k] ?? '').trim()).length / REQUIRED.length) * 100);

/** Foto que o próprio colaborador escolheu na conta (Meu perfil). Vale para o cartão do RH. */
export const accountPhotoOf = (e: Pick<RhEmployee, 'userId'>, users: Employee[]): string | undefined => {
  const u = e.userId ? users.find((x) => x.id === e.userId) : undefined;
  const a = String(u?.avatar || '').trim();
  return u?.hasCustomAvatar && a.startsWith('/uploads/') ? a : undefined;
};

/** Contas de pessoas (fica de fora o Administrador e a conta da TV do galpão). */
const isPerson = (x: Employee) => x.accessLevel !== 'ADMINISTRADOR' && String(x.accessProfile || '').toUpperCase() !== 'PAINEL_TV' && !/painel tv/i.test(String(x.department || ''));

export function registerRhPeople(app: Express, deps: { requireApprovedSession: any; dataDir: string; getUsers: () => Employee[] }) {
  const { requireApprovedSession, dataDir, getUsers } = deps;
  const storePath = path.join(dataDir, 'rh-people-store.json');
  const filesDir = path.join(dataDir, 'rh-files');
  let store: RhStore;
  try {
    const p = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    store = { employees: Array.isArray(p.employees) ? p.employees : [], payslips: Array.isArray(p.payslips) ? p.payslips : [] };
  } catch {
    store = { employees: [], payslips: [] };
  }
  const save = () => scheduleJsonFileWrite(storePath, () => store);

  const isRh = (u: Employee) => hasPagePermission(u, 'rh_pessoas');
  const guard = (req: any, res: any, next: any) => (isRh(req.sessionUser) ? next() : res.status(403).json({ error: 'Página exclusiva do RH e da Diretoria.' }));
  const mine = (u: Employee) => store.employees.find((e) => e.userId === u.id || (!!e.email && !!u.email && e.email.toLowerCase() === u.email.toLowerCase()));

  const saveFile = (dataUrl: unknown, kind: 'foto' | 'pdf'): { id?: string; bytes?: number; error?: string } => {
    const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) return { error: 'Arquivo inválido.' };
    const buf = Buffer.from(m[2], 'base64');
    const max = kind === 'foto' ? 4 : 10;
    if (buf.length > max * 1024 * 1024) return { error: `O arquivo pode ter até ${max} MB.` };
    let ext = '';
    if (kind === 'pdf') {
      if (buf.slice(0, 4).toString() !== '%PDF') return { error: 'O contracheque precisa ser um PDF.' };
      ext = 'pdf';
    } else {
      if (buf[0] === 0xff && buf[1] === 0xd8) ext = 'jpg';
      else if (buf[0] === 0x89 && buf[1] === 0x50) ext = 'png';
      else if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') ext = 'webp';
      else return { error: 'A foto precisa ser JPG, PNG ou WEBP.' };
    }
    const id = `${crypto.randomUUID()}.${ext}`;
    fs.mkdirSync(filesDir, { recursive: true });
    fs.writeFileSync(path.join(filesDir, id), buf);
    return { id, bytes: buf.length };
  };

  const view = (e: RhEmployee, showSalary: boolean) => {
    const fotoConta = accountPhotoOf(e, getUsers());
    return {
    ...e,
    fotoConta,
    salarioCentavos: showSalary ? e.salarioCentavos : undefined,
    completo: completeness(e, !!fotoConta),
    contracheques: store.payslips.filter((p) => p.employeeId === e.id).sort((a, b) => b.competencia.localeCompare(a.competencia)),
    };
  };

  // Painel do RH: colaboradores, indicadores e usuários do sistema ainda sem ficha
  app.get('/api/rh/painel', requireApprovedSession, guard, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const u = req.sessionUser as Employee;
    syncUsersToRh('Sistema RODOVAR'); // colaborador novo já aparece na hora
    const showSalary = u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || String(u.accessProfile || '').toUpperCase() === 'RH';
    const linked = new Set(store.employees.map((e) => e.userId).filter(Boolean));
    const competencia = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' }).slice(0, 7);
    const ativos = store.employees.filter((e) => e.status !== 'DESLIGADO');
    const mes = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' }).slice(5, 7);
    res.json({
      ok: true,
      competenciaAtual: competencia,
      funcionarios: store.employees.map((e) => view(e, showSalary)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      usuariosSemFicha: getUsers()
        .filter((x) => x.active && x.approvalStatus === 'APROVADO' && !linked.has(x.id) && isPerson(x))
        .map((x) => ({ id: x.id, name: x.name, email: x.email, department: x.department, roleTitle: x.roleTitle, location: (x as any).location || '' })),
      kpis: {
        total: ativos.length,
        ativos: ativos.filter((e) => e.status === 'ATIVO').length,
        ferias: ativos.filter((e) => e.status === 'FERIAS').length,
        afastados: ativos.filter((e) => e.status === 'AFASTADO').length,
        aniversariantes: ativos.filter((e) => (e.nascimento || '').slice(5, 7) === mes).length,
        contrachequesMes: ativos.filter((e) => store.payslips.some((p) => p.employeeId === e.id && p.competencia === competencia)).length,
        cadastrosIncompletos: ativos.filter((e) => completeness(e, !!accountPhotoOf(e, getUsers())) < 100).length,
      },
    });
  });

  // Criar ou atualizar ficha (validação de CPF, telefone e e-mail: nada de dado inventado)
  app.post('/api/rh/funcionarios', requireApprovedSession, guard, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    const b = req.body || {};
    const nome = clean(b.nome, 140);
    if (nome.length < 3) {
      res.status(400).json({ error: 'Informe o nome completo.' });
      return;
    }
    const err = firstInvalidDoc([
      { label: 'CPF', kind: 'cpf', value: b.cpf },
      { label: 'Telefone', kind: 'phone', value: b.telefone },
      { label: 'Telefone de emergência', kind: 'phone', value: b.emergenciaTelefone },
      { label: 'E-mail', kind: 'email', value: b.email },
    ]);
    if (err) {
      res.status(400).json({ error: err, code: 'INVALID_DOCUMENT' });
      return;
    }
    const cpf = clean(b.cpf, 20).replace(/\D/g, '');
    if (cpf && store.employees.some((e) => e.cpf === cpf && e.id !== b.id)) {
      res.status(409).json({ error: 'Já existe uma ficha com este CPF.' });
      return;
    }
    const now = nowBr();
    let e = b.id ? store.employees.find((x) => x.id === b.id) : undefined;
    if (b.id && !e) {
      res.status(404).json({ error: 'Ficha não encontrada.' });
      return;
    }
    if (!e) {
      e = { id: `rh-${crypto.randomUUID()}`, nome, contrato: 'CLT', status: 'ATIVO', criadoEm: now, atualizadoEm: now, historico: [] };
      store.employees.push(e);
      e.historico.push({ em: now, por: u.name, texto: 'Ficha criada.' });
    }
    const prevStatus = e.status;
    Object.assign(e, {
      userId: clean(b.userId, 80) || e.userId,
      nome,
      cpf: cpf || undefined,
      rg: clean(b.rg, 20) || undefined,
      nascimento: /^\d{4}-\d{2}-\d{2}$/.test(String(b.nascimento || '')) ? b.nascimento : undefined,
      telefone: clean(b.telefone, 20) || undefined,
      email: clean(b.email, 120).toLowerCase() || undefined,
      endereco: clean(b.endereco, 300) || undefined,
      cargo: clean(b.cargo, 80) || undefined,
      setor: clean(b.setor, 80) || undefined,
      unidade: clean(b.unidade, 80) || undefined,
      admissao: /^\d{4}-\d{2}-\d{2}$/.test(String(b.admissao || '')) ? b.admissao : undefined,
      contrato: CONTRATOS.includes(b.contrato) ? b.contrato : e.contrato,
      salarioCentavos: b.salarioCentavos === undefined || b.salarioCentavos === '' ? e.salarioCentavos : Math.max(0, Math.round(Number(b.salarioCentavos) || 0)),
      banco: clean(b.banco, 80) || undefined,
      pix: clean(b.pix, 120) || undefined,
      emergenciaNome: clean(b.emergenciaNome, 120) || undefined,
      emergenciaTelefone: clean(b.emergenciaTelefone, 20) || undefined,
      status: STATUS.includes(b.status) ? b.status : e.status,
      atualizadoEm: now,
    });
    if (b.id) e.historico.push({ em: now, por: u.name, texto: prevStatus !== e.status ? `Situação alterada para ${e.status}.` : 'Dados atualizados.' });
    if (b.foto) {
      const f = saveFile(b.foto, 'foto');
      if (f.error) {
        res.status(400).json({ error: f.error });
        return;
      }
      e.fotoId = f.id;
    }
    save();
    res.json({ ok: true, funcionario: view(e, true) });
  });

  /**
   * Todo colaborador ativo e aprovado do sistema tem ficha no RH (regra de 12/12/2026):
   * cria a ficha que falta (ou liga uma ficha existente com o mesmo e-mail) para ele entrar em todas
   * as listas do RH — contracheques, férias, aniversários e indicadores. Administrador e Painel TV ficam fora.
   */
  const syncUsersToRh = (por: string): number => {
    const linked = new Set(store.employees.map((e) => e.userId).filter(Boolean));
    const now = nowBr();
    let n = 0;
    for (const x of getUsers()) {
      if (!x.active || x.approvalStatus !== 'APROVADO' || !isPerson(x) || linked.has(x.id)) continue;
      const email = String(x.email || '').toLowerCase();
      const porEmail = email ? store.employees.find((e) => !e.userId && String(e.email || '').toLowerCase() === email) : undefined;
      if (porEmail) {
        porEmail.userId = x.id;
        porEmail.atualizadoEm = now;
        porEmail.historico = [...(porEmail.historico || []), { em: now, por, texto: 'Ficha ligada ao usuário do sistema com o mesmo e-mail.' }];
      } else {
        store.employees.push({
          id: `rh-${crypto.randomUUID()}`,
          userId: x.id,
          nome: x.name,
          email: x.email,
          telefone: (x as any).phone || undefined,
          cargo: x.roleTitle,
          setor: x.department,
          unidade: (x as any).location || undefined,
          contrato: 'CLT',
          status: 'ATIVO',
          criadoEm: now,
          atualizadoEm: now,
          historico: [{ em: now, por, texto: 'Ficha criada automaticamente a partir do cadastro do sistema.' }],
        });
      }
      linked.add(x.id);
      n++;
    }
    if (n) save();
    return n;
  };
  // Ao iniciar o servidor (depois de os usuários carregarem) e a cada 5 minutos, para novos colaboradores
  setTimeout(() => {
    try {
      syncUsersToRh('Sistema RODOVAR');
    } catch {
      /* tenta de novo no próximo ciclo */
    }
  }, 5000).unref?.();
  setInterval(() => {
    try {
      syncUsersToRh('Sistema RODOVAR');
    } catch {
      /* ignora */
    }
  }, 5 * 60 * 1000).unref?.();

  // Botão "Trazer usuários" (continua existindo, agora usa a mesma sincronização)
  app.post('/api/rh/importar-usuarios', requireApprovedSession, guard, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    res.json({ ok: true, criadas: syncUsersToRh(u.name) });
  });

  // Contracheque (PDF) de uma competência; o colaborador é avisado
  app.post('/api/rh/funcionarios/:id/contracheques', requireApprovedSession, guard, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    const e = store.employees.find((x) => x.id === req.params.id);
    if (!e) {
      res.status(404).json({ error: 'Ficha não encontrada.' });
      return;
    }
    const competencia = String(req.body?.competencia || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) {
      res.status(400).json({ error: 'Informe o mês do contracheque (AAAA-MM).' });
      return;
    }
    const f = saveFile(req.body?.dataUrl, 'pdf');
    if (f.error) {
      res.status(400).json({ error: f.error });
      return;
    }
    // Reenvio da mesma competência substitui o anterior
    store.payslips = store.payslips.filter((p) => !(p.employeeId === e.id && p.competencia === competencia));
    const p: RhPayslip = { id: `cc-${crypto.randomUUID()}`, employeeId: e.id, competencia, fileId: f.id!, fileName: clean(req.body?.fileName, 120) || `contracheque-${competencia}.pdf`, bytes: f.bytes!, enviadoEm: nowBr(), enviadoPor: u.name };
    store.payslips.push(p);
    e.historico.push({ em: p.enviadoEm, por: u.name, texto: `Contracheque ${competencia.slice(5)}/${competencia.slice(0, 4)} enviado.` });
    save();
    if (e.userId) {
      pushPortalNotification({
        recipientId: e.userId,
        title: `Seu contracheque de ${competencia.slice(5)}/${competencia.slice(0, 4)} está disponível`,
        subtitle: 'Abra Meu Perfil › Meus contracheques para ver e baixar.',
        targetSection: 'perfil',
        dedupeKey: `contracheque:${e.id}:${competencia}:${p.id}`,
        dotColor: 'blue',
      });
    }
    res.json({ ok: true, contracheque: p });
  });

  app.delete('/api/rh/contracheques/:id', requireApprovedSession, guard, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    const p = store.payslips.find((x) => x.id === req.params.id);
    if (!p) {
      res.status(404).json({ error: 'Contracheque não encontrado.' });
      return;
    }
    store.payslips = store.payslips.filter((x) => x.id !== p.id);
    store.employees.find((e) => e.id === p.employeeId)?.historico.push({ em: nowBr(), por: u.name, texto: `Contracheque ${p.competencia} removido.` });
    save();
    res.json({ ok: true });
  });

  // Autoatendimento: cada colaborador vê só os próprios contracheques
  app.get('/api/rh/meus-contracheques', requireApprovedSession, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const e = mine(req.sessionUser as Employee);
    res.json({ ok: true, contracheques: e ? store.payslips.filter((p) => p.employeeId === e.id).sort((a, b) => b.competencia.localeCompare(a.competencia)) : [] });
  });

  // Aniversariantes do mês para a Agenda: qualquer pessoa logada vê só nome, setor, cargo, dia/mês e a foto da conta.
  // O ano de nascimento (idade) e o resto da ficha continuam só com o RH.
  app.get('/api/rh/aniversariantes', requireApprovedSession, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
    const mesQ = String(req.query.mes || '');
    const mes = /^(0[1-9]|1[0-2])$/.test(mesQ) ? mesQ : hoje.slice(5, 7);
    const users = getUsers();
    const me = mine(req.sessionUser as Employee);
    const lista = store.employees
      .filter((e) => e.status !== 'DESLIGADO' && /^\d{4}-\d{2}-\d{2}$/.test(e.nascimento || '') && e.nascimento!.slice(5, 7) === mes)
      .map((e) => ({
        id: e.id,
        nome: e.nome,
        setor: e.setor || '',
        cargo: e.cargo || '',
        unidade: e.unidade || '',
        dia: Number(e.nascimento!.slice(8, 10)),
        mes: Number(mes),
        foto: accountPhotoOf(e, users) || '',
        voce: !!me && me.id === e.id,
      }))
      .sort((a, b) => a.dia - b.dia || a.nome.localeCompare(b.nome, 'pt-BR'));
    res.json({ ok: true, mes: Number(mes), hoje, aniversariantes: lista });
  });

  // Arquivos (foto e PDF): RH, ou o próprio colaborador
  app.get('/api/rh/arquivos/:fileId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    const fileId = String(req.params.fileId || '');
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(fileId)) {
      res.status(400).json({ error: 'Arquivo inválido.' });
      return;
    }
    const me = mine(u);
    const payslip = store.payslips.find((p) => p.fileId === fileId);
    const allowed = isRh(u) || (me && (me.fotoId === fileId || payslip?.employeeId === me.id));
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para este arquivo.' });
      return;
    }
    const file = path.join(filesDir, fileId);
    if (!fs.existsSync(file)) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    if (payslip && me && payslip.employeeId === me.id && !payslip.visualizadoEm) {
      payslip.visualizadoEm = nowBr();
      save();
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });
}
