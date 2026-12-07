import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Ban,
  Check,
  Download,
  FileText,
  Mic,
  Paperclip,
  Square,
  Trash2,
  CheckCheck,
  ExternalLink,
  Loader2,
  Lock,
  MapPin,
  MessageSquareText,
  Phone,
  Play,
  Search,
  Send,
  Smile,
  Truck,
  User,
  X,
} from 'lucide-react';
import type { Employee } from '../types';
import {
  apiChatSearchFreights,
  apiDmAttachmentBlobUrl,
  apiDmDeleteMessage,
  apiDmMarkRead,
  apiDmSend,
  apiDmThread,
  type ChatFreightSummaryDto,
  type DirectMessageDto,
} from '../lib/serverApi';
import {
  chatFreightStatus,
  extractFreightProtocols,
  formatIsoDateShort,
  getCachedFreight,
  rememberFreights,
  resolveFreightProtocols,
  splitByProtocols,
  subscribeFreightCache,
} from '../lib/chatFreights';
import './DirectMessageBox.css';
import { ImageLightbox, LinkPreviews, isInternalAnnouncementLink, splitLinks } from './chat/ChatPreviews';
import { QUICK_REPLY_GROUPS } from '../lib/chatQuickReplies';
import { RodovarSticker, StickerPicker } from './chat/RodovarStickers';
import { stickerOf, stickerToken, type StickerDef } from '../lib/rodovarStickers';

const POLL_MS = 5000;
const MAX_TEXT = 2000;
const GROUP_GAP_MS = 5 * 60_000;

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Hoje';
  if (same(d, yesterday)) return 'Ontem';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Hook: re-renderiza quando o cache de fretes do chat muda. */
function useFreightCacheVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => subscribeFreightCache(() => setV((n) => n + 1)), []);
  return v;
}

/** Cartão de frete citado numa mensagem (cliente, rota, motorista, situação). */
export function ChatFreightCard({
  freight,
  onOpen,
  compact = false,
}: {
  freight: ChatFreightSummaryDto;
  onOpen?: (f: ChatFreightSummaryDto) => void;
  compact?: boolean;
}) {
  const status = chatFreightStatus(freight);
  return (
    <div className={'chat-fcard' + (compact ? ' chat-fcard--compact' : '')}>
      <div className="chat-fcard-top">
        <span className="chat-fcard-proto">
          <Truck size={13} /> {freight.protocol}
        </span>
        <span className={`chat-fcard-status chat-tone-${status.tone}`}>{status.label}</span>
      </div>
      <strong className="chat-fcard-client">{freight.cliente || 'Cliente não informado'}</strong>
      <div className="chat-fcard-route">
        <MapPin size={12} />
        <span>
          {freight.origemCidadeUf || '—'} → {freight.destinoCidadeUf || '—'}
        </span>
      </div>
      {!compact && (
        <div className="chat-fcard-grid">
          <span>
            <User size={12} /> {freight.motoristaNome || 'Motorista a definir'}
            {freight.placaVeiculo ? ` · ${freight.placaVeiculo}` : ''}
          </span>
          {freight.motoristaTelefone && (
            <a href={`tel:${freight.motoristaTelefone.replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()}>
              <Phone size={12} /> {freight.motoristaTelefone}
            </a>
          )}
          {(freight.dataColetaIso || freight.dataEntregaPrevistaIso) && (
            <span>
              Coleta {formatIsoDateShort(freight.dataColetaIso) || '—'} · Entrega{' '}
              {formatIsoDateShort(freight.dataEntregaPrevistaIso) || '—'}
            </span>
          )}
          {freight.tipoCarga && <span>Carga: {freight.tipoCarga}</span>}
        </div>
      )}
      {onOpen && (
        <button type="button" className="chat-fcard-open" onClick={() => onOpen(freight)}>
          Abrir frete <ExternalLink size={12} />
        </button>
      )}
    </div>
  );
}

/** Seletor de frete para anexar à mensagem. */
function FreightPicker({ onPick, onClose }: { onPick: (f: ChatFreightSummaryDto) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ChatFreightSummaryDto[] | null>(null);
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(async () => {
      const list = await apiChatSearchFreights(query.trim());
      if (!alive) return;
      rememberFreights(list);
      setResults(list);
    }, query ? 250 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  return (
    <div className="chat-pop chat-pop--freights" role="dialog" aria-label="Anexar frete">
      <div className="chat-pop-head">
        <strong>Anexar frete</strong>
        <button type="button" className="chat-icon-btn" onClick={onClose} aria-label="Fechar">
          <X size={16} />
        </button>
      </div>
      <label className="chat-pop-search">
        <Search size={15} />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Protocolo, cliente, motorista, placa ou cidade"
          aria-label="Buscar frete"
        />
      </label>
      <div className="chat-pop-list">
        {results === null && (
          <div className="chat-pop-empty">
            <Loader2 size={16} className="chat-spin" /> Buscando fretes…
          </div>
        )}
        {results !== null && results.length === 0 && (
          <div className="chat-pop-empty">Nenhum frete encontrado entre os que você pode ver.</div>
        )}
        {results?.map((f) => {
          const st = chatFreightStatus(f);
          return (
            <button key={f.id} type="button" className="chat-pop-item" onClick={() => onPick(f)}>
              <span className="chat-pop-item-top">
                <b>{f.protocol}</b>
                <span className={`chat-fcard-status chat-tone-${st.tone}`}>{st.label}</span>
              </span>
              <span className="chat-pop-item-client">{f.cliente}</span>
              <small>
                {f.origemCidadeUf} → {f.destinoCidadeUf}
                {f.motoristaNome ? ` · ${f.motoristaNome}` : ''}
                {f.placaVeiculo ? ` · ${f.placaVeiculo}` : ''}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_VOICE_SEC = 180;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(blob);
  });
}

type PendingAttachment = {
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
  kind: 'imagem' | 'audio' | 'arquivo';
  previewUrl?: string;
  voz?: boolean;
  durationSec?: number;
};

/** Anexo dentro da mensagem: foto, áudio (player) ou arquivo para baixar. */
function MessageAttachment({ att }: { att: NonNullable<DirectMessageDto['attachment']> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const isVideo = att.mimeType.startsWith('video/');
  const [wantVideo, setWantVideo] = useState(false);
  const autoLoad = att.kind === 'imagem' || att.kind === 'audio' || (isVideo && wantVideo);

  useEffect(() => {
    if (!autoLoad) return;
    let alive = true;
    let created: string | null = null;
    void apiDmAttachmentBlobUrl(att.id).then((u) => {
      if (!alive) {
        if (u) URL.revokeObjectURL(u);
        return;
      }
      created = u;
      if (u) setUrl(u);
      else setFailed(true);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [att.id, autoLoad]);


  const download = async () => {
    const u = url || (await apiDmAttachmentBlobUrl(att.id));
    if (!u) {
      setFailed(true);
      return;
    }
    const a = document.createElement('a');
    a.href = u;
    a.download = att.fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (!url) window.setTimeout(() => URL.revokeObjectURL(u), 30_000);
  };

  if (failed) return <p className="chat-att-failed">Arquivo indisponível.</p>;

  if (att.kind === 'imagem') {
    return url ? (
      <>
        <button type="button" className="chat-att-image" onClick={() => setZoom(true)} title="Ver foto em tela cheia">
          <img src={url} alt={att.fileName} />
        </button>
        {zoom && <ImageLightbox src={url} name={att.fileName} onClose={() => setZoom(false)} />}
      </>
    ) : (
      <div className="chat-att-image chat-att-image--loading">
        <Loader2 size={18} className="chat-spin" />
      </div>
    );
  }

  if (att.kind === 'audio') {
    return (
      <div className="chat-att-audio">
        <span className="chat-att-audio-icon">
          <Mic size={16} />
        </span>
        {url ? <audio controls preload="metadata" src={url} /> : <Loader2 size={16} className="chat-spin" />}
        {att.durationSec ? <small>{formatDuration(att.durationSec)}</small> : null}
      </div>
    );
  }

  if (isVideo) {
    return url ? (
      <div className="chat-link-video chat-link-video--native">
        <video src={url} controls playsInline autoPlay preload="metadata" />
      </div>
    ) : (
      <button type="button" className="chat-link-video chat-link-video--thumb chat-att-video" onClick={() => setWantVideo(true)} aria-label={`Assistir ${att.fileName}`}>
        {wantVideo ? <Loader2 size={20} className="chat-spin" /> : <span className="chat-play"><Play size={22} fill="currentColor" /></span>}
        <span className="chat-link-badge">Vídeo · {formatBytes(att.sizeBytes)}</span>
      </button>
    );
  }

  return (
    <button type="button" className="chat-att-file" onClick={() => void download()} title="Baixar arquivo">
      <span className="chat-att-file-icon">
        <FileText size={20} />
      </span>
      <span className="chat-att-file-main">
        <strong>{att.fileName}</strong>
        <small>
          {formatBytes(att.sizeBytes)} · {att.mimeType === 'application/pdf' ? 'PDF' : att.fileName.split('.').pop()?.toUpperCase()}
        </small>
      </span>
      <Download size={16} />
    </button>
  );
}

/** Texto da mensagem com protocolos destacados e termo de busca marcado. */
function MessageText({ text, highlight }: { text: string; highlight: string }) {
  const parts = splitByProtocols(text);
  const mark = (value: string, key: string) => {
    if (!highlight) return <React.Fragment key={key}>{value}</React.Fragment>;
    const idx = norm(value).indexOf(norm(highlight));
    if (idx < 0) return <React.Fragment key={key}>{value}</React.Fragment>;
    return (
      <React.Fragment key={key}>
        {value.slice(0, idx)}
        <mark>{value.slice(idx, idx + highlight.length)}</mark>
        {value.slice(idx + highlight.length)}
      </React.Fragment>
    );
  };
  return (
    <p>
      {parts.map((p, i) =>
        p.type === 'protocol' ? (
          <span key={i} className="chat-proto-chip">
            <Truck size={11} />
            {p.value}
          </span>
        ) : (
          splitLinks(p.value).map((seg, j) =>
            seg.type === 'link' && isInternalAnnouncementLink(seg.value) ? null : seg.type === 'link' ? (
              <a key={`${i}-${j}`} href={seg.value} target="_blank" rel="noopener noreferrer" className="chat-link">
                {seg.value.replace(/^https?:\/\//, '').slice(0, 60)}{seg.value.replace(/^https?:\/\//, '').length > 60 ? '…' : ''}
              </a>
            ) : (
              mark(seg.value, `${i}-${j}`)
            )
          )
        )
      )}
    </p>
  );
}

/** Conversa entre o usuário logado e outro colaborador (página Mensagens e perfil do colaborador). */
export function DirectMessageBox({
  other,
  currentUser,
  onRead,
  onSent,
  onOpenFreight,
  onFreightsChange,
  searchTerm = '',
  variant = 'profile',
}: {
  other: Employee;
  currentUser: Employee;
  onRead?: () => void;
  onSent?: () => void;
  onOpenFreight?: (f: ChatFreightSummaryDto) => void;
  /** Protocolos citados na conversa (para o painel "Fretes da conversa"). */
  onFreightsChange?: (protocols: string[]) => void;
  searchTerm?: string;
  variant?: 'profile' | 'page';
}) {
  const [messages, setMessages] = useState<DirectMessageDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [popover, setPopover] = useState<'freights' | 'quick' | 'stickers' | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [dropConfirm, setDropConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef(0);
  const discardRecordingRef = useRef(false);

  const clearPending = useCallback(() => {
    setPending((p) => {
      if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl);
      return null;
    });
  }, []);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
  };

  useEffect(
    () => () => {
      discardRecordingRef.current = true;
      try {
        recorderRef.current?.stop();
      } catch {
        /* já parado */
      }
      stopStream();
    },
    []
  );

  const pickFile = async (file?: File | null): Promise<boolean> => {
    if (!file) return false;
    if (file.size > MAX_FILE_BYTES) {
      setError('Arquivo acima de 10 MB. Envie um arquivo menor.');
      return false;
    }
    try {
      const dataUrl = await readAsDataUrl(file);
      const kind: PendingAttachment['kind'] = file.type.startsWith('image/')
        ? 'imagem'
        : file.type.startsWith('audio/')
        ? 'audio'
        : 'arquivo';
      clearPending();
      setPending({
        dataUrl,
        fileName: file.name || 'arquivo',
        sizeBytes: file.size,
        kind,
        previewUrl: kind === 'imagem' || kind === 'audio' ? URL.createObjectURL(file) : undefined,
      });
      setError('');
      requestAnimationFrame(() => inputRef.current?.focus());
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.');
      return false;
    }
  };

  // Arrastar e soltar arquivo na conversa (pede confirmação antes de enviar)
  const dragDepth = useRef(0);
  const canDrop = other.id !== currentUser.id && other.active !== false && !recording && !sending;
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const onDragEnter = (e: React.DragEvent) => {
    if (!canDrop || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!canDrop || !hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };
  const onDrop = async (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if (!canDrop) return;
    const files = e.dataTransfer.files;
    if (files.length > 1) setError('Solte um arquivo por vez. Só o primeiro foi preparado.');
    const ok = await pickFile(files[0]);
    if (ok) setDropConfirm(true);
  };

  const startRecording = async () => {
    if (recording) return;
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Este navegador não permite gravar áudio. Atualize o navegador ou use o celular.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const mimeType = preferred.find((t) => MediaRecorder.isTypeSupported?.(t));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      discardRecordingRef.current = false;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        const durationSec = Math.round((Date.now() - recordStartRef.current) / 1000);
        stopStream();
        setRecording(false);
        if (discardRecordingRef.current || chunksRef.current.length === 0) return;
        const type = recorder.mimeType || chunksRef.current[0].type || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size > MAX_FILE_BYTES) {
          setError('Áudio muito longo. Grave uma mensagem menor.');
          return;
        }
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const dataUrl = await readAsDataUrl(blob);
        clearPending();
        setPending({
          dataUrl,
          fileName: `mensagem-de-voz.${ext}`,
          sizeBytes: blob.size,
          kind: 'audio',
          previewUrl: URL.createObjectURL(blob),
          voz: true,
          durationSec,
        });
      };
      recordStartRef.current = Date.now();
      setRecordSec(0);
      recorder.start(250);
      setRecording(true);
      setError('');
      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.round((Date.now() - recordStartRef.current) / 1000);
        setRecordSec(sec);
        if (sec >= MAX_VOICE_SEC) recorderRef.current?.stop();
      }, 250);
    } catch {
      stopStream();
      setError('Não foi possível usar o microfone. Permita o acesso ao microfone no navegador.');
    }
  };

  const finishRecording = (discard: boolean) => {
    discardRecordingRef.current = discard;
    try {
      recorderRef.current?.stop();
    } catch {
      stopStream();
      setRecording(false);
    }
  };
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const isSelf = other.id === currentUser.id;
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const cacheVersion = useFreightCacheVersion();
  const isTouch = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches,
    []
  );

  const mergeMessages = (incoming: DirectMessageDto[]) =>
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      for (const m of incoming) map.set(m.id, m);
      return [...map.values()].sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
    });

  const refresh = useCallback(async () => {
    if (isSelf) return;
    const res = await apiDmThread(other.id);
    if (!res.ok) {
      setError(res.error || 'Não foi possível carregar as mensagens.');
      return;
    }
    setError('');
    mergeMessages(res.messages);
    setHasMore((h) => h || res.hasMore);
    if (res.messages.some((m) => m.toId === currentUser.id && !m.readAtIso)) {
      await apiDmMarkRead(other.id);
      onReadRef.current?.();
    }
  }, [other.id, currentUser.id, isSelf]);

  useEffect(() => {
    setMessages([]);
    setHasMore(false);
    setLoading(true);
    stickToBottom.current = true;
    let alive = true;
    void refresh().finally(() => alive && setLoading(false));
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [refresh]);

  // Protocolos citados na conversa e no rascunho: busca os dados dos fretes
  const conversationProtocols = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) extractFreightProtocols(m.text).forEach((p) => set.add(p));
    return [...set];
  }, [messages]);
  const draftProtocols = useMemo(() => extractFreightProtocols(text), [text]);

  useEffect(() => {
    void resolveFreightProtocols([...conversationProtocols, ...draftProtocols]);
  }, [conversationProtocols, draftProtocols]);

  const onFreightsChangeRef = useRef(onFreightsChange);
  onFreightsChangeRef.current = onFreightsChange;
  useEffect(() => {
    onFreightsChangeRef.current?.(conversationProtocols);
  }, [conversationProtocols]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, cacheVersion]);

  // Caixa de texto cresce com o conteúdo
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottom.current = nearBottom;
    setShowJump(!nearBottom);
  };

  const jumpToBottom = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const loadOlder = async () => {
    if (!messages.length) return;
    setLoadingOlder(true);
    const el = listRef.current;
    const prevHeight = el?.scrollHeight || 0;
    const res = await apiDmThread(other.id, messages[0].createdAtIso);
    stickToBottom.current = false;
    mergeMessages(res.messages);
    setHasMore(res.hasMore);
    setLoadingOlder(false);
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - prevHeight;
    });
  };

  const insertAtCursor = (snippet: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const pad = before && !/\s$/.test(before) ? ' ' : '';
    const next = `${before}${pad}${snippet} ${after}`.slice(0, MAX_TEXT);
    setText(next);
    requestAnimationFrame(() => {
      const pos = (before + pad + snippet + ' ').length;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const deleteMessage = async (messageId: string) => {
    setDeletingId(messageId);
    const res = await apiDmDeleteMessage(other.id, messageId);
    setDeletingId(null);
    setConfirmDeleteId(null);
    if (!res.ok || !res.message) {
      setError(res.error || 'Não foi possível apagar a mensagem.');
      return;
    }
    stickToBottom.current = false;
    mergeMessages([res.message]);
    onSent?.();
  };

  const sendSticker = async (st: StickerDef) => {
    if (sending || recording) return;
    setSending(true);
    setError('');
    setPopover(null);
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let res = await apiDmSend(other.id, stickerToken(st.id), key);
    if (!res.ok && !res.error) res = await apiDmSend(other.id, stickerToken(st.id), key);
    setSending(false);
    if (!res.ok || !res.message) {
      setError(res.error || 'Figurinha não enviada. Verifique a conexão e tente de novo.');
      return;
    }
    stickToBottom.current = true;
    mergeMessages([res.message]);
    onSent?.();
  };

  const send = async () => {
    const value = text.trim();
    if ((!value && !pending) || sending || recording) return;
    setSending(true);
    setError('');
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const anexo = pending
      ? { dataUrl: pending.dataUrl, fileName: pending.fileName, voz: pending.voz, duracaoSeg: pending.durationSec }
      : undefined;
    let res = await apiDmSend(other.id, value, key, anexo);
    if (!res.ok && !res.error) res = await apiDmSend(other.id, value, key, anexo); // nova tentativa sem duplicar
    setSending(false);
    if (!res.ok || !res.message) {
      setError(res.error || 'Mensagem não enviada. Verifique a conexão e tente de novo.');
      return;
    }
    stickToBottom.current = true;
    mergeMessages([res.message]);
    setText('');
    clearPending();
    setDropConfirm(false);
    setPopover(null);
    onSent?.();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  if (isSelf) {
    return (
      <div className="chat-box chat-box--empty">
        <p>
          Este é o seu perfil. As mensagens que você recebe ficam na página <strong>Mensagens</strong>, no menu
          lateral.
        </p>
      </div>
    );
  }

  const firstName = other.name.split(' ')[0];
  const term = searchTerm.trim();
  const visibleMessages = term
    ? messages.filter((m) => {
        const q = norm(term);
        if (norm(m.text).includes(q)) return true;
        // Também encontra pelo frete citado: cliente, motorista, placa ou cidades
        return extractFreightProtocols(m.text).some((p) => {
          const f = getCachedFreight(p);
          return Boolean(
            f &&
              norm([f.cliente, f.motoristaNome, f.placaVeiculo, f.origemCidadeUf, f.destinoCidadeUf].join(' ')).includes(q)
          );
        });
      })
    : messages;
  let lastDay = '';

  return (
    <div
      className={'chat-box' + (variant === 'page' ? ' chat-box--page' : ' chat-box--profile') + (dragOver ? ' is-dragover' : '')}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={(e) => void onDrop(e)}
    >
      {dragOver && (
        <div className="chat-drop-zone" aria-hidden="true">
          <Paperclip size={28} />
          <strong>Solte o arquivo para enviar a {firstName}</strong>
          <span>Você confirma antes do envio · até 10 MB</span>
        </div>
      )}
      {dropConfirm && pending && (
        <div className="chat-drop-confirm" role="alertdialog" aria-modal="true" aria-label="Confirmar envio do arquivo">
          <div className="chat-drop-card">
            <strong>Enviar este arquivo para {other.name}?</strong>
            {pending.kind === 'imagem' && pending.previewUrl ? (
              <img src={pending.previewUrl} alt="" className="chat-drop-preview" />
            ) : (
              <span className="chat-drop-file">
                <FileText size={22} />
              </span>
            )}
            <span className="chat-drop-name">{pending.fileName}</span>
            <small>{formatBytes(pending.sizeBytes)}</small>
            <textarea
              className="chat-drop-caption"
              placeholder="Mensagem (opcional)"
              value={text}
              maxLength={MAX_TEXT}
              rows={2}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="chat-drop-actions">
              <button
                type="button"
                className="chat-drop-cancel"
                onClick={() => {
                  setDropConfirm(false);
                  clearPending();
                }}
              >
                Cancelar
              </button>
              <button type="button" className="chat-drop-send" disabled={sending} onClick={() => void send()}>
                {sending ? 'Enviando…' : 'Enviar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {variant === 'profile' && (
        <div className="chat-profile-head">
          <strong>Mensagens com {firstName}</strong>
          <span>
            <Lock size={12} /> Só vocês dois veem
          </span>
        </div>
      )}

      {term && (
        <div className="chat-search-info">
          {visibleMessages.length === 0
            ? `Nenhuma mensagem com “${term}”.`
            : `${visibleMessages.length} mensagem(ns) com “${term}”.`}
        </div>
      )}

      <div className="chat-list" ref={listRef} onScroll={onScroll} aria-live="polite">
        {hasMore && !term && (
          <button type="button" className="chat-older" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? 'Carregando…' : 'Ver mensagens anteriores'}
          </button>
        )}
        {loading && (
          <div className="chat-state">
            <Loader2 size={18} className="chat-spin" /> Carregando conversa…
          </div>
        )}
        {!loading && messages.length === 0 && !error && (
          <div className="chat-state chat-state--welcome">
            <span className="chat-state-icon">
              <MessageSquareText size={26} />
            </span>
            <strong>Comece a conversa com {firstName}</strong>
            <span>
              Use o botão <Truck size={13} /> para anexar um frete: cliente, rota e motorista aparecem no cartão.
            </span>
          </div>
        )}
        {visibleMessages.map((m, idx) => {
          const mine = m.fromId === currentUser.id;
          const day = dayLabel(m.createdAtIso);
          const showDay = day !== lastDay;
          lastDay = day;
          const prev = visibleMessages[idx - 1];
          const next = visibleMessages[idx + 1];
          const groupedWithPrev =
            !showDay &&
            prev &&
            prev.fromId === m.fromId &&
            new Date(m.createdAtIso).getTime() - new Date(prev.createdAtIso).getTime() < GROUP_GAP_MS;
          const groupedWithNext =
            next &&
            next.fromId === m.fromId &&
            dayLabel(next.createdAtIso) === day &&
            new Date(next.createdAtIso).getTime() - new Date(m.createdAtIso).getTime() < GROUP_GAP_MS;
          const sticker = m.deletedAtIso ? null : stickerOf(m.text);
          const freights = extractFreightProtocols(m.text)
            .map((p) => getCachedFreight(p))
            .filter((f): f is ChatFreightSummaryDto => Boolean(f));
          return (
            <React.Fragment key={m.id}>
              {showDay && (
                <div className="chat-day">
                  <span>{day}</span>
                </div>
              )}
              <div
                className={
                  'chat-row ' +
                  (mine ? 'chat-row--mine' : 'chat-row--theirs') +
                  (groupedWithPrev ? ' is-grouped' : '')
                }
              >
                {mine && !m.deletedAtIso && (
                  <button
                    type="button"
                    className="chat-msg-action"
                    onClick={() => setConfirmDeleteId(m.id)}
                    aria-label="Apagar mensagem"
                    title="Apagar mensagem"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <div className={'chat-msg' + (groupedWithNext ? ' has-next' : '') + (m.deletedAtIso ? ' is-deleted' : '') + (sticker ? ' chat-msg--sticker' : '')}>
                  {m.deletedAtIso ? (
                    <p className="chat-deleted">
                      <Ban size={13} /> Mensagem apagada
                    </p>
                  ) : (
                    <>
                      {m.attachment && <MessageAttachment att={m.attachment} />}
                      {sticker ? (
                        <RodovarSticker sticker={sticker} />
                      ) : (
                        <>
                          {m.text && <MessageText text={m.text} highlight={term} />}
                          {m.text && <LinkPreviews text={m.text} />}
                        </>
                      )}
                    </>
                  )}
                  {!m.deletedAtIso &&
                    freights.map((f) => <ChatFreightCard key={f.id} freight={f} onOpen={onOpenFreight} />)}
                  {confirmDeleteId === m.id && (
                    <div className="chat-confirm" role="alertdialog" aria-label="Confirmar exclusão">
                      <span>Apagar para todos?</span>
                      <button type="button" className="chat-confirm-yes" disabled={deletingId === m.id} onClick={() => void deleteMessage(m.id)}>
                        {deletingId === m.id ? 'Apagando…' : 'Apagar'}
                      </button>
                      <button type="button" className="chat-confirm-no" onClick={() => setConfirmDeleteId(null)}>
                        Cancelar
                      </button>
                    </div>
                  )}
                  <small>
                    {timeLabel(m.createdAtIso)}
                    {mine &&
                      (m.readAtIso ? (
                        <CheckCheck size={14} className="chat-read" aria-label="Lida" />
                      ) : (
                        <Check size={14} aria-label="Enviada" />
                      ))}
                  </small>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {showJump && (
        <button type="button" className="chat-jump" onClick={jumpToBottom} aria-label="Ir para as mensagens mais recentes">
          <ArrowDown size={18} />
        </button>
      )}

      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}

      {other.active === false ? (
        <p className="chat-error">Este colaborador está inativo e não recebe novas mensagens.</p>
      ) : (
        <div className="chat-compose-wrap">
          {draftProtocols.length > 0 && (
            <div className="chat-draft-freights">
              {draftProtocols.map((p) => {
                const f = getCachedFreight(p);
                return f ? (
                  <ChatFreightCard key={p} freight={f} compact />
                ) : (
                  <span key={p} className="chat-proto-chip chat-proto-chip--muted">
                    <Truck size={11} />
                    {p}
                    {f === null ? ' · não encontrado' : ''}
                  </span>
                );
              })}
            </div>
          )}

          {pending && (
            <div className="chat-pending">
              {pending.kind === 'imagem' && pending.previewUrl ? (
                <img src={pending.previewUrl} alt="" className="chat-pending-thumb" />
              ) : (
                <span className="chat-pending-icon">{pending.kind === 'audio' ? <Mic size={18} /> : <FileText size={18} />}</span>
              )}
              <span className="chat-pending-main">
                <strong>{pending.voz ? 'Mensagem de voz' : pending.fileName}</strong>
                <small>
                  {pending.voz ? formatDuration(pending.durationSec) + ' · ' : ''}
                  {formatBytes(pending.sizeBytes)}
                </small>
                {pending.kind === 'audio' && pending.previewUrl && (
                  <audio controls preload="metadata" src={pending.previewUrl} className="chat-pending-audio" />
                )}
              </span>
              <button type="button" className="chat-icon-btn" onClick={clearPending} aria-label="Remover anexo">
                <X size={16} />
              </button>
            </div>
          )}

          {popover === 'freights' && (
            <FreightPicker
              onClose={() => setPopover(null)}
              onPick={(f) => {
                setPopover(null);
                insertAtCursor(f.protocol);
              }}
            />
          )}
          {popover === 'stickers' && (
            <StickerPicker onClose={() => setPopover(null)} onSticker={(st) => void sendSticker(st)} onEmoji={(e) => insertAtCursor(e)} />
          )}
          {popover === 'quick' && (
            <div className="chat-pop chat-pop--quick" role="dialog" aria-label="Respostas rápidas">
              <div className="chat-pop-head">
                <strong>Respostas rápidas</strong>
                <button type="button" className="chat-icon-btn" onClick={() => setPopover(null)} aria-label="Fechar">
                  <X size={16} />
                </button>
              </div>
              <div className="chat-pop-list">
                {QUICK_REPLY_GROUPS.map((g) => (
                  <div key={g.title} className="chat-quick-group">
                    <span className="chat-quick-title">{g.title}</span>
                    {g.items.map((q) => (
                      <button
                        key={q}
                        type="button"
                        className="chat-pop-item chat-pop-item--quick"
                        onClick={() => {
                          setPopover(null);
                          insertAtCursor(q);
                        }}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          <form
            className="chat-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div className="chat-compose-tools">
              <button
                type="button"
                className={'chat-tool' + (popover === 'freights' ? ' is-active' : '')}
                onClick={() => setPopover((p) => (p === 'freights' ? null : 'freights'))}
                aria-label="Anexar frete"
                title="Anexar frete (cliente, rota, motorista)"
              >
                <Truck size={19} />
              </button>
              <button
                type="button"
                className={'chat-tool' + (popover === 'quick' ? ' is-active' : '')}
                onClick={() => setPopover((p) => (p === 'quick' ? null : 'quick'))}
                aria-label="Respostas rápidas"
                title="Respostas rápidas"
              >
                <MessageSquareText size={19} />
              </button>
              <button
                type="button"
                className={'chat-tool' + (popover === 'stickers' ? ' is-active' : '')}
                onClick={() => setPopover((p) => (p === 'stickers' ? null : 'stickers'))}
                aria-label="Figurinhas e emojis"
                title="Figurinhas RODOVAR e emojis de transporte"
              >
                <Smile size={19} />
              </button>
              <button
                type="button"
                className="chat-tool"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Anexar arquivo ou foto"
                title="Anexar arquivo ou foto (até 10 MB)"
                disabled={recording}
              >
                <Paperclip size={19} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                className="sr-only"
                accept="image/*,application/pdf,audio/*,.xlsx,.docx,.pptx,.txt,.csv"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
            {recording ? (
              <div className="chat-recording" role="status" aria-live="polite">
                <span className="chat-rec-dot" />
                <strong>Gravando… {formatDuration(recordSec)}</strong>
                <small>máx. {formatDuration(MAX_VOICE_SEC)}</small>
                <button type="button" className="chat-rec-cancel" onClick={() => finishRecording(true)}>
                  Cancelar
                </button>
                <button type="button" className="chat-rec-stop" onClick={() => finishRecording(false)} aria-label="Parar gravação">
                  <Square size={14} /> Parar
                </button>
              </div>
            ) : (
            <div className="chat-input">
              <textarea
                ref={inputRef}
                aria-label={`Mensagem para ${other.name}`}
                placeholder={`Mensagem para ${firstName}…`}
                value={text}
                maxLength={MAX_TEXT}
                rows={1}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setPopover(null);
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              {text.length > MAX_TEXT - 200 && (
                <span className="chat-counter">{MAX_TEXT - text.length}</span>
              )}
            </div>
            )}
            {!recording && !text.trim() && !pending ? (
              <button
                type="button"
                className="chat-send chat-send--mic"
                onClick={() => void startRecording()}
                aria-label="Gravar mensagem de voz"
                title="Gravar mensagem de voz"
              >
                <Mic size={19} />
              </button>
            ) : (
              <button
                type="submit"
                className="chat-send"
                disabled={(!text.trim() && !pending) || sending || recording}
                aria-label="Enviar mensagem"
              >
                {sending ? <Loader2 size={19} className="chat-spin" /> : <Send size={19} />}
              </button>
            )}
          </form>
          {!isTouch && <p className="chat-hint">Enter envia · Shift + Enter quebra a linha</p>}
        </div>
      )}
    </div>
  );
}
