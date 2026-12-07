import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { searchEmployees, useEmployeesMeta } from '../lib/employeeDirectory';
import { ArrowLeft, MessageSquarePlus, Search, MessagesSquare, Lock, X, Truck, PanelRightOpen, Trash2 } from 'lucide-react';
import type { Employee } from '../types';
import { ChatFreightCard, DirectMessageBox } from './DirectMessageBox';
import {
  apiDmConversations,
  apiDmDeleteConversation,
  type ChatFreightSummaryDto,
  type DirectConversationDto,
} from '../lib/serverApi';
import {
  extractFreightProtocols,
  freightSectionFor,
  getCachedFreight,
  subscribeFreightCache,
} from '../lib/chatFreights';
import { OPEN_CONVERSATION_EVENT, OPEN_CONVERSATION_STORAGE_KEY } from '../lib/collaboratorProfileEvents';
import './MensagensView.css';
import { stickerPreview } from '../lib/rodovarStickers';

const DEFAULT_AVATAR = '/assets/default-avatar.png';
const POLL_MS = 8000;

function Avatar({ src, size = 48 }: { src?: string; size?: number }) {
  return (
    <img
      className="msg-avatar"
      style={{ width: size, height: size }}
      src={src || DEFAULT_AVATAR}
      alt=""
      loading="lazy"
      onError={(e) => {
        if (!e.currentTarget.src.endsWith(DEFAULT_AVATAR)) e.currentTarget.src = DEFAULT_AVATAR;
      }}
    />
  );
}

function shortTime(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min`;
  if (d.toDateString() === new Date().toDateString())
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (diff < 7 * 86_400_000) return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Página Mensagens: conversas diretas entre colaboradores, com fretes citados em destaque. */
export function MensagensView({
  employees,
  currentUser,
  onUnreadChange,
}: {
  employees: Employee[];
  currentUser: Employee;
  onUnreadChange?: () => void;
}) {
  const [conversations, setConversations] = useState<DirectConversationDto[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<'todas' | 'nao-lidas'>('todas');
  const [picking, setPicking] = useState(false);
  const [pickQuery, setPickQuery] = useState('');
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [threadProtocols, setThreadProtocols] = useState<string[]>([]);
  const [, setCacheTick] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');

  useEffect(() => subscribeFreightCache(() => setCacheTick((n) => n + 1)), []);

  const refresh = useCallback(async () => {
    const list = await apiDmConversations();
    setConversations(list);
  }, []);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void refresh(), POLL_MS);
    return () => window.clearInterval(t);
  }, [refresh]);

  // Abrir conversa pedida por outra tela (perfil, paleta de comandos)
  useEffect(() => {
    const open = (id: string | null) => {
      if (!id || id === currentUser.id) return;
      setActiveId(id);
      try {
        sessionStorage.removeItem(OPEN_CONVERSATION_STORAGE_KEY);
      } catch {
        /* sem storage */
      }
    };
    try {
      open(sessionStorage.getItem(OPEN_CONVERSATION_STORAGE_KEY));
    } catch {
      /* sem storage */
    }
    const handler = (ev: Event) => open(String((ev as CustomEvent).detail || ''));
    window.addEventListener(OPEN_CONVERSATION_EVENT, handler);
    return () => window.removeEventListener(OPEN_CONVERSATION_EVENT, handler);
  }, [currentUser.id]);

  // Ao trocar de conversa, limpa busca e painel
  useEffect(() => {
    setThreadSearch('');
    setThreadSearchOpen(false);
    setThreadProtocols([]);
  }, [activeId]);

  // Empresas grandes: o app tem só parte da lista; quem foi escolhido pela busca no servidor fica guardado aqui
  const meta = useEmployeesMeta();
  const [extraPeople, setExtraPeople] = useState<Employee[]>([]);
  const [remotePick, setRemotePick] = useState<Employee[]>([]);
  const [remotePickLoading, setRemotePickLoading] = useState(false);
  useEffect(() => {
    if (!picking || !meta.truncated) return;
    const ctrl = new AbortController();
    setRemotePickLoading(true);
    const timer = window.setTimeout(() => {
      searchEmployees({ q: pickQuery.trim(), limit: 50, signal: ctrl.signal })
        .then((r) => setRemotePick(r.employees))
        .catch(() => undefined)
        .finally(() => setRemotePickLoading(false));
    }, 250);
    return () => { ctrl.abort(); window.clearTimeout(timer); };
  }, [picking, pickQuery, meta.truncated]);
  const activeEmployee = useMemo(
    () =>
      employees.find((e) => e.id === activeId) ||
      extraPeople.find((e) => e.id === activeId) ||
      ((conversations || []).find((c) => c.other.id === activeId)?.other as unknown as Employee | undefined) ||
      null,
    [employees, extraPeople, conversations, activeId]
  );
  const totalUnread = (conversations || []).reduce((n, c) => n + c.unread, 0);

  const visibleConversations = useMemo(() => {
    const q = norm(filter.trim());
    return (conversations || []).filter(
      (c) =>
        (tab === 'todas' || c.unread > 0) &&
        (!q || norm(`${c.other.name} ${c.other.department} ${c.other.roleTitle} ${c.lastMessage?.text || ''}`).includes(q))
    );
  }, [conversations, filter, tab]);

  const pickList = useMemo(() => {
    const q = norm(pickQuery.trim());
    if (meta.truncated) return remotePick.filter((e) => e.id !== currentUser.id && e.active !== false);
    return employees
      .filter(
        (e) =>
          e.id !== currentUser.id &&
          e.active !== false &&
          (!q || norm(`${e.name} ${e.roleTitle} ${e.department}`).includes(q))
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, 200);
  }, [employees, currentUser.id, pickQuery, meta.truncated, remotePick]);

  const startWith = (emp: Employee) => {
    if (!employees.some((e) => e.id === emp.id)) setExtraPeople((prev) => (prev.some((p) => p.id === emp.id) ? prev : [...prev, emp]));
    setPicking(false);
    setPickQuery('');
    setActiveId(emp.id);
  };

  const clearConversation = async () => {
    if (!activeEmployee) return;
    setClearing(true);
    setClearError('');
    const res = await apiDmDeleteConversation(activeEmployee.id);
    setClearing(false);
    if (!res.ok) {
      setClearError(res.error || 'Não foi possível excluir a conversa. Tente de novo.');
      return;
    }
    setConfirmClear(false);
    setPanelOpen(false);
    setActiveId(null);
    void refresh();
    onUnreadChange?.();
  };

  const openFreight = (f: ChatFreightSummaryDto) => {
    const section = freightSectionFor(currentUser, f);
    if (!section) return;
    window.dispatchEvent(
      new CustomEvent('rodovar:workspace-navigate', { detail: { section, recordId: f.id } })
    );
  };

  const threadFreights = threadProtocols
    .map((p) => getCachedFreight(p))
    .filter((f): f is ChatFreightSummaryDto => Boolean(f));

  return (
    <section className={'msg-page' + (activeEmployee ? ' has-active' : '') + (panelOpen && activeEmployee ? ' has-panel' : '')}>
      {/* Coluna de conversas */}
      <aside className="msg-sidebar" aria-label="Conversas">
        <header className="msg-sidebar-head">
          <div>
            <h1>Mensagens</h1>
            <p>
              {totalUnread > 0
                ? `${totalUnread} não lida${totalUnread > 1 ? 's' : ''}`
                : 'Conversas com a equipe RODOVAR'}
            </p>
          </div>
          <button
            type="button"
            className="msg-icon-btn msg-icon-btn--dark"
            onClick={() => setPicking(true)}
            aria-label="Nova mensagem"
            title="Nova mensagem"
          >
            <MessageSquarePlus size={19} />
          </button>
        </header>
        <label className="msg-search">
          <Search size={16} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Pesquisar pessoa ou mensagem"
            aria-label="Pesquisar nas conversas"
          />
          {filter && (
            <button type="button" className="msg-clear" onClick={() => setFilter('')} aria-label="Limpar pesquisa">
              <X size={14} />
            </button>
          )}
        </label>
        <div className="msg-tabs" role="tablist" aria-label="Filtrar conversas">
          <button type="button" role="tab" aria-selected={tab === 'todas'} className={tab === 'todas' ? 'is-on' : ''} onClick={() => setTab('todas')}>
            Todas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'nao-lidas'}
            className={tab === 'nao-lidas' ? 'is-on' : ''}
            onClick={() => setTab('nao-lidas')}
          >
            Não lidas{totalUnread > 0 ? ` (${totalUnread})` : ''}
          </button>
        </div>

        <div className="msg-list">
          {conversations === null &&
            Array.from({ length: 5 }).map((_, i) => <div key={i} className="msg-row msg-row--skeleton" />)}
          {conversations !== null && visibleConversations.length === 0 && (
            <div className="msg-list-empty">
              <MessagesSquare size={34} />
              <p>
                {filter
                  ? 'Nenhuma conversa encontrada.'
                  : tab === 'nao-lidas'
                  ? 'Tudo lido por aqui.'
                  : 'Você ainda não tem conversas.'}
              </p>
              {!filter && tab === 'todas' && (
                <button type="button" className="msg-primary" onClick={() => setPicking(true)}>
                  Nova mensagem
                </button>
              )}
            </div>
          )}
          {visibleConversations.map((c) => {
            const emp = employees.find((e) => e.id === c.other.id);
            const mentionsFreight = c.lastMessage ? extractFreightProtocols(c.lastMessage.text).length > 0 : false;
            return (
              <button
                key={c.conversationId}
                type="button"
                className={'msg-row' + (c.other.id === activeId ? ' is-active' : '') + (c.unread ? ' is-unread' : '')}
                onClick={() => setActiveId(c.other.id)}
              >
                <Avatar src={emp?.avatar || c.other.avatar} />
                <span className="msg-row-main">
                  <span className="msg-row-top">
                    <strong>{c.other.name}</strong>
                    {c.lastMessage && <small>{shortTime(c.lastMessage.createdAtIso)}</small>}
                  </span>
                  <span className="msg-row-role">{c.other.roleTitle || 'Colaborador'} · {c.other.department}</span>
                  <span className="msg-row-bottom">
                    {mentionsFreight && <Truck size={13} className="msg-row-truck" aria-label="Cita frete" />}
                    <span className="msg-row-last">
                      {c.lastMessage ? `${c.lastMessage.fromMe ? 'Você: ' : ''}${stickerPreview(c.lastMessage.text)}` : 'Sem mensagens'}
                    </span>
                    {c.unread > 0 && <span className="msg-dot">{c.unread > 9 ? '9+' : c.unread}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Conversa aberta */}
      <main className="msg-main">
        {activeEmployee ? (
          <>
            <header className="msg-main-head">
              <button
                type="button"
                className="msg-icon-btn msg-back"
                onClick={() => {
                  setActiveId(null);
                  setPanelOpen(false);
                }}
                aria-label="Voltar para conversas"
              >
                <ArrowLeft size={20} />
              </button>
              <Avatar src={activeEmployee.avatar} size={42} />
              <div className="msg-main-who">
                <strong>{activeEmployee.name}</strong>
                <small>
                  {activeEmployee.roleTitle || 'Colaborador'} · {activeEmployee.department}
                </small>
              </div>
              <span className="msg-private">
                <Lock size={12} /> Conversa privada
              </span>
              <button
                type="button"
                className={'msg-icon-btn' + (threadSearchOpen ? ' is-on' : '')}
                onClick={() => {
                  setThreadSearchOpen((v) => !v);
                  if (threadSearchOpen) setThreadSearch('');
                }}
                aria-label="Buscar nesta conversa"
                title="Buscar nesta conversa"
              >
                <Search size={18} />
              </button>
              <button
                type="button"
                className={'msg-icon-btn msg-freights-btn' + (panelOpen ? ' is-on' : '')}
                onClick={() => setPanelOpen((v) => !v)}
                aria-label="Fretes desta conversa"
                title="Fretes desta conversa"
              >
                <PanelRightOpen size={18} />
                {threadFreights.length > 0 && <span className="msg-badge">{threadFreights.length}</span>}
              </button>
              <button
                type="button"
                className="msg-icon-btn msg-danger-btn"
                onClick={() => setConfirmClear(true)}
                aria-label="Excluir conversa"
                title="Excluir conversa"
              >
                <Trash2 size={18} />
              </button>
            </header>
            {threadSearchOpen && (
              <label className="msg-thread-search">
                <Search size={15} />
                <input
                  autoFocus
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder={`Buscar na conversa com ${activeEmployee.name.split(' ')[0]} (texto, protocolo, cliente…)`}
                  aria-label="Buscar na conversa"
                />
                {threadSearch && (
                  <button type="button" className="msg-clear" onClick={() => setThreadSearch('')} aria-label="Limpar busca">
                    <X size={14} />
                  </button>
                )}
              </label>
            )}
            <div className="msg-thread">
              <DirectMessageBox
                key={activeEmployee.id}
                other={activeEmployee}
                currentUser={currentUser}
                variant="page"
                searchTerm={threadSearch}
                onOpenFreight={openFreight}
                onFreightsChange={setThreadProtocols}
                onRead={() => {
                  void refresh();
                  onUnreadChange?.();
                }}
                onSent={() => void refresh()}
              />
            </div>
          </>
        ) : (
          <div className="msg-placeholder">
            <span className="msg-placeholder-icon">
              <MessagesSquare size={40} />
            </span>
            <h2>Suas mensagens</h2>
            <p>
              Converse com qualquer colaborador da RODOVAR e anexe fretes à conversa: cliente, rota, motorista e
              situação aparecem num cartão para todos identificarem na hora.
            </p>
            <button type="button" className="msg-primary" onClick={() => setPicking(true)}>
              Nova mensagem
            </button>
          </div>
        )}
      </main>

      {/* Painel: fretes citados nesta conversa */}
      {activeEmployee && panelOpen && (
        <aside className="msg-panel" aria-label="Fretes desta conversa">
          <header className="msg-panel-head">
            <div>
              <strong>Fretes da conversa</strong>
              <small>Citados nas mensagens com {activeEmployee.name.split(' ')[0]}</small>
            </div>
            <button type="button" className="msg-icon-btn" onClick={() => setPanelOpen(false)} aria-label="Fechar painel">
              <X size={18} />
            </button>
          </header>
          <div className="msg-panel-list">
            {threadFreights.length === 0 ? (
              <div className="msg-panel-empty">
                <Truck size={26} />
                <p>Nenhum frete citado ainda. Use o botão do caminhão na caixa de mensagem para anexar um frete.</p>
              </div>
            ) : (
              threadFreights.map((f) => <ChatFreightCard key={f.id} freight={f} onOpen={openFreight} />)
            )}
          </div>
        </aside>
      )}

      {/* Confirmar exclusão da conversa */}
      {confirmClear && activeEmployee && (
        <div className="msg-picker-backdrop" role="alertdialog" aria-modal="true" aria-label="Excluir conversa" onClick={() => !clearing && setConfirmClear(false)}>
          <div className="msg-confirm" onClick={(e) => e.stopPropagation()}>
            <span className="msg-confirm-icon">
              <Trash2 size={22} />
            </span>
            <strong>Excluir conversa com {activeEmployee.name.split(' ')[0]}?</strong>
            <p>
              As mensagens somem só para você. {activeEmployee.name.split(' ')[0]} continua vendo o histórico. Se
              chegar mensagem nova, a conversa volta a aparecer.
            </p>
            {clearError && <p className="msg-confirm-error">{clearError}</p>}
            <div className="msg-confirm-actions">
              <button type="button" className="msg-confirm-cancel" disabled={clearing} onClick={() => setConfirmClear(false)}>
                Cancelar
              </button>
              <button type="button" className="msg-confirm-danger" disabled={clearing} onClick={() => void clearConversation()}>
                {clearing ? 'Excluindo…' : 'Excluir conversa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nova mensagem: escolher colaborador */}
      {picking && (
        <div className="msg-picker-backdrop" role="dialog" aria-modal="true" aria-label="Nova mensagem" onClick={() => setPicking(false)}>
          <div className="msg-picker" onClick={(e) => e.stopPropagation()}>
            <header>
              <strong>Nova mensagem</strong>
              <button type="button" className="msg-icon-btn" onClick={() => setPicking(false)} aria-label="Fechar">
                <X size={18} />
              </button>
            </header>
            <label className="msg-search">
              <Search size={16} />
              <input
                autoFocus
                value={pickQuery}
                onChange={(e) => setPickQuery(e.target.value)}
                placeholder="Para: nome, cargo ou setor"
                aria-label="Buscar colaborador"
              />
            </label>
            <div className="msg-picker-list">
              {pickList.map((e) => (
                <button key={e.id} type="button" className="msg-row" onClick={() => startWith(e)}>
                  <Avatar src={e.avatar} size={40} />
                  <span className="msg-row-main">
                    <strong>{e.name}</strong>
                    <span className="msg-row-last">
                      {e.roleTitle || 'Colaborador'} · {e.department}
                    </span>
                  </span>
                </button>
              ))}
              {pickList.length === 0 && <p className="msg-list-empty">{remotePickLoading ? 'Buscando…' : 'Nenhum colaborador encontrado.'}</p>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
