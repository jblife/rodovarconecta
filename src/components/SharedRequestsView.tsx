import { RequestAreaPicker, RequestPriorityPicker, RequestTemplateChips } from './RequestFormHelpers';
import './SharedRequestsPremium.css';
import {useGlobalLoading} from './GlobalLoading';
import {useNotificationRecord} from '../hooks/useNotificationRecord';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Building2, CalendarClock, CheckCircle2, Clock3, Download, FileText, Flag, Inbox, LifeBuoy, Loader2, MessageSquare, Paperclip, Plus, RefreshCw, Search, Send, ShieldCheck, Trash2, UserCheck, UserPlus, X } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { newRequestKey } from '../lib/requestKey';
import { printRequestCsiReceipt } from '../lib/csiReceiptPrinter';
import { CorporateModal } from './ui/CorporateModal';
import type { Department, Employee, InternalRequest, RequestAttachment, RequestStatus } from '../types';

const STATUSES: RequestStatus[] = ['Aberta', 'Em análise', 'Em andamento', 'Aguardando funcionário', 'Concluída', 'Cancelada'];
const DESTINATIONS: Department[] = ['Recursos Humanos', 'Administrativo', 'Financeiro'];
const field = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-yellow-500 focus:ring-2 focus:ring-yellow-100 disabled:bg-gray-100';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFD400] px-4 py-2.5 text-sm font-extrabold text-[#15191D] hover:bg-yellow-300 disabled:opacity-50 cursor-pointer';
const closed = (r: InternalRequest) => ['Concluída', 'Cancelada'].includes(r.status);
const date = (value: string) => Number.isNaN(Date.parse(value)) ? value : new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
function canHandle(u: Employee, r: InternalRequest) {
  return u.accessLevel === 'ADMINISTRADOR' || u.accessProfile === 'RH' || (u.accessProfile === 'FINANCEIRO' && r.targetDepartment === 'Financeiro');
}
function sla(r: InternalRequest) {
  if (closed(r)) return { text: r.status === 'Concluída' ? 'Atendimento concluído' : 'Protocolo cancelado', color: 'bg-gray-100 text-gray-600' };
  const hours = Math.ceil((Date.parse(r.currentDueAtIso) - Date.now()) / 3600000);
  return hours < 0 ? { text: `Prazo vencido há ${Math.abs(hours)}h`, color: 'bg-red-50 text-red-700' } : { text: hours === 0 ? 'Vence nesta hora' : `Restam ${hours}h`, color: hours <= 8 ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700' };
}
function statusColor(status: RequestStatus) {
  return status === 'Concluída' ? 'bg-emerald-50 text-emerald-700' : status === 'Cancelada' ? 'bg-gray-100 text-gray-600' : status === 'Aberta' ? 'bg-yellow-50 text-yellow-800' : 'bg-blue-50 text-blue-700';
}
async function readFile(file: File | null) {
  if (!file) return undefined;
  if (file.size > 5 * 1024 * 1024) throw Error('Escolha um arquivo de até 5 MB.');
  if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) throw Error('Envie PDF, PNG ou JPEG.');
  const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(Error('Não foi possível ler o arquivo.')); reader.readAsDataURL(file); });
  return { name: file.name, dataUrl };
}

export function SharedRequestsView({ currentUser, initialOpenRequestModal, onClearInitialModal, economicMode = true }: { currentUser: Employee; initialOpenRequestModal?: boolean; onClearInitialModal?: () => void; economicMode?: boolean }) {
  const [handlers,setHandlers]=useState<{id:string;name:string}[]>([]);
  const [assignee,setAssignee]=useState('');
  const [rows, setRows] = useState<InternalRequest[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [success, setSuccess] = useState('');
  const [notices, setNotices] = useState(0), [search, setSearch] = useState(''), [status, setStatus] = useState('Todas'), [department, setDepartment] = useState('Todos');
  const [routing, setRouting] = useState<{rhActive:number;financeActive:number} | null>(null);
  const [scope, setScope] = useState('Todas'), [page, setPage] = useState(1), [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(Boolean(initialOpenRequestModal)), [busy, setBusy] = useState(false);
  const [subject, setSubject] = useState(''), [description, setDescription] = useState(''), [destination, setDestination] = useState<Department>('Recursos Humanos');
  const [priority, setPriority] = useState('Média'), [file, setFile] = useState<File | null>(null), [responseFile, setResponseFile] = useState<File | null>(null);
  const [note, setNote] = useState(''), [justification, setJustification] = useState('');
  const [confirmDeleteRequest, setConfirmDeleteRequest] = useState<InternalRequest | null>(null);
  const submissionKey = useRef(newRequestKey()), inFlight = useRef(false);
  const actionKey = useRef(newRequestKey());
  const responseFileInput = useRef<HTMLInputElement>(null);
  const {id:notificationRecordId,revision:notificationRevision}=useNotificationRecord();
  useEffect(()=>{if(notificationRecordId&&rows.some(r=>r.id===notificationRecordId))setSelectedId(notificationRecordId);},[notificationRecordId,notificationRevision,rows.length]);
 useGlobalLoading(loading && rows.length === 0);
  const selected = rows.find(r => r.id === selectedId);

  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await fetch('/api/requests', { headers: getAuthHeaders(), signal });
    const data = await r.json();
    if (!r.ok) throw Error(data.error || 'Não foi possível carregar a fila.');
    if (signal?.aborted) return;
    setRows(data.requests); setHandlers(data.handlers || []); setRouting(data.routing || null); setNotices(data.notifications.filter((n: { read: boolean }) => !n.read).length); setLoading(false);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const update = () => load(controller.signal).catch(e => { if (!controller.signal.aborted) { setError(e.message); setLoading(false); } });
    update();
    if (economicMode) return () => { controller.abort(); };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') update();
    }, 10000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [currentUser.id, load, economicMode]);
  useEffect(() => { if (initialOpenRequestModal) { setCreating(true); onClearInitialModal?.(); } }, [initialOpenRequestModal, onClearInitialModal]);

  const filtered = useMemo(() => rows.filter(r => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return (!q || [r.protocol, r.subject, r.description, r.requesterName, r.assignedToName || ''].some(v => v.toLocaleLowerCase('pt-BR').includes(q))) &&
      (department === 'Todos' || r.targetDepartment === department) &&
      (status === 'Todas' || (status === 'Em atendimento' ? ['Em análise', 'Em andamento'].includes(r.status) : status === 'Atrasadas' ? !closed(r) && Date.parse(r.currentDueAtIso) < Date.now() : r.status === status)) &&
      (scope === 'Todas' || (scope === 'Minhas' ? r.requesterId === currentUser.id : scope === 'Comigo' ? r.assignedToId === currentUser.id : canHandle(currentUser, r) && !r.assignedToId && !closed(r)));
  }), [rows, search, department, status, scope, currentUser]);
  const pages = Math.max(1, Math.ceil(filtered.length / 10)), activePage = Math.min(page, pages);
  const pageRows = filtered.slice((activePage - 1) * 10, activePage * 10);
  const completedOnTime = rows.filter(r => r.status === 'Concluída' && r.completedAtIso && Date.parse(r.completedAtIso) <= Date.parse(r.currentDueAtIso)).length;
  const stats = [
    { label: 'Novas', value: rows.filter(r => r.status === 'Aberta').length, icon: Inbox, color: 'text-amber-600' },
    { label: 'Em atendimento', value: rows.filter(r => ['Em análise','Em andamento'].includes(r.status)).length, icon: Inbox, color: 'text-blue-600' },
    { label: 'Prazo vencido', value: rows.filter(r => !closed(r) && Date.parse(r.currentDueAtIso) < Date.now()).length, icon: Clock3, color: 'text-red-600' },
    { label: 'Concluídas', value: rows.filter(r => r.status === 'Concluída').length, icon: CheckCircle2, color: 'text-emerald-600' },
    { label: 'Aguardando funcionário', value: rows.filter(r => r.status === 'Aguardando funcionário').length, icon: UserCheck, color: 'text-amber-600' },
  ];

  async function action(id: string, name: string, body: Record<string, unknown> = {}) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      const r = await fetch(`/api/requests/${id}/${name}`, { method: 'POST', headers: getAuthHeaders({ 'X-Idempotency-Key': actionKey.current }), body: JSON.stringify(body) });
      const data = await r.json(); if (!r.ok) throw Error(data.error || 'Não foi possível salvar.');
      await load();
      window.dispatchEvent(new Event('rodovar:workspace-updated'));
      actionKey.current = newRequestKey();
      if (name === 'response') { setNote(''); setResponseFile(null); if (responseFileInput.current) responseFileInput.current.value = ''; }
      if (name === 'extend' || name === 'escalate') setJustification('');
      if (name !== 'read') setSuccess('Atualização salva no protocolo.');
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function download(r: InternalRequest, attachment: RequestAttachment) {
    try {
      const response = await fetch(`/api/requests/${r.id}/attachments/${attachment.id}`, { headers: getAuthHeaders() });
      if (!response.ok) throw Error('Arquivo indisponível ou acesso negado.');
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a'); link.href = url; link.download = attachment.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
  }
  async function deleteRequest(r: InternalRequest) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      const resp = await fetch(`/api/requests/${r.id}`, { method: 'DELETE', headers: getAuthHeaders() });
      const data = await resp.json(); if (!resp.ok) throw Error(data.error || 'Não foi possível excluir a solicitação.');
      setConfirmDeleteRequest(null);
      if (selectedId === r.id) setSelectedId(null);
      await load();
      window.dispatchEvent(new Event('rodovar:workspace-updated'));
      setSuccess(`Solicitação ${r.protocol} excluída.`);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const tileFilter = ['Aberta', 'Em atendimento', 'Atrasadas', 'Concluída', 'Aguardando funcionário'];
  const tileTone = ['#f59e0b', '#2563eb', '#dc2626', '#059669', '#d97706'];
  const isHandler = currentUser.accessLevel === 'ADMINISTRADOR' || currentUser.accessProfile === 'RH' || currentUser.accessProfile === 'FINANCEIRO';
  const heading = currentUser.accessProfile === 'RH' ? 'Atendimento do RH' : currentUser.accessLevel === 'ADMINISTRADOR' ? 'Supervisão dos chamados' : isHandler ? 'Fila do Financeiro' : 'Meus chamados';
  const scopes: [string, string][] = [['Todas', 'Todos'], ['Minhas', 'Que abri'], ...(isHandler ? [['Comigo', 'Comigo'], ['Fila', 'Disponíveis']] as [string, string][] : [])];
  const openDetail = (r: InternalRequest) => { setSelectedId(r.id); setNote(''); setJustification(''); setError(''); void action(r.id, 'read'); };
  const canDelete = (r: InternalRequest) => r.requesterId === currentUser.id || canHandle(currentUser, r);
  const mine = (actor: string) => actor.trim().toLocaleLowerCase('pt-BR') === currentUser.name.trim().toLocaleLowerCase('pt-BR');

  return <section className="csi-premium space-y-4 text-[#15191D]">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#15191D] text-[#FFD400]"><LifeBuoy className="h-5 w-5" /></span>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-gray-400">Chamados internos</p>
          <h2 className="csi-title">{heading}</h2>
        </div>
        {notices > 0 && <span className="ml-1 rounded-full bg-[#FFD400] px-2.5 py-1 text-[11px] font-extrabold text-[#15191D]">{notices} {notices === 1 ? 'novidade' : 'novidades'}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} onClick={() => load().catch(e => setError(e.message))} aria-label="Atualizar chamados"><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">Atualizar</span></button>
        <button type="button" className={primary} onClick={() => { setCreating(true); setError(''); }}><Plus className="h-4 w-4" />Novo chamado</button>
      </div>
    </header>

    {error && !selected && !creating && <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{error}</span><button type="button" onClick={() => setError('')} aria-label="Fechar erro"><X className="h-4 w-4" /></button></div>}
    {success && !selected && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" />{success}</span><button type="button" onClick={() => setSuccess('')} aria-label="Fechar aviso"><X className="h-4 w-4" /></button></div>}
    {currentUser.accessLevel === 'ADMINISTRADOR' && routing && (routing.rhActive < 2 || routing.financeActive < 1) && <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Ativação da equipe pendente.</strong> RH: {routing.rhActive}/2 responsáveis ativas. Financeiro: {routing.financeActive} responsável ativo. Os protocolos permanecem na fila; as notificações dependem da ativação das contas.</span></p>}

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {stats.map(({ label, value, icon: Icon }, i) => {
        const on = status === tileFilter[i];
        return <button key={label} type="button" aria-pressed={on} onClick={() => { setStatus(on ? 'Todas' : tileFilter[i]); setPage(1); }} className={`csi-kpi relative overflow-hidden rounded-2xl border bg-white p-4 text-left transition cursor-pointer ${on ? 'border-[#15191D] ring-2 ring-[#15191D]' : 'border-gray-200 hover:border-gray-400'}`}>
          <span className="absolute inset-y-0 left-0 w-1" style={{ background: tileTone[i] }} aria-hidden="true" />
          <span className="flex items-center justify-between"><span className="text-xs font-bold text-gray-500">{label}</span><Icon className="h-5 w-5" style={{ color: tileTone[i] }} /></span>
          <strong className="mt-1 block text-3xl font-black tabular-nums">{value}</strong>
          <span className="text-[11px] font-semibold text-gray-400">{on ? 'Filtro ativo · toque para limpar' : 'Toque para filtrar'}</span>
        </button>;
      })}
    </div>

    <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1"><span className="sr-only">Buscar protocolo, assunto ou pessoa</span><Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" /><input className={`${field} pl-9`} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Buscar protocolo, assunto ou pessoa..." /></label>
        <label><span className="sr-only">Filtrar por setor</span><select className={field} value={department} onChange={e => { setDepartment(e.target.value); setPage(1); }}><option value="Todos">Todos os setores</option>{[...new Set([...DESTINATIONS, ...rows.map(r => r.targetDepartment)])].map(d => <option key={d}>{d}</option>)}</select></label>
        <div className="inline-flex rounded-xl bg-gray-100 p-1" role="group" aria-label="Filtrar por responsabilidade">
          {scopes.map(([v, t]) => <button key={v} type="button" aria-pressed={scope === v} onClick={() => { setScope(v); setPage(1); }} className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${scope === v ? 'bg-white text-[#15191D] shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>{t}</button>)}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Filtrar por situação">{['Todas', 'Aberta', 'Em análise', 'Em andamento', 'Aguardando funcionário', 'Atrasadas', 'Concluída', 'Cancelada'].map(s => <button type="button" key={s} aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${status === s ? 'bg-[#15191D] text-[#FFD400]' : 'bg-gray-50 text-gray-600 ring-1 ring-gray-200 hover:bg-gray-100'}`}>{s}</button>)}</div>
    </div>

    {loading ? <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white p-12 text-gray-500"><Loader2 className="h-5 w-5 animate-spin" />Carregando chamados...</div>
      : pageRows.length === 0 ? <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-12 text-center"><span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100"><Inbox className="h-7 w-7 text-gray-400" /></span><h3 className="text-base font-extrabold">{rows.length ? 'Nenhum chamado com estes filtros' : 'Nenhum chamado ainda'}</h3><p className="mx-auto mt-1 max-w-md text-sm text-gray-500">{rows.length ? 'Ajuste a busca ou os filtros para ver outros protocolos.' : 'Precisa de um documento, uma resposta do RH ou do Financeiro? Abra um chamado e acompanhe por aqui.'}</p><button type="button" className={`${primary} mt-4`} onClick={() => { setCreating(true); setError(''); }}><Plus className="h-4 w-4" />Abrir chamado</button></div>
      : <div className="space-y-2.5">{pageRows.map(r => {
        const due = sla(r), tone = statusTone(r);
        return <article key={r.id} className="csi-card group relative overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: tone }} aria-hidden="true" />
          <div className="flex flex-col gap-4 py-4 pl-6 pr-4 lg:flex-row lg:items-center">
            <button type="button" className="min-w-0 flex-1 cursor-pointer space-y-1.5 text-left" onClick={() => openDetail(r)}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#15191D] px-2 py-0.5 font-mono text-[11px] font-bold text-[#FFD400]">{r.protocol}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${statusColor(r.status)}`}>{r.status}</span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${due.color}`}><Clock3 className="h-3 w-3" />{due.text}</span>
                {(r.priority === 'Urgente' || r.priority === 'Alta') && <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${r.priority === 'Urgente' ? 'bg-red-600 text-white' : 'bg-orange-100 text-orange-800'}`}><Flag className="h-3 w-3" />{r.priority}</span>}
              </span>
              <span className="block text-[15px] font-extrabold leading-snug group-hover:underline">{r.subject}</span>
              <span className="line-clamp-1 block text-xs text-gray-500">{r.description}</span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-gray-500">
                <span className="inline-flex items-center gap-1.5"><Avatar name={r.requesterName} />{r.requesterName}</span>
                <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" />{r.targetDepartment}</span>
                <span className="inline-flex items-center gap-1"><UserCheck className="h-3.5 w-3.5" />{r.assignedToName || (closed(r) ? 'Sem responsável registrado' : 'Aguardando responsável')}</span>
                <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />{date(r.createdAtIso)}</span>
                {(r.attachments?.length || 0) > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />{r.attachments?.length}</span>}
                {r.history.some(h => h.note) && <span className="inline-flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{r.history.filter(h => h.note).length}</span>}
              </span>
              {!closed(r) && <span className="mt-1 block h-1 w-full max-w-md overflow-hidden rounded-full bg-gray-100"><span className="block h-full rounded-full" style={{ width: `${slaPct(r)}%`, background: slaPct(r) >= 100 ? '#dc2626' : slaPct(r) >= 75 ? '#f59e0b' : '#16a34a' }} /></span>}
            </button>
            <div className="flex shrink-0 flex-wrap gap-2">
              {canHandle(currentUser, r) && !r.assignedToId && !closed(r) && <button type="button" disabled={busy} className={primary} onClick={() => action(r.id, 'claim')}><UserCheck className="h-4 w-4" />Assumir</button>}
              <button type="button" className={secondary} onClick={() => openDetail(r)}>Abrir<ArrowRight className="h-3.5 w-3.5" /></button>
              {canDelete(r) && <button type="button" disabled={busy} aria-label={`Excluir ${r.protocol}`} className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 hover:bg-rose-100 cursor-pointer" onClick={() => setConfirmDeleteRequest(r)}><Trash2 className="h-4 w-4" /></button>}
            </div>
          </div>
        </article>;
      })}</div>}

    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-gray-500"><span>{filtered.length} {filtered.length === 1 ? 'chamado' : 'chamados'} · Página {activePage} de {pages}{completedOnTime > 0 ? ` · ${completedOnTime} concluídos no prazo` : ''}</span><div className="flex gap-2"><button type="button" className={secondary} disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}>Anterior</button><button type="button" className={secondary} disabled={activePage >= pages} onClick={() => setPage(activePage + 1)}>Próxima</button></div></div>
    <p className="flex items-center gap-1.5 text-[11px] text-gray-400"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Você visualiza apenas os protocolos autorizados ao seu perfil.</p>

    <CorporateModal isOpen={creating} onClose={() => { if (!busy) setCreating(false); }} title="Abrir novo chamado" subtitle="Escolha o setor e o tipo; o protocolo e o prazo (48h) são gerados no envio." maxWidth="2xl" isLoading={busy} footer={<><button type="button" className={secondary} disabled={busy} onClick={() => setCreating(false)}>Cancelar</button><button type="submit" form="new-csi-request" disabled={busy} className={primary}>{busy ? 'Enviando...' : 'Gerar protocolo'}</button></>}>
      <form id="new-csi-request" className="space-y-4" onSubmit={async e => {
        e.preventDefault(); if (inFlight.current) return; inFlight.current = true; setBusy(true); setError('');
        try {
          const attachment = await readFile(file);
          const r = await fetch('/api/requests', { method: 'POST', headers: getAuthHeaders({ 'X-Idempotency-Key': submissionKey.current }), body: JSON.stringify({ subject, description, targetDepartment: destination, priority, attachment }) });
          const d = await r.json(); if (!r.ok) throw Error(d.error || 'Falha ao criar protocolo.');
          await load();
          window.dispatchEvent(new Event('rodovar:workspace-updated'));
          setCreating(false); setSubject(''); setDescription(''); setPriority('Média'); setFile(null); submissionKey.current = newRequestKey(); setSuccess(`Chamado ${d.request.protocol} registrado com sucesso.`);
        } catch (e) { setError((e as Error).message); } finally { inFlight.current = false; setBusy(false); }
      }}>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <RequestAreaPicker value={destination} onChange={setDestination} />
        <RequestTemplateChips area={destination} onPick={(t) => { setSubject(t.subject); setDescription(t.description); }} />
        <RequestPriorityPicker value={priority} onChange={setPriority} />
        <label className="block space-y-1 text-xs font-bold text-gray-600"><span>Assunto *</span><input required maxLength={200} className={field} value={subject} onChange={e => setSubject(e.target.value)} placeholder="Ex.: Solicitação de declaração de vínculo" /></label>
        <label className="block space-y-1 text-xs font-bold text-gray-600"><span>Descrição detalhada *</span><textarea required rows={5} maxLength={3000} className={field} value={description} onChange={e => setDescription(e.target.value)} placeholder="Descreva o que precisa e inclua as informações necessárias ao atendimento." /></label>
        <label className="block space-y-2 rounded-xl border border-dashed border-gray-300 p-4 text-xs font-bold text-gray-600"><span className="flex items-center gap-2"><Paperclip className="h-4 w-4" />Anexo opcional · PDF, PNG ou JPEG · Até 5 MB</span><input type="file" accept="application/pdf,image/png,image/jpeg" onChange={e => setFile(e.target.files?.[0] || null)} className="block w-full text-xs" />{file && <span className="block font-normal">{file.name}</span>}</label>
      </form>
    </CorporateModal>

    <CorporateModal isOpen={!!selected} onClose={() => setSelectedId(null)} title={selected ? `${selected.protocol} · ${selected.subject}` : 'Protocolo'} subtitle={selected ? `${selected.targetDepartment} · aberto por ${selected.requesterName} em ${date(selected.createdAtIso)}` : undefined} maxWidth="3xl" footer={<>{selected && canDelete(selected) && <button type="button" disabled={busy} className="mr-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer" onClick={() => setConfirmDeleteRequest(selected)}><Trash2 className="h-3.5 w-3.5" />Excluir</button>}{selected && <button type="button" className={secondary} onClick={() => printRequestCsiReceipt(selected, currentUser)}><FileText className="h-3.5 w-3.5" />Comprovante</button>}<button type="button" className={secondary} onClick={() => setSelectedId(null)}>Fechar</button></>}>
      {selected && (() => {
        const due = sla(selected), step = flowStep(selected), owner = selected.assignedToId === currentUser.id && canHandle(currentUser, selected) && !closed(selected);
        return <div className="csi-detail space-y-5 text-sm">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
          {success && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-700">{success}</p>}

          <ol className="csi-flow" aria-label="Andamento do chamado">
            {FLOW.map((label, i) => <li key={label} className={i < step ? 'is-done' : i === step ? (selected.status === 'Cancelada' ? 'is-cancel' : 'is-now') : ''} aria-current={i === step ? 'step' : undefined}><span>{i < step ? '✓' : i + 1}</span>{i === FLOW.length - 1 && selected.status === 'Cancelada' ? 'Cancelada' : label}</li>)}
          </ol>

          <div className="grid gap-2 sm:grid-cols-3">
            <Info label="Responsável" value={selected.assignedToName || (closed(selected) ? 'Não registrado' : 'Aguardando')} />
            <Info label="Prioridade" value={selected.priority} />
            <Info label="Prazo" value={date(selected.currentDueAtIso)} hint={due.text} hintClass={due.color} />
          </div>

          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <h3 className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-gray-400">Pedido</h3>
            <p className="whitespace-pre-wrap leading-relaxed text-gray-800">{selected.description}</p>
            <div className="mt-3 flex flex-wrap gap-2">{selected.attachments?.length ? selected.attachments.map(a => <button type="button" key={a.id} className={secondary} onClick={() => download(selected, a)}><Download className="h-3.5 w-3.5" />{a.name} · {Math.ceil(a.size / 1024)} KB</button>) : <span className="text-xs text-gray-400">{selected.attachmentName ? `Registro antigo: ${selected.attachmentName} (arquivo não incluído no pacote original).` : 'Sem anexos.'}</span>}</div>
          </section>

          {(canHandle(currentUser, selected) && !closed(selected)) && <section className="csi-assignment flex-col items-stretch">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">Atendimento</h3>
            <div className="flex flex-wrap items-end gap-2">
              {!selected.assignedToId && <button type="button" disabled={busy} className={primary} onClick={() => action(selected.id, 'claim')}><UserCheck className="h-4 w-4" />Assumir atendimento</button>}
              {(currentUser.accessProfile === 'RH' || currentUser.accessLevel === 'ADMINISTRADOR') && handlers.length > 0 && <><label className="min-w-48 flex-1"><span className="sr-only">Responsável</span><select className={field} value={assignee} onChange={e => setAssignee(e.target.value)}><option value="">Atribuir a…</option>{handlers.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label><button type="button" className={secondary} disabled={busy || !assignee} onClick={() => action(selected.id, 'assign', { assignedToId: assignee })}><UserPlus className="h-3.5 w-3.5" />Atribuir</button></>}
            </div>
            {owner && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atualizar situação">{STATUSES.map(s => <button key={s} type="button" disabled={busy || selected.status === s} aria-pressed={selected.status === s} onClick={() => action(selected.id, 'status', { status: s })} className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition cursor-pointer disabled:cursor-default ${selected.status === s ? 'bg-[#15191D] text-[#FFD400]' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-gray-400'}`}>{s}</button>)}</div>}
          </section>}

          <section className="csi-conversation space-y-3">
            <h3 className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-gray-400"><MessageSquare className="h-4 w-4" />Conversa e histórico</h3>
            <div className="space-y-2">{selected.history.map(h => h.note
              ? <div key={h.id} className={`csi-msg ${mine(h.actorName) ? 'is-mine' : ''}`}><div className="csi-bubble"><div className="flex flex-wrap items-center justify-between gap-2 text-[11px]"><strong>{h.actorName}</strong><time>{date(h.timestamp)}</time></div><p className="mt-1 whitespace-pre-wrap">{h.note}</p>{h.action && !/resposta/i.test(h.action) && <p className="mt-1 text-[10px] font-bold uppercase tracking-wide opacity-60">{h.action}</p>}</div></div>
              : <p key={h.id} className="csi-event"><span>{h.action}</span> · {h.actorName} · {date(h.timestamp)}</p>)}</div>
          </section>

          {!closed(selected) && (selected.requesterId === currentUser.id || selected.assignedToId === currentUser.id) && <form className="csi-composer" onSubmit={async e => { e.preventDefault(); try { const attachment = await readFile(responseFile); await action(selected.id, 'response', { note, attachment }); } catch (e) { setError((e as Error).message); } }}>
            <label className="block"><span className="sr-only">Escrever resposta</span><textarea required rows={3} maxLength={3000} className={field} value={note} onChange={e => setNote(e.target.value)} placeholder="Escreva uma resposta..." /></label>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-gray-600"><Paperclip className="h-4 w-4" />{responseFile ? responseFile.name : 'Anexar (PDF, PNG, JPEG até 5 MB)'}<input ref={responseFileInput} type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg" onChange={e => setResponseFile(e.target.files?.[0] || null)} /></label>
              <button type="submit" className={primary} disabled={busy || !note.trim()}><Send className="h-4 w-4" />{busy ? 'Enviando...' : 'Enviar'}</button>
            </div>
          </form>}

          {owner && <details className="rounded-xl border border-gray-200 bg-white p-4"><summary className="cursor-pointer text-xs font-extrabold text-gray-600">Prorrogar prazo ou pedir revisão administrativa</summary><div className="mt-3 space-y-3"><label className="block space-y-1 text-xs font-bold text-gray-600"><span>Justificativa (mínimo 5 caracteres)</span><textarea className={field} rows={2} value={justification} onChange={e => setJustification(e.target.value)} maxLength={3000} /></label><div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy || justification.trim().length < 5} onClick={() => action(selected.id, 'extend', { hours: 24, note: justification })}>Prorrogar em 24h</button><button type="button" className={secondary} disabled={busy || selected.escalatedToDiretoria || justification.trim().length < 5} onClick={() => action(selected.id, 'escalate', { note: justification })}>{selected.escalatedToDiretoria ? 'Revisão já solicitada' : 'Solicitar revisão administrativa'}</button></div><p className="text-[11px] text-gray-500">O prazo original ({date(selected.originalDueAtIso)}) e o histórico são preservados.</p></div></details>}
        </div>;
      })()}
    </CorporateModal>

    <CorporateModal isOpen={!!confirmDeleteRequest} onClose={() => !busy && setConfirmDeleteRequest(null)} title={confirmDeleteRequest ? `Excluir ${confirmDeleteRequest.protocol}?` : 'Confirmar exclusão'} maxWidth="md" footer={<><button type="button" className={secondary} disabled={busy} onClick={() => setConfirmDeleteRequest(null)}>Cancelar</button><button type="button" disabled={busy || !confirmDeleteRequest} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer" onClick={() => confirmDeleteRequest && void deleteRequest(confirmDeleteRequest)}>{busy ? 'Excluindo...' : 'Confirmar exclusão'}</button></>}>
      {confirmDeleteRequest && <p className="text-sm text-gray-600">O chamado <strong>{confirmDeleteRequest.protocol} — {confirmDeleteRequest.subject}</strong> e seus anexos serão removidos permanentemente.</p>}
    </CorporateModal>
  </section>;
}

const FLOW = ['Aberta', 'Em análise', 'Em andamento', 'Concluída'];
function flowStep(r: InternalRequest) {
  if (r.status === 'Concluída' || r.status === 'Cancelada') return FLOW.length - 1;
  if (r.status === 'Aguardando funcionário') return 2;
  return Math.max(0, FLOW.indexOf(r.status));
}
function statusTone(r: InternalRequest) {
  if (r.status === 'Concluída') return '#059669';
  if (r.status === 'Cancelada') return '#94a3b8';
  if (Date.parse(r.currentDueAtIso) < Date.now()) return '#dc2626';
  if (r.status === 'Aberta') return '#f59e0b';
  if (r.status === 'Aguardando funcionário') return '#d97706';
  return '#2563eb';
}
function slaPct(r: InternalRequest) {
  const start = Date.parse(r.createdAtIso), end = Date.parse(r.currentDueAtIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.max(2, Math.min(100, Math.round(((Date.now() - start) / (end - start)) * 100)));
}
function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
  return <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#15191D] text-[9px] font-extrabold text-[#FFD400]" aria-hidden="true">{initials || '?'}</span>;
}
function Info({ label, value, hint, hintClass }: { label: string; value: string; hint?: string; hintClass?: string }) {
  return <div className="rounded-xl border border-gray-200 bg-white p-3"><span className="block text-[10px] font-extrabold uppercase tracking-wider text-gray-400">{label}</span><strong className="mt-0.5 block text-sm">{value}</strong>{hint && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${hintClass}`}>{hint}</span>}</div>;
}
