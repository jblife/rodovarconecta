// PIX ou conta errado: o Financeiro avisa, o Monitoramento corrige e o Financeiro confere.
// Regras compartilhadas entre a tela e o servidor (diagnóstico automático da chave e do titular).
import { isValidCNPJ, isValidCPF, isValidEmail, isValidPhoneBR, isValidPixKey, onlyDigits } from './brDocs';

export type PixMotivo =
  | 'CHAVE_INVALIDA'
  | 'TIPO_ERRADO'
  | 'TITULAR_DIFERENTE'
  | 'CONTA_ENCERRADA'
  | 'PIX_DEVOLVIDO'
  | 'DADOS_BANCARIOS'
  | 'OUTRO';

export const PIX_MOTIVOS: { id: PixMotivo; label: string; ajuda: string }[] = [
  { id: 'CHAVE_INVALIDA', label: 'Chave não encontrada', ajuda: 'O banco diz que a chave não existe.' },
  { id: 'TITULAR_DIFERENTE', label: 'Titular diferente', ajuda: 'O nome que aparece no banco não é o favorecido.' },
  { id: 'TIPO_ERRADO', label: 'Tipo de chave errado', ajuda: 'Ex.: marcado como CPF, mas é celular.' },
  { id: 'PIX_DEVOLVIDO', label: 'PIX devolvido', ajuda: 'O pagamento voltou para a conta da empresa.' },
  { id: 'CONTA_ENCERRADA', label: 'Conta encerrada ou bloqueada', ajuda: 'A conta do favorecido não recebe.' },
  { id: 'DADOS_BANCARIOS', label: 'Banco, agência ou conta errados', ajuda: 'Os dados da conta não conferem.' },
  { id: 'OUTRO', label: 'Outro problema', ajuda: 'Descreva o que aconteceu.' },
];

export const pixMotivoLabel = (m?: string) => PIX_MOTIVOS.find((x) => x.id === m)?.label || 'Problema no PIX';

export type PixTipo = 'CPF/CNPJ' | 'Celular' | 'E-mail' | 'Chave Aleatória';
export const PIX_TIPOS: PixTipo[] = ['CPF/CNPJ', 'Celular', 'E-mail', 'Chave Aleatória'];

export interface PixDados {
  favorecido?: string;
  banco?: string;
  tipoChavePix?: string;
  chavePix?: string;
}

export type PixPendenciaStatus = 'ABERTA' | 'CORRIGIDA' | 'RESOLVIDA';

export interface PixPendenciaEvento {
  emIso: string;
  porNome: string;
  setor: string;
  acao: 'INFORMOU' | 'CORRIGIU' | 'CONFIRMOU' | 'RECUSOU';
  texto: string;
}

export interface PixPendencia {
  id: string;
  status: PixPendenciaStatus;
  motivo: PixMotivo;
  detalhe?: string;
  parcela?: 'ADIANTAMENTO' | 'SALDO';
  abertaEmIso: string;
  abertaPorId: string;
  abertaPorNome: string;
  /** Dados que estavam no frete quando o Financeiro avisou. */
  anterior: PixDados;
  /** O que o sistema encontrou sozinho na chave e no titular. */
  diagnostico: string[];
  corrigidaEmIso?: string;
  corrigidaPorId?: string;
  corrigidaPorNome?: string;
  corrigidaPorSetor?: string;
  nova?: PixDados;
  observacaoCorrecao?: string;
  resolvidaEmIso?: string;
  resolvidaPorNome?: string;
  /** Quantas vezes o Financeiro recusou a correção. */
  recusas: number;
  eventos: PixPendenciaEvento[];
}

/** Descobre o tipo da chave pelo formato (CPF/CNPJ com dígito verificador, celular, e-mail ou aleatória). */
export function detectPixKeyType(key: unknown): PixTipo | null {
  const k = String(key ?? '').trim();
  if (!k) return null;
  if (isValidEmail(k)) return 'E-mail';
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(k)) return 'Chave Aleatória';
  const d = onlyDigits(k);
  if (/[a-z]/i.test(k)) return null;
  if (d.length === 14 && isValidCNPJ(d)) return 'CPF/CNPJ';
  // 11 dígitos: CPF válido ganha; senão, celular (DDD + 9)
  if (d.length === 11 && isValidCPF(d) && !/^\+/.test(k) && !/\(/.test(k)) return 'CPF/CNPJ';
  if (isValidPhoneBR(k)) return 'Celular';
  if (d.length === 11 && isValidCPF(d)) return 'CPF/CNPJ';
  return null;
}

const normName = (s?: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(ltda|me|epp|eireli|s\/?a|transportes?|logistica|de|da|do|dos|das|e)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

/** Dois nomes parecem da mesma pessoa/empresa (ao menos uma palavra relevante em comum). */
export function namesMatch(a?: string, b?: string): boolean {
  const A = new Set(normName(a));
  if (!A.size) return false;
  return normName(b).some((w) => A.has(w));
}

export interface PixContexto extends PixDados {
  motoristaNome?: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  transportadorNome?: string;
  transportadorDocumento?: string;
}

export interface PixAchado {
  nivel: 'erro' | 'alerta' | 'ok';
  texto: string;
  motivo?: PixMotivo;
}

/** Confere a chave e o titular com os dados do motorista e do proprietário do veículo. */
export function diagnosePix(c: PixContexto): PixAchado[] {
  const out: PixAchado[] = [];
  const chave = String(c.chavePix || '').trim();
  const tipo = String(c.tipoChavePix || '').trim();
  if (!chave) {
    out.push({ nivel: 'erro', texto: 'O frete está sem chave PIX.', motivo: 'CHAVE_INVALIDA' });
  } else {
    const detectado = detectPixKeyType(chave);
    if (!isValidPixKey(tipo, chave)) {
      if (detectado && detectado !== tipo) {
        out.push({ nivel: 'erro', texto: `A chave parece ser ${detectado}, mas está marcada como "${tipo || 'sem tipo'}".`, motivo: 'TIPO_ERRADO' });
      } else {
        out.push({ nivel: 'erro', texto: `A chave "${chave}" não é um ${tipo || 'PIX'} válido (dígito ou formato errado).`, motivo: 'CHAVE_INVALIDA' });
      }
    } else {
      out.push({ nivel: 'ok', texto: `Formato da chave confere com o tipo ${tipo}.` });
    }
    const d = onlyDigits(chave);
    if (detectado === 'CPF/CNPJ' && d) {
      const docs = [onlyDigits(c.motoristaCpf), onlyDigits(c.transportadorDocumento)].filter(Boolean);
      if (docs.length && !docs.includes(d)) {
        out.push({ nivel: 'alerta', texto: 'A chave CPF/CNPJ não é do motorista nem do proprietário do veículo.', motivo: 'TITULAR_DIFERENTE' });
      } else if (docs.includes(d)) {
        out.push({ nivel: 'ok', texto: d === onlyDigits(c.motoristaCpf) ? 'A chave é o CPF do motorista.' : 'A chave é o documento do proprietário.' });
      }
    }
    if (detectado === 'Celular' && c.motoristaTelefone) {
      const tel = onlyDigits(c.motoristaTelefone).slice(-11);
      if (tel && !d.endsWith(tel.slice(-9))) {
        out.push({ nivel: 'alerta', texto: 'A chave celular não é o telefone do motorista cadastrado no frete.' });
      }
    }
  }
  const fav = String(c.favorecido || '').trim();
  if (!fav) {
    out.push({ nivel: 'alerta', texto: 'O favorecido (titular da conta) não foi informado.', motivo: 'TITULAR_DIFERENTE' });
  } else if ((c.motoristaNome || c.transportadorNome) && !namesMatch(fav, c.motoristaNome) && !namesMatch(fav, c.transportadorNome)) {
    out.push({ nivel: 'alerta', texto: `O favorecido "${fav}" não bate com o motorista nem com o proprietário.`, motivo: 'TITULAR_DIFERENTE' });
  }
  if (!String(c.banco || '').trim()) {
    out.push({ nivel: 'alerta', texto: 'O banco não foi informado.', motivo: 'DADOS_BANCARIOS' });
  }
  return out;
}

/** Motivo mais provável segundo o diagnóstico (para já deixar marcado na tela). */
export function suggestMotivo(achados: PixAchado[]): PixMotivo | null {
  return achados.find((a) => a.nivel === 'erro' && a.motivo)?.motivo || achados.find((a) => a.nivel === 'alerta' && a.motivo)?.motivo || null;
}

const sameKey = (a?: string, b?: string) => {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  const dx = onlyDigits(x);
  const dy = onlyDigits(y);
  return x === y || (dx.length >= 11 && dx === dy && !/[a-z@]/.test(x + y));
};

/** Confere a correção antes de salvar. Devolve a mensagem de erro ou null. */
export function validatePixCorrection(anterior: PixDados, nova: PixDados): string | null {
  const chave = String(nova.chavePix || '').trim();
  const tipo = String(nova.tipoChavePix || '').trim();
  if (!String(nova.favorecido || '').trim()) return 'Informe o favorecido (nome do titular da conta).';
  if (!chave) return 'Informe a chave PIX correta.';
  if (!PIX_TIPOS.includes(tipo as PixTipo)) return 'Escolha o tipo da chave PIX.';
  if (!isValidPixKey(tipo, chave)) {
    const det = detectPixKeyType(chave);
    return det ? `Essa chave é ${det}, não ${tipo}. Ajuste o tipo.` : `A chave não é um ${tipo} válido. Confira os números.`;
  }
  const igual =
    sameKey(anterior.chavePix, chave) &&
    String(anterior.tipoChavePix || '') === tipo &&
    normName(anterior.favorecido).join(' ') === normName(nova.favorecido).join(' ') &&
    String(anterior.banco || '').trim().toLowerCase() === String(nova.banco || '').trim().toLowerCase();
  if (igual) return 'Os dados são iguais aos que o Financeiro informou como errados. Confirme com o motorista e altere.';
  return null;
}

/** O que mudou entre o PIX errado e o corrigido, em frases curtas. */
export function describePixChange(a: PixDados, b: PixDados): string[] {
  const out: string[] = [];
  if (!sameKey(a.chavePix, b.chavePix) || (a.tipoChavePix || '') !== (b.tipoChavePix || '')) {
    out.push(`Chave: ${a.chavePix || '—'} (${a.tipoChavePix || '—'}) → ${b.chavePix || '—'} (${b.tipoChavePix || '—'})`);
  }
  if ((a.favorecido || '').trim() !== (b.favorecido || '').trim()) out.push(`Favorecido: ${a.favorecido || '—'} → ${b.favorecido || '—'}`);
  if ((a.banco || '').trim() !== (b.banco || '').trim()) out.push(`Banco: ${a.banco || '—'} → ${b.banco || '—'}`);
  return out;
}
