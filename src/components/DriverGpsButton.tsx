// Botão "GPS motorista": gera o link para o motorista ativar a localização do celular no frete.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, LocateFixed, Loader2, MessageCircle, RefreshCw, Unlink, X } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { useShareOrigin } from '../lib/secureLink';
import { TrackingMap, type LatLng } from './tracking/TrackingMap';
import { BackgroundTrackerSetup } from './tracking/BackgroundTrackerSetup';

interface Ping { lat: number; lng: number; em: string; ip?: string; aparelho?: string; endereco?: string; precisaoM?: number | null; velocidadeKmh?: number | null; fonte?: 'navegador' | 'app'; bateria?: number }
interface Status {
  ativo?: boolean;
  path?: string;
  criadoPor?: string;
  criadoEm?: string;
  aceite?: { em: string; ip: string; aparelho: string } | null;
  pausadoEm?: string | null;
  aoVivo?: boolean;
  ultima?: Ping | null;
  historico?: Ping[];
  total?: number;
  motorista?: string;
  telefone?: string;
}

const when = (v?: string | null) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export function DriverGpsButton({ freightId, protocol, className, compact }: { freightId: string; protocol: string; className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState<Status | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const api = `/api/motorista-gps/${encodeURIComponent(freightId)}`;

  const call = async (method: 'POST' | 'GET' | 'DELETE') => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(api, { method, credentials: 'include', headers: getAuthHeaders(method === 'POST') });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Não foi possível carregar o GPS do motorista.');
      setSt(method === 'DELETE' ? null : json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !st?.path) return;
    const id = window.setInterval(() => void call('GET'), 20_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, st?.path]);

  const share = useShareOrigin();
  const url = st?.path ? `${share.origin}${st.path}` : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  const phone = (st?.telefone || '').replace(/\D/g, '');
  const waPhone = phone ? (phone.startsWith('55') ? phone : `55${phone}`) : '';
  const msg = `Olá${st?.motorista ? `, ${st.motorista.split(' ')[0]}` : ''}! Aqui é a RODOVAR. Abra este link e toque em "Permitir" para compartilhar sua localização no frete ${protocol}: ${url}`;
  const trail: LatLng[] = (st?.historico || []).map((p) => [p.lat, p.lng] as LatLng).reverse();
  const u = st?.ultima;

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); void call('POST'); }}
        className={className || 'inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-extrabold cursor-pointer'}
        title="Gerar link para o motorista ativar o GPS do celular"
        aria-label={`GPS do motorista no frete ${protocol}`}
      >
        <LocateFixed size={13} />
        {!compact && 'GPS motorista'}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[120] bg-black/45 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`GPS do motorista · ${protocol}`} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) setOpen(false); }} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#15191D] flex items-center gap-1.5"><LocateFixed size={16} /> GPS do motorista · {protocol}</h3>
                <p className="text-[11px] text-gray-500 mt-0.5">Envie o link ao motorista. Ao abrir e permitir, a posição dele aparece aqui e no rastreio do cliente. Use o link https (com cadeado).</p>
                {!share.secure && <p className="text-[11px] font-bold text-amber-700 mt-1">Atenção: o endereço https do túnel ainda não foi detectado. Abra o portal uma vez pelo link https para o sistema aprender.</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fechar"><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            {loading && !st && <p className="text-xs text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Gerando link…</p>}
            {error && <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
            {st?.path && (
              <>
                <div className="flex gap-2">
                  <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 px-3 py-2 text-[11px] font-mono border border-gray-300 rounded-lg bg-gray-50" aria-label="Link do motorista" />
                  <button type="button" onClick={copy} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0B2A4A] text-white text-xs font-bold">{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiado' : 'Copiar'}</button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <a href={`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold"><MessageCircle size={14} /> WhatsApp</a>
                  <button type="button" onClick={() => void call('GET')} disabled={loading} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-bold"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Atualizar</button>
                  <button type="button" onClick={() => window.confirm('Desativar o link do motorista? O GPS deixa de ser recebido.') && void call('DELETE').then(() => setOpen(false))} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 text-xs font-bold"><Unlink size={14} /> Desativar</button>
                </div>
                <div className="rounded-xl border border-gray-200 p-3 text-[11.5px] space-y-1 text-gray-700">
                  <p className="font-extrabold flex items-center gap-2">
                    {st.aoVivo ? <><span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> Ao vivo</> : st.pausadoEm ? 'Pausado pelo motorista' : st.aceite ? 'Sem sinal recente' : 'Aguardando o motorista abrir o link'}
                    <span className="font-semibold text-gray-400">· {st.total || 0} posição(ões)</span>
                  </p>
                  {st.aceite && <p>Autorizou em {when(st.aceite.em)} · IP {st.aceite.ip} · {st.aceite.aparelho}</p>}
                  {u && <p>Última: {when(u.em)}{u.endereco ? ` · ${u.endereco}` : ''}{u.ip ? ` · IP ${u.ip}` : ''}{u.aparelho ? ` · ${u.aparelho}` : ''}</p>}
                  {u && <p className="text-gray-400">{u.lat.toFixed(5)}, {u.lng.toFixed(5)}{u.precisaoM ? ` · ±${Math.round(u.precisaoM)} m` : ''}{u.velocidadeKmh ? ` · ${u.velocidadeKmh} km/h` : ''}{typeof u.bateria === 'number' ? ` · bateria ${u.bateria}%` : ''}</p>}
                  {u && <p className={u.fonte === 'app' ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>{u.fonte === 'app' ? 'Enviando pelo app em segundo plano (funciona com a tela desligada).' : 'Enviando pelo navegador: para se o motorista bloquear a tela. Peça para instalar o app abaixo.'}</p>}
                  <p className="text-gray-400">Link criado por {st.criadoPor || '—'} em {when(st.criadoEm)}</p>
                </div>
                <BackgroundTrackerSetup origin={share.origin} token={st.path.split('/').pop() || ''} protocol={protocol} nome={st.motorista?.split(' ')[0]} waPhone={waPhone} />
                {u && (
                  <div className="h-64 rounded-xl overflow-hidden border border-gray-200">
                    <TrackingMap motorista={[u.lat, u.lng]} motoristaPrecisaoM={u.precisaoM ?? null} rastro={trail} motoristaLabel={st.motorista?.split(' ')[0] || 'Motorista'} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
