// SALA DE REUNIÃO: reuniões por vídeo (até 10 pessoas, sem limite de tempo) para debater fretes e clientes.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Briefcase, Check, Loader2, MessageSquare, Mic, MicOff, MonitorUp, PhoneOff, Plus, Search, Send, Truck, Users, Video, VideoOff, X } from 'lucide-react';
import type { Employee } from '../../types';
import { getAuthHeaders } from '../../lib/serverApi';
import { useMeetingCall, type Remote } from './useMeetingCall';

type TipoSala = 'DIRETORIA_COMERCIAL' | 'DIRETORIA_EXPEDICAO' | 'GERAL';
type FreteDebate = { id: string; protocolo: string; cliente: string; rota: string; motorista?: string };
type Presente = { peerId: string; userId: string; nome: string };
type Sala = { id: string; titulo: string; tipo: TipoSala; tipoLabel: string; pauta?: string; criadorId: string; criadorNome: string; participantes: string[]; fretes: FreteDebate[]; clientes: string[]; criadaEm: string; encerradaEm?: string; aoVivo: Presente[]; podeEncerrar: boolean };
type Pessoa = { id: string; nome: string; setor: string; cargo: string; perfil: string; avatar: string };

const TIPOS: { id: TipoSala; label: string; desc: string; perfis: string[] }[] = [
  { id: 'DIRETORIA_COMERCIAL', label: 'Diretoria + Comercial', desc: 'Negociação, preço e clientes', perfis: ['DIRETORIA', 'COMERCIAL'] },
  { id: 'DIRETORIA_EXPEDICAO', label: 'Diretoria + Expedição', desc: 'Motoristas, coletas e entregas', perfis: ['DIRETORIA', 'EXPEDICAO'] },
  { id: 'GERAL', label: 'Geral', desc: 'Todos os setores juntos', perfis: [] },
];

const api = async (url: string, body?: unknown) => {
  const r = await fetch(url, body === undefined ? { credentials: 'include', headers: getAuthHeaders() } : { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Erro ${r.status}`);
  return j;
};
const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const initials = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

function VideoTile({ stream, nome, mudo, semCamera, eu, tela, conexao }: { stream: MediaStream | null; nome: string; mudo: boolean; semCamera: boolean; eu?: boolean; tela?: boolean; conexao?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const conectando = !eu && conexao !== 'connected';
  return (
    <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-800 ring-1 ring-white/10">
      <video ref={ref} autoPlay playsInline muted={eu} className={`w-full h-full ${tela ? 'object-contain bg-black' : 'object-cover'} ${eu && !tela ? '-scale-x-100' : ''} ${semCamera ? 'opacity-0' : ''}`} />
      {semCamera && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="w-16 h-16 rounded-full bg-amber-400 text-slate-900 grid place-items-center text-xl font-black">{initials(nome)}</div>
        </div>
      )}
      <div className="absolute left-2 bottom-2 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/60 text-white text-[11px] font-bold">
        {mudo ? <MicOff size={12} className="text-red-400" /> : <Mic size={12} className="text-emerald-400" />}
        {eu ? `${nome} (você)` : nome}
        {tela && <span className="text-sky-300">· tela</span>}
      </div>
      {conectando && <div className="absolute right-2 top-2 flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/60 text-amber-300 text-[10px] font-bold"><Loader2 size={11} className="animate-spin" /> conectando</div>}
    </div>
  );
}

function Chamada({ sala, user, onSair }: { sala: Sala; user: Employee; onSair: () => void }) {
  const call = useMeetingCall(sala.id);
  const [painel, setPainel] = useState<'pauta' | 'chat' | null>('pauta');
  const [texto, setTexto] = useState('');
  const [naoLidas, setNaoLidas] = useState(0);
  const chatEnd = useRef<HTMLDivElement>(null);
  const { entrar, sair } = call;
  useEffect(() => {
    void entrar();
    return () => sair();
  }, [entrar, sair]);
  useEffect(() => {
    if (painel === 'chat') {
      setNaoLidas(0);
      chatEnd.current?.scrollIntoView({ block: 'end' });
    } else if (call.chat.length) setNaoLidas((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.chat.length]);
  const remotes = Object.values(call.remotes) as Remote[];
  const total = remotes.length + 1;
  const cols = total <= 1 ? 'grid-cols-1' : total <= 4 ? 'grid-cols-1 sm:grid-cols-2' : total <= 6 ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4';
  const sairDaChamada = () => {
    sair();
    onSair();
  };
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    await call.enviarChat(t).catch(() => setTexto(t));
  };
  const btn = (on: boolean) => `w-12 h-12 rounded-full grid place-items-center transition ${on ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-red-500 hover:bg-red-600 text-white'}`;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950 text-white flex flex-col" role="dialog" aria-label={`Reunião ${sala.titulo}`}>
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-white/10">
        <Video className="text-amber-400" size={18} />
        <div className="min-w-0">
          <p className="text-sm font-extrabold truncate">{sala.titulo}</p>
          <p className="text-[11px] text-slate-400">{sala.tipoLabel} · {total} de 10 na chamada · sem limite de tempo</p>
        </div>
        <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-bold hidden sm:inline">Vídeo direto entre os participantes</span>
      </header>
      {call.semMidia && <div className="px-4 py-1.5 text-[12px] bg-amber-500/15 text-amber-200">{call.semMidia}</div>}
      {call.fase === 'erro' && <div className="px-4 py-1.5 text-[12px] bg-red-500/20 text-red-200">{call.erro}</div>}
      {call.fase === 'encerrada' && <div className="px-4 py-1.5 text-[12px] bg-slate-700 text-white">A reunião foi encerrada por quem a criou.</div>}
      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 overflow-y-auto p-3">
          {call.fase === 'entrando' && <p className="text-center text-slate-400 text-sm mt-10"><Loader2 className="inline animate-spin mr-1" size={16} /> Entrando na sala… permita a câmera e o microfone.</p>}
          <div className={`grid gap-3 ${cols} max-w-7xl mx-auto`}>
            <VideoTile stream={call.local} nome={user.name.split(' ')[0]} eu mudo={!call.mic} semCamera={!call.cam && !call.tela} tela={call.tela} />
            {remotes.map((r) => (
              <VideoTile key={r.peerId} stream={r.stream} nome={r.nome} mudo={!r.mic} semCamera={!r.cam && !r.tela} tela={r.tela} conexao={r.conexao} />
            ))}
          </div>
          {call.fase === 'nachamada' && remotes.length === 0 && <p className="text-center text-slate-400 text-sm mt-6">Você é o primeiro na sala. Os convidados foram avisados no sino do portal.</p>}
        </main>
        {painel && (
          <aside className="w-full max-w-sm border-l border-white/10 flex flex-col bg-slate-900 absolute inset-y-0 right-0 sm:static z-10">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
              <button type="button" onClick={() => setPainel('pauta')} className={`px-3 py-1 rounded-lg text-xs font-bold ${painel === 'pauta' ? 'bg-white/15' : 'text-slate-400'}`}>Pauta</button>
              <button type="button" onClick={() => setPainel('chat')} className={`px-3 py-1 rounded-lg text-xs font-bold ${painel === 'chat' ? 'bg-white/15' : 'text-slate-400'}`}>Conversa</button>
              <button type="button" onClick={() => setPainel(null)} className="ml-auto p-1 text-slate-400" aria-label="Fechar painel"><X size={16} /></button>
            </div>
            {painel === 'pauta' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-sm">
                {sala.pauta && <p className="whitespace-pre-wrap text-slate-200">{sala.pauta}</p>}
                {sala.fretes.length > 0 && (
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wide text-slate-400 mb-1">Fretes em debate</p>
                    {sala.fretes.map((f) => (
                      <div key={f.id} className="rounded-xl bg-white/5 p-2.5 mb-1.5">
                        <p className="font-bold text-amber-300 flex items-center gap-1"><Truck size={13} /> {f.protocolo}</p>
                        <p className="text-[12px] text-slate-300">{f.cliente}</p>
                        <p className="text-[12px] text-slate-400">{f.rota}{f.motorista ? ` · ${f.motorista}` : ''}</p>
                      </div>
                    ))}
                  </div>
                )}
                {sala.clientes.length > 0 && (
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wide text-slate-400 mb-1">Clientes em debate</p>
                    <div className="flex flex-wrap gap-1.5">{sala.clientes.map((c) => <span key={c} className="px-2 py-1 rounded-lg bg-white/10 text-[12px]">{c}</span>)}</div>
                  </div>
                )}
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wide text-slate-400 mb-1">Na chamada agora</p>
                  <p className="text-[12px] text-slate-300">{[user.name.split(' ')[0] + ' (você)', ...remotes.map((r) => r.nome)].join(', ')}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {call.chat.length === 0 && <p className="text-[12px] text-slate-500">As mensagens da conversa valem só durante a chamada.</p>}
                  {call.chat.map((m) => (
                    <div key={m.id} className={`text-[13px] ${m.de === call.eu ? 'text-right' : ''}`}>
                      <p className="text-[10px] text-slate-500">{m.de === call.eu ? 'Você' : m.nome} · {new Date(m.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
                      <p className={`inline-block px-2.5 py-1.5 rounded-xl ${m.de === call.eu ? 'bg-amber-500 text-slate-900' : 'bg-white/10'}`}>{m.texto}</p>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
                <form onSubmit={enviar} className="p-2 border-t border-white/10 flex gap-2">
                  <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} placeholder="Escreva para a sala…" className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/10 text-sm outline-none" />
                  <button type="submit" className="px-3 rounded-xl bg-amber-500 text-slate-900" aria-label="Enviar"><Send size={16} /></button>
                </form>
              </>
            )}
          </aside>
        )}
      </div>
      <footer className="flex items-center justify-center gap-3 py-3 border-t border-white/10">
        <button type="button" onClick={call.toggleMic} className={btn(call.mic)} aria-label={call.mic ? 'Desligar microfone' : 'Ligar microfone'} title="Microfone">{call.mic ? <Mic size={20} /> : <MicOff size={20} />}</button>
        <button type="button" onClick={call.toggleCam} disabled={!call.temCamera} className={btn(call.cam) + ' disabled:opacity-40'} aria-label={call.cam ? 'Desligar câmera' : 'Ligar câmera'} title="Câmera">{call.cam ? <Video size={20} /> : <VideoOff size={20} />}</button>
        {typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && (
          <button type="button" onClick={() => void call.toggleTela()} className={`w-12 h-12 rounded-full grid place-items-center ${call.tela ? 'bg-sky-500' : 'bg-white/15 hover:bg-white/25'}`} aria-label="Compartilhar tela" title="Compartilhar tela"><MonitorUp size={20} /></button>
        )}
        <button type="button" onClick={() => setPainel(painel === 'chat' ? null : 'chat')} className="relative w-12 h-12 rounded-full grid place-items-center bg-white/15 hover:bg-white/25" aria-label="Conversa" title="Conversa">
          <MessageSquare size={20} />
          {naoLidas > 0 && painel !== 'chat' && <span className="absolute -top-0.5 -right-0.5 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-slate-900 text-[10px] font-black grid place-items-center">{naoLidas}</span>}
        </button>
        <button type="button" onClick={() => setPainel(painel === 'pauta' ? null : 'pauta')} className="w-12 h-12 rounded-full grid place-items-center bg-white/15 hover:bg-white/25" aria-label="Pauta, fretes e clientes" title="Pauta"><Briefcase size={20} /></button>
        <button type="button" onClick={sairDaChamada} className="h-12 px-5 rounded-full bg-red-600 hover:bg-red-700 font-bold text-sm flex items-center gap-2" aria-label="Sair da reunião"><PhoneOff size={18} /> Sair</button>
      </footer>
    </div>
  );
}

function NovaReuniao({ user, onCriada, onCancelar }: { user: Employee; onCriada: (s: Sala) => void; onCancelar: () => void }) {
  const [op, setOp] = useState<{ pessoas: Pessoa[]; fretes: FreteDebate[]; clientes: string[] } | null>(null);
  const [erro, setErro] = useState('');
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoSala>('GERAL');
  const [pauta, setPauta] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [fretes, setFretes] = useState<Set<string>>(new Set());
  const [clientes, setClientes] = useState<Set<string>>(new Set());
  const [qPessoa, setQPessoa] = useState('');
  const [qFrete, setQFrete] = useState('');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api('/api/reunioes/opcoes').then(setOp).catch((e) => setErro(e.message));
  }, []);
  const outros = useMemo(() => (op?.pessoas || []).filter((p) => p.id !== user.id), [op, user.id]);
  const escolherTipo = (t: TipoSala) => {
    setTipo(t);
    const perfis = TIPOS.find((x) => x.id === t)!.perfis;
    if (perfis.length) setSel(new Set(outros.filter((p) => perfis.includes(p.perfil)).slice(0, 9).map((p) => p.id)));
  };
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, v: string, max = 99) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else if (n.size < max) n.add(v);
    setter(n);
  };
  const pessoasFiltradas = outros.filter((p) => `${p.nome} ${p.setor} ${p.cargo}`.toLowerCase().includes(qPessoa.toLowerCase()));
  const fretesFiltrados = (op?.fretes || []).filter((f) => `${f.protocolo} ${f.cliente} ${f.rota} ${f.motorista || ''}`.toLowerCase().includes(qFrete.toLowerCase())).slice(0, 40);
  const criar = async () => {
    setErro('');
    setSalvando(true);
    try {
      const r = await api('/api/reunioes', { titulo, tipo, pauta, participantes: [...sel], fretes: [...fretes], clientes: [...clientes] });
      onCriada(r.sala);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setSalvando(false);
    }
  };
  const chip = (on: boolean) => `px-2.5 py-1.5 rounded-xl border text-[12px] text-left transition ${on ? 'border-amber-500 bg-amber-50 text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-extrabold text-slate-900">Nova reunião</h2>
        <button type="button" onClick={onCancelar} className="ml-auto p-1 text-slate-400" aria-label="Cancelar"><X size={18} /></button>
      </div>
      {!op && !erro && <p className="text-sm text-slate-500"><Loader2 className="inline animate-spin" size={14} /> Carregando…</p>}
      {erro && <p className="text-sm font-bold text-red-600">{erro}</p>}
      {op && (
        <>
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={90} placeholder="Assunto (ex.: Atraso do frete RDV-015)" className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
          <div className="grid sm:grid-cols-3 gap-2">
            {TIPOS.map((t) => (
              <button key={t.id} type="button" onClick={() => escolherTipo(t.id)} className={chip(tipo === t.id) + ' py-2.5'}>
                <span className="font-extrabold block">{t.label}</span>
                <span className="text-[11px] text-slate-500">{t.desc}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-500"><Users className="inline" size={13} /> Funcionários ({sel.size + 1} de 10 com você)</p>
              <label className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs"><Search size={12} /><input value={qPessoa} onChange={(e) => setQPessoa(e.target.value)} placeholder="Buscar" className="w-28 outline-none" /></label>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {pessoasFiltradas.map((p) => (
                <button key={p.id} type="button" onClick={() => toggle(sel, setSel, p.id, 9)} className={chip(sel.has(p.id))}>
                  <span className="font-bold flex items-center gap-1">{sel.has(p.id) && <Check size={12} className="text-amber-600" />}{p.nome}</span>
                  <span className="text-[11px] text-slate-500">{p.setor || p.cargo}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-500"><Truck className="inline" size={13} /> Fretes para debater ({fretes.size})</p>
              <label className="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs"><Search size={12} /><input value={qFrete} onChange={(e) => setQFrete(e.target.value)} placeholder="Protocolo, cliente…" className="w-32 outline-none" /></label>
            </div>
            <div className="grid sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
              {fretesFiltrados.map((f) => (
                <button key={f.id} type="button" onClick={() => toggle(fretes, setFretes, f.id, 10)} className={chip(fretes.has(f.id))}>
                  <span className="font-bold">{f.protocolo}</span> <span className="text-slate-500">· {f.cliente}</span>
                  <span className="block text-[11px] text-slate-500">{f.rota}</span>
                </button>
              ))}
              {fretesFiltrados.length === 0 && <p className="text-xs text-slate-400">Nenhum frete encontrado.</p>}
            </div>
          </div>
          {op.clientes.length > 0 && (
            <div>
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-500 mb-1.5"><Briefcase className="inline" size={13} /> Clientes para debater ({clientes.size})</p>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {op.clientes.map((c) => (
                  <button key={c} type="button" onClick={() => toggle(clientes, setClientes, c, 10)} className={chip(clientes.has(c))}>{c}</button>
                ))}
              </div>
            </div>
          )}
          <textarea value={pauta} onChange={(e) => setPauta(e.target.value)} maxLength={600} rows={2} placeholder="Pauta (opcional): o que precisa ser decidido" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          <button type="button" disabled={salvando} onClick={() => void criar()} className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
            {salvando ? <Loader2 size={16} className="animate-spin" /> : <Video size={16} />} Criar e chamar os participantes
          </button>
        </>
      )}
    </section>
  );
}

export function SalaReuniaoView({ currentUser }: { currentUser: Employee }) {
  const [salas, setSalas] = useState<Sala[]>([]);
  const [podeCriar, setPodeCriar] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [criando, setCriando] = useState(false);
  const [naChamada, setNaChamada] = useState<Sala | null>(null);
  const [aviso, setAviso] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await api('/api/reunioes');
      setSalas(r.salas);
      setPodeCriar(r.podeCriar);
      setErro('');
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && !naChamada && void load(), 10_000);
    return () => window.clearInterval(t);
  }, [load, naChamada]);
  const acao = async (url: string, msg: string) => {
    try {
      await api(url, {});
      setAviso(msg);
      window.setTimeout(() => setAviso(''), 3000);
      void load();
    } catch (e: any) {
      setAviso(e.message);
    }
  };
  const abertas = salas.filter((s) => !s.encerradaEm);
  const encerradas = salas.filter((s) => s.encerradaEm);

  return (
    <div className="max-w-6xl mx-auto p-3 sm:p-6 space-y-5">
      <header className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-amber-900 text-white p-5 sm:p-7 relative overflow-hidden">
        <p className="text-[11px] font-black uppercase tracking-[0.2em] text-amber-300">RODOVAR CONECTA</p>
        <h1 className="text-2xl sm:text-3xl font-black mt-1">Sala de Reunião</h1>
        <p className="text-sm text-slate-300 mt-1 max-w-2xl">Reunião por vídeo com até 10 pessoas e sem limite de tempo. Escolha os funcionários, os fretes e os clientes do debate. O vídeo vai direto entre os participantes, sem pesar no servidor.</p>
        {podeCriar && !criando && (
          <button type="button" onClick={() => setCriando(true)} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 text-slate-900 font-extrabold text-sm"><Plus size={16} /> Nova reunião</button>
        )}
      </header>
      {aviso && <p className="text-sm font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{aviso}</p>}
      {criando && (
        <NovaReuniao
          user={currentUser}
          onCancelar={() => setCriando(false)}
          onCriada={(s) => {
            setCriando(false);
            setSalas((prev) => [s, ...prev]);
            setNaChamada(s);
          }}
        />
      )}
      {carregando && <p className="text-sm text-slate-500"><Loader2 className="inline animate-spin" size={14} /> Carregando reuniões…</p>}
      {erro && <p className="text-sm font-bold text-red-600">{erro}</p>}
      {!carregando && !erro && abertas.length === 0 && !criando && (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          {podeCriar ? 'Nenhuma reunião aberta. Toque em "Nova reunião" para chamar a equipe.' : 'Nenhuma reunião para você agora. Quando a Diretoria ou o gerente chamar, o aviso aparece no sino e a reunião aparece aqui.'}
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-3">
        {abertas.map((s) => (
          <article key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wide text-amber-700">{s.tipoLabel}</p>
                <h3 className="font-extrabold text-slate-900 truncate">{s.titulo}</h3>
                <p className="text-[11px] text-slate-500">Criada por {s.criadorNome.split(' ')[0]} · {fmt(s.criadaEm)} · {s.participantes.length + 1} convidados</p>
              </div>
              {s.aoVivo.length > 0 && <span className="ml-auto shrink-0 px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black animate-pulse">AO VIVO · {s.aoVivo.length}</span>}
            </div>
            {s.aoVivo.length > 0 && <p className="text-[12px] text-slate-600">Na chamada: {s.aoVivo.map((p) => p.nome.split(' ')[0]).join(', ')}</p>}
            {(s.fretes.length > 0 || s.clientes.length > 0) && (
              <div className="flex flex-wrap gap-1">
                {s.fretes.map((f) => <span key={f.id} className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-bold text-slate-700"><Truck className="inline" size={11} /> {f.protocolo}</span>)}
                {s.clientes.map((c) => <span key={c} className="px-2 py-0.5 rounded-md bg-amber-50 text-[11px] text-amber-800">{c}</span>)}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => setNaChamada(s)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold"><Video size={15} /> Entrar</button>
              <button type="button" onClick={() => void acao(`/api/reunioes/${s.id}/chamar`, 'Participantes chamados de novo no sino.')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700"><BellRing size={15} /> Chamar</button>
              {s.podeEncerrar && <button type="button" onClick={() => window.confirm('Encerrar esta reunião para todos?') && void acao(`/api/reunioes/${s.id}/encerrar`, 'Reunião encerrada.')} className="ml-auto px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50">Encerrar</button>}
            </div>
          </article>
        ))}
      </div>
      {encerradas.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white p-4">
          <summary className="text-sm font-bold text-slate-700 cursor-pointer">Reuniões encerradas ({encerradas.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {encerradas.map((s) => (
              <li key={s.id} className="py-2 text-[13px] text-slate-600"><b className="text-slate-800">{s.titulo}</b> · {s.tipoLabel} · {fmt(s.criadaEm)}{s.fretes.length ? ` · ${s.fretes.map((f) => f.protocolo).join(', ')}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-[11px] text-slate-400">Funciona no computador e no celular (Chrome, Edge, Safari) pelo endereço https do portal. Em redes muito bloqueadas (algumas redes de empresa), a conexão direta pode falhar.</p>
      {naChamada && (
        <Chamada
          sala={naChamada}
          user={currentUser}
          onSair={() => {
            setNaChamada(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

export default SalaReuniaoView;
