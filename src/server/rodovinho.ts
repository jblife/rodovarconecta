// Rodovinho: o mascote da RODOVAR (o pneu sorridente) com vida própria no timeline.
// Dá bom dia, conforta, parabeniza nas datas comemorativas do Brasil, comenta quando faz sentido
// e responde quem o menciona (@Rodovinho) sobre fretes, pessoas e a operação — sempre positivo.
// Funciona 100% no servidor, sem chave externa: regras, dados reais do sistema e frases variadas.
import crypto from 'node:crypto';
import type { Employee, SocialComment, SocialPost, UnifiedFreightRecord } from '../types/index.ts';
import { getUnifiedFreightsSnapshot, pushPortalNotification } from './unifiedFreightEngine.ts';
import { canViewFinanceiroPageValues } from '../lib/permissions.ts';
import { muralSystemHooks } from './mural.ts';

export const RODOVINHO = {
  id: 'rodovinho',
  name: 'Rodovinho',
  avatar: '/assets/rodovinho/rodovinho-avatar.webp',
  role: 'Mascote oficial · IA da RODOVAR',
  department: 'RODOVAR',
} as const;

export interface RodovinhoState {
  lastMorning?: string;
  lastAfternoon?: string;
  lastMentionedUserId?: string;
}

// ---------------------------------------------------------------- utilidades
const pick = <T>(list: readonly T[], seed?: number): T => list[Math.abs(seed ?? Math.floor(Math.random() * 1e9)) % list.length];
const firstName = (n?: string) => String(n || '').trim().split(/\s+/)[0] || '';
const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const spNow = (d = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hour12: false }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return { ymd: `${get('year')}-${get('month')}-${get('day')}`, md: `${get('month')}-${get('day')}`, year: Number(get('year')), hour: Number(get('hour')) % 24, weekday: get('weekday') };
};
const dateBr = (iso?: string) => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const money = (c?: number) => (Number(c) ? (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '');

// ---------------------------------------------------------------- moderação
const OFFENSIVE = /\b(porra|caralho|merda|bosta|puta|puto|fdp|vagabund|desgra[cç]|arrombad|cuz[aã]o|idiota|imbecil|otari|babaca|lixo de|vai se f|vsf|pqp|corno|viado|retardad|burr[oa]s?|cala a boca|odeio voc)/i;
export const isOffensive = (text: string) => OFFENSIVE.test(norm(text)) || OFFENSIVE.test(String(text || ''));
/** Resposta padrão quando a conversa sai do limite. */
export const OUT_OF_BOUNDS = '(....) ......';

// ---------------------------------------------------------------- datas comemorativas do Brasil
function easter(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}
const md = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const nthSunday = (year: number, month: number, n: number) => {
  const first = new Date(Date.UTC(year, month - 1, 1));
  return new Date(Date.UTC(year, month - 1, 1 + ((7 - first.getUTCDay()) % 7) + 7 * (n - 1)));
};

export interface Celebration { name: string; message: string; tone: 'festa' | 'respeito' }
const FIXED: Record<string, Celebration> = {
  '01-01': { name: 'Ano Novo', tone: 'festa', message: 'Feliz Ano Novo, família RODOVAR! 🎆 Que este ano venha com estradas livres, cargas seguras e muitas conquistas juntos!' },
  '01-20': { name: 'Dia de São Sebastião', tone: 'festa', message: 'Hoje é dia de São Sebastião! Que a fé e a proteção acompanhem cada viagem. 🙏' },
  '03-08': { name: 'Dia Internacional da Mulher', tone: 'festa', message: 'Feliz Dia da Mulher! 💐 Às mulheres da RODOVAR — no escritório, no galpão e na estrada — nosso respeito e gratidão. Vocês movem tudo!' },
  '03-15': { name: 'Dia do Consumidor', tone: 'festa', message: 'Dia do Consumidor! Lembrando: cliente bem atendido volta sempre. Bora caprichar no atendimento hoje! 🤝' },
  '04-21': { name: 'Tiradentes', tone: 'festa', message: 'Feriado de Tiradentes! 🇧🇷 Quem está na estrada hoje: atenção redobrada e bom descanso para quem folga!' },
  '05-01': { name: 'Dia do Trabalhador', tone: 'festa', message: 'Feliz Dia do Trabalhador! 💪 Cada frete entregue tem o suor de muita gente boa. Obrigado, time RODOVAR!' },
  '06-12': { name: 'Dia dos Namorados', tone: 'festa', message: 'Feliz Dia dos Namorados! ❤️ Que o amor chegue no prazo e sem avaria, hein? 😄' },
  '06-24': { name: 'São João', tone: 'festa', message: 'Viva São João! 🌽🔥 Arraiá da RODOVAR liberado: forró, milho e muita alegria. Quem vai pra festa? Cuidado na estrada!' },
  '07-02': { name: 'Independência da Bahia', tone: 'festa', message: 'Viva o 2 de Julho! 💚💛 Dia da Independência da Bahia — orgulho de ser baiano!' },
  '07-25': { name: 'Dia do Motorista', tone: 'festa', message: 'Feliz Dia do Motorista e de São Cristóvão! 🚛 Vocês são o coração da RODOVAR. Que São Cristóvão proteja cada quilômetro!' },
  '08-11': { name: 'Dia do Estudante', tone: 'festa', message: 'Dia do Estudante! 📚 Nunca é tarde para aprender algo novo. Qual curso você quer fazer este ano?' },
  '09-07': { name: 'Independência do Brasil', tone: 'festa', message: 'Feliz 7 de Setembro! 🇧🇷 Viva o Brasil que a gente ajuda a mover todos os dias!' },
  '09-16': { name: 'Dia Nacional do Caminhoneiro', tone: 'festa', message: 'Feliz Dia do Caminhoneiro! 🚚💛 Sem vocês o Brasil para. Nosso muito obrigado a cada parceiro da estrada!' },
  '09-21': { name: 'Dia da Árvore', tone: 'festa', message: 'Dia da Árvore! 🌳 Rota bem planejada também é menos combustível e mais natureza.' },
  '10-12': { name: 'Dia das Crianças e de N. S. Aparecida', tone: 'festa', message: 'Feliz Dia das Crianças! 🧸 E um salve à Padroeira do Brasil. Que a criança que mora em você sorria hoje!' },
  '10-15': { name: 'Dia do Professor', tone: 'festa', message: 'Feliz Dia do Professor! 🍎 Um salve a quem ensina — e a cada colega que ensina o outro aqui na RODOVAR.' },
  '10-28': { name: 'Dia do Servidor', tone: 'festa', message: 'Dia do Servidor Público! Obrigado a quem cuida das estradas e dos serviços que usamos todo dia.' },
  '11-02': { name: 'Finados', tone: 'respeito', message: 'Hoje, Dia de Finados, deixo um abraço carinhoso a quem sente saudade de alguém especial. 🕊️' },
  '11-15': { name: 'Proclamação da República', tone: 'festa', message: 'Feriado da Proclamação da República! 🇧🇷 Estrada com movimento: direção defensiva sempre!' },
  '11-20': { name: 'Dia da Consciência Negra', tone: 'respeito', message: 'Dia da Consciência Negra. ✊🏾 Respeito, igualdade e orgulho da nossa história. A RODOVAR é feita de diversidade!' },
  '12-24': { name: 'Véspera de Natal', tone: 'festa', message: 'Véspera de Natal! 🎄 Que a noite seja de paz e de mesa cheia. Quem está na estrada: chegue bem em casa!' },
  '12-25': { name: 'Natal', tone: 'festa', message: 'Feliz Natal, família RODOVAR! 🎅🎁 Obrigado por cada entrega deste ano. Muita paz e amor para vocês e suas famílias!' },
  '12-31': { name: 'Réveillon', tone: 'festa', message: 'Último dia do ano! 🥂 Obrigado por cada desafio vencido juntos. Bora fechar com chave de ouro!' },
};
export function celebrationFor(date = new Date()): Celebration | null {
  const n = spNow(date);
  if (FIXED[n.md]) return FIXED[n.md];
  const e = easter(n.year);
  const movable: Record<string, Celebration> = {
    [md(addDays(e, -47))]: { name: 'Carnaval', tone: 'festa', message: 'É Carnaval! 🎭🎉 Alegria liberada, mas com responsabilidade: se beber, não dirija!' },
    [md(addDays(e, -2))]: { name: 'Sexta-feira Santa', tone: 'respeito', message: 'Sexta-feira Santa. Um dia de reflexão, paz e gratidão. 🙏' },
    [md(e)]: { name: 'Páscoa', tone: 'festa', message: 'Feliz Páscoa! 🐰🍫 Que seja um tempo de renovação e chocolate na medida certa!' },
    [md(addDays(e, 60))]: { name: 'Corpus Christi', tone: 'respeito', message: 'Feriado de Corpus Christi. Paz e bom descanso a todos! 🙏' },
    [md(nthSunday(n.year, 5, 2))]: { name: 'Dia das Mães', tone: 'festa', message: 'Feliz Dia das Mães! 💐 A todas as mães da RODOVAR e às mães de cada colaborador: obrigado por tanto amor!' },
    [md(nthSunday(n.year, 8, 2))]: { name: 'Dia dos Pais', tone: 'festa', message: 'Feliz Dia dos Pais! 👨‍👧‍👦 A todos os pais da família RODOVAR, um abraço apertado!' },
  };
  return movable[n.md] || null;
}

// ---------------------------------------------------------------- frases
const MORNINGS = [
  'Bom dia, família RODOVAR! ☀️🚛 Café na mão, cinto afivelado e bora fazer um dia incrível!',
  'Bom diaaa! 🛞✨ Pneu calibrado, sorriso no rosto: hoje tem frete chegando no prazo!',
  'Bom dia, time! ☀️ Lembrete do Rodovinho: um bom dia começa com um "bom dia" sincero pro colega do lado.',
  'Bom dia! 🌅 Estrada livre, carga segura e equipe unida. É assim que a RODOVAR roda!',
  'Bom dia, pessoal! 💛 Que hoje a gente resolva tudo com calma, gentileza e café quentinho.',
];
const ADVICE = [
  'Dica do Rodovinho: antes de sair, confira pneus, água e documentos. Prevenção é o melhor frete! 🛞',
  'Pausa rápida: beba água e alongue as costas. Corpo bem cuidado rende mais. 💧',
  'Conselho de pneu velho: problema comunicado cedo é problema pela metade. Avise o Monitoramento! 📣',
  'Lembrete carinhoso: elogie um colega hoje. Custa nada e faz o dia de alguém. 💛',
  'Direção defensiva: distância segura e paciência no trânsito. Chegar bem é o que importa. 🚦',
  'Organização é tudo: anexou o canhoto? Atualizou a etapa? Seu eu de amanhã agradece. 📎',
  'Respira fundo. Dia corrido passa, e a gente passa junto. Você não está sozinho! 🤗',
];
const QUESTIONS = [
  'qual música não pode faltar na sua viagem? 🎶',
  'qual a melhor comida de beira de estrada que você já comeu? 🍲',
  'qual foi a sua maior vitória desta semana? 🏆',
  'café ou chá para começar o dia? ☕',
  'qual cidade do Brasil você mais quer conhecer? 🗺️',
  'que dica você daria para quem está começando na logística? 💡',
];
const CONGRATS = [
  'Que orgulho! 🎉👏 Parabéns, {nome}! É assim que a RODOVAR cresce.',
  'Arrasou, {nome}! 🏆💛 Conquista merecida — bora comemorar!',
  'Parabéns, {nome}! 🎊 O Rodovinho tá rodando de felicidade aqui!',
];
const COMFORT = [
  'Força, {nome}! 💛 Conte com a família RODOVAR. Um passo de cada vez.',
  'Mandando um abraço apertado, {nome}. 🤗 Dias difíceis passam e a gente está junto.',
  '{nome}, você não está sozinho. Se precisar, chama a equipe. Estamos aqui! 💛',
];

// ---------------------------------------------------------------- fretes
const MON_LABEL: Record<string, string> = {
  DEVOLVIDO_EXPEDICAO: 'devolvido para a Expedição', NAO_LIBERADO: 'aguardando liberação', NOVO_PARA_CARREGAR: 'liberado para carregar',
  EM_DESLOCAMENTO_COLETA: 'com o motorista indo para a coleta', NO_LOCAL_COLETA: 'no local de coleta', AGUARDANDO_EMISSAO: 'carregado, aguardando a emissão dos documentos',
  CARREGADO_EM_TRANSPORTE: 'em viagem', NO_LOCAL_ENTREGA: 'no local de entrega', ENTREGUE: 'entregue', FINALIZADO: 'finalizado', CANCELADO: 'cancelado',
};
const OP_LABEL: Record<string, string> = {
  NAO_ENVIADO: 'ainda com o Comercial', DISPONIVEL_FILA: 'na fila da Expedição', RECEBIDO: 'recebido pela Expedição', EM_PREPARACAO: 'em preparação',
  AGUARDANDO_FECHAMENTO: 'aguardando fechamento', DEVOLVIDO_CORRECAO: 'devolvido para correção', FECHADO: 'fechado', LIBERADO_MONITORAMENTO: 'liberado para o Monitoramento',
  AGUARDANDO_COLETA: 'aguardando coleta', EM_TRANSPORTE: 'em transporte', CONCLUIDO: 'concluído', CANCELADO: 'cancelado',
};
export const freightStatusLabel = (f: UnifiedFreightRecord) => (f.situacaoMonitoramento && MON_LABEL[f.situacaoMonitoramento]) || OP_LABEL[f.situacaoOperacional] || 'em andamento';
export const isFreightActive = (f: UnifiedFreightRecord) => !['CONCLUIDO', 'CANCELADO'].includes(f.situacaoOperacional) && !['ENTREGUE', 'FINALIZADO', 'CANCELADO'].includes(String(f.situacaoMonitoramento || ''));
export const isFreightStopped = (f: UnifiedFreightRecord) => !!f.veiculoSituacao;
export function findFreightInText(text: string, freights = getUnifiedFreightsSnapshot()): UnifiedFreightRecord | undefined {
  const t = String(text || '').toUpperCase();
  const m = t.match(/\b([A-Z]{2,4}-?\d{2,}[A-Z0-9-]*)\b/g) || [];
  for (const code of m) {
    const f = freights.find((x) => String(x.protocol || '').toUpperCase() === code || String(x.protocol || '').toUpperCase().replace(/-/g, '') === code.replace(/-/g, ''));
    if (f) return f;
  }
  return undefined;
}

type GpsLookup = (freightId: string) => { pings?: { lat: number; lng: number; em: string; cidade?: string; uf?: string; endereco?: string }[]; pausadoEm?: string } | undefined;
let gpsLookup: GpsLookup | null = null;
export function setRodovinhoGps(fn: GpsLookup) {
  gpsLookup = fn;
}

export function describeFreight(f: UnifiedFreightRecord, opts: { includeDriver?: boolean } = {}): string {
  const cliente = f.clienteNomeFantasia || f.cliente || 'cliente';
  const parts: string[] = [];
  parts.push(`O frete ${f.protocol} da ${cliente} (${f.origemCidadeUf || '?'} → ${f.destinoCidadeUf || '?'}) está ${freightStatusLabel(f)}.`);
  if (opts.includeDriver !== false && f.motoristaNome) parts.push(`Quem está com ele é o motorista ${f.motoristaNome}${f.placaVeiculo ? `, placa ${f.placaVeiculo}` : ''}.`);
  const link = gpsLookup?.(f.id);
  const ping = link?.pings?.[link.pings.length - 1];
  if (ping && Date.now() - Date.parse(ping.em) < 30 * 60_000 && !link?.pausadoEm) {
    const lugar = ping.cidade ? `${ping.cidade}${ping.uf ? ` - ${ping.uf}` : ''}` : 'na estrada';
    parts.push(`📍 GPS ao vivo: ${lugar}, há ${Math.max(1, Math.round((Date.now() - Date.parse(ping.em)) / 60000))} min.`);
  }
  if (f.dataColetaIso) parts.push(`Coleta: ${dateBr(f.dataColetaIso)}.`);
  if (f.dataEntregaPrevistaIso && isFreightActive(f)) {
    const late = Date.parse(f.dataEntregaPrevistaIso + 'T23:59:59-03:00') < Date.now();
    parts.push(late ? `A previsão era ${dateBr(f.dataEntregaPrevistaIso)} e já passou — vale confirmar a nova data com o Monitoramento. 🙏` : `Previsão de entrega: ${dateBr(f.dataEntregaPrevistaIso)}.`);
  }
  if (f.veiculoSituacao) parts.push(`⚠️ Atenção: o veículo consta como ${String(f.veiculoSituacao).toLowerCase()}.`);
  const resp = [f.comercialResponsavelNome && `Comercial: ${f.comercialResponsavelNome}`, f.monitoramentoResponsavelNome && `Monitoramento: ${f.monitoramentoResponsavelNome}`].filter(Boolean).join(' · ');
  if (resp) parts.push(resp + '.');
  return parts.join(' ');
}

// ---------------------------------------------------------------- respostas a menções
export interface AskContext {
  text: string;
  asker: Employee;
  users: Employee[];
  freightId?: string;
}
export interface BotReply { text: string; mentionIds: string[]; privateNote?: { title: string; subtitle: string } }

export function answer(ctx: AskContext): BotReply {
  const text = String(ctx.text || '');
  const q = norm(text.replace(/@rodovinho/gi, ''));
  const nome = firstName(ctx.asker.name);
  if (isOffensive(text)) return { text: OUT_OF_BOUNDS, mentionIds: [] };
  const freights = getUnifiedFreightsSnapshot();
  const fr = (ctx.freightId && freights.find((f) => f.id === ctx.freightId)) || findFreightInText(text, freights);

  if (fr) {
    const reply = `Oi, ${nome}! 🛞 ${describeFreight(fr)}`;
    let privateNote: BotReply['privateNote'];
    if (/valor|quanto|pre[cç]o|frete de|pag/.test(q)) {
      if (canViewFinanceiroPageValues(ctx.asker)) {
        const v = [fr.valorCobradoClienteCentavos ? `cliente ${money(fr.valorCobradoClienteCentavos)}` : '', fr.valorContratadoCentavos ? `motorista ${money(fr.valorContratadoCentavos)}` : ''].filter(Boolean).join(' · ');
        privateNote = { title: `Rodovinho: valores do frete ${fr.protocol}`, subtitle: v || 'Valores ainda não informados.' };
        return { text: `${reply} Os valores eu te mandei no particular (notificação), porque aqui todo mundo vê. 😉`, mentionIds: [ctx.asker.id], privateNote };
      }
      return { text: `${reply} Sobre valores, esse assunto fica com o Comercial e o Financeiro. 😉`, mentionIds: [ctx.asker.id] };
    }
    return { text: reply, mentionIds: [ctx.asker.id] };
  }

  // Perguntas sobre a operação
  const ativos = freights.filter(isFreightActive);
  if (/quantos fretes|fretes ativos|como (esta|ta) a opera|resumo/.test(q)) {
    const viagem = ativos.filter((f) => f.situacaoMonitoramento === 'CARREGADO_EM_TRANSPORTE').length;
    const parados = ativos.filter(isFreightStopped).length;
    return { text: `Oi, ${nome}! 📊 Agora temos ${ativos.length} frete(s) ativo(s): ${viagem} em viagem${parados ? ` e ${parados} com veículo parado` : ''}. Bora que bora! 🚛`, mentionIds: [ctx.asker.id] };
  }
  if (/atrasad/.test(q)) {
    const late = ativos.filter((f) => f.dataEntregaPrevistaIso && Date.parse(f.dataEntregaPrevistaIso + 'T23:59:59-03:00') < Date.now());
    return { text: late.length ? `${nome}, ${late.length} frete(s) passaram da previsão: ${late.slice(0, 5).map((f) => f.protocol).join(', ')}${late.length > 5 ? '…' : ''}. Vamos dar aquele gás juntos! 💪` : `Boa notícia, ${nome}: nenhum frete ativo está fora da previsão! 🎉`, mentionIds: [ctx.asker.id] };
  }
  if (/parad/.test(q)) {
    const st = ativos.filter(isFreightStopped);
    return { text: st.length ? `${nome}, ${st.length} frete(s) com veículo parado: ${st.slice(0, 5).map((f) => `${f.protocol} (${String(f.veiculoSituacao).toLowerCase()})`).join(', ')}.` : `Nenhum veículo parado agora, ${nome}! Estrada fluindo. 🛣️`, mentionIds: [ctx.asker.id] };
  }

  // Perguntas sobre pessoas (só dados de crachá: nome, cargo, setor)
  const people = ctx.users.filter((u) => u.active && u.id !== ctx.asker.id);
  const who = people.find((u) => {
    const n = norm(u.name);
    const fn = norm(firstName(u.name));
    return (fn.length > 2 && new RegExp(`\\b${fn}\\b`).test(q)) || (n.length > 4 && q.includes(n));
  });
  if (who && /quem|onde|setor|cargo|fala com|conhece|sobre/.test(q)) {
    return { text: `${nome}, ${who.name} é ${who.roleTitle || 'colaborador(a)'} no setor ${who.department || 'RODOVAR'}. Gente boa demais! Vou marcar aqui pra vocês se falarem. 😄`, mentionIds: [ctx.asker.id, who.id] };
  }

  // Conselhos e conversa
  if (/conselho|dica|ajuda|motiva/.test(q)) return { text: `${nome}, ${pick(ADVICE).replace(/^Dica do Rodovinho: /, '')}`, mentionIds: [ctx.asker.id] };
  if (/noticia|novidade/.test(q)) {
    const news = (muralSystemHooks.list?.() || []).filter((a: any) => a.autoNews && !a.archived).slice(0, 1)[0];
    return { text: news ? `${nome}, a novidade mais quente do Radar: "${news.title}". Vale a leitura no Mural! 📰` : `${nome}, ainda não chegou novidade do Radar hoje. Assim que chegar, eu conto! 📰`, mentionIds: [ctx.asker.id] };
  }
  if (/bom dia|boa tarde|boa noite|ola|oi\b|tudo bem|como vai/.test(q)) return { text: `${pick(['Oi', 'Olá', 'E aí'])}, ${nome}! Tudo ótimo por aqui, rodando de alegria! 🛞💛 E com você?`, mentionIds: [ctx.asker.id] };
  if (/obrigad|valeu/.test(q)) return { text: `Imagina, ${nome}! Tamo junto sempre. 🤝`, mentionIds: [ctx.asker.id] };
  return {
    text: `Oi, ${nome}! 🛞 Posso te ajudar com fretes (é só marcar o frete ou escrever o protocolo, ex.: RDV-0001), pessoas da equipe, fretes ativos, atrasados ou parados, novidades e conselhos. O que você precisa?`,
    mentionIds: [ctx.asker.id],
  };
}

// ---------------------------------------------------------------- reação a posts/comentários
const CELEBRATE = /parab[eé]ns|conquist|fechamos|fechou|contrato|meta batida|bateu a meta|recorde|sucesso|aniversari|promovid|nasceu|formatura|vit[oó]ria|comemora/i;
const SAD = /luto|faleceu|falecimento|doente|hospital|cirurgia|triste|dif[ií]cil|cansad|for[cç]a pra|oração|orem/i;
export function reactionTo(text: string, authorName: string): { kind: 'congrats' | 'comfort'; text: string } | null {
  if (!text || isOffensive(text)) return null;
  const nome = firstName(authorName);
  if (SAD.test(text)) return { kind: 'comfort', text: pick(COMFORT).replace('{nome}', nome) };
  if (CELEBRATE.test(text)) return { kind: 'congrats', text: pick(CONGRATS).replace('{nome}', nome) };
  return null;
}

// ---------------------------------------------------------------- posts automáticos
export function morningPost(users: Employee[], state: RodovinhoState, date = new Date()): { content: string; mentionIds: string[] } {
  const n = spNow(date);
  const seed = Number(n.ymd.replace(/-/g, ''));
  const cel = celebrationFor(date);
  const lines = [cel ? cel.message : pick(MORNINGS, seed)];
  if (cel && cel.tone === 'festa') lines.push(pick(MORNINGS, seed).replace(/^Bom dia[^!]*! /, ''));
  const news = (muralSystemHooks.list?.() || []).filter((a: any) => a.autoNews && !a.archived)[0];
  if (news && seed % 2 === 0) lines.push(`📰 Novidade do Radar: ${news.title}`);
  const pool = users.filter((u) => u.active && u.approvalStatus === 'APROVADO' && u.id !== state.lastMentionedUserId);
  const mentionIds: string[] = [];
  if (pool.length && (!cel || cel.tone === 'festa')) {
    const u = pick(pool, seed);
    mentionIds.push(u.id);
    state.lastMentionedUserId = u.id;
    lines.push(`@${firstName(u.name)}, ${pick(QUESTIONS, seed + 3)}`);
  }
  lines.push('Precisa de algo? É só me chamar: @Rodovinho 🛞');
  return { content: lines.join('\n\n'), mentionIds };
}
export function afternoonPost(date = new Date()): string {
  const n = spNow(date);
  return pick(ADVICE, Number(n.ymd.replace(/-/g, '')) + 1);
}

// ---------------------------------------------------------------- motor (liga no timeline)
export interface RodovinhoDeps {
  posts: () => SocialPost[];
  users: () => Employee[];
  botState: () => RodovinhoState;
  addPost: (post: SocialPost) => Promise<void>;
  addComment: (post: SocialPost, comment: SocialComment) => Promise<void>;
  toggleCongrats: (post: SocialPost) => Promise<void>;
  saveState: () => void;
}
const notifyMentions = (ids: string[], title: string, subtitle: string, key: string) => {
  for (const id of ids) if (id && id !== RODOVINHO.id) pushPortalNotification({ recipientId: id, title, subtitle, targetSection: 'perfil', dedupeKey: `${key}:${id}`, dotColor: 'yellow', type: 'mensagem' });
};
export function makeBotComment(postId: string, text: string, mentionIds: string[]): SocialComment {
  return { id: `comment-bot-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, postId, authorId: RODOVINHO.id, authorName: RODOVINHO.name, authorAvatar: RODOVINHO.avatar, authorRole: RODOVINHO.role, content: text.slice(0, 1000), createdAt: new Date().toISOString(), mentions: mentionIds, isBot: true } as SocialComment;
}
export function makeBotPost(content: string, mentionIds: string[], kind: string): SocialPost {
  const now = new Date().toISOString();
  return { id: `post-bot-${kind}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, authorId: RODOVINHO.id, authorName: RODOVINHO.name, authorAvatar: RODOVINHO.avatar, authorRole: RODOVINHO.role, authorDepartment: RODOVINHO.department, content, images: [], likes: [], congrats: [], comments: [], commentsCount: 0, audience: 'Público', createdAt: now, updatedAt: now, mentions: mentionIds, isBot: true } as SocialPost;
}

export function startRodovinho(deps: RodovinhoDeps) {
  const mentionsBot = (text: string, ids?: string[]) => /@rodovinho\b/i.test(String(text || '')) || (ids || []).includes(RODOVINHO.id);
  const later = (fn: () => Promise<void> | void, ms: number) => setTimeout(() => void Promise.resolve(fn()).catch((e) => console.warn('[rodovinho]', (e as Error).message)), ms).unref?.();

  const onPost = (post: SocialPost, author: Employee) => {
    if (post.authorId === RODOVINHO.id) return;
    const ids = (post as any).mentions as string[] | undefined;
    if (mentionsBot(post.content, ids)) {
      later(async () => {
        const r = answer({ text: post.content, asker: author, users: deps.users(), freightId: (post as any).freightRef?.id });
        await deps.addComment(post, makeBotComment(post.id, withMentions(r.text, r.mentionIds, deps.users(), author), r.mentionIds));
        notifyMentions(r.mentionIds, 'Rodovinho respondeu você', r.text.slice(0, 160), `bot:${post.id}`);
        if (r.privateNote) pushPortalNotification({ recipientId: author.id, title: r.privateNote.title, subtitle: r.privateNote.subtitle, targetSection: 'perfil', dedupeKey: `bot-private:${post.id}`, dotColor: 'blue', type: 'mensagem' });
      }, 2500);
      return;
    }
    const react = reactionTo(post.content, author.name);
    if (react) {
      later(async () => {
        if (react.kind === 'congrats') await deps.toggleCongrats(post);
        await deps.addComment(post, makeBotComment(post.id, react.text, [author.id]));
      }, 6000);
    }
  };

  const onComment = (post: SocialPost, comment: SocialComment, author: Employee) => {
    if (comment.authorId === RODOVINHO.id) return;
    if (!mentionsBot(comment.content, (comment as any).mentions)) return;
    later(async () => {
      const r = answer({ text: comment.content, asker: author, users: deps.users(), freightId: (post as any).freightRef?.id });
      await deps.addComment(post, makeBotComment(post.id, withMentions(r.text, r.mentionIds, deps.users(), author), r.mentionIds));
      notifyMentions(r.mentionIds, 'Rodovinho respondeu você', r.text.slice(0, 160), `bot:${comment.id}`);
      if (r.privateNote) pushPortalNotification({ recipientId: author.id, title: r.privateNote.title, subtitle: r.privateNote.subtitle, targetSection: 'perfil', dedupeKey: `bot-private:${comment.id}`, dotColor: 'blue', type: 'mensagem' });
    }, 2000);
  };

  // Rotina diária: bom dia (a partir das 7h) e um conselho à tarde (dias úteis, 15h)
  const tick = async () => {
    const s = deps.botState();
    const n = spNow();
    if (n.hour >= 7 && n.hour < 12 && s.lastMorning !== n.ymd) {
      s.lastMorning = n.ymd;
      deps.saveState();
      const m = morningPost(deps.users(), s);
      await deps.addPost(makeBotPost(m.content, m.mentionIds, 'bomdia'));
      notifyMentions(m.mentionIds, 'Rodovinho marcou você na linha do tempo', m.content.split('\n\n').find((l) => l.startsWith('@')) || 'Bom dia!', `bot-morning:${n.ymd}`);
    }
    if (n.hour >= 15 && n.hour < 17 && !['Sat', 'Sun'].includes(n.weekday) && s.lastAfternoon !== n.ymd) {
      s.lastAfternoon = n.ymd;
      deps.saveState();
      await deps.addPost(makeBotPost(afternoonPost(), [], 'dica'));
    }
  };
  const timer = setInterval(() => void tick().catch((e) => console.warn('[rodovinho]', (e as Error).message)), 5 * 60_000);
  timer.unref?.();
  later(tick, 20_000);
  return { onPost, onComment, tick };
}

/** Garante que o texto cite as pessoas marcadas (ex.: "@Ana") para destacar no timeline. */
function withMentions(text: string, ids: string[], users: Employee[], asker: Employee): string {
  if (text === OUT_OF_BOUNDS) return text;
  const tags = ids.filter((id) => id !== asker.id).map((id) => users.find((u) => u.id === id)).filter(Boolean).map((u) => `@${firstName(u!.name)}`);
  const askerTag = `@${firstName(asker.name)}`;
  const body = text.startsWith('Oi, ') || text.includes(firstName(asker.name)) ? text : `${askerTag} ${text}`;
  return tags.length ? `${body} ${tags.filter((t) => !body.includes(t)).join(' ')}`.trim() : body;
}
