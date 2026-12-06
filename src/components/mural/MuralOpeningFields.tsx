// Campos do editor do Mural: "Comunicado de abertura" (período e frequência) e vídeo (YouTube ou MP4).
import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, Film, Loader2, Repeat, Rocket, Trash2, UploadCloud, Youtube } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { aberturaDias, parseYouTubeId, type MuralAbertura, type MuralVideo } from '../../lib/muralOpening';

const pad = (n: number) => String(n).padStart(2, '0');
/** ISO → valor do campo datetime-local (hora local do navegador). */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
};
const fmtMb = (b: number) => `${(b / 1048576).toFixed(b > 10 * 1048576 ? 0 : 1)} MB`;

export function defaultAbertura(): MuralAbertura {
  const ini = new Date();
  ini.setSeconds(0, 0);
  return { ativo: true, modo: 'UMA_VEZ', inicioIso: ini.toISOString(), fimIso: new Date(ini.getTime() + 7 * 86_400_000).toISOString() };
}

type VideoStatus = { status: 'PROCESSANDO' | 'PRONTO' | 'ERRO'; originalBytes: number; finalBytes?: number; convertido?: boolean; erro?: string };

export function MuralOpeningFields({ abertura, video, onAbertura, onVideo }: { abertura?: MuralAbertura; video?: MuralVideo; onAbertura: (a?: MuralAbertura) => void; onVideo: (v?: MuralVideo) => void }) {
  const [ytInput, setYtInput] = useState(video?.tipo === 'YOUTUBE' ? `https://youtu.be/${video.youtubeId}` : '');
  const [uploading, setUploading] = useState(0);
  const [vErr, setVErr] = useState('');
  const [vStatus, setVStatus] = useState<VideoStatus | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const ab = abertura?.ativo ? abertura : undefined;
  const dias = ab ? aberturaDias(ab) : 7;

  // Acompanha a conversão do MP4 até ficar pronto
  useEffect(() => {
    window.clearInterval(timer.current);
    if (video?.tipo !== 'MP4') return setVStatus(null);
    const check = async () => {
      try {
        const r = await fetch(`/api/mural/videos/${video.videoId}/status`, { headers: getAuthHeaders() });
        const d = await r.json();
        if (r.ok) {
          setVStatus(d.video);
          if (d.video.status !== 'PROCESSANDO') window.clearInterval(timer.current);
        }
      } catch {
        /* tenta de novo */
      }
    };
    void check();
    timer.current = window.setInterval(check, 2500);
    return () => window.clearInterval(timer.current);
  }, [video?.tipo === 'MP4' ? video.videoId : '']);

  const setDias = (n: number) => ab && onAbertura({ ...ab, fimIso: new Date(Date.parse(ab.inicioIso) + n * 86_400_000).toISOString() });

  const upload = (file: File) => {
    setVErr('');
    if (file.size > 300 * 1024 * 1024) return setVErr('Vídeo acima de 300 MB. Corte ou compacte antes de enviar.');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/mural/videos');
    const h = getAuthHeaders({ 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) });
    Object.entries(h).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && setUploading(Math.max(1, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => {
      setUploading(0);
      try {
        const d = JSON.parse(xhr.responseText);
        if (xhr.status >= 400) throw Error(d.error || 'Falha no envio do vídeo.');
        setYtInput('');
        onVideo({ tipo: 'MP4', videoId: d.video.id, nome: file.name });
      } catch (e) {
        setVErr((e as Error).message);
      }
    };
    xhr.onerror = () => {
      setUploading(0);
      setVErr('Sem conexão com o servidor durante o envio.');
    };
    setUploading(1);
    xhr.send(file);
  };

  const ytId = parseYouTubeId(ytInput);
  const chip = (on: boolean) => `px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${on ? 'bg-[#080B0D] border-[#080B0D] text-[#FFD400]' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'}`;

  return (
    <div className="space-y-4">
      <div className={`rounded-2xl border p-3.5 space-y-3 transition ${ab ? 'border-[#080B0D] bg-[#FFFBEA]' : 'border-gray-200 bg-white'}`}>
        <button type="button" onClick={() => onAbertura(ab ? undefined : defaultAbertura())} aria-pressed={!!ab} className="w-full flex items-start gap-3 text-left">
          <span className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${ab ? 'bg-[#080B0D] text-[#FFD400]' : 'bg-gray-100 text-gray-500'}`}><Rocket className="w-4 h-4" /></span>
          <span className="flex-1">
            <b className="block text-sm text-[#080B0D]">Comunicado de abertura</b>
            <span className="block text-[11px] text-gray-500">Abre sozinho em uma janela quando o colaborador entra no sistema.</span>
          </span>
          <span className={`mt-1 w-10 h-6 rounded-full p-0.5 transition ${ab ? 'bg-[#080B0D]' : 'bg-gray-300'}`}><span className={`block w-5 h-5 rounded-full bg-white transition ${ab ? 'translate-x-4' : ''}`} /></span>
        </button>
        {ab && (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" className={chip(ab.modo === 'UMA_VEZ')} onClick={() => onAbertura({ ...ab, modo: 'UMA_VEZ' })}><CheckCircle2 className="inline w-3.5 h-3.5 mr-1" />Uma vez por pessoa</button>
              <button type="button" className={chip(ab.modo === 'DIARIO')} onClick={() => onAbertura({ ...ab, modo: 'DIARIO' })}><Repeat className="inline w-3.5 h-3.5 mr-1" />Todo dia no período</button>
            </div>
            <div>
              <span className="text-[11px] font-bold text-gray-500">Quantos dias fica na abertura</span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {[1, 3, 7, 15, 30].map((n) => (
                  <button key={n} type="button" className={chip(dias === n)} onClick={() => setDias(n)}>{n} {n === 1 ? 'dia' : 'dias'}</button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <label className="block text-[11px] font-bold text-gray-500">Começa em
                <input type="datetime-local" value={toLocalInput(ab.inicioIso)} onChange={(e) => { const ini = fromLocalInput(e.target.value); if (!ini) return; const dur = Date.parse(ab.fimIso) - Date.parse(ab.inicioIso); onAbertura({ ...ab, inicioIso: ini, fimIso: new Date(Date.parse(ini) + Math.max(3_600_000, dur)).toISOString() }); }} className="mt-1 w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
              </label>
              <label className="block text-[11px] font-bold text-gray-500">Termina em
                <input type="datetime-local" value={toLocalInput(ab.fimIso)} min={toLocalInput(ab.inicioIso)} onChange={(e) => { const fim = fromLocalInput(e.target.value); if (fim && Date.parse(fim) > Date.parse(ab.inicioIso)) onAbertura({ ...ab, fimIso: fim }); }} className="mt-1 w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
              </label>
            </div>
            <p className="text-[11px] text-gray-600 flex items-start gap-1.5"><CalendarClock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              {ab.modo === 'UMA_VEZ' ? 'Cada colaborador vê uma única vez' : 'Abre uma vez por dia para cada colaborador'} entre {new Date(ab.inicioIso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} e {new Date(ab.fimIso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} ({dias} {dias === 1 ? 'dia' : 'dias'}).
            </p>
          </>
        )}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-3.5 space-y-3">
        <div className="flex items-center gap-2"><span className="w-9 h-9 rounded-xl bg-gray-100 text-gray-600 flex items-center justify-center"><Film className="w-4 h-4" /></span><div><b className="block text-sm text-[#080B0D]">Vídeo do comunicado</b><span className="block text-[11px] text-gray-500">Toca sozinho ao abrir. YouTube ou arquivo MP4.</span></div></div>
        {video ? (
          <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 flex items-start gap-3">
            {video.tipo === 'YOUTUBE' ? (
              <img src={`https://i.ytimg.com/vi/${video.youtubeId}/mqdefault.jpg`} alt="" className="w-24 h-14 object-cover rounded-lg" />
            ) : (
              <span className="w-24 h-14 rounded-lg bg-[#080B0D] text-[#FFD400] flex items-center justify-center"><Film className="w-5 h-5" /></span>
            )}
            <div className="flex-1 min-w-0 text-xs">
              <b className="block truncate">{video.tipo === 'YOUTUBE' ? `YouTube · ${video.youtubeId}` : video.nome || 'Vídeo MP4'}</b>
              {video.tipo === 'MP4' && vStatus && (
                vStatus.status === 'PROCESSANDO' ? <span className="text-amber-700 font-semibold inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Convertendo para versão leve…</span>
                : vStatus.status === 'ERRO' ? <span className="text-red-700 font-semibold">{vStatus.erro || 'Falha na conversão.'}</span>
                : <span className="text-emerald-700 font-semibold">Pronto · {vStatus.convertido ? `${fmtMb(vStatus.originalBytes)} → ${fmtMb(vStatus.finalBytes || 0)} (versão leve 720p)` : fmtMb(vStatus.finalBytes || vStatus.originalBytes)}</span>
              )}
              {video.tipo === 'YOUTUBE' && <span className="text-emerald-700 font-semibold">Link válido</span>}
            </div>
            <button type="button" onClick={() => { onVideo(undefined); setYtInput(''); }} aria-label="Remover vídeo" className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Youtube className="w-4 h-4 absolute left-3 top-2.5 text-red-600" />
                <input value={ytInput} onChange={(e) => setYtInput(e.target.value)} placeholder="Cole o link do YouTube" className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl" />
              </div>
              <button type="button" disabled={!ytId} onClick={() => ytId && onVideo({ tipo: 'YOUTUBE', youtubeId: ytId })} className="px-3 rounded-xl bg-[#080B0D] text-[#FFD400] text-xs font-black disabled:opacity-40">Usar</button>
            </div>
            {ytInput && !ytId && <p className="text-[11px] text-amber-700">Link do YouTube não reconhecido.</p>}
            <label className={`flex items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 py-3 text-xs font-bold cursor-pointer ${uploading ? 'border-[#FFD400] text-[#8a6a00]' : 'border-gray-300 text-gray-600 hover:border-gray-500'}`}>
              {uploading ? <><Loader2 className="w-4 h-4 animate-spin" /> Enviando {uploading}%</> : <><UploadCloud className="w-4 h-4" /> Enviar MP4 (até 300 MB) — convertido em versão leve</>}
              <input type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" disabled={!!uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
            </label>
          </>
        )}
        {vErr && <p className="text-[11px] font-bold text-red-700">{vErr}</p>}
      </div>
    </div>
  );
}
