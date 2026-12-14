// Emissão de Documentos: fila de fretes carregados aguardando CT-e, MDF-e e CIOT.
// Fluxo macro: Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro.
// Depois da entrega, a mesma Emissão encerra o MDF-e e dá baixa no CT-e (aba "Baixas pendentes").
import { ViagemBadge } from './viagens/ViagemBadge';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, FileCheck2, FileX2, MapPin, MinusCircle, Package, RefreshCw, RotateCcw, Timer, Truck, User, X } from 'lucide-react';
import type { EmissionDocType, Employee, FreightDocumentEmission } from '../types';
import { apiDownloadFreightAttachment, apiUploadFreightAttachment, getAuthHeaders } from '../lib/serverApi';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';
import { DivergenciaMercadoriaAlert } from './ui/DivergenciaMercadoriaAlert';
import type { DivergenciaMercadoria } from '../lib/merchandiseDivergence';
import { FREIGHTS_UPDATED_EVENT } from '../lib/freightQueryCache';
import { EMISSION_DOC_LABEL, EMISSION_DOC_TYPES, formatWait } from '../lib/documentEmission';

interface EmissionRow {
  id: string;
  protocol: string;
  empresaMarca?: string;
  cliente: string;
  clienteCnpj: string;
  origem: string;
  destino: string;
  enderecoColeta: string;
  enderecoEntrega: string;
  tipoCarga: string;
  pesoKg: number;
  motorista: string;
  motoristaCpf: string;
  motoristaTelefone: string;
  placa: string;
  placaCarreta: string;
  modalidade: string;
  transportador: string;
  monitoramento: string;
  monitoramentoResponsavel: string;
  entregaPrevistaIso: string;
  emissao: FreightDocumentEmission;
  pendentes: EmissionDocType[];
  esperaMin: number;
  /** Carga entregue: falta encerrar o MDF-e e dar baixa no CT-e. */
  baixaPendente?: boolean;
  viagemProtocolo?: string;
  propostaNumero?: string;
  propostaValorMercadoriaCentavos?: number;
  valorNotaFiscalCentavos?: number;
  divergenciaMercadoria?: DivergenciaMercadoria | null;
  notasFiscaisAnexos?: { id: string; fileName: string; em: string; por: string }[];
}

const MODALIDADE: Record<string, string> = {
  FROTA_PROPRIA: 'Frota própria',
  TRANSPORTADOR_TERCEIRIZADO: 'Transportador terceirizado',
  MOTORISTA_AUTONOMO: 'Motorista autônomo',
  VEICULO_CONTRATADO: 'Veículo contratado',
};

/** Arquivos da nota fiscal que o Monitoramento anexou: a Emissão baixa e usa para fazer os documentos. */
function NotasFiscaisArquivos({ row, compact }: { row: EmissionRow; compact?: boolean }) {
  const nfs = row.notasFiscaisAnexos || [];
  if (!nfs.length) {
    return compact ? null : <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">O Monitoramento não anexou o arquivo da nota fiscal neste frete.</p>;
  }
  return (
    <div className={compact ? 'flex flex-wrap gap-1.5' : 'rounded-2xl border border-yellow-300 bg-yellow-50 p-3 space-y-2'}>
      {!compact && <p className="text-xs font-black text-[#080B0D]">Nota fiscal recebida do motorista ({nfs.length})</p>}
      <div className="flex flex-wrap gap-1.5">
        {nfs.map((n) => (
          <button key={n.id} type="button" onClick={() => void apiDownloadFreightAttachment(row.id, n.id, n.fileName)} className="text-[11px] font-black px-2.5 py-1 rounded-lg bg-white border border-yellow-400 text-[#080B0D] hover:bg-yellow-100">
            ⬇ NF · {n.fileName}
          </button>
        ))}
      </div>
      {!compact && <p className="text-[10px] text-gray-600">Anexada por {nfs[0].por} em {nfs[0].em}.</p>}
    </div>
  );
}

const FLOW = ['Expedição', 'Monitoramento', 'Emissão de Documento', 'Monitoramento', 'Financeiro'];

/** Cor do cronômetro: até 30 min verde, até 1 h amarelo, acima vermelho. */
const waitTone = (min: number) => (min <= 30 ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : min <= 60 ? 'text-amber-800 bg-amber-50 border-amber-200' : 'text-red-700 bg-red-50 border-red-200');

/** "185.000,00" ou "185000" → centavos. */
const reaisParaCentavos = (v: string) => {
  const t = v.replace(/[^\d,.]/g, '');
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};
const centavosBRL = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function postJson(url: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível salvar.');
  return j;
}

function DocForm({ row, doc, onSaved, readOnly }: { row: EmissionRow; doc: EmissionDocType; onSaved: () => void; readOnly?: boolean }) {
  const rec = row.emissao.docs[doc];
  const [anexo, setAnexo] = useState('');
  const [anexoBusy, setAnexoBusy] = useState(false);
  const anexar = async (file?: File) => {
    if (!file) return;
    setAnexoBusy(true);
    setAnexo('');
    try {
      const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });
      const res = await apiUploadFreightAttachment(row.id, {
        category: doc,
        fileName: prepared.fileName,
        label: `${EMISSION_DOC_LABEL[doc]} — ${prepared.fileName}`,
        dataUrl: prepared.dataUrl,
        conferido: true,
      });
      if (!res.ok) throw new Error(res.error || 'Falha ao anexar.');
      setAnexo(`Anexado: ${prepared.fileName}`);
    } catch (e) {
      setAnexo(e instanceof Error ? e.message : 'Falha ao anexar.');
    } finally {
      setAnexoBusy(false);
    }
  };
  const [numero, setNumero] = useState('');
  const [serie, setSerie] = useState('');
  const [chave, setChave] = useState('');
  const [valorCarga, setValorCarga] = useState('');
  const [motivo, setMotivo] = useState('');
  const [mode, setMode] = useState<'emitir' | 'dispensar'>('emitir');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const canReopen = rec.status !== 'PENDENTE' && row.monitoramento === 'AGUARDANDO_EMISSAO';

  const send = async (acao: 'EMITIR' | 'DISPENSAR' | 'REABRIR') => {
    setBusy(true);
    setErr('');
    try {
      await postJson(`/api/emissao/${encodeURIComponent(row.id)}/documento`, { doc, acao, numero, serie, chave, motivo, valorCargaCentavos: doc === 'CTE' ? reaisParaCentavos(valorCarga) : undefined });
      setNumero('');
      setSerie('');
      setChave('');
      setValorCarga('');
      setMotivo('');
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Falha ao salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`rounded-xl border-2 p-3 space-y-2 ${rec.status === 'EMITIDO' ? 'border-emerald-300 bg-emerald-50/60' : rec.status === 'DISPENSADO' ? 'border-gray-300 bg-gray-50' : 'border-amber-300 bg-white'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-black text-[#15191D] flex items-center gap-1.5">
          {rec.status === 'EMITIDO' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : rec.status === 'DISPENSADO' ? <MinusCircle className="w-4 h-4 text-gray-500" /> : <Clock className="w-4 h-4 text-amber-600" />}
          {EMISSION_DOC_LABEL[doc]}
        </p>
        <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${rec.status === 'EMITIDO' ? 'bg-emerald-600 text-white' : rec.status === 'DISPENSADO' ? 'bg-gray-500 text-white' : 'bg-amber-400 text-[#080B0D]'}`}>
          {rec.status === 'EMITIDO' ? 'Emitido' : rec.status === 'DISPENSADO' ? 'Dispensado' : 'Pendente'}
        </span>
      </div>

      {rec.status === 'EMITIDO' && (
        <div className="text-[11px] text-gray-700 space-y-0.5">
          <p><strong>Nº {rec.numero}</strong>{rec.serie ? ` · Série ${rec.serie}` : ''}</p>
          {rec.chave && <p className="font-mono text-[10px] break-all">{rec.chave}</p>}
          <p className="text-gray-500">{rec.emitidoPorNome} · {rec.emitidoEmFormatado}</p>
        </div>
      )}
      {rec.status === 'DISPENSADO' && (
        <p className="text-[11px] text-gray-700">{rec.motivo} <span className="text-gray-500">· {rec.emitidoPorNome}</span></p>
      )}

      {!readOnly && (
        <label className="flex items-center justify-center gap-1.5 w-full rounded-lg border border-dashed border-gray-400 bg-white px-2 py-1.5 text-[10px] font-black text-gray-700 cursor-pointer hover:bg-gray-50">
          <FileCheck2 className="w-3.5 h-3.5" /> {anexoBusy ? 'Enviando...' : `Anexar arquivo do ${EMISSION_DOC_LABEL[doc].replace(' (Manifesto)', '')}`}
          <input type="file" accept="application/pdf,image/*" className="hidden" disabled={anexoBusy} onChange={(e) => { void anexar(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      )}
      {anexo && <p className="text-[10px] font-bold text-gray-700">{anexo}</p>}
      {rec.status === 'PENDENTE' && !readOnly && (
        <>
          <div className="flex gap-1 text-[10px] font-extrabold">
            <button type="button" onClick={() => setMode('emitir')} className={`px-2 py-1 rounded-lg border ${mode === 'emitir' ? 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]' : 'bg-white text-gray-600 border-gray-300'}`}>Registrar emissão</button>
            <button type="button" onClick={() => setMode('dispensar')} className={`px-2 py-1 rounded-lg border ${mode === 'dispensar' ? 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]' : 'bg-white text-gray-600 border-gray-300'}`}>Dispensar</button>
          </div>
          {mode === 'emitir' ? (
            <div className="grid grid-cols-3 gap-1.5">
              <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder={doc === 'CIOT' ? 'Código do CIOT' : 'Número'} className={`${doc === 'CIOT' ? 'col-span-3' : 'col-span-2'} rounded-lg border border-gray-300 px-2 py-1.5 text-xs`} />
              {doc !== 'CIOT' && <input value={serie} onChange={(e) => setSerie(e.target.value)} placeholder="Série" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />}
              {doc !== 'CIOT' && <input value={chave} onChange={(e) => setChave(e.target.value)} placeholder="Chave de acesso (44 dígitos) — opcional" className="col-span-3 rounded-lg border border-gray-300 px-2 py-1.5 text-[11px] font-mono" />}
              {doc === 'CTE' && (
                <label className="col-span-3 text-[10px] font-bold text-gray-600">
                  Valor da carga no CT-e (soma das notas){row.propostaValorMercadoriaCentavos ? ` · proposta ${row.propostaNumero}: ${centavosBRL(row.propostaValorMercadoriaCentavos)}` : ''}
                  <input value={valorCarga} onChange={(e) => setValorCarga(e.target.value)} inputMode="decimal" placeholder="Ex.: 185.000,00" className="mt-0.5 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs font-normal" />
                </label>
              )}
              <button type="button" disabled={busy || !numero.trim()} onClick={() => void send('EMITIR')} className="col-span-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs py-1.5">
                {busy ? 'Salvando...' : `Confirmar ${EMISSION_DOC_LABEL[doc].replace(' (Manifesto)', '')} emitido`}
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo da dispensa (obrigatório)" className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs" />
              <button type="button" disabled={busy || motivo.trim().length < 5} onClick={() => void send('DISPENSAR')} className="w-full rounded-lg bg-gray-700 hover:bg-gray-800 disabled:opacity-50 text-white font-black text-xs py-1.5">
                {busy ? 'Salvando...' : 'Confirmar dispensa'}
              </button>
            </div>
          )}
        </>
      )}
      {canReopen && !readOnly && (
        <button type="button" disabled={busy} onClick={() => void send('REABRIR')} className="text-[10px] font-bold text-gray-600 hover:text-[#080B0D] inline-flex items-center gap-1">
          <RotateCcw className="w-3 h-3" /> Corrigir (reabrir)
        </button>
      )}
      {err && <p className="text-[11px] font-bold text-red-700">{err}</p>}
    </div>
  );
}

/** Registro da baixa: encerramento do MDF-e e baixa do CT-e, feitos por quem emitiu. */
function BaixaBox({ row, onSaved }: { row: EmissionRow; onSaved: () => void }) {
  const [obs, setObs] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const b = row.emissao.baixa;
  if (b) {
    return (
      <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
        Baixa registrada: MDF-e encerrado e CT-e baixado por {b.feitaPorNome} em {b.feitaEmFormatado}.{b.observacao ? ` Obs: ${b.observacao}` : ''}
      </p>
    );
  }
  if (!row.baixaPendente) return null;
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await postJson(`/api/emissao/${encodeURIComponent(row.id)}/baixa`, { observacao: obs });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Falha ao registrar a baixa.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
      <p className="text-[11px] font-black text-amber-900 flex items-center gap-1">
        <FileX2 className="w-4 h-4" /> Carga entregue: encerre o MDF-e{row.emissao.docs.MDFE.numero ? ` nº ${row.emissao.docs.MDFE.numero}` : ''} e dê baixa no CT-e{row.emissao.docs.CTE.numero ? ` nº ${row.emissao.docs.CTE.numero}` : ''} no sistema emissor.
      </p>
      {confirm ? (
        <>
          <input
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            maxLength={300}
            placeholder="Observação (opcional): protocolo do encerramento, etc."
            className="w-full text-xs border border-amber-300 rounded-lg px-2 py-1.5 bg-white"
          />
          <div className="flex gap-1.5">
            <button type="button" disabled={busy} onClick={() => void save()} className="text-[11px] font-black px-3 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400] disabled:opacity-60">
              {busy ? 'Salvando...' : 'Confirmar: MDF-e encerrado e CT-e baixado'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirm(false)} className="text-[11px] font-bold px-3 py-1.5 rounded-lg border border-gray-300 bg-white">Cancelar</button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className="text-[11px] font-black px-3 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400]">Registrar baixa</button>
      )}
      {err && <p className="text-[11px] font-bold text-red-700">{err}</p>}
    </div>
  );
}

export function EmissaoDocumentosView({ currentUser }: { currentUser: Employee }) {
  const [rows, setRows] = useState<EmissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'PENDENTES' | 'BAIXAS' | 'CONCLUIDOS'>('PENDENTES');
  const [openId, setOpenId] = useState<string | null>(null);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/emissao/fila', { credentials: 'include', headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível carregar a fila.');
      setRows(j.rows || []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 10_000);
    const clock = window.setInterval(() => tick((n) => n + 1), 30_000);
    const onUpd = () => void load();
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onUpd);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, onUpd);
    };
  }, [load]);

  const pendentes = useMemo(() => rows.filter((r) => r.pendentes.length > 0), [rows]);
  const baixas = useMemo(() => rows.filter((r) => r.pendentes.length === 0 && r.baixaPendente), [rows]);
  const concluidos = useMemo(() => rows.filter((r) => r.pendentes.length === 0 && !r.baixaPendente), [rows]);
  const list = tab === 'PENDENTES' ? pendentes : tab === 'BAIXAS' ? baixas : concluidos;
  const liveWait = (r: EmissionRow) =>
    r.emissao.concluidaEmIso ? r.esperaMin : Math.max(0, Math.round((Date.now() - Date.parse(r.emissao.solicitadaEmIso)) / 60_000));
  const maisAntigo = pendentes.length ? Math.max(...pendentes.map(liveWait)) : 0;
  const mediaConcluidos = concluidos.length ? Math.round(concluidos.reduce((s, r) => s + r.esperaMin, 0) / concluidos.length) : 0;
  const atrasados = pendentes.filter((r) => liveWait(r) > 60).length;
  const open = rows.find((r) => r.id === openId) || null;

  const assumir = async (id: string) => {
    try {
      await postJson(`/api/emissao/${encodeURIComponent(id)}/assumir`, {});
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao assumir.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rv-photo-frame rv-frame-yard bg-[#080B0D] rounded-2xl p-4 sm:p-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-black flex items-center gap-2"><FileCheck2 className="w-6 h-6 text-[#FFD400]" /> Emissão de Documentos</h1>
            <p className="text-xs text-gray-300 mt-1">Caminhão carregado entra aqui. Emita CT-e, MDF-e e CIOT e a viagem é liberada para o Monitoramento.</p>
          </div>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 text-xs font-bold bg-white/10 hover:bg-white/20 px-3 py-2 rounded-xl">
            <RefreshCw className="w-3.5 h-3.5" /> Atualizar
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide">
          {FLOW.map((s, i) => (
            <React.Fragment key={i}>
              <span className={`px-2.5 py-1 rounded-full ${i === 2 ? 'bg-[#FFD400] text-[#080B0D]' : 'bg-white/10 text-gray-300'}`}>{s}</span>
              {i < FLOW.length - 1 && <span className="text-[#FFD400]">➔</span>}
            </React.Fragment>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Aguardando emissão', String(pendentes.length), 'border-amber-400', Clock],
          ['Mais de 1 hora', String(atrasados), atrasados ? 'border-red-500' : 'border-gray-200', AlertTriangle],
          ['Espera mais antiga', pendentes.length ? formatWait(maisAntigo) : '—', 'border-gray-200', Timer],
          ['Tempo médio (48h)', concluidos.length ? formatWait(mediaConcluidos) : '—', 'border-emerald-400', CheckCircle2],
        ].map(([label, value, border, Icon]: any) => (
          <div key={label} className={`bg-white rounded-2xl border-l-4 ${border} border border-gray-200 p-3`}>
            <p className="text-[10px] font-extrabold uppercase text-gray-500 flex items-center gap-1"><Icon className="w-3.5 h-3.5" /> {label}</p>
            <p className="text-2xl font-black text-[#080B0D] mt-1">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        {(['PENDENTES', 'BAIXAS', 'CONCLUIDOS'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3.5 py-2 rounded-xl text-xs font-black border ${tab === t ? 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]' : t === 'BAIXAS' && baixas.length ? 'bg-amber-50 text-amber-900 border-amber-300' : 'bg-white text-gray-700 border-gray-300'}`}>
            {t === 'PENDENTES' ? `Na fila (${pendentes.length})` : t === 'BAIXAS' ? `Baixas pendentes (${baixas.length})` : `Concluídos 48h (${concluidos.length})`}
          </button>
        ))}
      </div>

      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      {loading ? (
        <p className="text-xs text-gray-500">Carregando fila...</p>
      ) : list.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-2xl p-8 text-center text-sm text-gray-500">
          {tab === 'PENDENTES' ? 'Nenhum caminhão aguardando documentos agora.' : tab === 'BAIXAS' ? 'Nenhuma carga entregue aguardando baixa do CT-e e encerramento do MDF-e.' : 'Nenhuma emissão concluída nas últimas 48 horas.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {list.map((r) => {
            const w = liveWait(r);
            return (
              <div key={r.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-black text-[#B8860B]">{r.protocol}<ViagemBadge protocolo={r.viagemProtocolo} /></p>
                    <p className="text-sm font-black text-[#080B0D]">{r.cliente}</p>
                    <p className="text-[11px] text-gray-600 flex items-center gap-1"><MapPin className="w-3 h-3" /> {r.origem} ➔ {r.destino}</p>
                  </div>
                  <span className={`text-[11px] font-black px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${r.pendentes.length ? waitTone(w) : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>
                    <Timer className="w-3 h-3" /> {r.pendentes.length ? `Aguardando ${formatWait(w)}` : r.baixaPendente ? 'Entregue · baixa pendente' : `Pronto em ${formatWait(r.esperaMin)}`}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-700">
                  <p className="flex items-center gap-1"><User className="w-3 h-3" /> {r.motorista || '—'}</p>
                  <p className="flex items-center gap-1"><Truck className="w-3 h-3" /> {r.placa || '—'}{r.placaCarreta ? ` / ${r.placaCarreta}` : ''}</p>
                  <p className="flex items-center gap-1"><Package className="w-3 h-3" /> {r.tipoCarga || 'Carga'}{r.pesoKg ? ` · ${r.pesoKg.toLocaleString('pt-BR')} kg` : ''}</p>
                  <p>{MODALIDADE[r.modalidade] || r.modalidade || '—'}</p>
                </div>
                <DivergenciaMercadoriaAlert divergencia={r.divergenciaMercadoria} compact />
                {r.emissao.notasFiscais && <p className="text-[11px] bg-yellow-50 border border-yellow-200 rounded-lg px-2 py-1"><strong>NF-e:</strong> {r.emissao.notasFiscais}</p>}
                <NotasFiscaisArquivos row={r} compact />
                <div className="flex flex-wrap gap-1.5">
                  {EMISSION_DOC_TYPES.map((d) => {
                    const st = r.emissao.docs[d].status;
                    return (
                      <span key={d} className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${st === 'EMITIDO' ? 'bg-emerald-100 text-emerald-800' : st === 'DISPENSADO' ? 'bg-gray-100 text-gray-600' : 'bg-amber-100 text-amber-900'}`}>
                        {EMISSION_DOC_LABEL[d].replace(' (Manifesto)', '')}: {st === 'EMITIDO' ? `nº ${r.emissao.docs[d].numero}` : st === 'DISPENSADO' ? 'dispensado' : 'pendente'}
                      </span>
                    );
                  })}
                </div>
                {(r.baixaPendente || r.emissao.baixa) && <BaixaBox row={r} onSaved={() => void load()} />}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-100">
                  <p className="text-[10px] text-gray-500">
                    Carregado em {r.emissao.solicitadaEmFormatado} por {r.emissao.solicitadaPorNome}
                    {r.emissao.responsavelNome ? ` · Emissão: ${r.emissao.responsavelNome}` : ''}
                  </p>
                  <div className="flex gap-1.5">
                    {(() => {
                      const travado = r.pendentes.length > 0 && !!r.emissao.responsavelId && r.emissao.responsavelId !== currentUser.id && currentUser.accessLevel !== 'ADMINISTRADOR';
                      if (travado) {
                        return <span className="text-[11px] font-black px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">Em tratamento por {r.emissao.responsavelNome}</span>;
                      }
                      return (
                        <>
                          {r.pendentes.length > 0 && !r.emissao.responsavelId && (
                            <button type="button" onClick={() => void assumir(r.id)} className="text-[11px] font-black px-3 py-1.5 rounded-lg border border-[#080B0D] text-[#080B0D] hover:bg-gray-100">Assumir</button>
                          )}
                          <button type="button" onClick={() => setOpenId(r.id)} className="text-[11px] font-black px-3 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400] hover:bg-gray-800">
                            {r.pendentes.length ? 'Emitir documentos' : 'Ver documentos'}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setOpenId(null)}>
          <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-black text-[#B8860B]">{open.protocol}<ViagemBadge protocolo={open.viagemProtocolo} /></p>
                {open.viagemProtocolo && <p className="text-[11px] font-bold text-slate-700">Viagem consolidada: emita um CT-e para este frete e <b>um MDF-e só para a viagem</b> — ao emitir o MDF-e aqui, os outros fretes da {open.viagemProtocolo} que já estão na fila recebem o mesmo manifesto.</p>}
                <p className="text-base font-black text-[#080B0D]">{open.cliente}</p>
                <p className="text-[11px] text-gray-600">{open.origem} ➔ {open.destino}</p>
              </div>
              <button type="button" onClick={() => setOpenId(null)} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Fechar"><X className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-gray-50 border border-gray-200 rounded-2xl p-3">
              <p><strong>Tomador / Cliente:</strong> {open.cliente}{open.clienteCnpj ? ` · ${open.clienteCnpj}` : ''}</p>
              <p><strong>Modalidade:</strong> {MODALIDADE[open.modalidade] || open.modalidade || '—'}{open.transportador ? ` · ${open.transportador}` : ''}</p>
              <p><strong>Coleta:</strong> {open.enderecoColeta || open.origem}</p>
              <p><strong>Entrega:</strong> {open.enderecoEntrega || open.destino}</p>
              <p><strong>Motorista:</strong> {open.motorista || '—'}{open.motoristaCpf ? ` · CPF ${open.motoristaCpf}` : ''}</p>
              <p><strong>Placas:</strong> {open.placa || '—'}{open.placaCarreta ? ` / ${open.placaCarreta}` : ''}</p>
              <p><strong>Carga:</strong> {open.tipoCarga || '—'}{open.pesoKg ? ` · ${open.pesoKg.toLocaleString('pt-BR')} kg` : ''}</p>
              <p><strong>Monitoramento:</strong> {open.monitoramentoResponsavel || '—'}</p>
              {open.emissao.notasFiscais && <p className="sm:col-span-2"><strong>NF-e da carga:</strong> {open.emissao.notasFiscais}</p>}
            </div>

            <NotasFiscaisArquivos row={open} />
            <DivergenciaMercadoriaAlert divergencia={open.divergenciaMercadoria} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {EMISSION_DOC_TYPES.map((d) => (
                <DocForm key={d} row={open} doc={d} onSaved={() => void load()} />
              ))}
            </div>

            {open.pendentes.length === 0 ? (
              <p className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                Documentos completos. O Monitoramento ({open.monitoramentoResponsavel || 'responsável'}) foi avisado para liberar a viagem.
              </p>
            ) : (
              <p className="text-[11px] text-gray-600">
                O CIOT só é exigido de terceiro, autônomo ou veículo contratado. Frota própria já vem dispensada. Quando os 3 estiverem prontos, o Monitoramento é avisado na hora.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
