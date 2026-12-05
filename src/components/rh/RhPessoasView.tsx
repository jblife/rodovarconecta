// RH · Gestão de Pessoas: cartões com foto, ficha completa, contracheques digitais e painel.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BadgeCheck, Cake, Camera, CheckCircle2, Download, Eye, FileText, Loader2, Plus, RefreshCw, Search, ShieldCheck, Trash2, Upload, UserPlus, Users, X,
} from 'lucide-react';
import type { Employee } from '../../types';
import { DocHint, CepAddressHelper } from '../ui/SmartFields';
import { formatCPF, formatPhoneBR } from '../../lib/brDocs';
import {
  CONTRATO_LABEL, STATUS_INFO, competenciaLabel, fileToDataUrl, initials, openRhFile, photoToDataUrl, rhReq, tempoDeCasa, useRhFile,
  type RhContrato, type RhEmployee, type RhPainel, type RhStatus,
} from './rhApi';

export function RhAvatar({ e, size = 64 }: { e: Pick<RhEmployee, 'nome' | 'fotoId' | 'fotoConta' | 'status'>; size?: number }) {
  const fichaUrl = useRhFile(e.fotoConta ? undefined : e.fotoId);
  const url = e.fotoConta || fichaUrl;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt={e.nome} className="w-full h-full rounded-2xl object-cover ring-2 ring-white shadow" />
      ) : (
        <div className="w-full h-full rounded-2xl bg-gradient-to-br from-slate-800 to-slate-600 text-[#FFD400] flex items-center justify-center font-black shadow" style={{ fontSize: size / 3 }}>
          {initials(e.nome)}
        </div>
      )}
      <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-white ${STATUS_INFO[e.status].dot}`} />
    </div>
  );
}

function Kpi({ icon: Icon, label, value, tone, onClick, active }: { icon: any; label: string; value: number | string; tone: string; onClick?: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`text-left rounded-2xl p-3 bg-white/[0.06] border transition ${active ? 'border-[#FFD400]' : 'border-white/10 hover:border-white/30'}`}>
      <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${tone}`}><Icon className="w-4 h-4" /></div>
      <div className="mt-2 text-2xl font-black text-white tabular-nums">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">{label}</div>
    </button>
  );
}

type Filtro = 'TODOS' | RhStatus | 'ANIVERSARIO' | 'INCOMPLETO' | 'SEM_CC';

export function RhPessoasView({ currentUser }: { currentUser: Employee }) {
  const [data, setData] = useState<RhPainel | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('TODOS');
  const [setor, setSetor] = useState('');
  const [unidade, setUnidade] = useState('');
  const [open, setOpen] = useState<RhEmployee | 'novo' | null>(null);
  const [lote, setLote] = useState(false);

  const load = async () => {
    try {
      setErr('');
      const d = await rhReq<RhPainel>('/api/rh/painel');
      setData(d);
      setOpen((o) => (o && o !== 'novo' ? d.funcionarios.find((f) => f.id === o.id) || null : o));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const mes = new Date().toISOString().slice(5, 7);
  const lista = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    const tD = t.replace(/\D/g, '');
    return data.funcionarios.filter((f) => {
      if (filtro === 'TODOS' ? f.status === 'DESLIGADO' : false) return false;
      if (['ATIVO', 'FERIAS', 'AFASTADO', 'DESLIGADO'].includes(filtro) && f.status !== filtro) return false;
      if (filtro === 'ANIVERSARIO' && (f.nascimento || '').slice(5, 7) !== mes) return false;
      if (filtro === 'INCOMPLETO' && f.completo >= 100) return false;
      if (filtro === 'SEM_CC' && (f.status === 'DESLIGADO' || f.contracheques.some((c) => c.competencia === data.competenciaAtual))) return false;
      if (setor && f.setor !== setor) return false;
      if (unidade && f.unidade !== unidade) return false;
      if (!t) return true;
      return [f.nome, f.cargo, f.setor, f.unidade, f.email].some((v) => String(v || '').toLowerCase().includes(t)) || (!!tD && tD.length >= 3 && (f.cpf || '').includes(tD));
    });
  }, [data, q, filtro, setor, unidade, mes]);

  const setores = useMemo(() => [...new Set((data?.funcionarios || []).map((f) => f.setor).filter(Boolean) as string[])].sort(), [data]);
  const unidades = useMemo(() => [...new Set((data?.funcionarios || []).map((f) => f.unidade).filter(Boolean) as string[])].sort(), [data]);
  const porSetor = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of data?.funcionarios || []) if (f.status !== 'DESLIGADO') m.set(f.setor || 'Sem setor', (m.get(f.setor || 'Sem setor') || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const importar = async () => {
    setBusy(true);
    try {
      const r = await rhReq<{ criadas: number }>('/api/rh/importar-usuarios', {});
      await load();
      alert(`${r.criadas} ficha(s) criada(s) a partir do cadastro do sistema. Complete CPF, foto e endereço.`);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const k = data?.kpis;
  const toggle = (f: Filtro) => setFiltro((x) => (x === f ? 'TODOS' : f));

  return (
    <div className="space-y-4 pb-10">
      {/* Cabeçalho com indicadores */}
      <div className="rounded-3xl bg-[radial-gradient(circle_at_85%_0%,rgba(255,212,0,0.18),transparent_45%),linear-gradient(135deg,#0B0F14,#1C2530)] p-5 pr-16 sm:pr-40 xl:pr-52 shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FFD400] text-[#0B0F14] flex items-center justify-center shadow-lg"><Users className="w-6 h-6" /></div>
          <div className="min-w-0">
            <h1 className="text-xl font-black text-white tracking-tight">Gestão de Pessoas</h1>
            <p className="text-[11px] text-white/60 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Dados protegidos (LGPD) · contracheques digitais</p>
          </div>
          <div className="flex flex-wrap gap-2 ml-auto">
            <button onClick={() => setOpen('novo')} className="px-3 py-2 rounded-xl bg-[#FFD400] text-[#0B0F14] text-xs font-black flex items-center gap-1.5 shadow"><UserPlus className="w-4 h-4" /> Novo colaborador</button>
            <button onClick={() => setLote(true)} className="px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-black flex items-center gap-1.5 border border-white/15 hover:bg-white/15"><Upload className="w-4 h-4" /> Contracheques {data ? competenciaLabel(data.competenciaAtual) : ''}</button>
            {!!data?.usuariosSemFicha.length && (
              <button disabled={busy} onClick={() => void importar()} className="px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-black flex items-center gap-1.5 border border-white/15 hover:bg-white/15 disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Trazer {data.usuariosSemFicha.length} do sistema
              </button>
            )}
            <button onClick={() => void load()} title="Atualizar" className="p-2 rounded-xl bg-white/10 text-white border border-white/15"><RefreshCw className="w-4 h-4" /></button>
          </div>
        </div>
        {k && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            <Kpi icon={Users} label="Equipe" value={k.total} tone="bg-white/10 text-white" onClick={() => setFiltro('TODOS')} active={filtro === 'TODOS'} />
            <Kpi icon={BadgeCheck} label="Ativos" value={k.ativos} tone="bg-emerald-500/20 text-emerald-300" onClick={() => toggle('ATIVO')} active={filtro === 'ATIVO'} />
            <Kpi icon={Cake} label="Férias" value={k.ferias} tone="bg-sky-500/20 text-sky-300" onClick={() => toggle('FERIAS')} active={filtro === 'FERIAS'} />
            <Kpi icon={AlertTriangle} label="Afastados" value={k.afastados} tone="bg-amber-500/20 text-amber-300" onClick={() => toggle('AFASTADO')} active={filtro === 'AFASTADO'} />
            <Kpi icon={Cake} label="Aniversários no mês" value={k.aniversariantes} tone="bg-pink-500/20 text-pink-300" onClick={() => toggle('ANIVERSARIO')} active={filtro === 'ANIVERSARIO'} />
            <Kpi icon={FileText} label={`Holerites ${data ? competenciaLabel(data.competenciaAtual) : ''}`} value={`${k.contrachequesMes}/${k.total}`} tone="bg-[#FFD400]/20 text-[#FFD400]" onClick={() => toggle('SEM_CC')} active={filtro === 'SEM_CC'} />
            <Kpi icon={AlertTriangle} label="Cadastro incompleto" value={k.cadastrosIncompletos} tone="bg-red-500/20 text-red-300" onClick={() => toggle('INCOMPLETO')} active={filtro === 'INCOMPLETO'} />
          </div>
        )}
      </div>

      {err && <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-sm text-red-700 font-bold">{err}</div>}

      <div className="grid lg:grid-cols-[1fr_260px] gap-4">
        <div className="space-y-3 min-w-0">
          {/* Busca e filtros */}
          <div className="flex flex-wrap gap-2 items-center bg-white rounded-2xl border border-slate-200 p-2 shadow-sm">
            <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2">
              <Search className="w-4 h-4 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, cargo, setor, CPF…" className="w-full py-1.5 text-sm outline-none" />
            </div>
            <select value={setor} onChange={(e) => setSetor(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-slate-50">
              <option value="">Todos os setores</option>
              {setores.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={unidade} onChange={(e) => setUnidade(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-slate-50">
              <option value="">Todas as unidades</option>
              {unidades.map((s) => <option key={s}>{s}</option>)}
            </select>
            <button onClick={() => toggle('DESLIGADO')} className={`px-2 py-1.5 rounded-lg text-xs font-bold border ${filtro === 'DESLIGADO' ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-200 text-slate-500'}`}>Desligados</button>
          </div>

          {!data ? (
            <div className="p-10 text-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>
          ) : lista.length === 0 ? (
            <div className="rounded-3xl border-2 border-dashed border-slate-200 p-10 text-center">
              <Users className="w-10 h-10 mx-auto text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-500">{data.funcionarios.length ? 'Ninguém com esses filtros.' : 'Nenhuma ficha ainda.'}</p>
              {!data.funcionarios.length && !!data.usuariosSemFicha.length && <button onClick={() => void importar()} className="mt-3 px-4 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black">Criar fichas dos {data.usuariosSemFicha.length} usuários do sistema</button>}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {lista.map((f) => {
                const cc = f.contracheques.some((c) => c.competencia === data.competenciaAtual);
                const niver = (f.nascimento || '').slice(5, 7) === mes;
                return (
                  <button key={f.id} onClick={() => setOpen(f)} className="group text-left rounded-3xl bg-white border border-slate-200 p-4 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition">
                    <div className="flex gap-3">
                      <RhAvatar e={f} size={60} />
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-slate-900 truncate flex items-center gap-1">{f.nome}{niver && <Cake className="w-3.5 h-3.5 text-pink-500 shrink-0" />}</div>
                        <div className="text-xs text-slate-500 truncate">{f.cargo || 'Cargo não informado'}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black uppercase ${STATUS_INFO[f.status].cls}`}>{STATUS_INFO[f.status].label}</span>
                          {f.setor && <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[9px] font-bold text-slate-600">{f.setor}</span>}
                          {f.unidade && <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[9px] font-bold text-slate-600">{f.unidade}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full rounded-full ${f.completo >= 100 ? 'bg-emerald-500' : f.completo >= 60 ? 'bg-[#FFD400]' : 'bg-red-400'}`} style={{ width: `${f.completo}%` }} />
                      </div>
                      <span className="text-[10px] font-black text-slate-500 tabular-nums">{f.completo}%</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-bold">
                      <span className="text-slate-400">{f.admissao ? `${tempoDeCasa(f.admissao)} de casa` : CONTRATO_LABEL[f.contrato]}</span>
                      {f.status !== 'DESLIGADO' && (cc ? <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Holerite</span> : <span className="text-amber-600">Holerite pendente</span>)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Distribuição por setor */}
        <aside className="space-y-3">
          <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-black uppercase tracking-wider text-slate-500">Equipe por setor</div>
            <div className="mt-3 space-y-2">
              {porSetor.map(([s, n]) => (
                <button key={s} onClick={() => setSetor((x) => (x === s ? '' : s))} className="w-full text-left">
                  <div className="flex justify-between text-[11px] font-bold text-slate-700"><span className="truncate">{s}</span><span className="tabular-nums">{n}</span></div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-0.5"><div className={`h-full rounded-full ${setor === s ? 'bg-[#FFD400]' : 'bg-slate-800'}`} style={{ width: `${(n / Math.max(1, porSetor[0]?.[1] || 1)) * 100}%` }} /></div>
                </button>
              ))}
              {!porSetor.length && <p className="text-xs text-slate-400">Sem dados.</p>}
            </div>
          </div>
          {!!data && data.funcionarios.some((f) => (f.nascimento || '').slice(5, 7) === mes && f.status !== 'DESLIGADO') && (
            <div className="rounded-3xl bg-gradient-to-br from-pink-50 to-white border border-pink-100 p-4">
              <div className="text-xs font-black uppercase tracking-wider text-pink-600 flex items-center gap-1"><Cake className="w-4 h-4" /> Aniversariantes</div>
              <div className="mt-2 space-y-2">
                {data.funcionarios.filter((f) => (f.nascimento || '').slice(5, 7) === mes && f.status !== 'DESLIGADO').sort((a, b) => (a.nascimento || '').localeCompare(b.nascimento || '')).map((f) => (
                  <button key={f.id} onClick={() => setOpen(f)} className="w-full flex items-center gap-2 text-left">
                    <RhAvatar e={f} size={32} />
                    <span className="text-xs font-bold text-slate-700 truncate flex-1">{f.nome}</span>
                    <span className="text-[10px] font-black text-pink-600">{(f.nascimento || '').slice(8, 10)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {open && data && <FichaModal key={open === 'novo' ? 'novo' : open.id} employee={open === 'novo' ? null : open} currentUser={currentUser} competenciaAtual={data.competenciaAtual} onClose={() => setOpen(null)} onSaved={(f) => { void load(); if (f) setOpen(f); }} />}
      {lote && data && <LoteModal data={data} onClose={() => setLote(false)} onChanged={() => void load()} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
const EMPTY = { nome: '', cpf: '', rg: '', nascimento: '', telefone: '', email: '', endereco: '', cargo: '', setor: '', unidade: '', admissao: '', contrato: 'CLT' as RhContrato, salario: '', banco: '', pix: '', emergenciaNome: '', emergenciaTelefone: '', status: 'ATIVO' as RhStatus };

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label}</span>
      {children}
    </label>
  );
}
const inp = 'mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#FFD400] focus:ring-2 focus:ring-[#FFD400]/30';

function FichaModal({ employee, competenciaAtual, onClose, onSaved }: { employee: RhEmployee | null; currentUser: Employee; competenciaAtual: string; onClose: () => void; onSaved: (f?: RhEmployee) => void }) {
  const [tab, setTab] = useState<'dados' | 'contracheques' | 'historico'>('dados');
  const [f, setF] = useState(() =>
    employee
      ? { ...EMPTY, ...Object.fromEntries(Object.entries(employee).filter(([, v]) => typeof v === 'string')), cpf: formatCPF(employee.cpf || ''), telefone: formatPhoneBR(employee.telefone || ''), emergenciaTelefone: formatPhoneBR(employee.emergenciaTelefone || ''), salario: employee.salarioCentavos !== undefined ? (employee.salarioCentavos / 100).toFixed(2).replace('.', ',') : '' }
      : EMPTY,
  );
  const [foto, setFoto] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const fotoRef = useRef<HTMLInputElement>(null);
  const fotoUrl = useRhFile(employee?.fotoConta ? undefined : employee?.fotoId);
  const set = (k: keyof typeof EMPTY, v: string) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const salvar = async () => {
    setSaving(true);
    setMsg('');
    try {
      const sal = f.salario.trim() ? Math.round(Number(f.salario.replace(/\./g, '').replace(',', '.')) * 100) : '';
      const r = await rhReq<{ funcionario: RhEmployee }>('/api/rh/funcionarios', { ...f, id: employee?.id, userId: employee?.userId, salarioCentavos: sal, foto: foto || undefined });
      onSaved(r.funcionario);
      setFoto('');
      setMsg('✓ Ficha salva');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const shown = foto || employee?.fotoConta || fotoUrl;
  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden" onClick={onClose}>
      <div className="w-full sm:max-w-3xl max-h-[94dvh] flex flex-col bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Capa */}
        <div className="relative bg-[linear-gradient(135deg,#0B0F14,#1C2530)] px-5 pt-5 pb-4">
          <button onClick={onClose} className="absolute top-3 right-3 p-2 rounded-xl bg-white/10 text-white"><X className="w-4 h-4" /></button>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => fotoRef.current?.click()} className="relative group shrink-0" title="Trocar foto">
              {shown ? <img src={shown} alt="" className="w-20 h-20 rounded-2xl object-cover ring-4 ring-white/10" /> : <div className="w-20 h-20 rounded-2xl bg-white/10 text-[#FFD400] flex items-center justify-center text-2xl font-black">{f.nome ? initials(f.nome) : <Camera className="w-7 h-7" />}</div>}
              <span className="absolute inset-0 rounded-2xl bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white"><Camera className="w-5 h-5" /></span>
            </button>
            <input ref={fotoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) setFoto(await photoToDataUrl(file).catch(() => '')); e.target.value = ''; }} />
            <div className="min-w-0">
              <div className="text-lg font-black text-white truncate">{f.nome || 'Novo colaborador'}</div>
              <div className="text-xs text-white/60">{[f.cargo, f.setor, f.unidade].filter(Boolean).join(' · ') || 'Preencha os dados'}</div>
              {employee && (
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-[#FFD400]" style={{ width: `${employee.completo}%` }} /></div>
                  <span className="text-[10px] font-black text-white/70">{employee.completo}% completo</span>
                </div>
              )}
              {employee?.fotoConta && !foto && <div className="mt-1 text-[10px] text-white/50">Foto da conta do colaborador · ele troca em Meu perfil</div>}
            </div>
          </div>
          {employee && (
            <div className="mt-4 flex gap-1">
              {([['dados', 'Ficha'], ['contracheques', `Contracheques (${employee.contracheques.length})`], ['historico', 'Histórico']] as const).map(([id, l]) => (
                <button key={id} onClick={() => setTab(id)} className={`px-3 py-1.5 rounded-xl text-xs font-black ${tab === id ? 'bg-[#FFD400] text-[#0B0F14]' : 'text-white/70 hover:bg-white/10'}`}>{l}</button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5">
          {tab === 'dados' && (
            <div className="space-y-4">
              <section className="rounded-2xl bg-white border border-slate-200 p-4">
                <h3 className="text-xs font-black text-slate-800 mb-3">Dados pessoais</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Nome completo" wide><input className={inp} value={f.nome} onChange={(e) => set('nome', e.target.value)} /></Field>
                  <Field label="CPF"><input className={`${inp} font-mono`} value={f.cpf} onChange={(e) => set('cpf', formatCPF(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" /><DocHint kind="cpf" value={f.cpf} /></Field>
                  <Field label="RG"><input className={inp} value={f.rg} onChange={(e) => set('rg', e.target.value)} /></Field>
                  <Field label="Nascimento"><input type="date" className={inp} value={f.nascimento} onChange={(e) => set('nascimento', e.target.value)} /></Field>
                  <Field label="Telefone"><input className={inp} value={f.telefone} onChange={(e) => set('telefone', formatPhoneBR(e.target.value))} inputMode="tel" /><DocHint kind="phone" value={f.telefone} /></Field>
                  <Field label="E-mail" wide><input className={inp} value={f.email} onChange={(e) => set('email', e.target.value)} type="email" /><DocHint kind="email" value={f.email} /></Field>
                  <Field label="Endereço" wide><input className={inp} value={f.endereco} onChange={(e) => set('endereco', e.target.value)} /><CepAddressHelper onAddress={(end) => set('endereco', end)} /></Field>
                </div>
              </section>
              <section className="rounded-2xl bg-white border border-slate-200 p-4">
                <h3 className="text-xs font-black text-slate-800 mb-3">Trabalho</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Cargo"><input className={inp} value={f.cargo} onChange={(e) => set('cargo', e.target.value)} /></Field>
                  <Field label="Setor"><input className={inp} value={f.setor} onChange={(e) => set('setor', e.target.value)} /></Field>
                  <Field label="Unidade"><input className={inp} value={f.unidade} onChange={(e) => set('unidade', e.target.value)} placeholder="BA - Salvador" /></Field>
                  <Field label="Admissão"><input type="date" className={inp} value={f.admissao} onChange={(e) => set('admissao', e.target.value)} /></Field>
                  <Field label="Contrato">
                    <select className={inp} value={f.contrato} onChange={(e) => set('contrato', e.target.value)}>{Object.entries(CONTRATO_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  </Field>
                  <Field label="Situação">
                    <select className={inp} value={f.status} onChange={(e) => set('status', e.target.value)}>{Object.entries(STATUS_INFO).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select>
                  </Field>
                </div>
              </section>
              <section className="rounded-2xl bg-white border border-slate-200 p-4">
                <h3 className="text-xs font-black text-slate-800 mb-3 flex items-center gap-1"><ShieldCheck className="w-4 h-4 text-emerald-600" /> Pagamento e emergência <span className="font-bold text-slate-400">· só RH e Diretoria</span></h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Salário (R$)"><input className={`${inp} tabular-nums`} value={f.salario} onChange={(e) => set('salario', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0,00" inputMode="decimal" /></Field>
                  <Field label="Banco / agência / conta"><input className={inp} value={f.banco} onChange={(e) => set('banco', e.target.value)} /></Field>
                  <Field label="Chave PIX" wide><input className={inp} value={f.pix} onChange={(e) => set('pix', e.target.value)} /></Field>
                  <Field label="Contato de emergência"><input className={inp} value={f.emergenciaNome} onChange={(e) => set('emergenciaNome', e.target.value)} /></Field>
                  <Field label="Telefone de emergência"><input className={inp} value={f.emergenciaTelefone} onChange={(e) => set('emergenciaTelefone', formatPhoneBR(e.target.value))} /><DocHint kind="phone" value={f.emergenciaTelefone} /></Field>
                </div>
              </section>
            </div>
          )}
          {tab === 'contracheques' && employee && <ContrachequesTab employee={employee} competenciaAtual={competenciaAtual} onChanged={() => onSaved()} />}
          {tab === 'historico' && employee && (
            <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3">
              {[...employee.historico].reverse().map((h, i) => (
                <li key={i} className="ml-4">
                  <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-[#FFD400] ring-2 ring-white" />
                  <div className="text-sm font-bold text-slate-800">{h.texto}</div>
                  <div className="text-[11px] text-slate-500">{h.em} · {h.por}</div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {tab === 'dados' && (
          <div className="border-t border-slate-200 bg-white px-5 py-3 flex items-center gap-3">
            {msg && <span className={`text-xs font-bold ${msg.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}`}>{msg}</span>}
            <button onClick={onClose} className="ml-auto px-4 py-2 rounded-xl text-xs font-black text-slate-600">Fechar</button>
            <button disabled={saving || f.nome.trim().length < 3} onClick={() => void salvar()} className="px-5 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black disabled:opacity-40 flex items-center gap-1.5">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />} Salvar ficha
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function UploadPayslip({ employeeId, competencia: initial, onDone, compact }: { employeeId: string; competencia: string; onDone: () => void; compact?: boolean }) {
  const [comp, setComp] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const send = async (file: File) => {
    if (file.type && file.type !== 'application/pdf') return alert('Envie o contracheque em PDF.');
    setBusy(true);
    try {
      await rhReq(`/api/rh/funcionarios/${employeeId}/contracheques`, { competencia: comp, fileName: file.name, dataUrl: await fileToDataUrl(file) });
      onDone();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2">
      {!compact && <input type="month" value={comp} onChange={(e) => setComp(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold" />}
      <button disabled={busy || !comp} onClick={() => ref.current?.click()} className="px-3 py-1.5 rounded-lg bg-slate-900 text-[#FFD400] text-[11px] font-black flex items-center gap-1 disabled:opacity-50">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} {compact ? 'Enviar PDF' : 'Enviar contracheque'}
      </button>
      <input ref={ref} type="file" accept="application/pdf" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void send(file); e.target.value = ''; }} />
    </div>
  );
}

function PayslipRow({ p, onDelete, self }: { p: RhEmployee['contracheques'][number]; onDelete?: () => void; self?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white border border-slate-200 p-3">
      <div className="w-10 h-12 rounded-lg bg-red-50 border border-red-100 flex flex-col items-center justify-center text-red-600"><FileText className="w-4 h-4" /><span className="text-[8px] font-black">PDF</span></div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-black text-slate-800 capitalize">{competenciaLabel(p.competencia)}</div>
        <div className="text-[10px] text-slate-500 truncate">Enviado {p.enviadoEm} · {(p.bytes / 1024).toFixed(0)} KB</div>
        {!self && <div className={`text-[10px] font-bold ${p.visualizadoEm ? 'text-emerald-600' : 'text-slate-400'}`}>{p.visualizadoEm ? `✓ Visto pelo colaborador em ${p.visualizadoEm}` : 'Ainda não visto pelo colaborador'}</div>}
      </div>
      <button onClick={() => void openRhFile(p.fileId, p.fileName).catch((e) => alert(e.message))} title="Ver" className="p-2 rounded-lg hover:bg-slate-100"><Eye className="w-4 h-4 text-slate-600" /></button>
      <button onClick={() => void openRhFile(p.fileId, p.fileName, true).catch((e) => alert(e.message))} title="Baixar" className="p-2 rounded-lg hover:bg-slate-100"><Download className="w-4 h-4 text-slate-600" /></button>
      {onDelete && <button onClick={onDelete} title="Remover" className="p-2 rounded-lg hover:bg-red-50"><Trash2 className="w-4 h-4 text-red-500" /></button>}
    </div>
  );
}

function ContrachequesTab({ employee, competenciaAtual, onChanged }: { employee: RhEmployee; competenciaAtual: string; onChanged: () => void }) {
  const remove = async (id: string) => {
    if (!confirm('Remover este contracheque?')) return;
    try {
      await rhReq(`/api/rh/contracheques/${id}`, undefined, 'DELETE');
      onChanged();
    } catch (e: any) {
      alert(e.message);
    }
  };
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-[#FFD400]/10 border border-[#FFD400]/40 p-3 flex flex-wrap items-center gap-3">
        <div className="text-xs font-bold text-slate-700 flex-1 min-w-[180px]">PDF do mês. {employee.userId ? 'O colaborador recebe aviso e vê em Meu Perfil.' : 'Sem usuário vinculado: o colaborador não recebe aviso.'}</div>
        <UploadPayslip employeeId={employee.id} competencia={competenciaAtual} onDone={onChanged} />
      </div>
      {employee.contracheques.length ? employee.contracheques.map((p) => <PayslipRow key={p.id} p={p} onDelete={() => void remove(p.id)} />) : <p className="text-center text-sm text-slate-400 py-6">Nenhum contracheque enviado.</p>}
    </div>
  );
}

function LoteModal({ data, onClose, onChanged }: { data: RhPainel; onClose: () => void; onChanged: () => void }) {
  const [comp, setComp] = useState(data.competenciaAtual);
  const ativos = data.funcionarios.filter((f) => f.status !== 'DESLIGADO');
  const feitos = ativos.filter((f) => f.contracheques.some((c) => c.competencia === comp)).length;
  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col bg-slate-50 rounded-3xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="bg-[linear-gradient(135deg,#0B0F14,#1C2530)] p-5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FFD400] flex items-center justify-center"><FileText className="w-5 h-5" /></div>
          <div className="flex-1">
            <div className="text-white font-black">Contracheques do mês</div>
            <div className="text-[11px] text-white/60">{feitos} de {ativos.length} enviados</div>
          </div>
          <input type="month" value={comp} onChange={(e) => setComp(e.target.value)} className="px-2 py-1.5 rounded-lg text-xs font-bold" />
          <button onClick={onClose} className="p-2 rounded-xl bg-white/10 text-white"><X className="w-4 h-4" /></button>
        </div>
        <div className="h-1.5 bg-slate-200"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${(feitos / Math.max(1, ativos.length)) * 100}%` }} /></div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2">
          {ativos.map((f) => {
            const done = f.contracheques.find((c) => c.competencia === comp);
            return (
              <div key={f.id} className="flex items-center gap-3 rounded-2xl bg-white border border-slate-200 p-2.5">
                <RhAvatar e={f} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-black text-slate-800 truncate">{f.nome}</div>
                  <div className="text-[10px] text-slate-500 truncate">{[f.cargo, f.setor].filter(Boolean).join(' · ')}</div>
                </div>
                {done ? <span className="text-[11px] font-black text-emerald-600 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> Enviado</span> : <UploadPayslip key={comp} employeeId={f.id} competencia={comp} onDone={onChanged} compact />}
              </div>
            );
          })}
          {!ativos.length && <p className="text-center text-sm text-slate-400 py-6">Nenhum colaborador ativo.</p>}
        </div>
      </div>
    </div>
  );
}

/** Autoatendimento (Meu Perfil): o colaborador vê e baixa os próprios contracheques. */
export function MeusContracheques() {
  const [list, setList] = useState<RhEmployee['contracheques'] | null>(null);
  useEffect(() => {
    rhReq<{ contracheques: RhEmployee['contracheques'] }>('/api/rh/meus-contracheques')
      .then((r) => setList(r.contracheques))
      .catch(() => setList([]));
  }, []);
  if (!list || !list.length) return null;
  return (
    <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm mb-4">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-xl bg-slate-900 text-[#FFD400] flex items-center justify-center"><FileText className="w-4 h-4" /></div>
        <div className="font-black text-slate-800">Meus contracheques</div>
        <span className="ml-auto text-[10px] font-bold text-slate-400 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Só você e o RH veem</span>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">{list.slice(0, 12).map((p) => <PayslipRow key={p.id} p={p} self />)}</div>
    </div>
  );
}

