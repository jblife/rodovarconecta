// Confere o valor da mercadoria informado na operação (Expedição ou CT-e) com o valor declarado na proposta.
// Diferença grande é risco: seguro calculado errado (RCTR-C / RCF-DC) ou carga diferente da combinada.

/** Tolerância: o maior entre R$ 100,00 e 1% do valor da proposta. */
export const DIVERGENCIA_MIN_CENTAVOS = 10_000;
export const DIVERGENCIA_MIN_PCT = 1;

export type OrigemValorMercadoria = 'EXPEDICAO' | 'EMISSAO';

export interface DivergenciaMercadoria {
  propostaNumero?: string;
  propostaCentavos: number;
  informadoCentavos: number;
  diferencaCentavos: number;
  diferencaPct: number;
  origem: OrigemValorMercadoria;
  emIso: string;
  porNome: string;
}

export function compararValorMercadoria(propostaCentavos: number, informadoCentavos: number) {
  const proposta = Math.max(0, Math.round(Number(propostaCentavos) || 0));
  const informado = Math.max(0, Math.round(Number(informadoCentavos) || 0));
  if (!proposta || !informado) return { divergente: false, diferencaCentavos: 0, diferencaPct: 0 };
  const diferencaCentavos = informado - proposta;
  const diferencaPct = Math.round((diferencaCentavos / proposta) * 1000) / 10;
  const limite = Math.max(DIVERGENCIA_MIN_CENTAVOS, Math.round(proposta * (DIVERGENCIA_MIN_PCT / 100)));
  return { divergente: Math.abs(diferencaCentavos) > limite, diferencaCentavos, diferencaPct };
}

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function textoDivergencia(d: Pick<DivergenciaMercadoria, 'propostaNumero' | 'propostaCentavos' | 'informadoCentavos' | 'diferencaPct' | 'origem'>) {
  const onde = d.origem === 'EMISSAO' ? 'no CT-e' : 'pela Expedição';
  const sinal = d.diferencaPct > 0 ? '+' : '';
  return `Mercadoria informada ${onde}: ${brl(d.informadoCentavos)}. Na proposta${d.propostaNumero ? ` ${d.propostaNumero}` : ''}: ${brl(d.propostaCentavos)} (${sinal}${d.diferencaPct.toLocaleString('pt-BR')}%). Conferir seguro e carga.`;
}
