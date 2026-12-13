// Propostas de Frete: o Comercial escolhe a empresa (RODOVAR, VL, RCK...), a filial, o cliente e as rotas,
// vê a proposta pronta ao lado enquanto digita e baixa o PDF com a logo para mandar ao cliente.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileSignature,
  Loader2,
  Plus,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
  Building2,
  RotateCcw,
  Truck,
} from 'lucide-react';
import type { Employee, CarrierBrand } from '../../types';
import { getAuthHeaders } from '../../lib/serverApi';
import { useCarrierGroups } from '../../lib/carrierGroups';
import { CarrierBrandLogo } from '../../lib/carrierLogos';
import { UnitSelect } from '../UnitSelect';
import { useCustomerDirectory, type DirectoryCustomer } from './CustomerIdentityGuard';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { Botao } from '../ui/kit';
import { brl, dadosEmpresa, gerarPdfProposta, totalItens, totalMercadoria, type PropostaFrete, type PropostaItem } from '../../lib/freightProposalPdf';

type Status = 'RASCUNHO' | 'ENVIADA' | 'APROVADA' | 'RECUSADA';
interface PropostaSalva extends PropostaFrete {
  id: string;
  numero: string;
  status: Status;
  total: number;
  podeEditar: boolean;
  atualizadaEm: string;
  motivoRecusa?: string;
  historico: { em: string; por: string; acao: string }[];
  fretes?: { itemId: string; freightId: string; protocolo: string; em: string; por: string }[];
}

const STATUS_UI: Record<Status, { label: string; cls: string }> = {
  RASCUNHO: { label: 'Rascunho', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  ENVIADA: { label: 'Enviada ao cliente', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  APROVADA: { label: 'Aprovada', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  RECUSADA: { label: 'Recusada', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const novoItem = (): PropostaItem => ({
  id: Math.random().toString(36).slice(2, 10),
  origem: '',
  destino: '',
  tipoCarga: '',
  veiculo: '',
  peso: '',
  quantidade: 1,
  valor: 0,
  valorMercadoria: 0,
  prazo: '',
  observacao: '',
});

const APRESENTACAO_PADRAO = (empresa: string, cliente: string) =>
  `Prezado(a) ${cliente || 'cliente'},\n\nAgradecemos a oportunidade. A ${empresa} apresenta abaixo a proposta de frete para as rotas solicitadas, com rastreamento da carga, motoristas cadastrados e acompanhamento da equipe do início ao fim da viagem.`;

const vazia = (empresa = 'RODOVAR'): PropostaFrete => ({
  empresa,
  unidade: 'BA - Salvador',
  cliente: { nome: '', cnpj: '', contato: '', telefone: '', email: '', cidade: '' },
  apresentacao: '',
  itens: [novoItem()],
  condicoes: {
    validadeDias: 15,
    formaPagamento: 'Boleto bancário ou PIX',
    prazoPagamento: '30 dias após a emissão do CT-e',
    seguro: 'RCTR-C e RCF-DC inclusos, conforme apólice da transportadora',
    pedagio: 'INCLUSO',
    icms: 'INCLUSO',
    carregamento: 'Carga e descarga por conta do cliente',
    observacoes: '',
  },
});

const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200';
const labelCls = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500';

const parseValor = (v: string) => {
  const s = v.replace(/[^\d,.-]/g, '');
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: 'include', ...init, headers: getAuthHeaders() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir. Tente de novo.');
  return j as T;
}

export function PropostasFreteView({ currentUser }: { currentUser: Employee }) {
  const [lista, setLista] = useState<PropostaSalva[]>([]);
  const [verTodas, setVerTodas] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Status | 'TODAS'>('TODAS');
  const [editando, setEditando] = useState<(PropostaFrete & { id?: string; numero?: string }) | null>(null);
  const [gerando, setGerando] = useState<PropostaSalva | null>(null);
  const [vendedor, setVendedor] = useState({ nome: currentUser.name, email: currentUser.email, telefone: (currentUser as any).phone || '' });

  const carregar = useCallback(async () => {
    try {
      const j = await api<{ propostas: PropostaSalva[]; verTodas: boolean; vendedor: typeof vendedor }>('/api/propostas-frete');
      setLista(j.propostas);
      setVerTodas(j.verTodas);
      if (j.vendedor) setVendedor(j.vendedor);
    } catch (e: any) {
      emitPortalToast({ type: 'error', message: e.message });
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return lista.filter(
      (p) =>
        (filtro === 'TODAS' || p.status === filtro) &&
        (!q || [p.numero, p.cliente.nome, p.empresa, p.vendedorNome, ...p.itens.flatMap((i) => [i.origem, i.destino])].join(' ').toLowerCase().includes(q))
    );
  }, [lista, busca, filtro]);

  const kpis = useMemo(() => {
    const c = (s: Status) => lista.filter((p) => p.status === s);
    const aprov = c('APROVADA');
    const respondidas = aprov.length + c('RECUSADA').length;
    return {
      abertas: c('RASCUNHO').length + c('ENVIADA').length,
      enviadas: c('ENVIADA').length,
      aprovadas: aprov.length,
      valorAprovado: aprov.reduce((s, p) => s + p.total, 0),
      conversao: respondidas ? Math.round((aprov.length / respondidas) * 100) : null,
    };
  }, [lista]);

  const mudarStatus = async (p: PropostaSalva, status: Status) => {
    let motivo = '';
    if (status === 'RECUSADA') {
      motivo = window.prompt('Motivo da recusa (opcional): preço, prazo, fechou com outra transportadora...') ?? '';
    }
    try {
      await api(`/api/propostas-frete/${p.id}/status`, { method: 'POST', body: JSON.stringify({ status, motivo }) });
      emitPortalToast({ type: 'success', message: `${p.numero}: ${STATUS_UI[status].label.toLowerCase()}.` });
      void carregar();
    } catch (e: any) {
      emitPortalToast({ type: 'error', message: e.message });
    }
  };

  const excluir = async (p: PropostaSalva) => {
    if (!window.confirm(`Excluir o rascunho ${p.numero} (${p.cliente.nome})? Não dá para desfazer.`)) return;
    try {
      await api(`/api/propostas-frete/${p.id}`, { method: 'DELETE' });
      emitPortalToast({ type: 'success', message: 'Rascunho excluído.' });
      void carregar();
    } catch (e: any) {
      emitPortalToast({ type: 'error', message: e.message });
    }
  };

  const duplicar = (p: PropostaSalva) => {
    const { id, numero, status, total, podeEditar, atualizadaEm, historico, motivoRecusa, criadaEm, fretes, ...dados } = p;
    setEditando({ ...dados, itens: dados.itens.map((i) => ({ ...i, id: novoItem().id })) });
  };

  const baixar = async (p: PropostaFrete) => {
    try {
      await gerarPdfProposta(p);
    } catch (e) {
      console.error(e);
      emitPortalToast({ type: 'error', message: 'Não foi possível gerar o PDF.' });
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <header className="rv-hero relative overflow-hidden rounded-2xl bg-slate-900 p-6 text-white shadow-lg">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-l from-amber-400/20 to-transparent" aria-hidden />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="rv-hero-desc text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300">Comercial</p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-black">
              <FileSignature className="h-6 w-6 text-amber-300" /> Propostas de Frete
            </h1>
            <p className="rv-hero-desc mt-1 max-w-xl text-sm text-slate-300">
              Monte a proposta com a logo da empresa e a filial, as rotas e os valores, e baixe o PDF pronto para enviar ao cliente.
            </p>
          </div>
          <button
            onClick={() => setEditando(vazia())}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-900 shadow hover:bg-amber-300"
          >
            <Plus className="h-4 w-4" /> Nova proposta
          </button>
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Em aberto', String(kpis.abertas)],
            ['Aguardando cliente', String(kpis.enviadas)],
            ['Aprovadas', String(kpis.aprovadas)],
            ['Valor aprovado', brl(kpis.valorAprovado) + (kpis.conversao != null ? ` · ${kpis.conversao}%` : '')],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-white/10 px-4 py-3 backdrop-blur">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">{k}</p>
              <p className="mt-0.5 text-lg font-black tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      </header>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por número, cliente, cidade ou vendedor" className={`${inputCls} pl-9`} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['TODAS', 'RASCUNHO', 'ENVIADA', 'APROVADA', 'RECUSADA'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFiltro(s)}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold ${filtro === s ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {s === 'TODAS' ? 'Todas' : STATUS_UI[s].label}
            </button>
          ))}
        </div>
      </div>
      {verTodas && <p className="-mt-2 text-xs text-slate-500">Você vê as propostas de todos os vendedores.</p>}

      {carregando ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando propostas…
        </div>
      ) : filtradas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          <FileSignature className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 font-bold text-slate-700">{lista.length ? 'Nenhuma proposta com esse filtro.' : 'Nenhuma proposta ainda.'}</p>
          {!lista.length && <p className="mt-1 text-sm text-slate-500">Clique em “Nova proposta” para montar a primeira.</p>}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtradas.map((p) => (
            <article key={p.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <CarrierBrandLogo brand={p.empresa as CarrierBrand} size="sm" />
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${STATUS_UI[p.status].cls}`}>{STATUS_UI[p.status].label}</span>
              </div>
              <p className="mt-3 text-xs font-bold tracking-wide text-slate-400">{p.numero}</p>
              <h3 className="text-base font-black text-slate-900">{p.cliente.nome}</h3>
              <ul className="mt-2 space-y-0.5 text-sm text-slate-600">
                {p.itens.slice(0, 3).map((i) => (
                  <li key={i.id} className="truncate">
                    {i.origem} → {i.destino}
                  </li>
                ))}
                {p.itens.length > 3 && <li className="text-xs text-slate-400">+ {p.itens.length - 3} rotas</li>}
              </ul>
              {p.motivoRecusa && <p className="mt-2 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700">Motivo: {p.motivoRecusa}</p>}
              {!!p.fretes?.length && (
                <p className="mt-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
                  Fretes gerados: {p.fretes.map((f) => f.protocolo).join(', ')}
                </p>
              )}
              <div className="mt-auto pt-3">
                <div className="flex items-end justify-between border-t border-slate-100 pt-3">
                  <div className="text-xs text-slate-500">
                    {verTodas && <p className="font-semibold text-slate-600">{p.vendedorNome}</p>}
                    <p>{p.unidade}</p>
                  </div>
                  <p className="text-lg font-black tabular-nums text-slate-900">{brl(p.total)}</p>
                </div>
                {p.podeEditar && p.status === 'APROVADA' && (
                  <button
                    onClick={() => setGerando(p)}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white shadow-sm hover:bg-emerald-700"
                  >
                    <Truck className="h-4 w-4" /> {p.fretes?.length ? 'Gerar mais um frete' : 'Gerar frete'}
                  </button>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button onClick={() => baixar(p)} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  {p.podeEditar && (p.status === 'RASCUNHO' || p.status === 'ENVIADA') && (
                    <button onClick={() => setEditando(p)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
                      <Edit3 className="h-3.5 w-3.5" /> Editar
                    </button>
                  )}
                  <button onClick={() => duplicar(p)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50" title="Nova proposta a partir desta">
                    <Copy className="h-3.5 w-3.5" /> Duplicar
                  </button>
                  {p.podeEditar && p.status === 'RASCUNHO' && (
                    <button onClick={() => mudarStatus(p, 'ENVIADA')} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50">
                      <Send className="h-3.5 w-3.5" /> Marcar enviada
                    </button>
                  )}
                  {p.podeEditar && p.status === 'ENVIADA' && (
                    <>
                      <button onClick={() => mudarStatus(p, 'APROVADA')} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Aprovada
                      </button>
                      <button onClick={() => mudarStatus(p, 'RECUSADA')} className="inline-flex items-center gap-1 rounded-lg border border-red-200 min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50">
                        <XCircle className="h-3.5 w-3.5" /> Recusada
                      </button>
                    </>
                  )}
                  {p.podeEditar && (p.status === 'APROVADA' || p.status === 'RECUSADA' || p.status === 'ENVIADA') && (
                    <button onClick={() => mudarStatus(p, p.status === 'ENVIADA' ? 'RASCUNHO' : 'ENVIADA')} className="inline-flex items-center gap-1 rounded-lg min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 justify-center px-2 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50" title="Desfazer a última mudança de situação">
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {p.podeEditar && p.status === 'RASCUNHO' && (
                    <button onClick={() => excluir(p)} className="inline-flex items-center gap-1 rounded-lg min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 justify-center px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50" title="Excluir rascunho">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {gerando && (
        <GerarFreteModal
          proposta={gerando}
          onFechar={() => setGerando(null)}
          onGerado={() => {
            setGerando(null);
            void carregar();
          }}
        />
      )}

      {editando && (
        <EditorProposta
          inicial={editando}
          vendedor={vendedor}
          onFechar={() => setEditando(null)}
          onSalva={(p, baixarPdf) => {
            setEditando(null);
            void carregar();
            if (baixarPdf) void baixar(p);
          }}
        />
      )}
    </div>
  );
}

/** "24 t", "24.000 kg", "800" → quilos (sem unidade: até 100 conta como toneladas). */
export function pesoEmKg(peso: string): number {
  const t = String(peso || '').toLowerCase();
  const n = Number(t.replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (/kg/.test(t)) return Math.round(n);
  if (/t/.test(t) || n <= 100) return Math.round(n * 1000);
  return Math.round(n);
}

/** Gera os fretes da proposta aprovada: cliente, rotas, carga, valores e mercadoria já vêm preenchidos. */
function GerarFreteModal({ proposta, onFechar, onGerado }: { proposta: PropostaSalva; onFechar: () => void; onGerado: () => void }) {
  const amanha = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const jaGerados = (itemId: string) => (proposta.fretes || []).filter((f) => f.itemId === itemId).length;
  const [sel, setSel] = useState<Record<string, boolean>>(() => Object.fromEntries(proposta.itens.map((i) => [i.id, jaGerados(i.id) < i.quantidade])));
  const [endereco, setEndereco] = useState<Record<string, string>>(() => Object.fromEntries(proposta.itens.map((i) => [i.id, ''])));
  const [dataColeta, setDataColeta] = useState(amanha);
  const [enviar, setEnviar] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const escolhidos = proposta.itens.filter((i) => sel[i.id]);
  const faltaEndereco = enviar && escolhidos.some((i) => (endereco[i.id] || '').trim().length < 3);

  const gerar = async () => {
    setSalvando(true);
    const criados: string[] = [];
    try {
      for (const i of escolhidos) {
        const qtd = Math.max(1, i.quantidade - jaGerados(i.id));
        for (let n = 0; n < qtd; n++) {
          const r = await api<any>('/api/meus-fretes', {
            method: 'POST',
            body: JSON.stringify({
              empresaMarca: proposta.empresa,
              unidadeOperacional: proposta.unidade,
              origemComercial: 'CLIENTE_DIRETO',
              cliente: proposta.cliente.nome,
              clienteCnpj: proposta.cliente.cnpj,
              clienteContato: proposta.cliente.contato,
              clienteTelefone: proposta.cliente.telefone,
              origemCidadeUf: i.origem,
              destinoCidadeUf: i.destino,
              enderecoColeta: (endereco[i.id] || '').trim() || i.origem,
              tipoCarga: i.tipoCarga || 'Carga geral',
              veiculoNecessario: i.veiculo,
              pesoKg: pesoEmKg(i.peso),
              valorCobradoClienteCentavos: Math.round(i.valor * 100),
              dataColetaIso: dataColeta,
              propostaId: proposta.id,
              propostaNumero: proposta.numero,
              propostaValorMercadoriaCentavos: Math.round((i.valorMercadoria || 0) * 100),
              condicoesComerciais: [
                `Proposta ${proposta.numero} aprovada pelo cliente.`,
                proposta.condicoes.formaPagamento && `Pagamento: ${proposta.condicoes.formaPagamento}, ${proposta.condicoes.prazoPagamento}.`,
                `Pedágio ${proposta.condicoes.pedagio === 'INCLUSO' ? 'incluso' : 'não incluso'}. ICMS ${proposta.condicoes.icms === 'INCLUSO' ? 'incluso' : proposta.condicoes.icms === 'ISENTO' ? 'isento' : 'não incluso'}.`,
                proposta.condicoes.carregamento,
              ].filter(Boolean).join(' '),
              instrucoesColetaEntrega: [
                `Proposta ${proposta.numero}.`,
                i.valorMercadoria ? `Mercadoria declarada: ${brl(i.valorMercadoria)}.` : '',
                i.prazo ? `Prazo combinado: ${i.prazo}.` : '',
                i.observacao,
              ].filter(Boolean).join(' '),
              confirmAndSendToExpedicao: enviar,
            }),
          });
          await api(`/api/propostas-frete/${proposta.id}/fretes`, {
            method: 'POST',
            body: JSON.stringify({ itemId: i.id, freightId: r.freight.id, protocolo: r.freight.protocol }),
          });
          criados.push(r.freight.protocol);
        }
      }
      emitPortalToast({ type: 'success', message: `Frete${criados.length > 1 ? 's' : ''} ${criados.join(', ')} ${enviar ? 'enviado(s) à Expedição' : 'salvo(s) em Fretes Comercial'}.` });
      onGerado();
    } catch (e: any) {
      emitPortalToast({ type: 'error', message: (criados.length ? `Gerados: ${criados.join(', ')}. ` : '') + e.message });
      if (criados.length) onGerado();
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Gerar frete da proposta">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <div>
            <p className="text-xs font-bold text-slate-400">{proposta.numero}</p>
            <h2 className="text-lg font-black text-slate-900">Gerar frete · {proposta.cliente.nome}</h2>
          </div>
          <button onClick={onFechar} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <p className="text-sm text-slate-600">Cliente, rota, carga, valor e mercadoria vêm da proposta. Um frete por veículo. Falta só o endereço da coleta e a data.</p>
          {proposta.itens.map((i) => {
            const feitos = jaGerados(i.id);
            return (
              <div key={i.id} className={`rounded-xl border p-3 ${sel[i.id] ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200'}`}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-emerald-600" checked={!!sel[i.id]} onChange={(e) => setSel((s) => ({ ...s, [i.id]: e.target.checked }))} />
                  <span className="flex-1">
                    <span className="block font-bold text-slate-900">{i.origem} → {i.destino}</span>
                    <span className="block text-xs text-slate-500">
                      {[i.tipoCarga, i.veiculo, i.peso, `${i.quantidade} veículo(s)`].filter(Boolean).join(' · ')} · {brl(i.valor)} cada
                      {i.valorMercadoria ? ` · mercadoria ${brl(i.valorMercadoria)}` : ''}
                    </span>
                    {feitos > 0 && <span className="mt-1 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">{feitos} já gerado(s)</span>}
                  </span>
                </label>
                {sel[i.id] && (
                  <input
                    value={endereco[i.id]}
                    onChange={(e) => setEndereco((s) => ({ ...s, [i.id]: e.target.value }))}
                    placeholder={`Endereço da coleta em ${i.origem}`}
                    className={`${inputCls} mt-2`}
                  />
                )}
              </div>
            );
          })}
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelCls}>Data da coleta</span>
              <input type="date" value={dataColeta} onChange={(e) => setDataColeta(e.target.value)} className={inputCls} />
            </label>
            <label className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 sm:mt-5">
              <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={enviar} onChange={(e) => setEnviar(e.target.checked)} />
              <span className="text-sm font-semibold text-slate-700">Confirmar e enviar à Expedição</span>
            </label>
          </div>
          {faltaEndereco && <p className="text-xs font-semibold text-amber-700">Para enviar à Expedição, informe o endereço da coleta de cada rota.</p>}
        </div>
        <div className="sticky bottom-0 flex gap-2 border-t border-slate-100 bg-white px-5 py-4">
          <Botao variante="secundario" className="flex-1" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao variante="sucesso" className="flex-[2]" onClick={gerar} carregando={salvando} icone={<Truck className="h-4 w-4" />} disabled={!escolhidos.length || faltaEndereco || !dataColeta}>
            {enviar ? 'Gerar e enviar à Expedição' : 'Gerar frete'}
          </Botao>
        </div>
      </div>
    </div>
  );
}

function EditorProposta({
  inicial,
  vendedor,
  onFechar,
  onSalva,
}: {
  inicial: PropostaFrete & { id?: string; numero?: string };
  vendedor: { nome: string; email: string; telefone: string };
  onFechar: () => void;
  onSalva: (p: PropostaFrete, baixarPdf: boolean) => void;
}) {
  const [p, setP] = useState(inicial);
  // Ao editar, a proposta continua no nome de quem criou; nova ou duplicada fica no nome de quem está logado
  const vend = inicial.id && inicial.vendedorNome ? { nome: inicial.vendedorNome, email: inicial.vendedorEmail || '', telefone: inicial.vendedorTelefone || '' } : vendedor;
  const [salvando, setSalvando] = useState(false);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [mostrarBusca, setMostrarBusca] = useState(false);
  const { groups } = useCarrierGroups();
  const sugestoes = useCustomerDirectory(buscaCliente, mostrarBusca && buscaCliente.trim().length >= 2);
  const emp = dadosEmpresa(p.empresa, p.unidade);
  const apresentacao = p.apresentacao || APRESENTACAO_PADRAO(emp.nome, p.cliente.contato || p.cliente.nome);

  const setCliente = (k: keyof PropostaFrete['cliente'], v: string) => setP((x) => ({ ...x, cliente: { ...x.cliente, [k]: v } }));
  const setCond = <K extends keyof PropostaFrete['condicoes']>(k: K, v: PropostaFrete['condicoes'][K]) => setP((x) => ({ ...x, condicoes: { ...x.condicoes, [k]: v } }));
  const setItem = (id: string, patch: Partial<PropostaItem>) => setP((x) => ({ ...x, itens: x.itens.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  const escolherCliente = (c: DirectoryCustomer) => {
    setP((x) => {
      const itens = [...x.itens];
      const vazio = itens.length === 1 && !itens[0].origem && !itens[0].destino;
      if (vazio && c.ultimaRota) {
        itens[0] = { ...itens[0], origem: c.ultimaRota.origem, destino: c.ultimaRota.destino, tipoCarga: c.ultimaRota.tipoCarga, veiculo: c.ultimaRota.veiculo };
      }
      return { ...x, cliente: { ...x.cliente, nome: c.nome, cnpj: c.cnpj || c.doc, contato: c.contato, telefone: c.telefone }, itens };
    });
    setBuscaCliente('');
    setMostrarBusca(false);
    if (c.ultimaRota) emitPortalToast({ type: 'info', message: `Cliente encontrado na carteira (${c.totalFretes} fretes). Última rota preenchida.` });
  };

  const salvar = async (baixarPdf: boolean) => {
    setSalvando(true);
    try {
      const body = { ...p, apresentacao };
      const r = await fetch('/api/propostas-frete', { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível salvar.');
      emitPortalToast({ type: 'success', message: `Proposta ${j.numero} salva.` });
      onSalva(j, baixarPdf);
    } catch (e: any) {
      emitPortalToast({ type: 'error', message: e.message });
    } finally {
      setSalvando(false);
    }
  };

  const total = totalItens(p.itens);
  const accent = `rgb(${emp.accent.join(',')})`;
  const primary = `rgb(${emp.primary.join(',')})`;

  return (
    <div className="fixed inset-0 z-[80] flex bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Editor de proposta">
      <div className="ml-auto flex h-full w-full max-w-[1400px] flex-col bg-slate-50 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-amber-600">{inicial.numero ? `Editando ${inicial.numero}` : 'Nova proposta'}</p>
            <h2 className="text-lg font-black text-slate-900">Proposta de Frete</h2>
          </div>
          <div className="flex items-center gap-2">
            <button disabled={salvando} onClick={() => salvar(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Salvar
            </button>
            <button disabled={salvando} onClick={() => salvar(true)} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Salvar e baixar PDF
            </button>
            <button onClick={onFechar} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Fechar">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* ---------- Formulário ---------- */}
          <div className="min-h-0 space-y-5 overflow-y-auto p-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-black text-slate-800">1. Empresa e filial</h3>
              <div className="grid grid-cols-3 gap-2">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setP((x) => ({ ...x, empresa: g.nome }))}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-2.5 text-[11px] font-bold transition ${p.empresa === g.nome ? 'border-amber-400 bg-amber-50 text-slate-900' : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'}`}
                  >
                    <CarrierBrandLogo brand={g.nome as CarrierBrand} size="md" />
                    {g.sigla || g.nome}
                  </button>
                ))}
              </div>
              <div className="mt-3">
                <label className={labelCls}>Filial que atende</label>
                <UnitSelect value={p.unidade} onChange={(v) => setP((x) => ({ ...x, unidade: v }))} className={inputCls} />
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-black text-slate-800">2. Cliente</h3>
              <div className="relative mb-3">
                <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={buscaCliente}
                  onChange={(e) => {
                    setBuscaCliente(e.target.value);
                    setMostrarBusca(true);
                  }}
                  placeholder="Buscar na carteira de clientes (nome ou CNPJ)"
                  className={`${inputCls} pl-9`}
                />
                {mostrarBusca && buscaCliente.trim().length >= 2 && sugestoes.length > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    {sugestoes.map((c) => (
                      <li key={c.key}>
                        <button type="button" onClick={() => escolherCliente(c)} className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-amber-50">
                          <span className="text-sm font-bold text-slate-800">{c.nome}</span>
                          <span className="text-xs text-slate-500">
                            {[c.cnpj || c.doc, c.ultimaRota ? `${c.ultimaRota.origem} → ${c.ultimaRota.destino}` : '', `${c.totalFretes} fretes`].filter(Boolean).join(' · ')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className={labelCls}>Cliente / razão social *</label>
                  <input value={p.cliente.nome} onChange={(e) => setCliente('nome', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>CNPJ / CPF</label>
                  <input value={p.cliente.cnpj} onChange={(e) => setCliente('cnpj', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>A/C (contato)</label>
                  <input value={p.cliente.contato} onChange={(e) => setCliente('contato', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Telefone</label>
                  <input value={p.cliente.telefone} onChange={(e) => setCliente('telefone', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>E-mail</label>
                  <input value={p.cliente.email} onChange={(e) => setCliente('email', e.target.value)} className={inputCls} />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-800">3. Rotas e valores</h3>
                <button type="button" onClick={() => setP((x) => ({ ...x, itens: [...x.itens, novoItem()] }))} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50">
                  <Plus className="h-3.5 w-3.5" /> Rota
                </button>
              </div>
              <div className="space-y-3">
                {p.itens.map((it, idx) => (
                  <div key={it.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-black text-slate-500">ROTA {String(idx + 1).padStart(2, '0')}</span>
                      {p.itens.length > 1 && (
                        <button type="button" onClick={() => setP((x) => ({ ...x, itens: x.itens.filter((i) => i.id !== it.id) }))} className="text-slate-400 hover:text-red-600" aria-label="Remover rota">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input value={it.origem} onChange={(e) => setItem(it.id, { origem: e.target.value })} placeholder="Origem (cidade/UF) *" className={inputCls} />
                      <input value={it.destino} onChange={(e) => setItem(it.id, { destino: e.target.value })} placeholder="Destino (cidade/UF) *" className={inputCls} />
                      <input value={it.tipoCarga} onChange={(e) => setItem(it.id, { tipoCarga: e.target.value })} placeholder="Tipo de carga" className={inputCls} />
                      <input value={it.veiculo} onChange={(e) => setItem(it.id, { veiculo: e.target.value })} placeholder="Veículo (carreta, truck, bitrem…)" className={inputCls} list="veiculos-proposta" />
                      <input value={it.peso} onChange={(e) => setItem(it.id, { peso: e.target.value })} placeholder="Peso (ex.: 28 t)" className={inputCls} />
                      <input value={it.prazo} onChange={(e) => setItem(it.id, { prazo: e.target.value })} placeholder="Prazo de entrega (ex.: 3 dias)" className={inputCls} />
                      <div className="grid grid-cols-[80px_1fr] gap-2">
                        <input type="number" min={1} value={it.quantidade} onChange={(e) => setItem(it.id, { quantidade: Math.max(1, Number(e.target.value) || 1) })} title="Quantidade de viagens" className={inputCls} />
                        <input
                          defaultValue={it.valor ? it.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                          onBlur={(e) => {
                            const v = parseValor(e.target.value);
                            setItem(it.id, { valor: v });
                            e.target.value = v ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
                          }}
                          placeholder="Valor por viagem (R$)"
                          inputMode="decimal"
                          className={inputCls}
                        />
                      </div>
                      <input
                        defaultValue={it.valorMercadoria ? it.valorMercadoria.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                        onBlur={(e) => {
                          const v = parseValor(e.target.value);
                          setItem(it.id, { valorMercadoria: v });
                          e.target.value = v ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
                        }}
                        placeholder="Valor da mercadoria / NF (R$)"
                        title="Soma das notas fiscais que o cliente vai carregar. Base do seguro e da conferência no carregamento."
                        inputMode="decimal"
                        className={inputCls}
                      />
                      <input value={it.observacao} onChange={(e) => setItem(it.id, { observacao: e.target.value })} placeholder="Observação da rota" className={`${inputCls} sm:col-span-2`} />
                    </div>
                  </div>
                ))}
              </div>
              <datalist id="veiculos-proposta">
                {['Carreta LS', 'Carreta baú', 'Carreta sider', 'Bitrem', 'Rodotrem', 'Truck', 'Toco', '3/4', 'VUC', 'Fiorino'].map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              {totalMercadoria(p.itens) > 0 && (
                <p className="mt-3 text-right text-xs font-semibold text-slate-500">
                  Mercadoria declarada: <span className="tabular-nums text-slate-800">{brl(totalMercadoria(p.itens))}</span>
                </p>
              )}
              <p className="mt-1 text-right text-sm font-bold text-slate-700">
                Total do frete: <span className="text-lg font-black tabular-nums text-slate-900">{brl(total)}</span>
              </p>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-black text-slate-800">4. Condições comerciais</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Validade (dias)</label>
                  <input type="number" min={1} max={180} value={p.condicoes.validadeDias} onChange={(e) => setCond('validadeDias', Number(e.target.value) || 15)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Forma de pagamento</label>
                  <input value={p.condicoes.formaPagamento} onChange={(e) => setCond('formaPagamento', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Prazo de pagamento</label>
                  <input value={p.condicoes.prazoPagamento} onChange={(e) => setCond('prazoPagamento', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Seguro da carga</label>
                  <input value={p.condicoes.seguro} onChange={(e) => setCond('seguro', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Pedágio</label>
                  <select value={p.condicoes.pedagio} onChange={(e) => setCond('pedagio', e.target.value as any)} className={inputCls}>
                    <option value="INCLUSO">Incluso no valor</option>
                    <option value="NAO_INCLUSO">Não incluso</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>ICMS</label>
                  <select value={p.condicoes.icms} onChange={(e) => setCond('icms', e.target.value as any)} className={inputCls}>
                    <option value="INCLUSO">Incluso no valor</option>
                    <option value="NAO_INCLUSO">Não incluso</option>
                    <option value="ISENTO">Isento / não incide</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Carga e descarga</label>
                  <input value={p.condicoes.carregamento} onChange={(e) => setCond('carregamento', e.target.value)} className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Texto de apresentação</label>
                  <textarea rows={4} value={apresentacao} onChange={(e) => setP((x) => ({ ...x, apresentacao: e.target.value }))} className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Observações</label>
                  <textarea rows={3} value={p.condicoes.observacoes} onChange={(e) => setCond('observacoes', e.target.value)} placeholder="Ex.: valores para carga paletizada; diária de R$ 350 após 24 h de espera." className={inputCls} />
                </div>
              </div>
            </section>
          </div>

          {/* ---------- Prévia ---------- */}
          <div className="hidden min-h-0 overflow-y-auto border-l border-slate-200 bg-slate-200/60 p-6 lg:block">
            <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-wide text-slate-500">Prévia do PDF</p>
            <div className="mx-auto max-w-[620px] overflow-hidden rounded-md bg-white text-slate-800 shadow-xl">
              <div className="flex items-center justify-between gap-4 px-6 py-5 text-white" style={{ background: primary, borderBottom: `5px solid ${accent}` }}>
                <div className="rounded-lg bg-white px-2 py-1.5">
                  <CarrierBrandLogo brand={p.empresa as CarrierBrand} size="lg" className="!border-0 !shadow-none !p-0" />
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold tracking-widest" style={{ color: accent }}>
                    PROPOSTA COMERCIAL
                  </p>
                  <p className="text-xl font-black">Proposta de Frete</p>
                  <p className="text-[11px] opacity-80">Nº {inicial.numero || 'gerado ao salvar'}</p>
                </div>
              </div>
              <div className="space-y-4 px-6 py-5 text-[12px]">
                <div>
                  <p className="font-black">{emp.razaoSocial}</p>
                  <p className="text-[11px] text-slate-500">{[emp.cnpj && `CNPJ ${emp.cnpj}`, p.unidade && `Filial ${p.unidade}`].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['Para', [p.cliente.nome || 'Cliente', p.cliente.cnpj, p.cliente.contato && `A/C ${p.cliente.contato}`, p.cliente.telefone, p.cliente.email]],
                    ['Atendimento comercial', [vend.nome, vend.telefone || emp.telefone, vend.email]],
                  ].map(([t, linhas]) => (
                    <div key={t as string} className="rounded-lg border border-slate-200 bg-slate-50 p-3" style={{ borderLeft: `3px solid ${accent}` }}>
                      <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{t as string}</p>
                      {(linhas as (string | undefined)[]).filter(Boolean).map((l, i) => (
                        <p key={i} className={i === 0 ? 'font-bold' : 'text-slate-600'}>
                          {l}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
                <p className="whitespace-pre-line text-slate-700">{apresentacao}</p>
                <div>
                  <p className="mb-1.5 font-black" style={{ color: primary }}>
                    Rotas e valores do frete
                  </p>
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="text-white" style={{ background: primary }}>
                        <th className="px-2 py-1.5 text-left">Rota</th>
                        <th className="px-2 py-1.5 text-left">Carga / veículo</th>
                        <th className="px-2 py-1.5 text-right">Qtd</th>
                        <th className="px-2 py-1.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.itens.map((i, idx) => (
                        <tr key={i.id} className={idx % 2 === 0 ? 'bg-slate-50' : ''}>
                          <td className="px-2 py-1.5">
                            <b>{i.origem || '—'}</b>
                            <br />
                            até {i.destino || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-slate-600">{[i.tipoCarga, i.veiculo, i.peso, i.valorMercadoria ? `Mercadoria ${brl(i.valorMercadoria)}` : ''].filter(Boolean).join(' · ') || '—'}</td>
                          <td className="px-2 py-1.5 text-right">{i.quantidade}</td>
                          <td className="px-2 py-1.5 text-right font-bold">{brl(i.valor * i.quantidade)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-2 flex justify-end">
                    <div className="rounded-md px-4 py-2 text-right" style={{ background: accent, color: primary }}>
                      <p className="text-[9px] font-bold">VALOR TOTAL DA PROPOSTA</p>
                      <p className="text-base font-black">{brl(total)}</p>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  {[
                    ['Validade', `${p.condicoes.validadeDias} dias`],
                    ['Pagamento', [p.condicoes.formaPagamento, p.condicoes.prazoPagamento].filter(Boolean).join(' · ')],
                    ['Seguro', p.condicoes.seguro],
                    ['Pedágio / ICMS', `${p.condicoes.pedagio === 'INCLUSO' ? 'Pedágio incluso' : 'Pedágio à parte'} · ICMS ${p.condicoes.icms === 'INCLUSO' ? 'incluso' : p.condicoes.icms === 'ISENTO' ? 'isento' : 'à parte'}`],
                  ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="rounded-md border border-slate-200 px-2.5 py-1.5">
                        <p className="text-[9px] uppercase text-slate-400">{k}</p>
                        <p className="font-semibold">{v}</p>
                      </div>
                    ))}
                </div>
                <div className="grid grid-cols-2 gap-6 pt-6 text-[10px] text-slate-500">
                  <div className="border-t border-slate-400 pt-1">
                    <b className="text-slate-700">{p.cliente.nome || 'Cliente'}</b>
                    <br />
                    Cliente — assinatura e data
                  </div>
                  <div className="border-t border-slate-400 pt-1">
                    <b className="text-slate-700">{emp.razaoSocial}</b>
                    <br />
                    {vend.nome} — Comercial
                  </div>
                </div>
              </div>
              <div className="px-6 py-2 text-[9px] text-slate-400" style={{ borderTop: `2px solid ${accent}` }}>
                {[emp.razaoSocial, emp.cnpj && `CNPJ ${emp.cnpj}`, emp.endereco, emp.telefone].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
