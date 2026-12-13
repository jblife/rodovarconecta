/**
 * AMBIENTE DE DEMONSTRAÇÃO DO RODOVAR CONECTA
 *
 * Sobe um servidor SEPARADO (porta 3005, pasta data-demo/) e cadastra colaboradores
 * de exemplo de todos os setores e fretes parados em cada etapa do fluxo macro:
 *
 *   Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro
 *
 * Tudo é feito pela API real, como as pessoas fariam na tela, então o comportamento
 * (bloqueios, avisos no sino, histórico) é o mesmo do sistema de verdade.
 * Os dados reais (pasta data/) e o servidor da empresa NÃO são tocados.
 *
 * Uso:
 *   npm run demo              → sobe a demonstração (semeia na primeira vez)
 *   npm run demo -- --reset   → apaga a demonstração e cria tudo de novo
 *   npm run demo -- --rede    → deixa a demonstração acessível pela rede local
 *
 * MODO SISTEMA REAL (npm run exemplos-reais): cadastra os mesmos exemplos no servidor da
 * empresa que já está ligado, depois de um backup verificado. Ver scripts/exemplos-sistema-real.ts.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** true quando roda contra o sistema real da empresa (dados de verdade em data/). */
export const REAL = process.env.RODOVAR_EXEMPLOS_REAIS === '1';
const PROJECT = process.cwd();
const ROOT = path.join(PROJECT, 'data-demo');
/** Onde ficam os registros do que já foi cadastrado (para não repetir). */
const MARK_DIR = REAL ? path.join(process.env.RODOVAR_EXEMPLOS_DIR || path.join(PROJECT, 'data'), 'exemplos-demo') : path.join(ROOT, 'data');
const MARKER = path.join(MARK_DIR, 'demo-semeado.json');
const PORT = REAL ? Number(process.env.PORT || 3001) : Number(process.env.DEMO_PORT || 3005);
const HOST = process.argv.includes('--rede') ? '0.0.0.0' : '127.0.0.1';
const BASE = `http://127.0.0.1:${PORT}`;
/** No sistema real a senha das contas de exemplo é forte e sorteada (o link é público). */
const senhaSorteada = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const g = () => Array.from(crypto.randomBytes(4), (x) => abc[x % abc.length]).join('');
  return `Demo-${g()}-${g()}`;
};
export let DEMO_PASSWORD = REAL ? senhaSorteada() : 'Demo@Rodovar2027';
const ADMIN = { login: 'administrador@rodovar.com.br', password: REAL ? '' : 'Admin@Demo2027' };
/** Marca os textos que aparecem para a equipe toda, para ninguém confundir com algo real. */
const rotulo = (t: string) => (REAL && !/\(Demo\)/.test(t) ? `${t} (Demo)` : t);

export const DEMO_TEAM = [
  { key: 'comercial', name: 'Carla Mendes (Demo)', login: 'comercial.demo@rodovar.com.br', department: 'Comercial', roleTitle: 'Analista Comercial', pages: 'Fretes — Comercial, Clientes' },
  { key: 'comercial2', name: 'Bruno Lima (Demo)', login: 'comercial2.demo@rodovar.com.br', department: 'Comercial', roleTitle: 'Vendedor', pages: 'Fretes — Comercial (2º vendedor, para viagens consolidadas)' },
  { key: 'expedicao', name: 'Eduardo Santos (Demo)', login: 'expedicao.demo@rodovar.com.br', department: 'Expedição', roleTitle: 'Analista de Expedição', pages: 'Fretes — Expedição' },
  { key: 'monitoramento', name: 'Mônica Ribeiro (Demo)', login: 'monitoramento.demo@rodovar.com.br', department: 'Monitoramento', roleTitle: 'Operadora de Monitoramento', pages: 'Fretes Ativos' },
  { key: 'emissao', name: 'Emília Costa (Demo)', login: 'emissao.demo@rodovar.com.br', department: 'Emissão de Documentos', roleTitle: 'Emissora de Documentos Fiscais', pages: 'Emissão de Documentos' },
  { key: 'financeiro', name: 'Fábio Almeida (Demo)', login: 'financeiro.demo@rodovar.com.br', department: 'Financeiro', roleTitle: 'Analista Financeiro', pages: 'Financeiro' },
  { key: 'rh', name: 'Renata Souza (Demo)', login: 'rh.demo@rodovar.com.br', department: 'Recursos Humanos', roleTitle: 'Analista de RH', pages: 'Atendimento RH, Colaboradores' },
  { key: 'diretoria', name: 'Diego Carvalho (Demo)', login: 'diretoria.demo@rodovar.com.br', department: 'Diretoria', roleTitle: 'Diretor de Operações', accessLevel: 'DIRETORIA', pages: 'Visão geral e Estatísticas' },
  { key: 'galpaosp', name: 'Sandra Ferreira (Demo)', login: 'galpao.sp.demo@rodovar.com.br', department: 'Expedição', roleTitle: 'Líder de Galpão', location: 'SP - Guarulhos', pages: 'Centro Logístico (unidade Guarulhos-SP)' },
  { key: 'tv', name: 'Painel TV Operação (Demo)', login: 'tv.demo@rodovar.com.br', department: 'Painel TV', roleTitle: 'Painel TV', pages: 'Painel TV' },
] as const;

type Session = Record<string, string>;
type Stage =
  | 'RASCUNHO'
  | 'FILA_EXPEDICAO'
  | 'EXPEDICAO_PREENCHENDO'
  | 'NOVO_PARA_CARREGAR'
  | 'EM_DESLOCAMENTO_COLETA'
  | 'AGUARDANDO_EMISSAO'
  | 'EMISSAO_EM_ANDAMENTO'
  | 'DOCUMENTOS_PRONTOS'
  | 'EM_TRANSPORTE'
  | 'NO_LOCAL_ENTREGA'
  | 'ENTREGUE'
  | 'FINALIZADO'
  | 'BAIXA_REGISTRADA';
const ORDER: Stage[] = ['RASCUNHO', 'FILA_EXPEDICAO', 'EXPEDICAO_PREENCHENDO', 'NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'AGUARDANDO_EMISSAO', 'EMISSAO_EM_ANDAMENTO', 'DOCUMENTOS_PRONTOS', 'EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO', 'BAIXA_REGISTRADA'];

/** Um frete de exemplo parado em cada etapa do fluxo (o que cada setor verá na sua página). */
const EXAMPLES: { stage: Stage; cliente: string; origem: string; destino: string; carga: string; valor: number; frota?: boolean; motorista: string; placa: string; explica: string }[] = [
  { stage: 'RASCUNHO', cliente: 'Atacadão Recôncavo (Demo)', origem: 'Feira de Santana/BA', destino: 'Vitória da Conquista/BA', carga: 'Alimentos secos', valor: 620000, motorista: '', placa: '', explica: 'Comercial: em negociação (rascunho), ainda não foi para a Expedição.' },
  { stage: 'FILA_EXPEDICAO', cliente: 'Cerâmica Bahia Sul (Demo)', origem: 'Camaçari/BA', destino: 'Ilhéus/BA', carga: 'Revestimentos cerâmicos', valor: 540000, motorista: '', placa: '', explica: 'Expedição: contratação confirmada, esperando alguém "Assumir".' },
  { stage: 'EXPEDICAO_PREENCHENDO', cliente: 'Grãos do Oeste (Demo)', origem: 'Luís Eduardo Magalhães/BA', destino: 'Salvador/BA', carga: 'Soja em grãos', valor: 1180000, motorista: 'Paulo Henrique Dias', placa: 'RDV1A01', explica: 'Expedição: assumido, motorista e pagamento preenchidos; falta liberar para o Monitoramento.' },
  { stage: 'NOVO_PARA_CARREGAR', cliente: 'Plásticos Nordeste (Demo)', origem: 'Simões Filho/BA', destino: 'Recife/PE', carga: 'Bobinas plásticas', valor: 890000, motorista: 'José Carlos Nunes', placa: 'RDV2B02', explica: 'Monitoramento: acabou de chegar da Expedição ("Novo para carregar").' },
  { stage: 'EM_DESLOCAMENTO_COLETA', cliente: 'Bebidas Litoral (Demo)', origem: 'Alagoinhas/BA', destino: 'Aracaju/SE', carga: 'Bebidas', valor: 760000, frota: true, motorista: 'Antônio Ferreira Lima', placa: 'RDV3C03', explica: 'Monitoramento: motorista indo para a coleta (frota própria).' },
  { stage: 'AGUARDANDO_EMISSAO', cliente: 'Metalúrgica Paraguaçu (Demo)', origem: 'Candeias/BA', destino: 'Maceió/AL', carga: 'Perfis de aço', valor: 1340000, motorista: 'Marcos Vinícius Rocha', placa: 'RDV4D04', explica: 'Emissão: caminhão carregado na fila, ninguém assumiu ainda (terceiro: precisa de CIOT).' },
  { stage: 'EMISSAO_EM_ANDAMENTO', cliente: 'Farma Salvador (Demo)', origem: 'Lauro de Freitas/BA', destino: 'João Pessoa/PB', carga: 'Medicamentos', valor: 980000, frota: true, motorista: 'Ricardo Gomes Silva', placa: 'RDV5E05', explica: 'Emissão: assumido pela Emília, CT-e emitido, falta o MDF-e (CIOT dispensado: frota própria).' },
  { stage: 'DOCUMENTOS_PRONTOS', cliente: 'Têxtil Itabuna (Demo)', origem: 'Itabuna/BA', destino: 'Natal/RN', carga: 'Tecidos', valor: 1120000, motorista: 'Fernando Alves Costa', placa: 'RDV6F06', explica: 'Monitoramento: CT-e, MDF-e e CIOT prontos; falta liberar "Em transporte".' },
  { stage: 'EM_TRANSPORTE', cliente: 'Cerrado Alimentos (Demo)', origem: 'Feira de Santana/BA', destino: 'Aracaju/SE', carga: 'Alimentos refrigerados', valor: 870000, motorista: 'Cláudio Henrique Oliveira', placa: 'RDV7G07', explica: 'Monitoramento: viagem liberada, em transporte.' },
  { stage: 'NO_LOCAL_ENTREGA', cliente: 'Petroquímica Bahia (Demo)', origem: 'Simões Filho/BA', destino: 'Maceió/AL', carga: 'Resinas', valor: 1490000, motorista: 'José Roberto da Silva', placa: 'RDV8H08', explica: 'Monitoramento: caminhão no local de entrega.' },
  { stage: 'ENTREGUE', cliente: 'Móveis Conquista (Demo)', origem: 'Vitória da Conquista/BA', destino: 'Fortaleza/CE', carga: 'Móveis', valor: 1650000, motorista: 'Sérgio Batista Moura', placa: 'RDV9J09', explica: 'Monitoramento: entregue, falta o comprovante para finalizar. Emissão: baixa pendente (encerrar MDF-e e baixar CT-e).' },
  { stage: 'FINALIZADO', cliente: 'Aços Nordeste (Demo)', origem: 'Camaçari/BA', destino: 'Recife/PE', carga: 'Bobinas de aço', valor: 1720000, motorista: 'Marcos Antônio Ferreira', placa: 'RDV0K10', explica: 'Financeiro: finalizado, adiantamento e saldo para pagar. Emissão: baixa do CT-e ainda pendente.' },
  { stage: 'BAIXA_REGISTRADA', cliente: 'Calçados Jequié (Demo)', origem: 'Jequié/BA', destino: 'Teresina/PI', carga: 'Calçados', valor: 1380000, motorista: 'Luiz Fernando Prado', placa: 'RDV1L11', explica: 'Ciclo completo: entregue, finalizado e baixa do CT-e registrada pela Emissão; Financeiro com pagamentos.' },
];

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const pdf = (texto: string) => 'data:application/pdf;base64,' + Buffer.from(`%PDF-1.4\n${texto}\n%%EOF`).toString('base64');
/** CPF e CNPJ de exemplo com dígitos verificadores válidos (o sistema recusa números inventados). */
function validCpf(seed: number): string {
  const b = Array.from({ length: 9 }, (_, i) => (seed * 7 + i * 3 + 1) % 10);
  if (b.every((x) => x === b[0])) b[0] = (b[0] + 1) % 10;
  for (const len of [9, 10]) {
    const sum = b.slice(0, len).reduce((acc, d, i) => acc + d * (len + 1 - i), 0);
    b.push(((sum * 10) % 11) % 10);
  }
  return b.join('');
}
function validCnpj(seed: number): string {
  const b = [...Array.from({ length: 8 }, (_, i) => (seed * 3 + i * 7 + 2) % 10), 0, 0, 0, 1];
  for (const w of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const r = w.reduce((acc, wi, i) => acc + wi * b[i], 0) % 11;
    b.push(r < 2 ? 0 : 11 - r);
  }
  const d = b.join('');
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
const digits = (n: number, seed: number) => Array.from({ length: n }, (_, i) => String((seed * 7 + i * 3) % 10)).join('');

let seq = 0;
async function api<T = any>(session: Session, method: string, p: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-idempotency-key': `demo-${Date.now()}-${++seq}`, ...session },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status}: ${data.error || data.raw || text.slice(0, 200)}`);
  return data as T;
}

async function login(identifier: string, password: string): Promise<Session> {
  const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password, rememberMe: true }) });
  const data: any = await r.json().catch(() => ({}));
  // Em produção a sessão vem em cookie (httpOnly); em desenvolvimento, no corpo da resposta
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!r.ok || (!data.sessionId && !cookie)) throw new Error(`Login de ${identifier} falhou (${r.status}): ${data.error || ''}`);
  return { 'X-CSRF-Token': data.csrfToken, ...(data.sessionId ? { 'X-Rodovar-Session': data.sessionId } : {}), ...(cookie ? { Cookie: cookie } : {}) };
}

async function waitForServer(child: ChildProcess) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('O servidor da demonstração parou ao iniciar (veja as mensagens acima).');
    try {
      const r = await fetch(BASE + '/');
      if (r.status < 500) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((res) => setTimeout(res, 700));
  }
  throw new Error('O servidor da demonstração não respondeu em 90 s.');
}

async function seed() {
  console.log('\n[demo] Cadastrando colaboradores de exemplo...');
  const admin = await login(ADMIN.login, ADMIN.password);
  const existentes = await api<any>(admin, 'GET', '/api/employees').catch(() => ({ employees: [] }));
  for (const m of DEMO_TEAM) {
    try {
      // Conta de exemplo já existe (rodada anterior): só troca a senha, nunca cria outra com login diferente
      const ja = (existentes.employees || []).find((e: any) => (e.login || e.email) === m.login);
      if (ja) {
        await api(admin, 'POST', `/api/admin/users/${ja.id}/password`, { password: DEMO_PASSWORD, mustChangePassword: false });
        console.log(`  ✔ ${m.name} — já existia, senha atualizada`);
        continue;
      }
      await api(admin, 'POST', '/api/admin/users', {
        name: m.name,
        login: m.login,
        email: m.login,
        password: DEMO_PASSWORD,
        department: m.department,
        roleTitle: m.roleTitle,
        accessLevel: (m as any).accessLevel || 'FUNCIONARIO',
        mustChangePassword: false,
        location: (m as any).location || 'BA - Salvador',
      });
      console.log(`  ✔ ${m.name} — ${m.department}`);
    } catch (e) {
      console.log(`  ✖ ${m.name}: ${(e as Error).message}`);
    }
  }

  const s: Record<string, Session> = {};
  for (const m of DEMO_TEAM) s[m.key] = await login(m.login, DEMO_PASSWORD);
  const me = await api<any>(s.monitoramento, 'GET', '/api/auth/session').catch(() => null);
  const monitorId: string = me?.user?.id || me?.id || '';

  console.log('\n[demo] Mural: comunicados internos e uma notícia (a notícia é a mais nova, mas fica depois)...');
  const mural = [
    { title: 'Novo fluxo: Emissão de Documentos entre os dois Monitoramentos', summary: 'Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro. Veja na Central de Ajuda como funciona.', content: 'A partir de hoje o caminhão carregado passa pelo setor Emissão de Documentos antes de viajar. O Monitoramento marca "Carregado — aguardando emissão" com as NF-e, a Emissão registra CT-e, MDF-e e CIOT e o Monitoramento libera a viagem. Passo a passo completo na Central de Ajuda.', category: 'Operacional', priority: 'Importante', featured: true, pinned: true },
    { title: 'Campanha de saúde do motorista — dezembro', summary: 'Aferição de pressão e glicemia no pátio de Simões Filho.', content: 'Nos dias 10 e 11 de dezembro teremos aferição de pressão e glicemia para motoristas e equipe no pátio de Simões Filho, das 8h às 16h.', category: 'Recursos Humanos', priority: 'Normal', featured: false, pinned: false },
    { title: 'BR-324: obras de recuperação entre Salvador e Feira de Santana', summary: 'Notícia da estrada (exemplo): faixa interditada em trechos alternados.', content: 'Notícia de exemplo para a demonstração. Obras de recuperação do pavimento com interdição de faixa em trechos alternados. Planeje as saídas com antecedência.', category: 'Notícias da Estrada', priority: 'Normal', featured: true, pinned: false },
  ];
  for (const a of mural) {
    try {
      await api(admin, 'POST', '/api/mural', { ...a, title: rotulo(a.title), targetAudience: 'Todos', requireReadConfirmation: !REAL && a.category !== 'Notícias da Estrada', draft: false, attachments: [], coverImage: '', bannerImage: '/assets/login-rodovar-sunset-v2.png' });
      console.log(`  ✔ ${a.category}: ${a.title}`);
      await new Promise((r) => setTimeout(r, 1100)); // garante horários diferentes
    } catch (e) {
      console.log(`  ✖ ${a.title}: ${(e as Error).message}`);
    }
  }

  console.log('\n[demo] Fretes de exemplo em cada etapa do fluxo...');
  const report: { protocolo: string; etapa: Stage; explica: string; ok: boolean; erro?: string }[] = [];
  for (const [i, ex] of EXAMPLES.entries()) {
    let protocolo = '—';
    try {
      const target = ORDER.indexOf(ex.stage);
      const at = (st: Stage) => target >= ORDER.indexOf(st);
      const created = await api<any>(s.comercial, 'POST', '/api/meus-fretes', {
        cliente: ex.cliente,
        clienteCnpj: validCnpj(i + 1),
        clienteTelefone: '71999990000',
        origemCidadeUf: ex.origem,
        destinoCidadeUf: ex.destino,
        enderecoColeta: `Rodovia BA-${100 + i}, km ${10 + i}, ${ex.origem.split('/')[0]}`,
        tipoCarga: ex.carga,
        valorCobradoClienteCentavos: ex.valor,
        pesoKg: 8000 + i * 1500,
        volumes: 10 + i,
        veiculoNecessario: 'Carreta',
        modalidadeExecucao: ex.frota ? 'FROTA_PROPRIA' : 'TRANSPORTADOR_TERCEIRIZADO',
        confirmAndSendToExpedicao: at('FILA_EXPEDICAO'),
      });
      const id: string = created.freight.id;
      protocolo = created.freight.protocol || id;
      const mf = (p = '') => `/api/meus-fretes/${id}${p}`;
      const get = async (who: Session) => (await api<any>(who, 'GET', mf())).freight;

      if (at('EXPEDICAO_PREENCHENDO')) {
        await api(s.expedicao, 'POST', mf('/claim'), {});
        await api(s.expedicao, 'PUT', mf('/operational'), {
          motoristaNome: ex.motorista,
          motoristaCpf: validCpf(i + 5),
          motoristaTelefone: '71988887777',
          transportadorNome: ex.frota ? 'RODOVAR Frota Própria' : 'Transportes Parceiros (Demo)',
          placaVeiculo: ex.placa,
          valorContratadoCentavos: Math.round(ex.valor * 0.78),
          condicoesPagamento: '70% Adiantamento / 30% Saldo',
          condicoesOperacionais: 'Condições acordadas e conferidas com o motorista',
          checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true },
        });
        await api(s.expedicao, 'POST', mf('/attachments'), { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH do motorista', fileName: 'cnh-demo.png', dataUrl: PNG_1PX });
        await api(s.expedicao, 'POST', mf('/attachments'), { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Comprovação da videochamada', fileName: 'videochamada-demo.png', dataUrl: PNG_1PX });
      }
      if (at('NOVO_PARA_CARREGAR')) {
        for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
          const f = await get(s.expedicao);
          await api(s.expedicao, 'POST', mf('/expedicao-action'), { action, monitoramentoResponsavelId: monitorId || undefined, baseRevision: f.revision });
        }
      }
      const advance = (targetStage: string, extra: Record<string, unknown> = {}) =>
        api(s.monitoramento, 'POST', mf('/monitoramento-action'), { action: 'AVANCAR_ETAPA', targetStage, ...extra });
      if (at('EM_DESLOCAMENTO_COLETA')) await advance('EM_DESLOCAMENTO_COLETA');
      if (at('AGUARDANDO_EMISSAO')) {
        // Regra do sistema: o Monitoramento confirma o endereço detalhado de entrega antes da coleta
        await api(s.monitoramento, 'POST', mf('/monitoramento-action'), {
          action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO',
          enderecoEntrega: `Av. Industrial, ${200 + i * 15}, Distrito Industrial, ${ex.destino.replace('/', ' - ')}`,
        });
        await advance('NO_LOCAL_COLETA');
        await advance('AGUARDANDO_EMISSAO', { notasFiscais: `NF-e ${41000 + i * 37}, ${41001 + i * 37}` });
      }
      const emit = (doc: string, body: Record<string, unknown>) => api(s.emissao, 'POST', `/api/emissao/${id}/documento`, { doc, ...body });
      if (at('EMISSAO_EM_ANDAMENTO')) {
        await api(s.emissao, 'POST', `/api/emissao/${id}/assumir`, {});
        await emit('CTE', { acao: 'EMITIR', numero: String(5600 + i), serie: '1', chave: digits(44, i) });
      }
      if (at('DOCUMENTOS_PRONTOS')) {
        await emit('MDFE', { acao: 'EMITIR', numero: String(320 + i), serie: '1', chave: digits(44, i + 9) });
        if (!ex.frota) await emit('CIOT', { acao: 'EMITIR', numero: `${digits(12, i + 4)}/${digits(4, i)}` });
      }
      if (at('EM_TRANSPORTE')) await advance('CARREGADO_EM_TRANSPORTE', { ultimaLocalizacaoInformada: `BR-101, saída de ${ex.origem.split('/')[0]}` });
      if (at('NO_LOCAL_ENTREGA')) await advance('NO_LOCAL_ENTREGA');
      if (at('ENTREGUE')) await advance('ENTREGUE');
      if (at('FINALIZADO')) {
        const att = await api<any>(s.monitoramento, 'POST', mf('/attachments'), { category: 'COMPROVANTE_ENTREGA', label: 'Canhoto assinado', fileName: 'canhoto-demo.pdf', dataUrl: pdf('Comprovante de entrega de exemplo') });
        await api(s.monitoramento, 'POST', mf(`/attachments/${att.attachment.id}/verify`), {});
        await advance('FINALIZADO');
      }
      if (at('BAIXA_REGISTRADA')) {
        await api(s.emissao, 'POST', `/api/emissao/${id}/baixa`, { observacao: `Encerramento do MDF-e protocolo ${digits(15, i)}` });
      }
      report.push({ protocolo, etapa: ex.stage, explica: ex.explica, ok: true });
      console.log(`  ✔ ${protocolo.padEnd(10)} ${ex.stage.padEnd(22)} ${ex.explica}`);
    } catch (e) {
      report.push({ protocolo, etapa: ex.stage, explica: ex.explica, ok: false, erro: (e as Error).message });
      console.log(`  ✖ ${protocolo.padEnd(10)} ${ex.stage.padEnd(22)} ${(e as Error).message}`);
    }
  }

  const viagens = await seedTrips(s, monitorId);
  const centro = await seedCentro(s);

  fs.mkdirSync(path.dirname(MARKER), { recursive: true });
  fs.writeFileSync(MARKER, JSON.stringify({ criadoEm: new Date().toISOString(), fretes: report, viagens, centro }, null, 2));
  return report;
}

/** Viagens consolidadas de exemplo: um motorista levando fretes de 2 vendedores com valores diferentes. */
async function seedTrips(s: Record<string, Session>, monitorId: string) {
  console.log('\n[demo] Viagens consolidadas (um motorista, vários vendedores)...');
  const out: { protocolo: string; explica: string; ok: boolean; erro?: string }[] = [];
  let n = 0;
  const novo = async (who: 'comercial' | 'comercial2', cliente: string, destino: string, valor: number, peso: number) => {
    n += 1;
    const r = await api<any>(s[who], 'POST', '/api/meus-fretes', {
      cliente,
      clienteCnpj: validCnpj(n + 40),
      clienteTelefone: '71999990000',
      origemCidadeUf: 'Feira de Santana/BA',
      destinoCidadeUf: destino,
      enderecoColeta: `BR-116, km ${400 + n}, Feira de Santana`,
      tipoCarga: 'Carga fracionada',
      valorCobradoClienteCentavos: valor,
      pesoKg: peso,
      volumes: 20 + n,
      veiculoNecessario: 'Carreta',
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
      confirmAndSendToExpedicao: true,
    });
    await api(s.expedicao, 'POST', `/api/meus-fretes/${r.freight.id}/claim`, {});
    return r.freight as { id: string; protocol: string };
  };
  const consolidar = async (fretes: { id: string }[], motorista: string, placa: string, valor: number) => {
    const t = await api<any>(s.expedicao, 'POST', '/api/viagens', {
      freightIds: fretes.map((f) => f.id),
      motoristaNome: motorista,
      motoristaCpf: validCpf(valor % 97),
      motoristaTelefone: '71977776666',
      transportadorNome: 'Transportes Parceiros (Demo)',
      placaVeiculo: placa,
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
      valorMotoristaCentavos: valor,
      rateioModo: 'VALOR',
      condicoesPagamento: '70% Adiantamento / 30% Saldo',
    });
    for (const f of fretes) {
      await api(s.expedicao, 'PUT', `/api/meus-fretes/${f.id}/operational`, {
        motoristaNome: motorista,
        motoristaCpf: validCpf(valor % 97),
        motoristaTelefone: '71977776666',
        transportadorNome: 'Transportes Parceiros (Demo)',
        placaVeiculo: placa,
        valorContratadoCentavos: t.rateio[f.id],
        condicoesPagamento: '70% Adiantamento / 30% Saldo',
        condicoesOperacionais: 'Viagem consolidada: coletas no mesmo galpão, entregas na ordem combinada',
        checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true },
      });
      await api(s.expedicao, 'POST', `/api/meus-fretes/${f.id}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH do motorista', fileName: 'cnh-demo.png', dataUrl: PNG_1PX });
      await api(s.expedicao, 'POST', `/api/meus-fretes/${f.id}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Videochamada', fileName: 'video-demo.png', dataUrl: PNG_1PX });
    }
    return t.row as { id: string; protocol: string };
  };
  const liberar = async (f: { id: string }) => {
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = (await api<any>(s.expedicao, 'GET', `/api/meus-fretes/${f.id}`)).freight;
      await api(s.expedicao, 'POST', `/api/meus-fretes/${f.id}/expedicao-action`, { action, monitoramentoResponsavelId: monitorId || undefined, baseRevision: cur.revision });
    }
  };
  const mon = (f: { id: string }, targetStage: string, extra: Record<string, unknown> = {}) =>
    api(s.monitoramento, 'POST', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage, ...extra });

  // 1) Viagem em andamento: 3 fretes (Carla, Bruno, Carla), já em transporte, 1 entregue
  try {
    const a = await novo('comercial', 'Supermercados Pernambuco (Demo)', 'Recife/PE', 520000, 6000);
    const b = await novo('comercial2', 'Distribuidora Jaboatão (Demo)', 'Jaboatão dos Guararapes/PE', 380000, 4000);
    const c = await novo('comercial', 'Atacado Olinda (Demo)', 'Olinda/PE', 300000, 3000);
    const t = await consolidar([a, b, c], 'Rogério Nascimento', 'VGA1B23', 900000);
    for (const [i, f] of [a, b, c].entries()) {
      await liberar(f);
      await api(s.monitoramento, 'POST', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: `Rua do Comércio, ${100 + i * 50}, Centro, ${['Recife', 'Jaboatão', 'Olinda'][i]}/PE` });
      await mon(f, 'EM_DESLOCAMENTO_COLETA');
      await mon(f, 'NO_LOCAL_COLETA');
      await mon(f, 'AGUARDANDO_EMISSAO', { notasFiscais: `NF-e ${52000 + i}` });
      await api(s.emissao, 'POST', `/api/emissao/${f.id}/documento`, { doc: 'CTE', acao: 'EMITIR', numero: String(7100 + i), serie: '1', chave: digits(44, 60 + i) });
    }
    // Um MDF-e só para a viagem: emitido no primeiro frete, vale para os outros
    await api(s.emissao, 'POST', `/api/emissao/${a.id}/documento`, { doc: 'MDFE', acao: 'EMITIR', numero: '880', serie: '1', chave: digits(44, 77) });
    for (const f of [a, b, c]) await api(s.emissao, 'POST', `/api/emissao/${f.id}/documento`, { doc: 'CIOT', acao: 'EMITIR', numero: `${digits(12, 81)}/${digits(4, 82)}` });
    for (const f of [a, b, c]) await mon(f, 'CARREGADO_EM_TRANSPORTE', { ultimaLocalizacaoInformada: 'BR-116, saída de Feira de Santana' });
    await mon(a, 'NO_LOCAL_ENTREGA');
    await mon(a, 'ENTREGUE');
    out.push({ protocolo: t.protocol, ok: true, explica: `Em viagem: ${a.protocol} (Carla) entregue; ${b.protocol} (Bruno) e ${c.protocol} (Carla) a caminho. MDF-e único nº 880.` });
  } catch (e) {
    out.push({ protocolo: 'VG', ok: false, explica: 'Viagem em andamento', erro: (e as Error).message });
  }

  // 2) Viagem em montagem na Expedição (falta liberar para o Monitoramento)
  try {
    const d = await novo('comercial2', 'Casa & Construção Salvador (Demo)', 'Salvador/BA', 260000, 5000);
    const e = await novo('comercial', 'Agro Recôncavo (Demo)', 'Cruz das Almas/BA', 190000, 2500);
    const t = await consolidar([d, e], 'Valdir Santana', 'VGB4C56', 330000);
    out.push({ protocolo: t.protocol, ok: true, explica: `Em montagem: ${d.protocol} (Bruno) + ${e.protocol} (Carla). Escolha o operador e clique em "Liberar viagem para o Monitoramento".` });
  } catch (e) {
    out.push({ protocolo: 'VG', ok: false, explica: 'Viagem em montagem', erro: (e as Error).message });
  }

  // 3) Dois fretes soltos, já assumidos, para testar o "Consolidar em viagem"
  try {
    const f1 = await novo('comercial', 'Hortifruti Feira (Demo)', 'Aracaju/SE', 210000, 3500);
    const f2 = await novo('comercial2', 'Embalagens Sergipe (Demo)', 'Aracaju/SE', 150000, 1800);
    out.push({ protocolo: `${f1.protocol}+${f2.protocol}`, ok: true, explica: 'Soltos na Expedição (Carla e Bruno, mesmo destino): teste o botão "Consolidar em viagem".' });
  } catch (e) {
    out.push({ protocolo: '—', ok: false, explica: 'Fretes soltos', erro: (e as Error).message });
  }
  for (const v of out) console.log(`  ${v.ok ? '✔' : '✖'} ${v.protocolo.padEnd(16)} ${v.ok ? v.explica : v.erro}`);
  return out;
}

/** Foto de exemplo (PNG gerado na hora): faixas nas cores RODOVAR. */
function demoPhoto(seed: number): string {
  const w = 96, h = 64;
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows: number[] = [];
  for (let y = 0; y < h; y++) { rows.push(0); for (let x = 0; x < w; x++) { const stripe = Math.floor((x + y + seed * 7) / 12) % 2 === 0; rows.push(...(stripe ? [255, 212, 0] : [15, 23, 42])); } }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

/** Avatar de exemplo (silhueta de pessoa sobre fundo em degradê) para as fichas do RH. */
function demoAvatar(seed: number): string {
  const w = 160, h = 160;
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const palettes = [[[14, 116, 144], [8, 47, 73]], [[124, 58, 237], [46, 16, 101]], [[5, 150, 105], [6, 78, 59]], [[234, 88, 12], [124, 45, 18]]];
  const [a, b] = palettes[seed % palettes.length];
  const skin = [[241, 194, 125], [198, 134, 66], [141, 85, 36], [224, 172, 105]][seed % 4];
  const shirt = [[255, 212, 0], [226, 232, 240], [30, 41, 59], [248, 250, 252]][(seed + 1) % 4];
  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    rows.push(0);
    for (let x = 0; x < w; x++) {
      const t = (x + y) / (w + h);
      let px = [0, 1, 2].map((i) => Math.round(a[i] * (1 - t) + b[i] * t));
      const head = (x - 80) ** 2 + (y - 62) ** 2 <= 27 ** 2;
      const body = y >= 100 && (x - 80) ** 2 / 58 ** 2 + (y - 160) ** 2 / 62 ** 2 <= 1;
      const hair = (x - 80) ** 2 + (y - 54) ** 2 <= 29 ** 2 && y < 52;
      if (body) px = shirt;
      if (head) px = skin;
      if (hair) px = [40, 26, 13];
      rows.push(...px);
    }
  }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}

/** Centro Logístico de exemplo: entradas, estoque endereçado, avaria, saída e transferências SP ⇄ BA. */
async function seedCentro(s: Record<string, Session>) {
  console.log('\n[demo] Centro Logístico (galpões Salvador e Guarulhos)...');
  const out: { texto: string; ok: boolean; erro?: string }[] = [];
  const step = async (texto: string, fn: () => Promise<unknown>) => {
    try { await fn(); out.push({ texto, ok: true }); } catch (e) { out.push({ texto, ok: false, erro: (e as Error).message }); }
  };
  const lc = <T = any>(who: string, p: string, body?: unknown) => api<T>(s[who], body === undefined ? 'GET' : 'POST', p, body);
  const fretes = (await lc<{ rows: any[] }>('expedicao', '/api/centro-logistico/fretes?q=Demo')).rows;
  const pick = (cliente: string) => fretes.find((f) => f.cliente.startsWith(cliente));
  const ids: Record<string, string> = {};
  const entrada = async (who: string, unidade: string, tipo: string, veh: Record<string, string>, volumes: any[]) => {
    const r = await lc<{ volumes: any[] }>(who, '/api/centro-logistico/entrada', { unidade, tipo, ...veh, fotos: [demoPhoto(volumes.length), demoPhoto(volumes.length + 1)], volumes });
    for (const v of r.volumes) ids[v.cliente] = v.id;
  };

  await step('SSA: coleta do motorista com 3 fretes do sistema (cliente, CT-e e destino puxados do frete)', () =>
    entrada('expedicao', 'SSA-BA', 'COLETA', { motorista: 'Paulo Henrique Dias', placa: 'RDV1A01', veiculo: 'Truck baú', transportadora: 'Transportes Parceiros (Demo)', doca: 'RUA A', origem: 'Região Metropolitana de Salvador' },
      ['Grãos do Oeste', 'Plásticos Nordeste', 'Metalúrgica Paraguaçu'].map((c) => pick(c)).filter(Boolean).map((f: any) => ({ freightId: f.id, quantidade: f.volumes, pesoKg: f.pesoKg })))
  );
  await step('SSA: clientes entregaram mercadoria no balcão (endereçadas pela rota do destino)', () =>
    entrada('expedicao', 'SSA-BA', 'CLIENTE_ENTREGOU', { motorista: 'Entrega do cliente', placa: 'CLI0A00', veiculo: 'Utilitário', doca: 'RUA B', origem: 'Salvador/BA' }, [
      { cliente: 'Farmácia Recôncavo (Demo)', destino: 'Feira de Santana/BA', descricao: 'Medicamentos', quantidade: 6, pesoKg: 90, cte: '8101', nfe: 'NF-e 33010' },
      { cliente: 'Pet Shop Litoral (Demo)', destino: 'Aracaju/SE', descricao: 'Ração', quantidade: 20, pesoKg: 400, cte: '8102' },
      { cliente: 'Tintas Nordeste (Demo)', destino: 'Fortaleza/CE', descricao: 'Latas de tinta', quantidade: 30, pesoKg: 540, cte: '8103' },
      { cliente: 'Ótica Visão (Demo)', destino: 'Belo Horizonte/MG', descricao: 'Armações', quantidade: 3, pesoKg: 25, cte: '8104' },
      { cliente: 'Agro Sul (Demo)', destino: 'Porto Alegre/RS', descricao: 'Sementes', quantidade: 12, pesoKg: 600, cte: '8105' },
      { cliente: 'Magazine Bahia (Demo)', destino: 'Campinas/SP', descricao: 'Eletrodomésticos', quantidade: 8, pesoKg: 320, cte: '8106' },
      { cliente: 'Eletro Center (Demo)', destino: 'São Paulo/SP', descricao: 'Televisores', quantidade: 5, pesoKg: 150, cte: '8107' },
    ])
  );
  await step('SSA: avaria registrada com foto (Tintas Nordeste → área de avarias)', () =>
    lc('expedicao', `/api/centro-logistico/volumes/${ids['Tintas Nordeste (Demo)']}/avaria`, { descricao: 'Duas latas amassadas e vazando', fotos: [demoPhoto(9)] })
  );
  await step('SSA: saída para entrega (Farmácia Recôncavo)', () =>
    lc('expedicao', '/api/centro-logistico/saida', { volumeIds: [ids['Farmácia Recôncavo (Demo)']], motorista: 'Antônio Ferreira Lima', placa: 'RDV3C03', veiculo: 'VUC', doca: 'RUA A', fotos: [demoPhoto(4)] })
  );
  await step('SSA → GRU: transferência TRF-001 enviada e conferida em Guarulhos sem divergência', async () => {
    const t = await lc<any>('expedicao', '/api/centro-logistico/transferencias', { volumeIds: [ids['Magazine Bahia (Demo)'], ids['Eletro Center (Demo)']], motorista: 'Carlos Transferência', placa: 'TRF1A11', veiculo: 'Carreta', fotos: [demoPhoto(5)] });
    await lc('galpaosp', `/api/centro-logistico/transferencias/${t.transferencia.id}/receber`, { recebidos: t.transferencia.volumeIds, fotos: [demoPhoto(6)] });
  });
  await step('GRU: entrada de coleta em São Paulo (destinos BA vão para a zona TRF)', () =>
    entrada('galpaosp', 'GRU-SP', 'COLETA', { motorista: 'Marcos Paulista', placa: 'SPA2B34', veiculo: 'Carreta sider', transportadora: 'Parceiro SP (Demo)', doca: 'RUA C', origem: 'Grande São Paulo' }, [
      { cliente: 'Calçados Franca (Demo)', destino: 'Salvador/BA', descricao: 'Calçados', quantidade: 40, pesoKg: 480, cte: '9201' },
      { cliente: 'Autopeças ABC (Demo)', destino: 'Camaçari/BA', descricao: 'Autopeças', quantidade: 15, pesoKg: 900, cte: '9202' },
      { cliente: 'Moda SP (Demo)', destino: 'Recife/PE', descricao: 'Confecções', quantidade: 25, pesoKg: 300, cte: '9203' },
      { cliente: 'Cosméticos Paulista (Demo)', destino: 'Campinas/SP', descricao: 'Cosméticos', quantidade: 10, pesoKg: 120, cte: '9204' },
    ])
  );
  await step('GRU → SSA: transferência TRF-002 a caminho (Salvador confere na chegada)', () =>
    lc('galpaosp', '/api/centro-logistico/transferencias', { volumeIds: [ids['Calçados Franca (Demo)'], ids['Autopeças ABC (Demo)']], motorista: 'Roberto Rodrigues', placa: 'GRU5C67', veiculo: 'Carreta baú', previsaoChegadaIso: new Date(Date.now() + 20 * 3600_000).toISOString(), fotos: [demoPhoto(7)] })
  );
  for (const o of out) console.log(`  ${o.ok ? '✔' : '✖'} ${o.ok ? o.texto : `${o.texto}: ${o.erro}`}`);
  return out;
}

/** Envelhece alguns volumes e a transferência para o radar mostrar as 3 cores e o caminhão no meio do mapa. */
function backdateCentro() {
  const file = path.join(ROOT, 'data', 'logistics-center-store.json');
  if (!fs.existsSync(file)) return;
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const ages: Record<string, number> = { 'Ótica Visão (Demo)': 30, 'Pet Shop Litoral (Demo)': 50, 'Agro Sul (Demo)': 90, 'Moda SP (Demo)': 80, 'Tintas Nordeste (Demo)': 28 };
  const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  for (const v of st.volumes) if (ages[v.cliente]) { v.entradaEmIso = ago(ages[v.cliente]); v.entradaEmFormatado = fmt(v.entradaEmIso); if (v.eventos?.[0]) { v.eventos[0].emIso = v.entradaEmIso; v.eventos[0].emFormatado = v.entradaEmFormatado; } }
  for (const t of st.transferencias) if (t.status === 'EM_TRANSITO') { t.saidaEmIso = ago(18); t.saidaEmFormatado = fmt(t.saidaEmIso); }
  fs.writeFileSync(file, JSON.stringify(st));
}


const MODELOS_MARKER = path.join(MARK_DIR, 'demo-modelos.json');
const FOTOS_MARKER = path.join(MARK_DIR, 'demo-fotos-motoristas.json');

/** Foto de exemplo para cada motorista dos fretes de demonstração (aparece na ficha do frete). */
async function seedFotosMotoristas() {
  console.log('\n[demo] Fotos dos motoristas...');
  const admin = await login(ADMIN.login, ADMIN.password);
  const nomes = [...new Set(EXAMPLES.map((e) => e.motorista).filter(Boolean))];
  let ok = 0;
  for (const [i, nome] of nomes.entries()) {
    try {
      await api(admin, 'POST', '/api/motoristas/foto', { nome, foto: demoAvatar(i + 5) });
      ok++;
    } catch (e) {
      console.warn('[demo] foto de', nome, (e as Error).message);
    }
  }
  fs.writeFileSync(FOTOS_MARKER, JSON.stringify({ criadoEm: new Date().toISOString(), motoristas: ok }, null, 2));
  console.log(`[demo] ${ok} de ${nomes.length} motoristas com foto.`);
}

/** 3 modelos prontos em cada página que ainda não tinha exemplo (para apresentar à empresa). */
async function seedModelos() {
  console.log('\n[demo] Modelos de demonstração (3 por página)...');
  const admin = await login(ADMIN.login, ADMIN.password);
  const s: Record<string, Session> = {};
  for (const m of DEMO_TEAM) s[m.key] = await login(m.login, DEMO_PASSWORD).catch(() => admin);
  const out: { pagina: string; texto: string; ok: boolean; erro?: string }[] = [];
  const step = async (pagina: string, texto: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      out.push({ pagina, texto, ok: true });
      console.log(`  ✔ ${pagina.padEnd(24)} ${texto}`);
    } catch (e) {
      out.push({ pagina, texto, ok: false, erro: (e as Error).message });
      console.log(`  ✖ ${pagina.padEnd(24)} ${texto}: ${(e as Error).message}`);
    }
  };
  const day = (plus: number) => new Date(Date.now() + plus * 86400_000).toISOString().slice(0, 10);
  const at = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

  // Motoristas Bloqueados
  const drivers = [
    { name: 'Carlos Eduardo Pinto (Demo)', status: 'BLOQUEADO', categoria: 'Roubo ou desvio de carga', reason: 'Desvio de rota sem justificativa e carga não entregue (exemplo de demonstração).', plates: 'QWE1R23', highlight: true },
    { name: 'Rogério Matos Lima (Demo)', status: 'EM_ANALISE', reason: 'Atraso recorrente nas entregas; aguardando parecer da gerência (exemplo).', plates: 'ASD2F34' },
    { name: 'Wellington Souza Reis (Demo)', status: 'LIBERADO', reason: 'Cadastro conferido, documentos em dia e boas referências (exemplo).', plates: 'ZXC3V45' },
  ];
  for (const [i, d] of drivers.entries()) await step('Motoristas Bloqueados', d.name, () => api(admin, 'POST', '/api/drivers', { ...d, cpf: validCpf(40 + i), phone: '(71) 98765-43' + (10 + i), cnh: digits(11, 50 + i) }));

  // Frota Rodovar
  const vehicles: string[] = [];
  const frota = [
    { placa: 'RDV7A11', modelo: 'Volvo FH 540 (Demo)', tipoVeiculo: 'Carreta Sider', tipoCarroceria: 'Sider', capacidadeKg: 32000, eixos: 6, statusOperacional: 'DISPONIVEL', motoristaResponsavelNome: 'Antônio Ferreira Lima' },
    { placa: 'RDV7B22', modelo: 'Mercedes Atego 2430 (Demo)', tipoVeiculo: 'Truck Baú', tipoCarroceria: 'Baú', capacidadeKg: 14000, eixos: 3, statusOperacional: 'DISPONIVEL', motoristaResponsavelNome: 'Ricardo Gomes Silva' },
    { placa: 'RDV7C33', modelo: 'Fiat Fiorino (Demo)', tipoVeiculo: 'Fiorino', tipoCarroceria: 'Furgão', capacidadeKg: 650, eixos: 2, statusOperacional: 'MANUTENCAO', motoristaResponsavelNome: 'Equipe de apoio' },
  ];
  for (const v of frota) await step('Frota Rodovar', `${v.placa} ${v.modelo}`, async () => {
    const r = await api<any>(s.diretoria, 'POST', '/api/logistica/frota', { ...v, unidadeBase: 'BA - Salvador', quilometragemAtualKm: 120000, observacoes: 'Veículo de exemplo da demonstração.' });
    const id = r?.vehicle?.id || r?.veiculo?.id || r?.item?.id || r?.id;
    if (id) vehicles.push(id);
  });

  // Autorizações de Coleta (Carro da Casa)
  const coletas = [
    { cliente: 'Farma Salvador (Demo)', material: 'Caixas de medicamentos (12 volumes)', enderecoColeta: 'Av. Luís Viana, 6462, Salvador/BA', enderecoEntrega: 'Galpão RODOVAR, Simões Filho/BA', pesoKg: 180 },
    { cliente: 'Ótica Visão (Demo)', material: 'Mostruários e armações', enderecoColeta: 'Rua Chile, 22, Centro, Salvador/BA', enderecoEntrega: 'Galpão RODOVAR, Simões Filho/BA', pesoKg: 60 },
    { cliente: 'Pet Shop Litoral (Demo)', material: 'Sacos de ração (20 un.)', enderecoColeta: 'Av. Oceânica, 900, Salvador/BA', enderecoEntrega: 'Galpão RODOVAR, Simões Filho/BA', pesoKg: 300 },
  ];
  for (const [i, c] of coletas.entries()) await step('Autorizações de Coleta', c.cliente, () => api(s.diretoria, 'POST', '/api/logistica/autorizacoes-coleta', { ...c, dataColetaIso: day(i + 1), horarioColeta: `0${8 + i}:30`, solicitanteSetor: 'Comercial', veiculoFrotaId: vehicles[i % Math.max(1, Math.min(2, vehicles.length))] || vehicles[0], veiculoPlaca: frota[i % 2].placa }));

  // Agenda
  const eventos = [
    { title: 'Reunião de resultados de novembro', category: 'Reunião', dateIso: day(1), start: '09:00', end: '10:00', location: 'Sala de reuniões — Simões Filho' },
    { title: 'Treinamento: novo fluxo da Emissão de Documentos', category: 'Treinamento', dateIso: day(2), start: '14:00', end: '15:30', location: 'Auditório e online' },
    { title: 'Confraternização de fim de ano RODOVAR', category: 'Evento Corporativo', dateIso: day(14), start: '19:00', end: '23:00', location: 'Espaço de eventos — Salvador' },
  ];
  for (const e of eventos) await step('Agenda', e.title, () => api(admin, 'POST', '/api/agenda', { ...e, title: rotulo(e.title), allDay: false, description: 'Evento de exemplo da demonstração.', organizer: 'Diretoria', department: 'Diretoria', visibility: 'Todos', priority: 'Normal', attachments: [], requireRsvp: !REAL }));

  // Documentos
  const docs = [
    { title: 'Manual do Motorista RODOVAR', category: 'Manuais e Procedimentos', description: 'Regras de conduta, segurança e entrega (exemplo).' },
    { title: 'Política de Segurança da Carga', category: 'Políticas da Empresa', description: 'Rastreamento, paradas autorizadas e ocorrências (exemplo).' },
    { title: 'Procedimento: Emissão de CT-e, MDF-e e CIOT', category: 'Manuais e Procedimentos', description: 'Passo a passo do setor de Emissão (exemplo).' },
  ];
  for (const d of docs) await step('Documentos', d.title, () => api(admin, 'POST', '/api/documentos', { ...d, title: rotulo(d.title), version: 'v1.0', fileType: 'PDF', allowedDepartments: 'Todos', contentPreview: d.description }));

  // Minhas Solicitações (chamados internos)
  const chamados = [
    { who: 'comercial', subject: 'Atualização de dados bancários', targetDepartment: 'Recursos Humanos', priority: 'Média', description: 'Troquei de banco e preciso atualizar a conta para o salário (exemplo).' },
    { who: 'expedicao', subject: 'Reembolso de pedágio', targetDepartment: 'Financeiro', priority: 'Alta', description: 'Pedágios pagos na viagem RDV-009 aguardando reembolso (exemplo).' },
    { who: 'monitoramento', subject: 'Troca do monitor da estação 3', targetDepartment: 'Administrativo', priority: 'Baixa', description: 'O monitor está com falha de imagem (exemplo).' },
  ];
  for (const c of chamados) await step('Minhas Solicitações', c.subject, () => api(s[c.who], 'POST', '/api/requests', { ...c, subject: rotulo(c.subject) }));

  // Pagamentos avulsos (chapa, munk, pedágio)
  const pagamentos = [
    { empresa: 'RODOVAR', tipo: 'CHAPA', titulo: 'Chapa na descarga — Recife/PE', valor: '350,00', descricao: 'Dois chapas para descarga das bobinas (exemplo).', beneficiario: { nome: 'Equipe de Chapas Recife (Demo)', chavePix: '81987654321' } },
    { empresa: 'RCK FLUX LOG LTDA', tipo: 'MUNK', titulo: 'Munk para perfis de aço — Maceió/AL', valor: '900,00', descricao: 'Içamento dos perfis no cliente (exemplo).', beneficiario: { nome: 'Munk Alagoas Locações (Demo)', chavePix: '82987654321' } },
    { empresa: 'VL TRANSPORTES', tipo: 'PEDAGIO', titulo: 'Pedágios BR-101 — viagem VG-001', valor: '186,40', descricao: 'Pedágios da viagem consolidada (exemplo).', beneficiario: { nome: 'Antônio Ferreira Lima', chavePix: '71987654321' } },
  ];
  for (const p of pagamentos) await step('Financeiro · Pagamentos', p.titulo, () => api(s.monitoramento, 'POST', '/api/requisicoes-pagamento', { ...p, titulo: rotulo(p.titulo), local: 'Rota do frete', dataServico: day(0), urgente: p.tipo === 'MUNK', anexos: [] }));

  // Escritório do Gerente (anotações e lembretes da Diretoria)
  for (const [i, t] of ['Cobrar canhotos pendentes da semana', 'Rever escala de motoristas de dezembro', 'Negociar tabela de chapas em Recife'].entries())
    await step('Escritório do Gerente', t, async () => {
      await api(s.diretoria, 'POST', '/api/escritorio/notas', { text: rotulo(t), color: ['amarelo', 'azul', 'verde'][i], pinned: i === 0 });
      await api(s.diretoria, 'POST', '/api/escritorio/lembretes', { text: rotulo(t), dueIso: at(4 + i * 20) });
    });

  // RH · Gestão de Pessoas: fichas dos colaboradores, 3 completas com foto e contracheques
  // No sistema real NÃO importa todos os usuários (criaria fichas para a equipe de verdade):
  // só as fichas das 3 pessoas de exemplo são criadas.
  if (!REAL) await step('RH · Gestão de Pessoas', 'Fichas criadas a partir dos usuários', () => api(s.rh, 'POST', '/api/rh/importar-usuarios', {}));
  const painel = await api<any>(s.rh, 'GET', '/api/rh/painel').catch(() => ({ funcionarios: [] }));
  if (REAL) {
    const emp = await api<any>(admin, 'GET', '/api/employees').catch(() => ({ employees: [] }));
    for (const nome of ['Carla Mendes (Demo)', 'Eduardo Santos (Demo)', 'Mônica Ribeiro (Demo)']) {
      if ((painel.funcionarios || []).some((x: any) => x.nome === nome)) continue;
      const u = (emp.employees || []).find((x: any) => x.name === nome);
      const m = DEMO_TEAM.find((t) => t.name === nome);
      const r = await api<any>(s.rh, 'POST', '/api/rh/funcionarios', { nome, userId: u?.id, email: m?.login, setor: m?.department, cargo: m?.roleTitle, contrato: 'CLT', status: 'ATIVO' }).catch(() => null);
      if (r?.funcionario) (painel.funcionarios ||= []).push({ ...r.funcionario, nome, userId: u?.id, email: m?.login, setor: m?.department });
    }
  }
  const comp = (m: number) => { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 7); };
  const fichas = [
    { match: 'Carla', cargo: 'Analista Comercial', nascimento: '1990-12-15', admissao: '2021-03-01', salarioCentavos: 420000, endereco: 'Rua das Hortênsias, 120, Pituba, Salvador/BA · CEP 41810-010' },
    { match: 'Eduardo', cargo: 'Analista de Expedição', nascimento: '1988-07-22', admissao: '2019-08-12', salarioCentavos: 390000, endereco: 'Av. Paralela, 3000, Salvador/BA · CEP 41730-101' },
    { match: 'Mônica', cargo: 'Operadora de Monitoramento', nascimento: '1995-12-03', admissao: '2023-01-16', salarioCentavos: 360000, endereco: 'Rua do Imperador, 45, Simões Filho/BA · CEP 43700-000' },
  ];
  for (const [i, f] of fichas.entries()) {
    // Só as pessoas de exemplo "(Demo)": nunca a ficha de alguém de verdade com o mesmo primeiro nome
    const e = (painel.funcionarios || []).find((x: any) => String(x.nome).includes(f.match) && String(x.nome).includes('(Demo)'));
    if (!e) continue;
    await step('RH · Gestão de Pessoas', `Ficha completa: ${e.nome}`, async () => {
      await api(s.rh, 'POST', '/api/rh/funcionarios', { id: e.id, userId: e.userId, nome: e.nome, cpf: validCpf(70 + i), rg: digits(9, 80 + i), nascimento: f.nascimento, telefone: `(71) 98877-66${10 + i}`, email: e.email, endereco: f.endereco, cargo: f.cargo, setor: e.setor, unidade: 'BA - Salvador', admissao: f.admissao, contrato: 'CLT', salarioCentavos: f.salarioCentavos, banco: 'Banco do Brasil · Ag. 1234 · CC 56789-0', pix: e.email, emergenciaNome: 'Contato da família (Demo)', emergenciaTelefone: `(71) 99911-22${30 + i}`, status: 'ATIVO', foto: demoAvatar(i) });
      for (const m of [0, 1, 2]) await api(s.rh, 'POST', `/api/rh/funcionarios/${e.id}/contracheques`, { competencia: comp(m), fileName: `contracheque-${comp(m)}.pdf`, dataUrl: pdf(`Contracheque de exemplo ${comp(m)} - ${e.nome}`) });
    });
  }

  // MONITORA 2XR: chapa, munk, lembretes e prioridade em 3 fretes ativos
  const fila = await api<any>(s.monitoramento, 'GET', '/api/monitora2xr').catch(() => ({ fretes: [] }));
  // Só fretes de exemplo "(Demo)": no sistema real a fila também tem fretes de verdade
  const ativos = (fila.fretes || []).filter((f: any) => f.situacaoMonitoramento !== 'ENTREGUE' && JSON.stringify(f).includes('(Demo)')).slice(0, 3);
  const prog = [
    { chapa: { status: 'AGENDADO', local: 'ENTREGA', quandoIso: at(3), quantidade: 2, fornecedor: 'Equipe de Chapas Recife (Demo)', contato: '81987654321', valorCentavos: 35000 }, lembrete: 'Ligar para o motorista confirmar a chegada', prioridade: 'URGENTE' },
    { munk: { status: 'SOLICITAR', local: 'ENTREGA' }, lembrete: 'Cotar munk com 2 empresas', prioridade: 'ALTA' },
    { chapa: { status: 'CONFIRMADO', local: 'COLETA', quandoIso: at(20), quantidade: 3, fornecedor: 'Chapas Simões Filho (Demo)', contato: '71987654321' }, munk: { status: 'AGENDADO', local: 'COLETA', quandoIso: at(21), fornecedor: 'Munk Bahia (Demo)', contato: '71987654322' }, lembrete: 'Conferir lacre antes da saída', prioridade: 'NORMAL' },
  ];
  for (const [i, f] of ativos.entries()) {
    const p = prog[i] as any;
    await step('MONITORA 2XR', `${f.protocol}: ${[p.chapa && 'chapa', p.munk && 'munk', 'lembrete'].filter(Boolean).join(', ')}`, async () => {
      if (p.chapa) await api(s.monitoramento, 'POST', `/api/monitora2xr/${f.id}/programacao/chapa`, p.chapa);
      if (p.munk) await api(s.monitoramento, 'POST', `/api/monitora2xr/${f.id}/programacao/munk`, p.munk);
      await api(s.monitoramento, 'POST', `/api/monitora2xr/${f.id}/lembretes`, { texto: rotulo(p.lembrete), quandoIso: at(i === 0 ? -0.5 : 2 + i) });
      await api(s.monitoramento, 'POST', `/api/monitora2xr/${f.id}/prioridade`, { prioridade: p.prioridade });
    });
  }

  fs.mkdirSync(path.dirname(MODELOS_MARKER), { recursive: true });
  fs.writeFileSync(MODELOS_MARKER, JSON.stringify({ criadoEm: new Date().toISOString(), modelos: out }, null, 2));
  return out;
}

const EXTRAS_MARKER = path.join(MARK_DIR, 'demo-extras.json');

/** Modelos das páginas que ainda ficavam vazias: Roteirização, Mensagens e Atendimento RH. */
async function seedExtras() {
  console.log('\n[demo] Modelos extras (Roteirização, Mensagens, Atendimento RH)...');
  const admin = await login(ADMIN.login, ADMIN.password);
  const s: Record<string, Session> = {};
  for (const m of DEMO_TEAM) s[m.key] = await login(m.login, DEMO_PASSWORD).catch(() => admin);
  const out: { pagina: string; texto: string; ok: boolean; erro?: string }[] = [];
  const step = async (pagina: string, texto: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      out.push({ pagina, texto, ok: true });
      console.log(`  ✔ ${pagina.padEnd(24)} ${texto}`);
    } catch (e) {
      out.push({ pagina, texto, ok: false, erro: (e as Error).message });
      console.log(`  ✖ ${pagina.padEnd(24)} ${texto}: ${(e as Error).message}`);
    }
  };
  const day = (plus: number) => new Date(Date.now() + plus * 86400_000).toISOString().slice(0, 10);

  // Roteirização: 3 rotas (rascunho, otimizada e publicada) com cidades reais da Bahia e vizinhos
  const C: Record<string, [number, number, string]> = {
    simoes: [-12.7836, -38.4039, 'Simões Filho/BA'],
    feira: [-12.2664, -38.9663, 'Feira de Santana/BA'],
    alagoinhas: [-12.1356, -38.4192, 'Alagoinhas/BA'],
    aracaju: [-10.9472, -37.0731, 'Aracaju/SE'],
    camacari: [-12.6996, -38.3263, 'Camaçari/BA'],
    lauro: [-12.8978, -38.3271, 'Lauro de Freitas/BA'],
    salvador: [-12.9777, -38.5016, 'Salvador/BA'],
    santoAntonio: [-12.9686, -39.2611, 'Santo Antônio de Jesus/BA'],
    cruz: [-12.6697, -39.1019, 'Cruz das Almas/BA'],
  };
  const parada = (i: number, tipo: string, k: string, cliente: string, endereco: string, pesoKg = 0, volumes = 0, janela?: [string, string]) => ({
    id: `demo-stop-${k}-${i}`,
    ordem: i + 1,
    tipo,
    cidadeUf: C[k][2],
    endereco,
    clienteNome: cliente,
    latitude: C[k][0],
    longitude: C[k][1],
    pesoKg,
    volumes,
    ...(janela ? { janelaInicio: janela[0], janelaFim: janela[1] } : {}),
  });
  const frota = await api<any>(admin, 'GET', '/api/logistica/frota').catch(() => ({ vehicles: [] }));
  const veic = (placa: string) => (frota.vehicles || []).find((v: any) => v.placa === placa);
  const rotas = [
    {
      texto: 'Rota Recôncavo (rascunho, 3 entregas)',
      placa: 'RDV7B22',
      status: 'RASCUNHO',
      otimizar: false,
      horario: '07:00',
      paradas: [
        parada(0, 'ORIGEM_COLETA', 'simoes', 'Galpão RODOVAR', 'Via Parafuso, km 12, CIA Sul'),
        parada(1, 'ENTREGA_PARCIAL', 'cruz', 'Farma Recôncavo (Demo)', 'Rua J.J. Seabra, 140', 1800, 40, ['09:00', '11:00']),
        parada(2, 'ENTREGA_PARCIAL', 'santoAntonio', 'Atacado Sul (Demo)', 'Av. Barros e Almeida, 900', 2600, 55, ['11:00', '14:00']),
        parada(3, 'ENTREGA_FINAL', 'feira', 'Mercantil Feira (Demo)', 'Av. Getúlio Vargas, 3200', 3100, 70, ['15:00', '18:00']),
      ],
    },
    {
      texto: 'Rota Litoral Norte até Aracaju (otimizada)',
      placa: 'RDV7A11',
      status: 'OTIMIZADA',
      otimizar: true,
      horario: '05:30',
      paradas: [
        parada(0, 'ORIGEM_COLETA', 'simoes', 'Galpão RODOVAR', 'Via Parafuso, km 12, CIA Sul'),
        parada(1, 'COLETA_ADICIONAL', 'camacari', 'Plásticos Camaçari (Demo)', 'Polo Industrial, Rua Benzeno, 50', 4200, 30),
        parada(2, 'PARADA_INTERMEDIARIA', 'alagoinhas', 'Posto de apoio (Demo)', 'BR-101, km 110'),
        parada(3, 'ENTREGA_FINAL', 'aracaju', 'Distribuidora Sergipe (Demo)', 'Av. Tancredo Neves, 5500', 9800, 120, ['14:00', '18:00']),
      ],
    },
    {
      texto: 'Rota urbana Salvador (publicada para o motorista)',
      placa: 'RDV7B22',
      status: 'PUBLICADA',
      otimizar: true,
      horario: '08:00',
      paradas: [
        parada(0, 'ORIGEM_COLETA', 'simoes', 'Galpão RODOVAR', 'Via Parafuso, km 12, CIA Sul'),
        parada(1, 'ENTREGA_PARCIAL', 'lauro', 'Clínica Atlântico (Demo)', 'Estrada do Coco, 1200', 400, 12, ['09:00', '10:30']),
        parada(2, 'ENTREGA_FINAL', 'salvador', 'Ótica Visão (Demo)', 'Rua Chile, 22, Centro', 150, 6, ['11:00', '16:00']),
      ],
    },
  ];
  for (const [i, r] of rotas.entries()) {
    await step('Roteirização', r.texto, async () => {
      const v = veic(r.placa);
      const body = {
        paradas: r.paradas,
        otimizar: r.otimizar,
        status: r.status,
        placaVeiculo: r.placa,
        veiculoFrotaId: v?.id,
        dataOperacaoIso: day(i + 1),
        horarioSaidaPrevisto: r.horario,
        motoristaNome: v?.motoristaResponsavelNome || 'Motorista de exemplo (Demo)',
        observacoes: 'Rota de exemplo da demonstração.',
      };
      try {
        await api(admin, 'POST', '/api/logistica/rotas', body);
      } catch (e) {
        // Se houver conflito que impede publicar, salva como otimizada para a rota aparecer mesmo assim
        if (!/409/.test((e as Error).message)) throw e;
        await api(admin, 'POST', '/api/logistica/rotas', { ...body, status: 'OTIMIZADA' });
      }
    });
  }

  // Mensagens: conversas diretas entre os setores
  const emp = await api<any>(admin, 'GET', '/api/employees');
  const idOf = (login: string) => (emp.employees || []).find((e: any) => (e.login || e.email) === login)?.id;
  const sessionOf: Record<string, Session> = { 'administrador@rodovar.com.br': admin };
  for (const m of DEMO_TEAM) sessionOf[m.login] = s[m.key];
  const conversas: { texto: string; falas: [string, string, string][] }[] = [
    {
      texto: 'Comercial ↔ Expedição sobre um frete novo',
      falas: [
        ['comercial.demo@rodovar.com.br', 'expedicao.demo@rodovar.com.br', 'Eduardo, mandei o frete da Cerâmica Bahia Sul para a fila. O cliente pede coleta amanhã cedo.'],
        ['expedicao.demo@rodovar.com.br', 'comercial.demo@rodovar.com.br', 'Recebi, Carla! Já assumi e estou vendo motorista com carreta sider.'],
        ['comercial.demo@rodovar.com.br', 'expedicao.demo@rodovar.com.br', 'Perfeito, obrigada. Me avisa quando liberar para o Monitoramento.'],
      ],
    },
    {
      texto: 'Monitoramento ↔ Emissão sobre documentos',
      falas: [
        ['monitoramento.demo@rodovar.com.br', 'emissao.demo@rodovar.com.br', 'Emília, o caminhão da Metalúrgica Paraguaçu já carregou. Consegue emitir CT-e e MDF-e?'],
        ['emissao.demo@rodovar.com.br', 'monitoramento.demo@rodovar.com.br', 'Assumi agora. É terceiro, então vou gerar o CIOT também. Em 20 minutos te aviso.'],
      ],
    },
    {
      texto: 'Administrador ↔ Financeiro sobre pagamentos',
      falas: [
        ['administrador@rodovar.com.br', 'financeiro.demo@rodovar.com.br', 'Fábio, pode priorizar o saldo do frete da Aços Nordeste? O canhoto já chegou.'],
        ['financeiro.demo@rodovar.com.br', 'administrador@rodovar.com.br', 'Pode deixar, pago ainda hoje e anexo o comprovante no frete.'],
      ],
    },
  ];
  for (const c of conversas) {
    await step('Mensagens', c.texto, async () => {
      for (const [de, para, texto] of c.falas) {
        const to = idOf(para);
        if (!to) throw new Error(`Colaborador ${para} não encontrado`);
        await api(sessionOf[de], 'POST', `/api/mensagens/com/${to}`, { texto });
      }
    });
  }

  // Atendimento RH: 3 atendimentos externos em fases diferentes
  const atend = [
    { clientName: 'Transportes Litoral LTDA (Demo)', document: validCnpj(90), service: 'Folha de pagamento terceirizada', reference: 'Competência 11/2026', amountCents: 185000, email: 'rh@litoral-demo.com.br', dueDate: day(10), next: 'ANALYZE' },
    { clientName: 'Mariana Oliveira Santos (Demo)', document: validCpf(91), service: 'Rescisão contratual', reference: 'Processo 0042', amountCents: 45000, email: 'mariana.demo@email.com', dueDate: day(5), next: 'NOTE' },
    { clientName: 'Logística Recôncavo ME (Demo)', document: validCnpj(92), service: 'Admissão de colaboradores', reference: '3 admissões dez/2026', amountCents: 96000, email: '', dueDate: day(15), next: '' },
  ];
  for (const a of atend) {
    await step('Atendimento RH', `${a.service} — ${a.clientName}`, async () => {
      const { next, ...body } = a;
      const r = await api<any>(s.rh, 'POST', '/api/rh-external', body);
      const id = r?.request?.id;
      if (id && next === 'ANALYZE') await api(s.rh, 'POST', `/api/rh-external/${id}/action`, { action: 'ANALYZE' });
      if (id && next === 'NOTE') await api(s.rh, 'POST', `/api/rh-external/${id}/action`, { action: 'NOTE', text: 'Cliente enviou os documentos por e-mail; conferir termo de rescisão antes de seguir.' });
    });
  }

  fs.mkdirSync(path.dirname(EXTRAS_MARKER), { recursive: true });
  fs.writeFileSync(EXTRAS_MARKER, JSON.stringify({ criadoEm: new Date().toISOString(), modelos: out }, null, 2));
  return out;
}

const FLUXO_MARKER = path.join(MARK_DIR, 'demo-fluxo.json');

/**
 * Caso completo para treinar a equipe, do Comercial à Expedição:
 * propostas em todas as situações, a proposta aprovada virando frete contratado na fila da Expedição,
 * a coleta com o Carro da Casa, a entrada no Centro Logístico e a rota na Roteirização.
 * O resto do caminho (Emissão, Monitoramento, Financeiro) já tem um frete de exemplo em cada etapa.
 */
async function seedFluxo() {
  console.log('\n[demo] Caso completo: Proposta → Frete → Carro da Casa → Centro Logístico → Roteirização...');
  const admin = await login(ADMIN.login, ADMIN.password);
  const s: Record<string, Session> = {};
  for (const m of DEMO_TEAM) s[m.key] = await login(m.login, DEMO_PASSWORD).catch(() => admin);
  const out: { pagina: string; texto: string; ok: boolean; erro?: string }[] = [];
  const step = async (pagina: string, texto: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      out.push({ pagina, texto, ok: true });
      console.log(`  ✔ ${pagina.padEnd(24)} ${texto}`);
    } catch (e) {
      out.push({ pagina, texto, ok: false, erro: (e as Error).message });
      console.log(`  ✖ ${pagina.padEnd(24)} ${texto}: ${(e as Error).message}`);
    }
  };
  const day = (plus: number) => new Date(Date.now() + plus * 86400_000).toISOString().slice(0, 10);
  const condicoes = (extra: Record<string, unknown> = {}) => ({
    validadeDias: 15,
    formaPagamento: 'Boleto bancário',
    prazoPagamento: '28 dias após a entrega',
    seguro: 'RCTR-C e RCF-DC inclusos até o valor declarado da mercadoria',
    pedagio: 'INCLUSO',
    icms: 'INCLUSO',
    carregamento: 'Carga e descarga por conta do cliente',
    observacoes: 'Proposta de exemplo da demonstração.',
    ...extra,
  });

  // 1. Propostas de Frete: uma em cada situação, nas três empresas do grupo
  const HIST = { nome: 'Distribuidora Sertão Forte (Demo)', cnpj: validCnpj(60), contato: 'Rafael Moura', telefone: '(75) 99876-5432', email: 'compras@sertaoforte-demo.com.br', cidade: 'Feira de Santana/BA' };
  const propostas = [
    {
      texto: 'PF aprovada (RODOVAR) — vira o frete do caso completo',
      fim: 'APROVADA',
      body: {
        empresa: 'RODOVAR', unidade: 'BA - Salvador', cliente: HIST,
        apresentacao: 'Conforme conversamos, segue a proposta para o transporte das suas cargas de Feira de Santana para Petrolina, com carreta dedicada e rastreamento em tempo real.',
        itens: [{ origem: 'Feira de Santana/BA', destino: 'Petrolina/PE', tipoCarga: 'Alimentos secos (paletizados)', veiculo: 'Carreta Sider', peso: '24 t', quantidade: 1, valor: 7800, valorMercadoria: 185000, prazo: '2 dias' }],
        condicoes: condicoes(),
      },
    },
    {
      texto: 'PF enviada (VL), esperando o cliente — aprovar ao vivo no treinamento',
      fim: 'ENVIADA',
      body: {
        empresa: 'VL TRANSPORTES', unidade: 'BA - Salvador',
        cliente: { nome: 'Supermercados Litoral (Demo)', cnpj: validCnpj(61), contato: 'Juliana Prates', telefone: '(71) 99654-3210', email: 'logistica@litoral-demo.com.br', cidade: 'Salvador/BA' },
        apresentacao: 'Proposta para o abastecimento das lojas de Aracaju e Maceió, com saída do nosso galpão de Simões Filho.',
        itens: [
          { origem: 'Simões Filho/BA', destino: 'Aracaju/SE', tipoCarga: 'Mercearia e bebidas', veiculo: 'Truck Baú', peso: '12 t', quantidade: 2, valor: 3900, valorMercadoria: 96000, prazo: '1 dia' },
          { origem: 'Simões Filho/BA', destino: 'Maceió/AL', tipoCarga: 'Mercearia e bebidas', veiculo: 'Carreta Baú', peso: '25 t', quantidade: 1, valor: 6200, valorMercadoria: 210000, prazo: '2 dias' },
        ],
        condicoes: condicoes({ pedagio: 'NAO_INCLUSO', prazoPagamento: '21 dias' }),
      },
    },
    {
      texto: 'PF recusada (RCK), com o motivo registrado',
      fim: 'RECUSADA',
      motivo: 'Cliente fechou com outra transportadora por preço (R$ 900 abaixo).',
      body: {
        empresa: 'RCK FLUX LOG LTDA', unidade: 'BA - Salvador',
        cliente: { nome: 'Química Camaçari (Demo)', cnpj: validCnpj(62), contato: 'Otávio Reis', telefone: '(71) 99432-1098', email: 'suprimentos@quimica-demo.com.br', cidade: 'Camaçari/BA' },
        itens: [{ origem: 'Camaçari/BA', destino: 'Guarulhos/SP', tipoCarga: 'Resinas em bombonas', veiculo: 'Carreta Sider', peso: '27 t', quantidade: 1, valor: 14500, valorMercadoria: 320000, prazo: '4 dias' }],
        condicoes: condicoes({ icms: 'NAO_INCLUSO' }),
      },
    },
    {
      texto: 'PF em rascunho (RODOVAR), ainda sendo montada',
      fim: 'RASCUNHO',
      body: {
        empresa: 'RODOVAR', unidade: 'BA - Salvador',
        cliente: { nome: 'Construtora Horizonte (Demo)', contato: 'Engenheiro Paulo', telefone: '(71) 99321-0987', cidade: 'Lauro de Freitas/BA' },
        itens: [{ origem: 'Candeias/BA', destino: 'Lauro de Freitas/BA', tipoCarga: 'Vergalhões e telas', veiculo: 'Truck', peso: '10 t', quantidade: 3, valor: 1450, valorMercadoria: 60000, prazo: 'Mesmo dia' }],
        condicoes: condicoes({ validadeDias: 7 }),
      },
    },
  ];
  let numeroAprovada = '';
  let propostaAprovada: any = null;
  for (const p of propostas) {
    await step('Propostas de Frete', p.texto, async () => {
      const r = await api<any>(s.comercial, 'POST', '/api/propostas-frete', p.body);
      const prop = r?.proposta || r;
      if (p.fim !== 'RASCUNHO') await api(s.comercial, 'POST', `/api/propostas-frete/${prop.id}/status`, { status: 'ENVIADA' });
      if (p.fim === 'APROVADA' || p.fim === 'RECUSADA') await api(s.comercial, 'POST', `/api/propostas-frete/${prop.id}/status`, { status: p.fim, motivo: p.motivo });
      if (p.fim === 'APROVADA') {
        numeroAprovada = prop.numero;
        propostaAprovada = prop;
      }
    });
  }

  // 2. Fretes Comercial: a proposta aprovada vira frete contratado e vai para a fila da Expedição
  let freightId = '';
  let protocolo = '';
  await step('Fretes Comercial', `Frete contratado da proposta ${numeroAprovada || 'aprovada'}, enviado à Expedição`, async () => {
    const r = await api<any>(s.comercial, 'POST', '/api/meus-fretes', {
      cliente: HIST.nome,
      clienteCnpj: HIST.cnpj,
      clienteTelefone: '75998765432',
      clienteContato: HIST.contato,
      origemCidadeUf: 'Feira de Santana/BA',
      destinoCidadeUf: 'Petrolina/PE',
      enderecoColeta: 'Av. Eduardo Fróes da Mota, 4500, CIS, Feira de Santana/BA',
      enderecoEntrega: 'Rua do Comércio Atacadista, 210, Distrito Industrial, Petrolina/PE',
      tipoCarga: 'Alimentos secos (paletizados)',
      valorCobradoClienteCentavos: 780000,
      pesoKg: 24000,
      volumes: 26,
      veiculoNecessario: 'Carreta Sider',
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
      dataColetaIso: day(1),
      dataEntregaPrevistaIso: day(3),
      propostaId: propostaAprovada?.id,
      propostaNumero: numeroAprovada,
      propostaValorMercadoriaCentavos: 18_500_000,
      instrucoesColetaEntrega: `Proposta ${numeroAprovada} aprovada pelo cliente. Mercadoria declarada: R$ 185.000,00. Agendar a descarga com Rafael.`,
      confirmAndSendToExpedicao: true,
    });
    freightId = r.freight.id;
    protocolo = r.freight.protocol || freightId;
    if (propostaAprovada) await api(s.comercial, 'POST', `/api/propostas-frete/${propostaAprovada.id}/fretes`, { itemId: propostaAprovada.itens[0].id, freightId, protocolo });
  });

  // 3. Carro da Casa: coleta de volumes avulsos do mesmo cliente, com veículo da frota
  const frota = await api<any>(admin, 'GET', '/api/logistica/frota').catch(() => ({ vehicles: [] }));
  const carro = (frota.vehicles || []).find((v: any) => v.placa === 'RDV7B22') || (frota.vehicles || []).find((v: any) => v.statusOperacional === 'DISPONIVEL');
  await step('Autorizações de Coleta', 'Carro da Casa busca 6 volumes avulsos da Sertão Forte em Salvador', () =>
    api(s.diretoria, 'POST', '/api/logistica/autorizacoes-coleta', {
      cliente: HIST.nome,
      material: 'Caixas de amostras e material de ponto de venda (6 volumes)',
      enderecoColeta: 'Av. Tancredo Neves, 1632, Caminho das Árvores, Salvador/BA',
      enderecoEntrega: 'Galpão RODOVAR, Via Parafuso km 12, Simões Filho/BA',
      pesoKg: 140,
      dataColetaIso: day(1),
      horarioColeta: '09:00',
      solicitanteSetor: 'Comercial',
      veiculoFrotaId: carro?.id,
      veiculoPlaca: carro?.placa || 'RDV7B22',
    })
  );

  // 4. Centro Logístico: os volumes da coleta entram no galpão de Salvador com destino Petrolina
  await step('Centro Logístico', 'Entrada no galpão SSA dos 6 volumes da Sertão Forte (destino Petrolina/PE)', () =>
    api(s.expedicao, 'POST', '/api/centro-logistico/entrada', {
      unidade: 'SSA-BA',
      tipo: 'COLETA',
      motorista: carro?.motoristaResponsavelNome || 'Ricardo Gomes Silva',
      placa: carro?.placa || 'RDV7B22',
      veiculo: 'Truck baú (Carro da Casa)',
      transportadora: 'RODOVAR Frota Própria',
      doca: 'RUA A',
      origem: 'Salvador/BA',
      fotos: [demoPhoto(2), demoPhoto(3)],
      volumes: [{ cliente: HIST.nome, destino: 'Petrolina/PE', descricao: 'Amostras e material de ponto de venda', quantidade: 6, pesoKg: 140, cte: '8150', nfe: 'NF-e 55120' }],
    })
  );

  // 5. Roteirização: rota em rascunho levando a carga da Sertão Forte (coleta em Feira, entrega em Petrolina)
  const C: Record<string, [number, number, string]> = {
    simoes: [-12.7836, -38.4039, 'Simões Filho/BA'],
    feira: [-12.2664, -38.9663, 'Feira de Santana/BA'],
    juazeiro: [-9.4111, -40.4986, 'Juazeiro/BA'],
    petrolina: [-9.3891, -40.503, 'Petrolina/PE'],
  };
  const parada = (i: number, tipo: string, k: string, clienteNome: string, endereco: string, pesoKg = 0, volumes = 0, janela?: [string, string]) => ({
    id: `demo-fluxo-${k}-${i}`, ordem: i + 1, tipo, cidadeUf: C[k][2], endereco, clienteNome,
    latitude: C[k][0], longitude: C[k][1], pesoKg, volumes, ...(janela ? { janelaInicio: janela[0], janelaFim: janela[1] } : {}),
  });
  const carreta = (frota.vehicles || []).find((v: any) => v.placa === 'RDV7A11');
  await step('Roteirização', 'Rota Sertão: galpão → coleta em Feira → Juazeiro → Petrolina (rascunho para otimizar ao vivo)', () =>
    api(admin, 'POST', '/api/logistica/rotas', {
      paradas: [
        parada(0, 'ORIGEM_COLETA', 'simoes', 'Galpão RODOVAR', 'Via Parafuso, km 12, CIA Sul', 140, 6),
        parada(1, 'COLETA_ADICIONAL', 'feira', HIST.nome, 'Av. Eduardo Fróes da Mota, 4500, CIS', 24000, 26, ['07:00', '10:00']),
        parada(2, 'ENTREGA_PARCIAL', 'juazeiro', 'Atacado Vale do São Francisco (Demo)', 'Av. Raul Alves, 800', 3000, 8, ['08:00', '12:00']),
        parada(3, 'ENTREGA_FINAL', 'petrolina', HIST.nome, 'Rua do Comércio Atacadista, 210, Distrito Industrial', 21140, 24, ['13:00', '17:00']),
      ],
      otimizar: false,
      status: 'RASCUNHO',
      placaVeiculo: carreta?.placa || 'RDV7A11',
      veiculoFrotaId: carreta?.id,
      dataOperacaoIso: day(1),
      horarioSaidaPrevisto: '05:00',
      motoristaNome: carreta?.motoristaResponsavelNome || 'Antônio Ferreira Lima',
      observacoes: `Rota do caso completo de treinamento (frete ${protocolo}, proposta ${numeroAprovada}).`,
    })
  );

  fs.mkdirSync(path.dirname(FLUXO_MARKER), { recursive: true });
  fs.writeFileSync(FLUXO_MARKER, JSON.stringify({ criadoEm: new Date().toISOString(), protocolo, freightId, proposta: numeroAprovada, modelos: out }, null, 2));
  return out;
}

function printGuide() {
  const line = '─'.repeat(78);
  if (REAL) {
    console.log(`\n${line}\n  EXEMPLOS CADASTRADOS NO SISTEMA REAL — http://localhost:${PORT}\n${line}`);
    console.log(`  Senha de todas as contas de exemplo (anote, não aparece de novo): ${DEMO_PASSWORD}`);
    console.log('  Administrador: a sua senha de sempre.');
    console.log('  Para tirar os exemplos: Administração → Backups → restaurar o backup feito antes');
    console.log(`  (o nome está em data/exemplos-demo/backups-antes-dos-exemplos.txt).\n`);
  } else {
    console.log(`\n${line}\n  DEMONSTRAÇÃO RODOVAR CONECTA — http://localhost:${PORT}${HOST === '0.0.0.0' ? ' (também pela rede)' : ''}\n${line}`);
    console.log(`  Senha de todos os colaboradores de exemplo: ${DEMO_PASSWORD}`);
    console.log(`  Administrador: ${ADMIN.login} / ${ADMIN.password}\n`);
  }
  for (const m of DEMO_TEAM) console.log(`  ${m.department.padEnd(22)} ${m.login.padEnd(36)} → ${m.pages}`);
  if (fs.existsSync(MARKER)) {
    const { fretes } = JSON.parse(fs.readFileSync(MARKER, 'utf8'));
    console.log('\n  Fretes de exemplo:');
    for (const f of fretes) console.log(`  ${f.ok ? '✔' : '✖'} ${String(f.protocolo).padEnd(10)} ${f.explica}`);
    const { viagens = [] } = JSON.parse(fs.readFileSync(MARKER, 'utf8'));
    if (viagens.length) {
      console.log('\n  Viagens consolidadas:');
      for (const v of viagens) console.log(`  ${v.ok ? '✔' : '✖'} ${String(v.protocolo).padEnd(16)} ${v.ok ? v.explica : v.erro}`);
    }
    const { centro = [] } = JSON.parse(fs.readFileSync(MARKER, 'utf8'));
    if (centro.length) {
      console.log('\n  Centro Logístico (menu "Centro Logístico"):');
      for (const c of centro) console.log(`  ${c.ok ? '✔' : '✖'} ${c.ok ? c.texto : `${c.texto}: ${c.erro}`}`);
    }
  }
  if (fs.existsSync(MODELOS_MARKER)) {
    const { modelos = [] } = JSON.parse(fs.readFileSync(MODELOS_MARKER, 'utf8'));
    console.log('\n  Modelos por página:');
    for (const m of modelos) console.log(`  ${m.ok ? '✔' : '✖'} ${String(m.pagina).padEnd(24)} ${m.ok ? m.texto : `${m.texto}: ${m.erro}`}`);
  }
  if (fs.existsSync(EXTRAS_MARKER)) {
    const { modelos = [] } = JSON.parse(fs.readFileSync(EXTRAS_MARKER, 'utf8'));
    for (const m of modelos) console.log(`  ${m.ok ? '✔' : '✖'} ${String(m.pagina).padEnd(24)} ${m.ok ? m.texto : `${m.texto}: ${m.erro}`}`);
  }
  if (fs.existsSync(FLUXO_MARKER)) {
    const { modelos = [], protocolo, proposta } = JSON.parse(fs.readFileSync(FLUXO_MARKER, 'utf8'));
    console.log(`\n  Caso completo do Comercial à Expedição (proposta ${proposta}, frete ${protocolo}):`);
    for (const m of modelos) console.log(`  ${m.ok ? '✔' : '✖'} ${String(m.pagina).padEnd(24)} ${m.ok ? m.texto : `${m.texto}: ${m.erro}`}`);
  }
  console.log(`\n  Roteiro passo a passo: demonstracao/ROTEIRO.md`);
  console.log(`\n  Para parar: Ctrl+C. Para recomeçar do zero: npm run demo -- --reset\n${line}\n`);
}

function perguntar(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          process.stdout.write('\nCancelado. Nada foi alterado.\n');
          process.exit(1);
        }
        if (c === '\u007f' || c === '\b') {
          if (value) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (c >= ' ') {
          value += c;
          process.stdout.write(hidden ? '*' : c);
        }
      }
    };
    stdin.on('data', onData);
  });
}

/** Cadastra os exemplos no sistema REAL que já está ligado, depois de um backup verificado. */
async function mainReal() {
  const line = '─'.repeat(78);
  console.log(`\n${line}\n  EXEMPLOS DE DEMONSTRAÇÃO NO SISTEMA REAL — ${BASE}\n${line}`);
  const health = await fetch(BASE + '/api/health').catch(() => null);
  if (!health?.ok) {
    console.error(`  O sistema não está ligado em ${BASE}. Ligue o servidor (npm.cmd start) e rode de novo.`);
    process.exit(1);
  }
  console.log('  O que vai acontecer:');
  console.log('   1. Backup completo e verificado dos dados (Administração → Backups).');
  console.log('   2. Contas de exemplo *.demo@rodovar.com.br, uma por setor, com senha nova sorteada.');
  console.log('   3. Fretes, clientes, frota, agenda, mural, RH etc. de exemplo, todos marcados "(Demo)".');
  console.log('  A equipe vai ver esses exemplos e pode receber avisos no sino sobre eles.');
  console.log('  Para tirar tudo depois: restaure o backup do passo 1 em Administração → Backups.\n');

  ADMIN.password = await perguntar(`  Senha do ${ADMIN.login}: `, true);
  const admin = await login(ADMIN.login, ADMIN.password).catch((e) => {
    console.error(`  ${(e as Error).message}\n  Nada foi alterado.`);
    process.exit(1);
  });
  const ok = (await perguntar('  Para continuar digite EXEMPLOS: ', false)).trim().toUpperCase();
  if (ok !== 'EXEMPLOS') {
    console.log('  Cancelado. Nada foi alterado.');
    process.exit(0);
  }

  console.log('\n[exemplos] Fazendo o backup...');
  const b = await api<any>(admin, 'POST', '/api/admin/backups', { observacao: 'Antes dos exemplos de demonstração (Demo)' }).catch((e) => {
    console.error(`  Backup falhou: ${(e as Error).message}\n  Nada foi cadastrado.`);
    process.exit(1);
  });
  const entry = b?.entry || {};
  if (entry.verifiedOk === false) {
    console.error(`  O backup ${entry.fileName} não passou na verificação. Nada foi cadastrado.`);
    process.exit(1);
  }
  console.log(`  ✔ Backup ${entry.fileName} (${entry.fileCount} arquivos) — guarde este nome.`);
  fs.mkdirSync(MARK_DIR, { recursive: true });
  fs.appendFileSync(path.join(MARK_DIR, 'backups-antes-dos-exemplos.txt'), `${new Date().toISOString()}  ${entry.fileName}  id=${entry.id}\n`);

  // Contas de exemplo que já existem (rodada anterior) recebem a senha nova desta rodada
  const existentes = await api<any>(admin, 'GET', '/api/employees').catch(() => ({ employees: [] }));
  for (const m of DEMO_TEAM) {
    const ja = (existentes.employees || []).find((e: any) => (e.login || e.email) === m.login);
    if (ja) await api(admin, 'POST', `/api/admin/users/${ja.id}/password`, { password: DEMO_PASSWORD, mustChangePassword: false }).catch(() => null);
  }

  if (!fs.existsSync(MARKER)) await seed();
  if (!fs.existsSync(MODELOS_MARKER)) await seedModelos();
  if (!fs.existsSync(EXTRAS_MARKER)) await seedExtras();
  printGuide();
}

async function main() {
  if (REAL) return mainReal();
  if (!fs.existsSync(path.join(PROJECT, 'dist', 'index.html'))) {
    console.error('[demo] Falta a build. Rode antes: npm run build');
    process.exit(1);
  }
  if (process.argv.includes('--reset') && fs.existsSync(ROOT)) {
    fs.rmSync(ROOT, { recursive: true, force: true });
    console.log('[demo] Demonstração anterior apagada.');
  }
  fs.mkdirSync(ROOT, { recursive: true });
  const needSeed = !fs.existsSync(MARKER);

  let restarting = false;
  const startServer = () => spawn(process.execPath, [path.join('node_modules', 'tsx', 'dist', 'cli.mjs'), 'server.ts'], {
    cwd: PROJECT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      HOST,
      RODOVAR_DATA_ROOT: ROOT,
      // Senha do administrador da demonstração (só vale para a base nova em data-demo)
      RODOVAR_BOOTSTRAP_ADMIN_PASSWORD: ADMIN.password,
      RODOVAR_BOOTSTRAP_TEST_PASSWORD: '',
      // Nunca conversar com o banco real: a demonstração vive só na pasta data-demo
      DATABASE_URL: '',
      POSTGRES_URL: '',
      POSTGRES_PRISMA_URL: '',
      DATABASE_URL_UNPOOLED: '',
      BLOB_READ_WRITE_TOKEN: '',
    },
  });
  const relay = (buf: Buffer) => {
    const t = buf.toString();
    if (/error|erro|fatal|running on/i.test(t)) process.stdout.write('[servidor] ' + t);
  };
  const attach = (c: ChildProcess) => {
    c.stdout?.on('data', relay);
    c.stderr?.on('data', relay);
    c.on('exit', (code) => {
      if (restarting) return;
      console.log(`[demo] Servidor da demonstração encerrado (código ${code}).`);
      process.exit(code ?? 0);
    });
    return c;
  };
  let child = attach(startServer());
  const stop = () => {
    child.kill('SIGINT');
    setTimeout(() => process.exit(0), 1500);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  await waitForServer(child);
  if (needSeed) {
    await seed();
    // Espera as gravações pendentes, para o servidor, envelhece os dados de exemplo e sobe de novo
    restarting = true;
    await new Promise((r) => setTimeout(r, 3000));
    const exited = new Promise((r) => child.once('exit', r));
    child.kill('SIGINT');
    await exited;
    backdateCentro();
    child = attach(startServer());
    restarting = false;
    await waitForServer(child);
  }
  if (!fs.existsSync(MODELOS_MARKER)) await seedModelos();
  if (!fs.existsSync(FOTOS_MARKER)) await seedFotosMotoristas();
  if (!fs.existsSync(EXTRAS_MARKER)) await seedExtras();
  if (!fs.existsSync(FLUXO_MARKER)) await seedFluxo();
  printGuide();
  if (process.argv.includes('--somente-semear')) stop();
}

main().catch((e) => {
  console.error('[demo]', (e as Error).message);
  process.exit(1);
});
