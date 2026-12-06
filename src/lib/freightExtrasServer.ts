// Aplica no frete os extras enviados pelo Comercial (só os campos presentes no corpo da requisição).
import type { UnifiedFreightRecord } from '../types/index.ts';
import { sanitizeEquipeApoio, sanitizeRpaModo, sanitizeStops, sanitizeValoresModo } from './freightExtras.ts';

type Extras = Pick<
  UnifiedFreightRecord,
  | 'multiStopColetas'
  | 'multiStopEntregas'
  | 'valoresEntregaModo'
  | 'rpaModo'
  | 'equipeApoio'
  | 'cargaLivreDescarga'
  | 'valorEntregaPrincipalClienteCentavos'
  | 'valorEntregaPrincipalMotoristaCentavos'
>;

const cents = (v: unknown) => {
  const n = Math.round(Number(v) || 0);
  return n > 0 ? Math.min(n, 100_000_000) : undefined;
};

export function applyFreightExtras(current: Partial<UnifiedFreightRecord>, body: any): Partial<Extras> {
  const out: Partial<Extras> = {};
  if (!body || typeof body !== 'object') return out;
  if (body.multiStopColetas !== undefined) out.multiStopColetas = sanitizeStops(body.multiStopColetas, 'col');
  if (body.multiStopEntregas !== undefined) out.multiStopEntregas = sanitizeStops(body.multiStopEntregas, 'ent');
  if (body.valoresEntregaModo !== undefined) out.valoresEntregaModo = sanitizeValoresModo(body.valoresEntregaModo);
  if (body.rpaModo !== undefined) out.rpaModo = sanitizeRpaModo(body.rpaModo);
  if (body.equipeApoio !== undefined) out.equipeApoio = sanitizeEquipeApoio(body.equipeApoio);
  if (body.cargaLivreDescarga !== undefined) out.cargaLivreDescarga = body.cargaLivreDescarga === null ? undefined : Boolean(body.cargaLivreDescarga);
  if (body.valorEntregaPrincipalClienteCentavos !== undefined) out.valorEntregaPrincipalClienteCentavos = cents(body.valorEntregaPrincipalClienteCentavos);
  if (body.valorEntregaPrincipalMotoristaCentavos !== undefined) out.valorEntregaPrincipalMotoristaCentavos = cents(body.valorEntregaPrincipalMotoristaCentavos);
  void current;
  return out;
}
