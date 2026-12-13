// PIX ou conta errado: botão do Financeiro, aviso no frete, correção pelo Monitoramento e conferência final.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowRight, BadgeCheck, CheckCircle2, Info, Loader2, Send, ShieldAlert, Sparkles, Undo2, Wrench, X, XCircle } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { invalidateFreightQueriesAfterMutation } from '../../lib/freightQueryCache';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { PixHint } from '../ui/SmartFields';
import { BankCombobox } from '../BankCombobox';
import {
  describePixChange,
  detectPixKeyType,
  PIX_MOTIVOS,
  PIX_TIPOS,
  pixMotivoLabel,
  suggestMotivo,
  validatePixCorrection,
  type PixAchado,
  type PixDados,
  type PixMotivo,
  type PixPendencia,
} from '../../lib/pixIssue';

const baseId = (id: string) => String(id || '').split('::')[0];
const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', credentials: 'include', headers: getAuthHeaders(true), body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Não foi possível concluir. Tente de novo.');
  return json;
}

/** Pagamento travado enquanto o PIX está em correção ou aguardando conferência. */
export const pixBloqueiaPagamento = (p?: PixPendencia | null) => Boolean(p && p.status !== 'RESOLVIDA');

function Modal({ title, icon, onClose, children }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl text-[#15191D]">
        <div className="sticky top-0 bg-[#080B0D] text-white px-4 py-3 flex items-center gap-2 z-10">
          {icon}
          <h3 className="font-black text-sm flex-1">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar" className="p-1 rounded hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
      </div>
    </div>,
    document.body
  );
}

function Achados({ achados }: { achados: PixAchado[] }) {
  if (!achados.length) return null;
  return (
    <ul className="space-y-1">
      {achados.map((a, i) => (
        <li key={i} className={`flex items-start gap-1.5 text-[12px] font-semibold ${a.nivel === 'erro' ? 'text-red-700' : a.nivel === 'alerta' ? 'text-amber-800' : 'text-emerald-700'}`}>
          {a.nivel === 'erro' ? <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : a.nivel === 'alerta' ? <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
          <span>{a.texto}</span>
        </li>
      ))}
    </ul>
  );
}

function DadosPix({ d, titulo, tone }: { d: PixDados; titulo: string; tone: 'red' | 'green' | 'gray' }) {
  const cls = tone === 'red' ? 'border-red-200 bg-red-50' : tone === 'green' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50';
  return (
    <div className={`rounded-xl border p-2.5 text-[12px] space-y-0.5 min-w-0 ${cls}`}>
      <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{titulo}</p>
      <p className="font-extrabold break-all tabular-nums">{d.chavePix || '—'}</p>
      <p className="text-slate-600">{d.tipoChavePix || '—'} · {d.banco || 'banco não informado'}</p>
      <p className="font-semibold truncate" title={d.favorecido}>{d.favorecido || '—'}</p>
    </div>
  );
}

// ============================================================================
// 1. Financeiro: botão "PIX ou conta errado"
// ============================================================================
interface Diagnostico {
  atual: PixDados;
  achados: PixAchado[];
  avisar: { setor: string; nome: string }[];
  motorista: { nome: string; telefone: string };
  pixPendencia: PixPendencia | null;
}

export function PixErradoButton({ freightId, protocol, userId, parcela, className = '' }: { freightId: string; protocol: string; userId: string; parcela?: 'ADIANTAMENTO' | 'SALDO'; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full py-2.5 px-3 rounded-xl font-black text-xs bg-white hover:bg-red-50 text-red-700 border-2 border-red-300 flex items-center justify-center gap-2 transition cursor-pointer ${className}`}
      >
        <ShieldAlert className="w-4 h-4" />
        <span>PIX ou conta errado</span>
      </button>
      {open && <PixErradoModal freightId={freightId} protocol={protocol} userId={userId} parcela={parcela} onClose={() => setOpen(false)} />}
    </>
  );
}

function PixErradoModal({ freightId, protocol, userId, parcela, onClose }: { freightId: string; protocol: string; userId: string; parcela?: 'ADIANTAMENTO' | 'SALDO'; onClose: () => void }) {
  const [diag, setDiag] = useState<Diagnostico | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [motivo, setMotivo] = useState<PixMotivo | null>(null);
  const [detalhe, setDetalhe] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const id = baseId(freightId);

  useEffect(() => {
    let alive = true;
    fetch(`/api/fretes/${encodeURIComponent(id)}/pix-diagnostico`, { credentials: 'include', headers: getAuthHeaders() })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'Não foi possível conferir o PIX.');
        if (!alive) return;
        setDiag(j);
        setMotivo((m) => m || suggestMotivo(j.achados || []));
      })
      .catch((e) => alive && setLoadErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);

  const send = async () => {
    if (!motivo) return setErr('Escolha o que está errado.');
    if (motivo === 'OUTRO' && detalhe.trim().length < 5) return setErr('Descreva o problema.');
    setSending(true);
    setErr('');
    try {
      const j = await post(`/api/fretes/${encodeURIComponent(id)}/pix-errado`, { motivo, detalhe, parcela });
      await invalidateFreightQueriesAfterMutation(userId, j.freight);
      emitPortalToast({ type: 'success', message: `Aviso enviado: ${j.avisados} pessoa(s) avisada(s) para corrigir o PIX do ${protocol}.` });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const emAndamento = diag?.pixPendencia && diag.pixPendencia.status !== 'RESOLVIDA';

  return (
    <Modal title={`PIX ou conta errado · ${protocol}`} icon={<ShieldAlert className="w-4 h-4 text-[#FFD400]" />} onClose={onClose}>
      {!diag && !loadErr && (
        <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="w-4 h-4 animate-spin" /> Conferindo a chave e o titular…</p>
      )}
      {loadErr && <p className="text-sm font-bold text-red-700">{loadErr}</p>}
      {diag && emAndamento && (
        <p className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-[12px] font-bold text-amber-900">
          Este frete já tem um aviso de PIX em andamento ({diag.pixPendencia!.status === 'ABERTA' ? 'aguardando correção' : 'aguardando sua conferência'}). Acompanhe pelo aviso no pagamento.
        </p>
      )}
      {diag && !emAndamento && (
        <>
          <DadosPix d={diag.atual} titulo="PIX cadastrado no frete" tone="gray" />
          <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-slate-500"><Sparkles className="w-3.5 h-3.5 text-[#B8860B]" /> Conferência automática</p>
            <Achados achados={diag.achados} />
            {!diag.achados.some((a) => a.nivel !== 'ok') && (
              <p className="text-[11px] text-slate-500">O formato está certo. Se o banco recusou, o problema é no cadastro do banco (titular ou conta).</p>
            )}
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-[12px] font-black mb-1">O que está errado?</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {PIX_MOTIVOS.map((m) => (
                <label key={m.id} className={`flex items-start gap-2 rounded-xl border p-2 cursor-pointer text-[12px] ${motivo === m.id ? 'border-red-400 bg-red-50 ring-1 ring-red-300' : 'border-slate-200 hover:bg-slate-50'}`}>
                  <input type="radio" name="pix-motivo" className="mt-0.5 accent-red-600" checked={motivo === m.id} onChange={() => setMotivo(m.id)} />
                  <span>
                    <span className="font-extrabold block">{m.label}</span>
                    <span className="text-slate-500 text-[11px]">{m.ajuda}</span>
                  </span>
                </label>
              ))}
            </div>
            {motivo && suggestMotivo(diag.achados) === motivo && (
              <p className="text-[11px] text-[#8a6500] font-bold flex items-center gap-1"><Sparkles className="w-3 h-3" /> Sugerido pela conferência automática.</p>
            )}
          </fieldset>
          <label className="block text-[12px] font-black">
            Detalhe para quem vai corrigir {motivo === 'OUTRO' ? '(obrigatório)' : '(opcional)'}
            <textarea
              value={detalhe}
              onChange={(e) => setDetalhe(e.target.value.slice(0, 600))}
              rows={2}
              placeholder='Ex.: banco mostrou "Maria Souza" como titular'
              className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-[13px] font-normal focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
            />
          </label>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[12px]">
            <p className="font-black mb-1">Serão avisados agora:</p>
            {diag.avisar.length ? (
              <ul className="space-y-0.5">
                {diag.avisar.map((a) => (
                  <li key={a.setor}><span className="font-bold">{a.setor}:</span> {a.nome}</li>
                ))}
              </ul>
            ) : (
              <p className="text-amber-800 font-bold">Nenhum responsável encontrado. Avise o Monitoramento pelo chat.</p>
            )}
            <p className="text-slate-500 mt-1">O pagamento fica travado até o Monitoramento corrigir e você conferir.</p>
          </div>
          {err && <p className="text-[12px] font-bold text-red-700" role="alert">{err}</p>}
          <button
            type="button"
            disabled={sending || !motivo}
            onClick={() => void send()}
            className="w-full py-3 rounded-xl font-black text-sm bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Avisar Monitoramento, Expedição e Comercial
          </button>
        </>
      )}
    </Modal>
  );
}

// ============================================================================
// 2. Aviso no frete (Financeiro e Operação) com as ações de cada lado
// ============================================================================
export function PixPendenciaAlert({
  pendencia,
  freightId,
  protocol,
  userId,
  mode,
  compact = false,
  motoristaNome,
  motoristaTelefone,
}: {
  pendencia?: PixPendencia | null;
  freightId: string;
  protocol: string;
  userId: string;
  mode: 'financeiro' | 'operacao';
  compact?: boolean;
  motoristaNome?: string;
  motoristaTelefone?: string;
}) {
  const [fixOpen, setFixOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  if (!pendencia) return null;
  const p = pendencia;
  if (p.status === 'RESOLVIDA') {
    if (compact || mode === 'operacao') return null;
    return (
      <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800">
        <BadgeCheck className="w-3.5 h-3.5 shrink-0" /> PIX corrigido por {p.corrigidaPorNome} e conferido por {p.resolvidaPorNome} em {when(p.resolvidaEmIso)}.
      </p>
    );
  }
  const aberta = p.status === 'ABERTA';
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (compact) {
    return (
      <div onClick={stop} className={`mx-3.5 mt-3 px-2.5 py-1.5 rounded-lg text-[11px] font-black flex items-center gap-1.5 shadow-2xs ${aberta ? 'bg-[#C81E1E] text-white' : 'bg-sky-100 text-sky-900 border border-sky-300'}`}>
        {aberta ? <ShieldAlert size={13} className="shrink-0" /> : <Info size={13} className="shrink-0" />}
        <span className="truncate flex-1">{aberta ? `PIX errado: ${pixMotivoLabel(p.motivo)}` : 'PIX corrigido · aguardando Financeiro'}</span>
        {aberta && mode === 'operacao' && (
          <button type="button" onClick={() => setFixOpen(true)} className="shrink-0 px-2 py-0.5 rounded bg-white text-[#C81E1E] font-black hover:bg-red-50 cursor-pointer">Corrigir</button>
        )}
        {!aberta && mode === 'financeiro' && (
          <button type="button" onClick={() => setCheckOpen(true)} className="shrink-0 px-2 py-0.5 rounded bg-sky-700 text-white font-black cursor-pointer">Conferir</button>
        )}
        {fixOpen && <PixCorrecaoModal p={p} freightId={freightId} protocol={protocol} userId={userId} motoristaNome={motoristaNome} motoristaTelefone={motoristaTelefone} onClose={() => setFixOpen(false)} />}
        {checkOpen && <PixConferenciaModal p={p} freightId={freightId} protocol={protocol} userId={userId} onClose={() => setCheckOpen(false)} />}
      </div>
    );
  }

  return (
    <div onClick={stop} role="alert" className={`rounded-xl border p-3 space-y-2 text-[12px] ${aberta ? 'border-red-300 bg-red-50 text-red-900' : 'border-sky-300 bg-sky-50 text-sky-950'}`}>
      <div className="flex items-start gap-2">
        {aberta ? <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-red-600" /> : <Info className="w-4 h-4 mt-0.5 shrink-0 text-sky-700" />}
        <div className="min-w-0 flex-1">
          <p className="font-black text-[13px]">
            {aberta
              ? p.recusas > 0
                ? 'PIX ainda errado: o Financeiro devolveu a correção'
                : 'PIX ou conta errado: informado pelo Financeiro'
              : 'PIX corrigido: aguardando conferência do Financeiro'}
          </p>
          <p className="font-semibold">
            {pixMotivoLabel(p.motivo)}
            {p.parcela ? ` · ${p.parcela === 'SALDO' ? 'saldo' : 'adiantamento'}` : ''}
            {p.detalhe ? ` · "${p.detalhe}"` : ''}
          </p>
          <p className="text-[11px] opacity-75">
            {aberta ? `${p.abertaPorNome} · ${when(p.eventos[p.eventos.length - 1]?.emIso || p.abertaEmIso)}` : `${p.corrigidaPorNome} (${p.corrigidaPorSetor}) · ${when(p.corrigidaEmIso)}`}
          </p>
        </div>
      </div>
      {aberta && p.diagnostico.length > 0 && (
        <ul className="pl-6 list-disc text-[11px] space-y-0.5">
          {p.diagnostico.map((d) => <li key={d}>{d}</li>)}
        </ul>
      )}
      {!aberta && p.nova && (
        <div className="flex flex-col items-stretch gap-1">
          <DadosPix d={p.anterior} titulo="Errado" tone="red" />
          <ArrowRight className="w-4 h-4 text-slate-500 rotate-90 self-center" />
          <DadosPix d={p.nova} titulo="Corrigido" tone="green" />
        </div>
      )}
      {aberta && mode === 'financeiro' && (
        <p className="text-[11px] font-black">Pagamento travado: aguardando o Monitoramento corrigir o PIX.</p>
      )}
      {!aberta && mode === 'operacao' && <p className="text-[11px] font-bold">O Financeiro foi avisado e vai conferir.</p>}
      {aberta && mode === 'operacao' && (
        <button type="button" onClick={() => setFixOpen(true)} className="w-full py-2.5 rounded-xl font-black text-xs bg-red-600 hover:bg-red-700 text-white flex items-center justify-center gap-2 cursor-pointer">
          <Wrench className="w-4 h-4" /> Corrigir PIX e avisar o Financeiro
        </button>
      )}
      {!aberta && mode === 'financeiro' && (
        <button type="button" onClick={() => setCheckOpen(true)} className="w-full py-2.5 rounded-xl font-black text-xs bg-sky-700 hover:bg-sky-800 text-white flex items-center justify-center gap-2 cursor-pointer">
          <BadgeCheck className="w-4 h-4" /> Conferir a correção
        </button>
      )}
      {fixOpen && <PixCorrecaoModal p={p} freightId={freightId} protocol={protocol} userId={userId} motoristaNome={motoristaNome} motoristaTelefone={motoristaTelefone} onClose={() => setFixOpen(false)} />}
      {checkOpen && <PixConferenciaModal p={p} freightId={freightId} protocol={protocol} userId={userId} onClose={() => setCheckOpen(false)} />}
    </div>
  );
}

// ============================================================================
// 3. Monitoramento corrige o PIX
// ============================================================================
function PixCorrecaoModal({ p, freightId, protocol, userId, motoristaNome, motoristaTelefone, onClose }: { p: PixPendencia; freightId: string; protocol: string; userId: string; motoristaNome?: string; motoristaTelefone?: string; onClose: () => void }) {
  const [favorecido, setFavorecido] = useState(p.anterior.favorecido || '');
  const [banco, setBanco] = useState(p.anterior.banco || '');
  const [tipo, setTipo] = useState(p.anterior.tipoChavePix || 'CPF/CNPJ');
  const [chave, setChave] = useState(p.anterior.chavePix || '');
  const [tipoManual, setTipoManual] = useState(false);
  const [obs, setObs] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  // Tipo da chave descoberto sozinho enquanto digita (a pessoa pode trocar)
  const detectado = detectPixKeyType(chave);
  useEffect(() => {
    if (!tipoManual && detectado) setTipo(detectado);
  }, [detectado, tipoManual]);

  const nova: PixDados = { favorecido, banco, tipoChavePix: tipo, chavePix: chave };
  const problema = validatePixCorrection(p.anterior, nova);
  const mudancas = useMemo(() => describePixChange(p.anterior, nova), [p.anterior, favorecido, banco, tipo, chave]); // eslint-disable-line react-hooks/exhaustive-deps

  const wa = String(motoristaTelefone || '').replace(/\D/g, '');
  const waMsg = encodeURIComponent(
    `Olá${motoristaNome ? `, ${motoristaNome.split(' ')[0]}` : ''}! Aqui é da RODOVAR (frete ${protocol}). O PIX que temos (${p.anterior.chavePix || 'sem chave'}) deu problema: ${pixMotivoLabel(p.motivo).toLowerCase()}. Pode me mandar a chave PIX certa e o nome do titular da conta?`
  );

  const send = async () => {
    if (problema) return setErr(problema);
    setSending(true);
    setErr('');
    try {
      const j = await post(`/api/fretes/${encodeURIComponent(baseId(freightId))}/pix-correcao`, { favorecido, banco, tipoChavePix: tipo, chavePix: chave, observacao: obs });
      await invalidateFreightQueriesAfterMutation(userId, j.freight);
      emitPortalToast({ type: 'success', message: `PIX do ${protocol} corrigido. O Financeiro foi avisado para conferir.` });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const input = 'mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-[13px] font-normal focus:outline-none focus:ring-2 focus:ring-[#FFD400]';
  return (
    <Modal title={`Corrigir PIX · ${protocol}`} icon={<Wrench className="w-4 h-4 text-[#FFD400]" />} onClose={onClose}>
      <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-[12px] text-red-900">
        <p className="font-black">Financeiro ({p.abertaPorNome}): {pixMotivoLabel(p.motivo)}</p>
        {p.detalhe && <p>"{p.detalhe}"</p>}
      </div>
      <DadosPix d={p.anterior} titulo="PIX errado (atual)" tone="red" />
      {wa.length >= 10 && (
        <a href={`https://wa.me/55${wa.replace(/^55/, '')}?text=${waMsg}`} target="_blank" rel="noopener noreferrer" className="w-full py-2 rounded-xl font-black text-xs bg-[#25D366] hover:brightness-95 text-white flex items-center justify-center gap-2">
          Pedir o PIX certo ao motorista pelo WhatsApp
        </a>
      )}
      <label className="block text-[12px] font-black">
        Chave PIX correta
        <input value={chave} onChange={(e) => setChave(e.target.value.slice(0, 140))} className={input} placeholder="CPF, CNPJ, celular, e-mail ou chave aleatória" autoFocus />
        {detectado && !tipoManual && <span className="mt-1 flex items-center gap-1 text-[10px] font-bold text-[#8a6500]"><Sparkles className="w-3 h-3" /> Tipo reconhecido: {detectado}</span>}
        <PixHint type={tipo} value={chave} />
      </label>
      <label className="block text-[12px] font-black">
        Tipo da chave
        <select value={tipo} onChange={(e) => { setTipo(e.target.value); setTipoManual(true); }} className={input}>
          {PIX_TIPOS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className="block text-[12px] font-black">
        Favorecido (titular da conta)
        <input value={favorecido} onChange={(e) => setFavorecido(e.target.value.slice(0, 140))} className={input} placeholder="Nome igual ao que aparece no banco" />
      </label>
      <div className="text-[12px] font-black">
        Banco
        <div className="mt-1"><BankCombobox value={banco} onChange={setBanco} /></div>
      </div>
      <label className="block text-[12px] font-black">
        Observação para o Financeiro (opcional)
        <input value={obs} onChange={(e) => setObs(e.target.value.slice(0, 500))} className={input} placeholder="Ex.: confirmado com o motorista por ligação" />
      </label>
      {mudancas.length > 0 && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] space-y-0.5">
          <p className="font-black text-[12px]">O que vai mudar</p>
          {mudancas.map((m) => <p key={m} className="break-all">{m}</p>)}
        </div>
      )}
      {(err || (problema && chave && mudancas.length > 0)) && <p className="text-[12px] font-bold text-red-700" role="alert">{err || problema}</p>}
      <button type="button" disabled={sending || Boolean(problema)} onClick={() => void send()} className="w-full py-3 rounded-xl font-black text-sm bg-[#080B0D] hover:bg-slate-800 disabled:opacity-40 text-[#FFD400] flex items-center justify-center gap-2 cursor-pointer">
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Salvar correção e avisar o Financeiro
      </button>
    </Modal>
  );
}

// ============================================================================
// 4. Financeiro confere a correção
// ============================================================================
function PixConferenciaModal({ p, freightId, protocol, userId, onClose }: { p: PixPendencia; freightId: string; protocol: string; userId: string; onClose: () => void }) {
  const [recusar, setRecusar] = useState(false);
  const [detalhe, setDetalhe] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const send = async (aprovado: boolean) => {
    if (!aprovado && detalhe.trim().length < 5) return setErr('Explique o que ainda está errado.');
    setSending(true);
    setErr('');
    try {
      const j = await post(`/api/fretes/${encodeURIComponent(baseId(freightId))}/pix-conferencia`, { aprovado, detalhe });
      await invalidateFreightQueriesAfterMutation(userId, j.freight);
      emitPortalToast({ type: aprovado ? 'success' : 'info', message: aprovado ? `PIX do ${protocol} conferido. Pagamento liberado.` : `Correção devolvida ao Monitoramento (${protocol}).` });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSending(false);
    }
  };
  return (
    <Modal title={`Conferir PIX corrigido · ${protocol}`} icon={<BadgeCheck className="w-4 h-4 text-[#FFD400]" />} onClose={onClose}>
      <p className="text-[12px]">
        <span className="font-black">{p.corrigidaPorNome}</span> ({p.corrigidaPorSetor}) corrigiu em {when(p.corrigidaEmIso)}.
        {p.observacaoCorrecao ? <span className="block text-slate-600">Obs.: {p.observacaoCorrecao}</span> : null}
      </p>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
        <DadosPix d={p.anterior} titulo="Errado" tone="red" />
        <ArrowRight className="w-4 h-4 text-slate-500" />
        <DadosPix d={p.nova || {}} titulo="Corrigido" tone="green" />
      </div>
      <p className="text-[11px] text-slate-600">Dica: faça um PIX de teste ou confira o nome do titular no app do banco antes de liberar.</p>
      {!recusar ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" disabled={sending} onClick={() => void send(true)} className="py-3 rounded-xl font-black text-sm bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white flex items-center justify-center gap-2 cursor-pointer">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Está certo: liberar
          </button>
          <button type="button" disabled={sending} onClick={() => setRecusar(true)} className="py-3 rounded-xl font-black text-sm bg-white border-2 border-red-300 text-red-700 hover:bg-red-50 flex items-center justify-center gap-2 cursor-pointer">
            <Undo2 className="w-4 h-4" /> Ainda está errado
          </button>
        </div>
      ) : (
        <>
          <label className="block text-[12px] font-black">
            O que ainda está errado?
            <textarea value={detalhe} onChange={(e) => setDetalhe(e.target.value.slice(0, 600))} rows={2} autoFocus className="mt-1 w-full rounded-xl border border-slate-300 p-2 text-[13px] font-normal focus:outline-none focus:ring-2 focus:ring-[#FFD400]" placeholder="Ex.: o banco ainda mostra outro titular" />
          </label>
          <button type="button" disabled={sending} onClick={() => void send(false)} className="w-full py-3 rounded-xl font-black text-sm bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white flex items-center justify-center gap-2 cursor-pointer">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />} Devolver ao Monitoramento
          </button>
        </>
      )}
      {err && <p className="text-[12px] font-bold text-red-700" role="alert">{err}</p>}
    </Modal>
  );
}
