// Expedição: junta 2+ fretes (de vendedores diferentes, valores diferentes) num motorista e caminhão.
// Informa o motorista uma vez só; o valor do motorista é rateado entre os fretes e aplicado em cada
// um pela rota normal da Expedição (mantém bloqueio de motorista, alerta de margem e histórico).
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Link2, Loader2, Truck, X } from 'lucide-react';
import type { Employee, TripAllocationMode, UnifiedFreightRecord } from '../../types';
import { apiFetchFreightsList } from '../../lib/serverApi';
import { EXPEDITION_EDITABLE, TRIP_ALLOCATION_LABEL } from '../../lib/freightTrip';
import { brl, parseBrl, readFileAsDataUrl, vReq } from './viagensApi';

const PAYMENT_OPTIONS = ['70% Adiantamento / 30% Saldo', '80% Adiantamento / 20% Saldo', '50% Adiantamento / 50% Saldo', '100% Adiantamento'];
const MODALIDADES: [string, string][] = [
  ['TRANSPORTADOR_TERCEIRIZADO', 'Transportador terceirizado'],
  ['MOTORISTA_AUTONOMO', 'Motorista autônomo'],
  ['VEICULO_CONTRATADO', 'Veículo contratado'],
  ['FROTA_PROPRIA', 'Frota própria'],
];

interface Props {
  currentUser: Employee;
  onClose: () => void;
  onDone: () => void;
}

type StepLog = { protocol: string; ok: boolean; msg: string };

export function ConsolidarViagemModal({ currentUser, onClose, onDone }: Props) {
  const [loading, setLoading] = useState(true);
  const [freights, setFreights] = useState<UnifiedFreightRecord[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [f, setF] = useState({
    motoristaNome: '',
    motoristaCpf: '',
    motoristaTelefone: '',
    transportadorNome: '',
    placaVeiculo: '',
    placaCarreta: '',
    modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
    valorMotorista: '',
    condicoesPagamento: PAYMENT_OPTIONS[0],
    condicoesOperacionais: '',
  });
  const [modo, setModo] = useState<TripAllocationMode>('VALOR');
  const [manual, setManual] = useState<Record<string, string>>({});
  const [check, setCheck] = useState({ motoristaConfirmado: false, veiculoConfirmado: false, condicoesConferidas: false, documentosConferidos: false });
  const [cnh, setCnh] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [log, setLog] = useState<StepLog[]>([]);
  const [finished, setFinished] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await apiFetchFreightsList({ area: 'EXPEDICAO', scope: 'MEUS', viewMode: 'ATIVOS', limit: 200, omitKanban: true });
        setFreights((r.items || []).filter((x) => EXPEDITION_EDITABLE.includes(x.situacaoOperacional) && !x.viagemId && x.expedicaoResponsavelId === currentUser.id));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Falha ao carregar seus fretes.');
      } finally {
        setLoading(false);
      }
    })();
  }, [currentUser.id]);

  const chosen = useMemo(() => sel.map((id) => freights.find((x) => x.id === id)).filter(Boolean) as UnifiedFreightRecord[], [sel, freights]);
  const totalMotorista = parseBrl(f.valorMotorista);
  // Prévia calculada no servidor: a Expedição não vê o valor fechado com o cliente
  const [preview, setPreview] = useState<{ ok: boolean; error?: string; shares?: Record<string, number>; margemNegativa?: Record<string, boolean>; viagemMargemNegativa?: boolean; valorCliente?: Record<string, number> } | null>(null);
  const manualCentavos = useMemo(() => Object.fromEntries(Object.entries(manual).map(([k, v]) => [k, parseBrl(v)])), [manual]);
  useEffect(() => {
    if (chosen.length < 2 || !(totalMotorista > 0)) {
      setPreview(null);
      return;
    }
    const t = window.setTimeout(() => {
      vReq('/api/viagens/previa', { freightIds: chosen.map((x) => x.id), valorMotoristaCentavos: totalMotorista, rateioModo: modo, rateioManual: manualCentavos })
        .then(setPreview)
        .catch((e) => setPreview({ ok: false, error: e instanceof Error ? e.message : 'Falha na prévia.' }));
    }, 350);
    return () => window.clearTimeout(t);
  }, [chosen, totalMotorista, modo, manualCentavos]);
  const shares: Record<string, number> = preview?.shares || {};
  const clienteDe = (x: UnifiedFreightRecord) => preview?.valorCliente?.[x.id] ?? (x.valorCobradoClienteCentavos as number | undefined);
  const veValores = Boolean(preview?.valorCliente) || chosen.some((x) => typeof x.valorCobradoClienteCentavos === 'number');
  const valorClientes = chosen.reduce((n, x) => n + Number(clienteDe(x) || 0), 0);
  const pesoTotal = chosen.reduce((n, x) => n + Number(x.pesoKg || 0), 0);
  const vendedores = [...new Set(chosen.map((x) => x.comercialResponsavelNome || '—'))];
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = async () => {
    setError('');
    if (chosen.length < 2) return setError('Escolha pelo menos 2 fretes.');
    if (!f.motoristaNome.trim() || !f.placaVeiculo.trim()) return setError('Informe o motorista e a placa.');
    if (!preview?.ok) return setError(preview?.error || 'Informe o valor do motorista para calcular o rateio.');
    setBusy(true);
    const steps: StepLog[] = [];
    try {
      const created = await vReq<{ row: { id: string; protocol: string }; rateio: Record<string, number> }>('/api/viagens', {
        freightIds: chosen.map((x) => x.id),
        motoristaNome: f.motoristaNome,
        motoristaCpf: f.motoristaCpf,
        motoristaTelefone: f.motoristaTelefone,
        transportadorNome: f.transportadorNome,
        placaVeiculo: f.placaVeiculo,
        placaCarreta: f.placaCarreta,
        modalidadeExecucao: f.modalidadeExecucao,
        valorMotoristaCentavos: totalMotorista,
        rateioModo: modo,
        rateioManual: Object.fromEntries(Object.entries(manual).map(([k, v]) => [k, parseBrl(v)])),
        condicoesPagamento: f.condicoesPagamento,
      });
      const cnhData = cnh ? await readFileAsDataUrl(cnh) : '';
      const videoData = video ? await readFileAsDataUrl(video) : '';
      for (const x of chosen) {
        try {
          await vReq(
            `/api/meus-fretes/${encodeURIComponent(x.id)}/operational`,
            {
              motoristaNome: f.motoristaNome,
              motoristaCpf: f.motoristaCpf,
              motoristaTelefone: f.motoristaTelefone,
              transportadorNome: f.transportadorNome,
              placaVeiculo: f.placaVeiculo,
              placaCarreta: f.placaCarreta || undefined,
              modalidadeExecucao: f.modalidadeExecucao,
              valorContratadoCentavos: created.rateio[x.id],
              condicoesPagamento: f.condicoesPagamento,
              ...(f.condicoesOperacionais.trim() ? { condicoesOperacionais: f.condicoesOperacionais } : {}),
              checklistFechamento: check,
            },
            'PUT'
          );
          if (cnhData) await vReq(`/api/meus-fretes/${encodeURIComponent(x.id)}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH / Identidade do Motorista', fileName: cnh!.name, dataUrl: cnhData });
          if (videoData) await vReq(`/api/meus-fretes/${encodeURIComponent(x.id)}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Comprovação da videochamada', fileName: video!.name, dataUrl: videoData });
          steps.push({ protocol: x.protocol, ok: true, msg: `Motorista aplicado · parte do motorista ${brl(created.rateio[x.id])}` });
        } catch (e) {
          steps.push({ protocol: x.protocol, ok: false, msg: e instanceof Error ? e.message : 'Falha ao aplicar.' });
        }
        setLog([...steps]);
      }
      setFinished(created.row.protocol);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao consolidar.');
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !busy && onClose()}>
      <div className="bg-white w-full sm:max-w-5xl max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><Link2 className="w-5 h-5 text-[#c49a00]" /> Consolidar fretes em uma viagem</h2>
            <p className="text-xs text-slate-600 mt-0.5">Um motorista e um caminhão levam fretes de vários vendedores. Cada vendedor mantém o seu cliente e o seu valor.</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>

        {finished ? (
          <div className="space-y-3">
            <p className="text-sm font-black text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-2"><CheckCircle2 className="w-5 h-5" /> Viagem {finished} criada.</p>
            <ul className="space-y-1">
              {log.map((l) => (
                <li key={l.protocol} className={`text-xs rounded-lg px-2.5 py-1.5 border ${l.ok ? 'bg-white border-slate-200' : 'bg-red-50 border-red-200 text-red-800'}`}>
                  <b className="font-mono">{l.protocol}</b> — {l.msg}
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-600">Próximo passo: confira cada frete (videochamada e Ordem de Coleta) e use "Liberar viagem para o Monitoramento" no painel de viagens.</p>
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-sm font-black">Fechar</button>
          </div>
        ) : (
          <>
            <section>
              <h3 className="text-sm font-black text-slate-900 mb-2">1. Escolha os fretes (seus, ainda na Expedição)</h3>
              {loading ? (
                <p className="text-xs text-slate-500"><Loader2 className="inline w-4 h-4 animate-spin" /> Carregando seus fretes…</p>
              ) : freights.length < 2 ? (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">Você precisa ter pelo menos 2 fretes assumidos e ainda não liberados para o Monitoramento.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {freights.map((x) => (
                    <label key={x.id} className={`flex items-start gap-2 rounded-xl border p-2.5 cursor-pointer ${sel.includes(x.id) ? 'border-[#e9be00] bg-[#fffbea]' : 'border-slate-200 bg-white'}`}>
                      <input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} className="mt-1 w-4 h-4 accent-[#c49a00]" />
                      <span className="flex-1 min-w-0 text-xs">
                        <b className="font-mono text-[#B8860B]">{x.protocol}</b> · <b>{x.clienteNomeFantasia || x.cliente}</b>
                        <span className="block text-slate-600">{x.origemCidadeUf} → {x.destinoCidadeUf} · {Number(x.pesoKg || 0).toLocaleString('pt-BR')} kg</span>
                        <span className="block text-slate-500">Vendedor: {x.comercialResponsavelNome || '—'}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </section>

            <section className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
              <div className="space-y-2">
                <h3 className="text-sm font-black text-slate-900">2. Motorista e veículo (uma vez só, para todos)</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className={input} placeholder="Nome do motorista *" value={f.motoristaNome} onChange={set('motoristaNome')} />
                  <input className={input} placeholder="CPF do motorista" value={f.motoristaCpf} onChange={set('motoristaCpf')} />
                  <input className={input} placeholder="Telefone do motorista" value={f.motoristaTelefone} onChange={set('motoristaTelefone')} />
                  <input className={input} placeholder="Transportador / proprietário" value={f.transportadorNome} onChange={set('transportadorNome')} />
                  <input className={input} placeholder="Placa do cavalo *" value={f.placaVeiculo} onChange={set('placaVeiculo')} />
                  <input className={input} placeholder="Placa da carreta" value={f.placaCarreta} onChange={set('placaCarreta')} />
                  <select className={input} value={f.modalidadeExecucao} onChange={set('modalidadeExecucao')}>
                    {MODALIDADES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <select className={input} value={f.condicoesPagamento} onChange={set('condicoesPagamento')}>
                    {PAYMENT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <textarea className={input} rows={2} placeholder="Condições operacionais combinadas (vale para todos os fretes)" value={f.condicoesOperacionais} onChange={set('condicoesOperacionais')} />
                <div className="grid gap-2 sm:grid-cols-2 text-xs">
                  <label className="block">CNH do motorista (opcional, vai para todos)<input type="file" accept="image/*,application/pdf" onChange={(e) => setCnh(e.target.files?.[0] || null)} className="block mt-1 text-[11px]" /></label>
                  <label className="block">Foto da videochamada (opcional, vai para todos)<input type="file" accept="image/*" onChange={(e) => setVideo(e.target.files?.[0] || null)} className="block mt-1 text-[11px]" /></label>
                </div>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  {([
                    ['motoristaConfirmado', 'Motorista confirmado'],
                    ['veiculoConfirmado', 'Veículo confirmado'],
                    ['condicoesConferidas', 'Condições conferidas'],
                    ['documentosConferidos', 'Documentos conferidos'],
                  ] as const).map(([k, l]) => (
                    <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={check[k]} onChange={(e) => setCheck((c) => ({ ...c, [k]: e.target.checked }))} className="accent-emerald-600" /> {l}</label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-black text-slate-900">3. Valor do motorista e rateio</h3>
                <input className={input} placeholder="Valor total do motorista pela viagem (R$) *" value={f.valorMotorista} onChange={set('valorMotorista')} inputMode="decimal" />
                <select className={input} value={modo} onChange={(e) => setModo(e.target.value as TripAllocationMode)}>
                  {(Object.keys(TRIP_ALLOCATION_LABEL) as TripAllocationMode[]).map((m) => <option key={m} value={m}>{TRIP_ALLOCATION_LABEL[m]}</option>)}
                </select>
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 text-slate-500 uppercase">
                      <tr><th className="text-left px-2 py-1.5">Frete</th>{veValores && <th className="text-right px-2">Cliente</th>}<th className="text-right px-2">Motorista</th><th className="text-right px-2">Margem</th></tr>
                    </thead>
                    <tbody>
                      {chosen.map((x) => {
                        const share = shares[x.id] || 0;
                        const negativa = Boolean(preview?.margemNegativa?.[x.id]);
                        const margem = Number(clienteDe(x) || 0) - share;
                        return (
                          <tr key={x.id} className="border-t border-slate-100">
                            <td className="px-2 py-1.5"><b className="font-mono">{x.protocol}</b><span className="block text-slate-500">{x.comercialResponsavelNome || '—'}</span></td>
                            {veValores && <td className="text-right px-2">{brl(clienteDe(x))}</td>}
                            <td className="text-right px-2">
                              {modo === 'MANUAL' ? (
                                <input value={manual[x.id] || ''} onChange={(e) => setManual((m) => ({ ...m, [x.id]: e.target.value }))} className="w-24 text-right px-1.5 py-1 rounded border border-slate-300" placeholder="0,00" />
                              ) : (
                                brl(share)
                              )}
                            </td>
                            <td className={`text-right px-2 font-black ${negativa ? 'text-red-600' : 'text-emerald-700'}`}>{!preview?.ok ? '—' : veValores ? brl(margem) : negativa ? '⚠ prejuízo' : '✓ ok'}</td>
                          </tr>
                        );
                      })}
                      {chosen.length > 0 && (
                        <tr className="border-t border-slate-300 bg-slate-50 font-black">
                          <td className="px-2 py-1.5">Viagem · {pesoTotal.toLocaleString('pt-BR')} kg</td>
                          {veValores && <td className="text-right px-2">{brl(valorClientes)}</td>}
                          <td className="text-right px-2">{brl(totalMotorista)}</td>
                          <td className={`text-right px-2 ${preview?.viagemMargemNegativa ? 'text-red-600' : 'text-emerald-700'}`}>{!preview?.ok ? '—' : veValores ? brl(valorClientes - totalMotorista) : preview.viagemMargemNegativa ? '⚠ prejuízo' : '✓ ok'}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {chosen.length > 0 && <p className="text-[11px] text-slate-600">Vendedores na viagem: <b>{vendedores.join(', ')}</b>. Cada um vê só o próprio frete e valor.</p>}
                {preview && !preview.ok && <p className="text-[11px] font-bold text-red-700">{preview.error}</p>}
                {preview?.ok && Object.values(preview.margemNegativa || {}).some(Boolean) && (
                  <p className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Algum frete fica com margem negativa. Revise o rateio ou fale com o Comercial.</p>
                )}
              </div>
            </section>

            {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
            {busy && log.length > 0 && <p className="text-xs text-slate-600">Aplicando nos fretes: {log.length}/{chosen.length}…</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold">Cancelar</button>
              <button type="button" disabled={busy || chosen.length < 2} onClick={() => void submit()} className="px-4 py-2 rounded-xl bg-[#FFD400] border border-[#E9BE00] text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />} Criar viagem com {chosen.length} frete(s)
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
