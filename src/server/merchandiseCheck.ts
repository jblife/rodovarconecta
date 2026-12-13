// Alerta de divergência: valor da mercadoria informado na operação × valor declarado na Proposta de Frete.
import type { Employee, UnifiedFreightRecord } from '../types/index.ts';
import { compararValorMercadoria, textoDivergencia, type OrigemValorMercadoria } from '../lib/merchandiseDivergence.ts';

interface Deps {
  pushFreightNotification: (n: { recipientId: string; title: string; subtitle: string; dotColor?: 'blue' | 'red' | 'yellow'; targetSection: 'fretes_comercial' | 'fretes_expedicao'; targetId: string; dedupeKey?: string }) => unknown;
  getAllServerUsers: () => Employee[];
}

/**
 * Confere e grava o alerta no frete. Devolve o texto para o histórico quando abriu ou fechou um alerta.
 * Avisa o vendedor, a Expedição e quem acompanha (sem avisar quem acabou de digitar o valor).
 */
export function applyMerchandiseCheck(
  f: UnifiedFreightRecord,
  informadoCentavos: number,
  origem: OrigemValorMercadoria,
  user: Pick<Employee, 'id' | 'name'>,
  deps: Deps
): string | null {
  const proposta = Number(f.propostaValorMercadoriaCentavos || 0);
  if (!proposta || !(informadoCentavos > 0)) return null;
  const r = compararValorMercadoria(proposta, informadoCentavos);
  if (!r.divergente) {
    if (f.divergenciaMercadoria && f.divergenciaMercadoria.origem === origem) {
      f.divergenciaMercadoria = undefined;
      return `Valor da mercadoria conferido por ${user.name}: confere com a proposta ${f.propostaNumero || ''}. Alerta de divergência encerrado.`.replace('  ', ' ');
    }
    return null;
  }
  const prev = f.divergenciaMercadoria;
  if (prev && prev.informadoCentavos === informadoCentavos && prev.origem === origem) return null;
  f.divergenciaMercadoria = {
    propostaNumero: f.propostaNumero,
    propostaCentavos: proposta,
    informadoCentavos,
    diferencaCentavos: r.diferencaCentavos,
    diferencaPct: r.diferencaPct,
    origem,
    emIso: new Date().toISOString(),
    porNome: user.name,
  };
  const texto = textoDivergencia(f.divergenciaMercadoria);
  const ativos = new Set(deps.getAllServerUsers().filter((u) => u.active).map((u) => u.id));
  const quem = new Set([f.comercialResponsavelId, f.expedicaoResponsavelId || '', f.monitoramentoResponsavelId || ''].filter((id) => id && id !== user.id && ativos.has(id)));
  for (const id of quem) {
    deps.pushFreightNotification({
      recipientId: id,
      title: `Divergência no valor da mercadoria — ${f.protocol}`,
      subtitle: texto,
      dotColor: 'red',
      targetSection: id === f.comercialResponsavelId ? 'fretes_comercial' : 'fretes_expedicao',
      targetId: f.id,
      dedupeKey: `div-merc:${f.id}:${origem}:${informadoCentavos}`,
    });
  }
  return `Alerta de divergência aberto (${user.name}). ${texto}`;
}
