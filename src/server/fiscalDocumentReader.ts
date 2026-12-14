// Leitura automática dos documentos que a Emissão anexa: CT-e, MDF-e, CIOT e RPA.
// Aceita o XML do documento ou o PDF (DACTE, DAMDFE, declaração do CIOT, contrato/RPA).
// Para CT-e e MDF-e a base é a chave de acesso de 44 dígitos: ela traz modelo, série e número,
// sem depender do layout do PDF de cada emissor. O resto (placa, motorista, valores, CT-es
// vinculados) serve para conferir se o documento é mesmo deste frete.
// Layouts estudados em 13/12/2026: DACTE e DAMDFE da RODOVAR, CIOT da e-Frete (NSTECH)
// e contrato de frete / RPA do GW Sistemas.
import type { EmissionDocType } from '../types/index.ts';

export interface FiscalDocCampos {
  dataEmissao?: string;
  placa?: string;
  motoristaNome?: string;
  motoristaCpf?: string;
  /** CT-e: valor da prestação. CIOT e RPA: valor do frete do motorista. Em centavos. */
  valorFreteCentavos?: number;
  adiantamentoCentavos?: number;
  saldoCentavos?: number;
  tomador?: string;
  origem?: string;
  destino?: string;
  pesoKg?: string;
  /** Números das NF-e citadas no documento. */
  notasFiscais?: string[];
  /** Números dos CT-es citados (MDF-e, CIOT e RPA). */
  ctes?: string[];
  manifesto?: string;
}

export interface FiscalDocReadResult {
  ok: boolean;
  numero?: string;
  serie?: string;
  chave?: string;
  /** Só no CT-e: valor total da carga (soma das notas), em centavos. */
  valorCargaCentavos?: number;
  campos: FiscalDocCampos;
  /** Onde os dados foram lidos: XML do documento ou texto do PDF. */
  fonte?: 'XML' | 'PDF';
  /** Motivo quando não deu para ler, em palavras para o usuário. */
  erro?: string;
  avisos: string[];
}

const MODELO: Record<string, 'CTE' | 'MDFE'> = { '57': 'CTE', '58': 'MDFE' };
const NOME: Record<EmissionDocType, string> = { CTE: 'CT-e', MDFE: 'MDF-e', CIOT: 'CIOT', RPA: 'RPA' };

/** Dígito verificador da chave (módulo 11, pesos 2 a 9 da direita para a esquerda). */
export function chaveDvOk(chave: string): boolean {
  if (!/^\d{44}$/.test(chave)) return false;
  let soma = 0;
  let peso = 2;
  for (let i = 42; i >= 0; i--) {
    soma += Number(chave[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return (resto < 2 ? 0 : 11 - resto) === Number(chave[43]);
}

/** Modelo, série e número a partir da chave (posições 21-22, 23-25 e 26-34). */
export function dadosDaChave(chave: string) {
  return { modelo: chave.slice(20, 22), serie: String(Number(chave.slice(22, 25))), numero: String(Number(chave.slice(25, 34))) };
}

/**
 * Chaves válidas (DV certo) num texto. Os itens do PDF chegam separados por " | ":
 * só juntamos dígitos dentro do mesmo item (ou grupos de 4 separados por espaço),
 * para não colar números vizinhos e inventar uma chave.
 */
export function chavesNoTexto(texto: string): string[] {
  const achadas: string[] = [];
  for (const m of texto.matchAll(/\d[\d .\-]{42,80}\d/g)) {
    const digitos = m[0].replace(/\D/g, '');
    for (let i = 0; i + 44 <= digitos.length; i++) {
      const c = digitos.slice(i, i + 44);
      if (chaveDvOk(c) && !achadas.includes(c)) achadas.push(c);
    }
  }
  return achadas;
}

const centavos = (v?: string) => {
  if (!v) return undefined;
  const t = v.replace(/[^\d,.]/g, '');
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined;
};
const MONEY = String.raw`(\d{1,3}(?:\.\d{3})*,\d{2})(?![\d,])`;
const PLACA = /\b([A-Z]{3}-?\d[A-Z0-9]\d{2})\b/;
const CPF = String.raw`(\d{3}\.\d{3}\.\d{3}-\d{2})`;
const soDigitos = (s?: string) => String(s || '').replace(/\D/g, '');
const semZeros = (s: string) => String(Number(s));
const limpa = (s?: string) => (s || '').replace(/\s+/g, ' ').trim() || undefined;

/** Primeiro trecho que casa com `re` logo depois do rótulo (até `janela` caracteres). */
function depois(t: string, rotulo: RegExp, re: RegExp, janela = 120): string | undefined {
  const m = rotulo.exec(t);
  if (!m) return undefined;
  return re.exec(t.slice(m.index + m[0].length, m.index + m[0].length + janela))?.[1];
}
/** Item de texto seguinte ao rótulo (pula itens vazios). */
function itemDepois(t: string, rotulo: RegExp): string | undefined {
  return depois(t, rotulo, /^[\s|]*([^|]+?)\s*\|/, 200);
}

// ---------- PDF ----------

function lerCte(t: string, r: FiscalDocReadResult) {
  const c = r.campos;
  // No DACTE o valor vem ANTES do rótulo ("22.544,84 | VALOR TOTAL DA CARGA")
  const carga = new RegExp(`${MONEY}\\s*\\|\\s*VALOR TOTAL DA (?:CARGA|MERCADORIA)`, 'i').exec(t)?.[1] || depois(t, /VALOR TOTAL DA (?:CARGA|MERCADORIA)/i, new RegExp(`\\|\\s*${MONEY}\\s*\\|`), 40);
  r.valorCargaCentavos = centavos(carga);
  c.valorFreteCentavos = centavos(depois(t, /VALOR TOTAL DO SERVI[ÇC]O/i, new RegExp(MONEY)) || depois(t, /VALOR A RECEBER/i, new RegExp(MONEY)));
  c.dataEmissao = /(\d{2}\/\d{2}\/\d{4})\s*\|[\s|]*DATA E HORA DE EMISS/i.exec(t)?.[1];
  c.origem = limpa(itemDepois(t, /IN[ÍI]CIO DA PRESTA[ÇC][ÃA]O\s*\|/i));
  c.destino = limpa(itemDepois(t, /T[ÉE]RMINO DA PRESTA[ÇC][ÃA]O\s*\|/i));
  c.tomador = limpa(itemDepois(t, /TOMADOR DO SERVI[ÇC]O\s*\|/i));
  const mot = /MOTORISTA\s*:\s*([A-ZÀ-Ú][A-ZÀ-Ú .']+?)\s+PLACA\s*:\s*([A-Z]{3}-?\d[A-Z0-9]\d{2})/i.exec(t);
  if (mot) {
    c.motoristaNome = limpa(mot[1]);
    c.placa = mot[2].replace('-', '').toUpperCase();
  }
  const nfs = [...t.matchAll(/N[uú]mero:\s*(\d+)\/\d+\s*CHAVE:\s*(\d{44})/gi)].map((m) => m[1]);
  // Sem a lista "Numero:/CHAVE:", tira o número das chaves de NF-e (modelo 55)
  c.notasFiscais = nfs.length ? nfs : chavesNoTexto(t).filter((k) => k.slice(20, 22) === '55').map((k) => semZeros(k.slice(25, 34)));
}

function lerMdfe(t: string, r: FiscalDocReadResult) {
  const c = r.campos;
  c.dataEmissao = /(\d{2}\/\d{2}\/\d{4})(?:\s+\d{2}:\d{2}(?::\d{2})?)?\s*\|/.exec(t.slice(t.search(/Data e hora de Emiss/i)))?.[1];
  c.placa = depois(t, /\bPlaca\b/i, PLACA, 80)?.replace('-', '');
  const cond = new RegExp(`${CPF}[\\s|]*([A-ZÀ-Ú][A-ZÀ-Ú .']{4,}?)\\s*\\|[\\s|]*Condutor`, 'i').exec(t);
  if (cond) {
    c.motoristaCpf = cond[1];
    c.motoristaNome = limpa(cond[2]);
  }
  c.ctes = [...t.matchAll(/CTE\s*-\s*(\d+)\s*-\s*\d{44}/gi)].map((m) => semZeros(m[1]));
  if (!c.ctes.length) c.ctes = chavesNoTexto(t).filter((k) => k.slice(20, 22) === '57').map((k) => dadosDaChave(k).numero);
  c.pesoKg = depois(t, /Peso total \(Kg\)/i, /([\d.]+,\d+)/, 30);
  c.origem = depois(t, /UF Carreg\./i, /\b([A-Z]{2})\b/, 20);
  c.destino = depois(t, /UF Descarreg\./i, /\b([A-Z]{2})\b/, 20);
}

function lerCiot(t: string, r: FiscalDocReadResult) {
  const c = r.campos;
  // e-Frete: "520055378418/XXXX" (12 dígitos + código verificador, às vezes mascarado)
  const m = /\b(\d{12})\/([0-9A-Z]{4})\b/.exec(t);
  if (m) r.numero = /^\d{4}$/.test(m[2]) ? `${m[1]}/${m[2]}` : m[1];
  else {
    const alt = depois(t, /(?:N[ÚU]MERO DO |C[ÓO]DIGO )?CIOT\s*:?/i, /\b(\d{12})\b/, 400);
    if (alt) r.numero = alt;
  }
  c.dataEmissao = depois(t, /DATA DECLARA[ÇC][ÃA]O/i, /(\d{2}\/\d{2}\/\d{4})/, 40);
  const motBloco = t.slice(Math.max(0, t.search(/INFORMA[ÇC][ÕO]ES DO MOTORISTA/i)));
  c.motoristaCpf = new RegExp(CPF).exec(motBloco)?.[1];
  c.motoristaNome = limpa(itemDepois(motBloco, /NOME\s*\|/));
  c.placa = depois(t, /COMPOSI[ÇC][ÃA]O VEICULAR/i, PLACA, 80)?.replace('-', '') || PLACA.exec(t)?.[1];
  c.valorFreteCentavos = centavos(depois(t, /VALOR TOTAL/i, new RegExp(`R\\$\\s*${MONEY}`), 40) || depois(t, /VALOR L[ÍI]QUIDO/i, new RegExp(`R\\$\\s*${MONEY}`), 40));
  c.origem = limpa(itemDepois(t, /\bORIGEM\s*\|/));
  c.destino = limpa(itemDepois(t, /\bDESTINO\s*\|/));
  // Documento da viagem: a chave do CT-e quebrada em duas linhas
  const doc = t.slice(t.search(/\bDOCUMENTO\b/), t.search(/\bPESO\b/));
  const digitos = soDigitos(doc);
  const ctes: string[] = [];
  for (let i = 0; i + 44 <= digitos.length; i++) {
    const k = digitos.slice(i, i + 44);
    if (chaveDvOk(k) && k.slice(20, 22) === '57') ctes.push(dadosDaChave(k).numero);
  }
  c.ctes = ctes;
}

function lerRpa(t: string, r: FiscalDocReadResult) {
  const c = r.campos;
  // GW Sistemas: o número vem antes do rótulo ("1919 | CONTRATO Nº:")
  r.numero = /(\d{1,9})\s*\|\s*CONTRATO N[ºo°.]/i.exec(t)?.[1] || depois(t, /CONTRATO N[ºo°.]\s*:?/i, /(\d{1,9})/, 30) || depois(t, /RECIBO N[ºo°.]\s*:?/i, /(\d{1,9})/, 30);
  const eu = /Eu,\s*([A-ZÀ-Ú][A-ZÀ-Ú .']+?),\s*portador/i.exec(t);
  c.motoristaNome = limpa(eu?.[1]);
  c.motoristaCpf = new RegExp(`C\\.?P\\.?F\\.?\\s*:?\\s*${CPF}`, 'i').exec(t)?.[1];
  c.placa = depois(t, /Placa:/i, PLACA, 40)?.replace('-', '');
  c.valorFreteCentavos = centavos(depois(t, /Adiantamento \(-\)/i, new RegExp(MONEY), 30) || depois(t, /Frete Contrato/i, new RegExp(MONEY), 200));
  c.adiantamentoCentavos = centavos(/PAGAMENTO DE ADIANTAMENTO\s*R\$\s*([\d.,]+)/i.exec(t)?.[1]);
  c.saldoCentavos = centavos(/PAGAMENTO DE SALDO\s*R\$\s*([\d.,]+)/i.exec(t)?.[1]);
  const man = /Manifesto\(s\)\s*:\s*([\d,\s]+)/i.exec(t)?.[1];
  if (man) c.manifesto = man.split(',').map((x) => x.trim()).filter(Boolean).map(semZeros).join(', ');
  const cts = /CT\(s\)\s*:\s*([\d,\s]+)/i.exec(t)?.[1];
  c.ctes = cts ? cts.split(',').map((x) => x.trim()).filter(Boolean).map(semZeros) : [...t.matchAll(/CTE\s*-?\s*(\d{3,9})\s*-/gi)].map((m) => semZeros(m[1]));
  c.dataEmissao = depois(t, /Emiss[ãa]o:/i, /(\d{2}\/\d{2}\/\d{4})/, 30);
}

/** Que documento é este PDF, pelo título impresso nele. */
export function tipoDoPdf(t: string): EmissionDocType | undefined {
  if (/\bDAMDFE\b|Manifesto Eletr[ôo]nico de Documentos Fiscais/i.test(t)) return 'MDFE';
  if (/\bDACTE\b|Conhecimento \|?\s*de Transporte Eletr/i.test(t)) return 'CTE';
  if (/N[ÚU]MERO DO CIOT|DECLARA[ÇC][ÃA]O DE[\s|]*OPERA[ÇC][ÃA]O DE[\s|]*TRANSPORTE/i.test(t)) return 'CIOT';
  if (/CONTRATO N[ºo°.]|Frete Contrato|RECIBO DE PAGAMENTO A AUT[ÔO]NOMO|\bRPA\b/i.test(t)) return 'RPA';
  return undefined;
}

function lerTexto(doc: EmissionDocType, t: string): FiscalDocReadResult {
  const r: FiscalDocReadResult = { ok: false, fonte: 'PDF', campos: {}, avisos: [] };
  const tipo = tipoDoPdf(t);
  if (tipo && tipo !== doc) return { ...r, erro: `Este arquivo é o ${NOME[tipo]}, não o ${NOME[doc]}. Anexe no campo do ${NOME[tipo]}.` };
  if (doc === 'CTE' || doc === 'MDFE') {
    const chaves = chavesNoTexto(t).filter((k) => MODELO[k.slice(20, 22)]);
    // O DAMDFE também lista as chaves dos CT-es; a do próprio documento é a do modelo pedido.
    // No DACTE a do CT-e é a primeira (cabeçalho).
    const doTipo = chaves.filter((k) => MODELO[k.slice(20, 22)] === doc);
    if (!doTipo.length) {
      const outro = chaves.length ? MODELO[chaves[0].slice(20, 22)] : undefined;
      r.erro = outro && outro !== doc && !/DAMDFE|DACTE/i.test(t.slice(0, 400)) ? `Este arquivo parece ser um ${NOME[outro]}, não um ${NOME[doc]}. Anexe no campo certo.` : `Não encontrei a chave de acesso do ${NOME[doc]} no arquivo.`;
      if (doc === 'CTE' && /DAMDFE/i.test(t)) r.erro = 'Este arquivo é o MDF-e (DAMDFE), não o CT-e. Anexe no campo do MDF-e.';
      if (doc === 'MDFE' && /DACTE/i.test(t)) r.erro = 'Este arquivo é o CT-e (DACTE), não o MDF-e. Anexe no campo do CT-e.';
      return r;
    }
    if (doTipo.length > 1) r.avisos.push(`Achei ${doTipo.length} chaves de ${NOME[doc]}; usei a primeira. Confira.`);
    const d = dadosDaChave(doTipo[0]);
    Object.assign(r, { ok: true, chave: doTipo[0], numero: d.numero, serie: d.serie });
    if (doc === 'CTE') {
      lerCte(t, r);
      if (!r.valorCargaCentavos) r.avisos.push('Não achei o valor total da carga: preencha à mão se precisar.');
    } else lerMdfe(t, r);
    return r;
  }
  if (doc === 'CIOT') {
    if (/DACTE|DAMDFE/i.test(t.slice(0, 600))) return { ...r, erro: 'Este arquivo é um CT-e ou MDF-e, não a declaração do CIOT.' };
    lerCiot(t, r);
    if (!r.numero) return { ...r, erro: 'Não encontrei o número do CIOT no arquivo.' };
    if (!r.numero.includes('/')) r.avisos.push('O código verificador do CIOT veio mascarado no PDF: registrei só os 12 dígitos.');
    return { ...r, ok: true };
  }
  lerRpa(t, r);
  if (!r.numero) return { ...r, erro: 'Não encontrei o número do contrato / RPA no arquivo.' };
  return { ...r, ok: true };
}

async function textoDoPdf(buf: Buffer): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0 }).promise;
  const partes: string[] = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 5); p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    partes.push(tc.items.map((i: any) => ('str' in i ? i.str : '')).join(' | '));
  }
  await pdf.destroy();
  return partes.join(' | ');
}

// ---------- XML ----------

const tag = (xml: string, nome: string) => xml.match(new RegExp(`<(?:\\w+:)?${nome}[^>]*>([^<]*)</(?:\\w+:)?${nome}>`))?.[1]?.trim() || '';
const bloco = (xml: string, nome: string) => xml.match(new RegExp(`<(?:\\w+:)?${nome}[\\s>][\\s\\S]*?</(?:\\w+:)?${nome}>`))?.[0] || '';
const fmtCpf = (d: string) => (d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d);

function lerXml(doc: EmissionDocType, xml: string): FiscalDocReadResult {
  const r: FiscalDocReadResult = { ok: false, fonte: 'XML', campos: {}, avisos: [] };
  const c = r.campos;
  if (doc === 'CIOT' || doc === 'RPA') {
    const ciot = tag(xml, 'CIOT');
    if (doc === 'CIOT' && ciot) return { ...r, ok: true, numero: ciot };
    return { ...r, erro: doc === 'CIOT' ? 'O XML não tem o código do CIOT.' : 'Para o RPA anexe o PDF do contrato.' };
  }
  const id = xml.match(/Id="(?:CTe|MDFe)(\d{44})"/)?.[1] || soDigitos(tag(xml, doc === 'CTE' ? 'chCTe' : 'chMDFe'));
  if (id.length === 44) {
    const d = dadosDaChave(id);
    if (MODELO[d.modelo] && MODELO[d.modelo] !== doc) return { ...r, erro: `Este XML é de um ${NOME[MODELO[d.modelo]]}, não de um ${NOME[doc]}. Anexe no campo certo.` };
    Object.assign(r, { chave: id, numero: d.numero, serie: d.serie });
  }
  const n = tag(xml, doc === 'CTE' ? 'nCT' : 'nMDF');
  if (n) r.numero = semZeros(n);
  r.serie = tag(xml, 'serie') || r.serie;
  if (!r.numero) return { ...r, erro: `Não encontrei número nem chave de ${NOME[doc]} neste XML.` };
  const dh = tag(xml, 'dhEmi');
  if (dh) c.dataEmissao = `${dh.slice(8, 10)}/${dh.slice(5, 7)}/${dh.slice(0, 4)}`;
  const cond = bloco(xml, 'condutor');
  if (cond) {
    c.motoristaNome = tag(cond, 'xNome');
    c.motoristaCpf = fmtCpf(tag(cond, 'CPF'));
  }
  c.placa = tag(bloco(xml, 'veicTracao') || xml, 'placa') || undefined;
  if (doc === 'CTE') {
    r.valorCargaCentavos = centavos(tag(xml, 'vCarga').replace('.', ','));
    c.valorFreteCentavos = centavos(tag(bloco(xml, 'vPrest'), 'vTPrest').replace('.', ','));
    c.origem = [tag(xml, 'xMunIni'), tag(xml, 'UFIni')].filter(Boolean).join(' - ') || undefined;
    c.destino = [tag(xml, 'xMunFim'), tag(xml, 'UFFim')].filter(Boolean).join(' - ') || undefined;
    c.notasFiscais = [...xml.matchAll(/<(?:\w+:)?chave>(\d{44})</g)].map((m) => semZeros(m[1].slice(25, 34)));
  } else {
    c.ctes = [...xml.matchAll(/<(?:\w+:)?chCTe>(\d{44})</g)].map((m) => dadosDaChave(m[1]).numero);
    const ciot = tag(xml, 'CIOT');
    if (ciot) r.avisos.push(`O MDF-e traz o CIOT ${ciot}.`);
  }
  return { ...r, ok: true };
}

/** Lê o arquivo anexado (data URL) e devolve número, série, chave e os dados para conferência. */
export async function lerDocumentoFiscal(doc: EmissionDocType, fileName: string, dataUrl: string): Promise<FiscalDocReadResult> {
  const m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/s.exec(dataUrl || '');
  if (!m) return { ok: false, erro: 'Arquivo inválido.', campos: {}, avisos: [] };
  const mime = m[1].toLowerCase();
  const buf = m[3] ? Buffer.from(m[4], 'base64') : Buffer.from(decodeURIComponent(m[4]), 'utf8');
  const nome = fileName.toLowerCase();
  try {
    if (mime.includes('xml') || nome.endsWith('.xml')) return lerXml(doc, buf.toString('utf8'));
    if (mime === 'application/pdf' || nome.endsWith('.pdf') || buf.subarray(0, 5).toString() === '%PDF-') {
      const texto = await textoDoPdf(buf);
      if (texto.replace(/[\s|]/g, '').length < 20) return { ok: false, fonte: 'PDF', erro: 'O PDF é uma imagem (escaneado ou foto): não tem texto para ler.', campos: {}, avisos: [] };
      return lerTexto(doc, texto);
    }
    return { ok: false, erro: 'Foto não dá para ler automaticamente. Anexe o PDF (ou o XML) do documento.', campos: {}, avisos: [] };
  } catch {
    return { ok: false, erro: 'Não consegui abrir o arquivo para ler os dados.', campos: {}, avisos: [] };
  }
}
