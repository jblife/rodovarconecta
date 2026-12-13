// Extras do frete: chapas/ajudantes com valor, valores por entrega e modo de pagamento (RPA).
// Usado no navegador (formulário, RPA) e no servidor (validação ao salvar).
import type { EquipeApoio, FreightRouteStop, RpaModo, UnifiedFreightRecord, ValoresEntregaModo } from '../types/index.ts';

const cents = (v: unknown, max = 100_000_000) => {
  const n = Math.round(Number(v) || 0);
  return n > 0 ? Math.min(n, max) : 0;
};
const qty = (v: unknown) => Math.max(0, Math.min(50, Math.round(Number(v) || 0)));

export function sanitizeEquipeApoio(raw: any): EquipeApoio | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e: EquipeApoio = {
    chapas: qty(raw.chapas),
    valorChapaCentavos: cents(raw.valorChapaCentavos, 10_000_000),
    ajudantes: qty(raw.ajudantes),
    valorAjudanteCentavos: cents(raw.valorAjudanteCentavos, 10_000_000),
    pagoPor: raw.pagoPor === 'CLIENTE' ? 'CLIENTE' : 'TRANSPORTADORA',
    observacao: String(raw.observacao || '').trim().slice(0, 300) || undefined,
    chapaPixChave: String(raw.chapaPixChave || '').trim().slice(0, 140) || undefined,
    chapaNomeFavorecido: String(raw.chapaNomeFavorecido || '').trim().slice(0, 140) || undefined,
  };
  return e.chapas || e.ajudantes ? e : undefined;
}

export const totalChapas = (e?: EquipeApoio) => (e ? e.chapas * e.valorChapaCentavos : 0);
export const totalAjudantes = (e?: EquipeApoio) => (e ? e.ajudantes * e.valorAjudanteCentavos : 0);
export const totalEquipeApoio = (e?: EquipeApoio) => totalChapas(e) + totalAjudantes(e);

export function sanitizeStops(raw: any, prefix: string): FreightRouteStop[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: FreightRouteStop[] = [];
  for (const s of raw.slice(0, 20)) {
    const cidadeUf = String(s?.cidadeUf || '').trim().slice(0, 100);
    const endereco = String(s?.endereco || '').trim().slice(0, 240);
    if (!cidadeUf && !endereco) continue;
    out.push({
      id: String(s?.id || `${prefix}-${out.length + 1}`).slice(0, 60),
      cidadeUf,
      endereco,
      dataPrevistaIso: /^\d{4}-\d{2}-\d{2}$/.test(String(s?.dataPrevistaIso || '')) ? s.dataPrevistaIso : undefined,
      observacao: String(s?.observacao || '').trim().slice(0, 300) || undefined,
      valorClienteCentavos: cents(s?.valorClienteCentavos) || undefined,
      valorMotoristaCentavos: cents(s?.valorMotoristaCentavos) || undefined,
      cliente: String(s?.cliente || '').trim().slice(0, 160) || undefined,
      comercialNome: String(s?.comercialNome || '').trim().slice(0, 120) || undefined,
    });
  }
  return out;
}

export const sanitizeValoresModo = (v: any): ValoresEntregaModo | undefined => (v === 'POR_ENTREGA' ? 'POR_ENTREGA' : v === 'UNICO' ? 'UNICO' : undefined);
export const sanitizeRpaModo = (v: any): RpaModo | undefined => (v === 'SEPARADO' ? 'SEPARADO' : v === 'JUNTO' ? 'JUNTO' : undefined);

/** Uma entrega do frete (a principal + as adicionais), com os valores que valem para ela. */
export interface DeliveryLeg {
  id: string;
  ordem: number;
  cidadeUf: string;
  endereco: string;
  valorClienteCentavos: number;
  valorMotoristaCentavos: number;
  cliente?: string;
  comercialNome?: string;
}

/** Entregas na ordem: destino principal primeiro, depois as adicionais. */
export function deliveryLegs(f: Pick<UnifiedFreightRecord, 'destinoCidadeUf' | 'enderecoEntrega' | 'multiStopEntregas' | 'valorEntregaPrincipalClienteCentavos' | 'valorEntregaPrincipalMotoristaCentavos'>): DeliveryLeg[] {
  const legs: DeliveryLeg[] = [
    {
      id: 'principal',
      ordem: 1,
      cidadeUf: f.destinoCidadeUf || '',
      endereco: f.enderecoEntrega || '',
      valorClienteCentavos: f.valorEntregaPrincipalClienteCentavos || 0,
      valorMotoristaCentavos: f.valorEntregaPrincipalMotoristaCentavos || 0,
    },
  ];
  (f.multiStopEntregas || []).forEach((s, i) =>
    legs.push({ id: s.id, ordem: i + 2, cidadeUf: s.cidadeUf, endereco: s.endereco, valorClienteCentavos: s.valorClienteCentavos || 0, valorMotoristaCentavos: s.valorMotoristaCentavos || 0, cliente: s.cliente, comercialNome: s.comercialNome })
  );
  return legs;
}

/** Soma por entrega (cliente e motorista), usada quando os valores são por entrega. */
export function sumLegs(legs: DeliveryLeg[]) {
  return legs.reduce((a, l) => ({ cliente: a.cliente + l.valorClienteCentavos, motorista: a.motorista + l.valorMotoristaCentavos }), { cliente: 0, motorista: 0 });
}

export const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const UNI = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CEN = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function ate999(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (c) parts.push(CEN[c]);
  if (r) parts.push(r < 20 ? UNI[r] : DEZ[Math.floor(r / 10)] + (r % 10 ? ` e ${UNI[r % 10]}` : ''));
  return parts.join(' e ');
}

function inteiroPorExtenso(n: number): string {
  if (n === 0) return 'zero';
  const grupos: [number, string, string][] = [
    [1_000_000_000, 'bilhão', 'bilhões'],
    [1_000_000, 'milhão', 'milhões'],
    [1000, 'mil', 'mil'],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [div, sing, plur] of grupos) {
    const q = Math.floor(rest / div);
    if (q) {
      parts.push(div === 1000 && q === 1 ? 'mil' : `${ate999(q)} ${q === 1 ? sing : plur}`);
      rest %= div;
    }
  }
  if (rest) parts.push(ate999(rest));
  if (parts.length > 1) {
    const last = parts.pop()!;
    // "mil e cem", "dois mil e trinta"; "mil cento e dez" (sem "e" quando o resto tem centena e dezena)
    const useE = rest < 100 || rest % 100 === 0;
    return `${parts.join(' ')}${useE ? ' e ' : ' '}${last}`;
  }
  return parts[0];
}

/** Valor em reais por extenso (ex.: 1.250,50 → "mil duzentos e cinquenta reais e cinquenta centavos"). */
export function reaisPorExtenso(centavos: number): string {
  const c = Math.max(0, Math.round(centavos));
  const reais = Math.floor(c / 100);
  const cent = c % 100;
  const partes: string[] = [];
  if (reais) partes.push(`${inteiroPorExtenso(reais)}${reais >= 1_000_000 && reais % 1_000_000 === 0 ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}`);
  if (cent) partes.push(`${inteiroPorExtenso(cent)} ${cent === 1 ? 'centavo' : 'centavos'}`);
  return partes.length ? partes.join(' e ') : 'zero real';
}
