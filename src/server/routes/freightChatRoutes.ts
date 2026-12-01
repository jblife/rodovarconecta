// Fretes no chat (Mensagens): busca para anexar um frete à conversa e resolução dos protocolos
// citados nas mensagens. Só devolve fretes que o usuário logado já pode ver (mesma regra da
// página do frete) e nunca inclui valores financeiros.
import type { Express, Response } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';

/** Protocolo de frete citado num texto (ex.: RDV-011), sem pegar AUT-RDV-001 / ROTA-RDV-002. */
export const FREIGHT_PROTOCOL_RE = /(^|[^A-Za-z0-9-])(RDV-\d{3,})(?![\dA-Za-z])/g;

export function extractFreightProtocols(text: string): string[] {
  const found = new Set<string>();
  for (const m of String(text || '').matchAll(FREIGHT_PROTOCOL_RE)) found.add(m[2].toUpperCase());
  return [...found];
}

export type ChatFreightSummary = {
  id: string;
  protocol: string;
  cliente: string;
  origemCidadeUf: string;
  destinoCidadeUf: string;
  tipoCarga: string;
  motoristaNome: string;
  motoristaTelefone: string;
  placaVeiculo: string;
  dataColetaIso: string;
  dataEntregaPrevistaIso: string;
  situacaoComercial: string;
  situacaoOperacional: string;
  situacaoMonitoramento: string;
  comercialResponsavelNome: string;
  expedicaoResponsavelNome: string;
  monitoramentoResponsavelNome: string;
  empresaMarca: string;
  updatedAtIso: string;
};

function summarize(f: UnifiedFreightRecord): ChatFreightSummary {
  return {
    id: f.id,
    protocol: f.protocol,
    cliente: f.cliente || '',
    origemCidadeUf: f.origemCidadeUf || '',
    destinoCidadeUf: f.destinoCidadeUf || '',
    tipoCarga: f.tipoCarga || '',
    motoristaNome: f.motoristaNome || '',
    motoristaTelefone: f.motoristaTelefone || '',
    placaVeiculo: f.placaVeiculo || '',
    dataColetaIso: f.dataColetaIso || '',
    dataEntregaPrevistaIso: f.dataEntregaPrevistaIso || '',
    situacaoComercial: String(f.situacaoComercial || ''),
    situacaoOperacional: String(f.situacaoOperacional || ''),
    situacaoMonitoramento: String(f.situacaoMonitoramento || ''),
    comercialResponsavelNome: f.comercialResponsavelNome || '',
    expedicaoResponsavelNome: f.expedicaoResponsavelNome || '',
    monitoramentoResponsavelNome: f.monitoramentoResponsavelNome || '',
    empresaMarca: String(f.empresaMarca || ''),
    updatedAtIso: f.updatedAtIso || f.createdAtIso || '',
  };
}

const norm = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function registerFreightChatRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, protocolToFreightIdIndex, canUserAccessFreightRecord } = ctx;
  const noStore = (res: Response) => res.setHeader('Cache-Control', 'private, no-store');

  // Buscar fretes para anexar na conversa (protocolo, cliente, motorista, placa ou cidade)
  app.get('/api/mensagens/fretes', requireApprovedSession, (req: any, res: Response) => {
    noStore(res);
    const user = req.sessionUser as Employee;
    const q = norm(String(req.query.busca || '').trim());
    const limit = Math.min(30, Math.max(1, Number(req.query.limite) || 12));
    const matches: UnifiedFreightRecord[] = [];
    for (const f of freightsIndex.values()) {
      if (String(f.situacaoOperacional) === 'CANCELADO' && !q) continue;
      if (!canUserAccessFreightRecord(f, user)) continue;
      if (q) {
        const hay = norm(
          [f.protocol, f.cliente, f.motoristaNome, f.placaVeiculo, f.origemCidadeUf, f.destinoCidadeUf, f.tipoCarga].join(' ')
        );
        if (!hay.includes(q)) continue;
      }
      matches.push(f);
    }
    matches.sort((a, b) =>
      String(b.updatedAtIso || b.createdAtIso || '').localeCompare(String(a.updatedAtIso || a.createdAtIso || ''))
    );
    res.json({ ok: true, fretes: matches.slice(0, limit).map(summarize) });
  });

  // Resolver protocolos citados nas mensagens (ex.: ?lista=RDV-011,RDV-012)
  app.get('/api/mensagens/fretes/protocolos', requireApprovedSession, (req: any, res: Response) => {
    noStore(res);
    const user = req.sessionUser as Employee;
    const wanted = String(req.query.lista || '')
      .split(',')
      .map((p) => p.trim().toUpperCase())
      .filter((p) => /^RDV-\d{3,}$/.test(p))
      .slice(0, 40);
    const fretes: ChatFreightSummary[] = [];
    for (const protocol of new Set(wanted)) {
      const id = protocolToFreightIdIndex.get(protocol);
      const f = id ? freightsIndex.get(id) : undefined;
      if (f && canUserAccessFreightRecord(f, user)) fretes.push(summarize(f));
    }
    res.json({ ok: true, fretes });
  });
}
