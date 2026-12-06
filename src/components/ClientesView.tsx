import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShareTrackingButton } from './ShareTrackingButton';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileImage,
  FileText,
  History,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Radio,
  RefreshCw,
  Search,
  Truck,
  User,
  X,
  Download,
} from 'lucide-react';
import type { Employee } from '../types';
import { getAuthHeaders } from '../lib/serverApi';
import { FREIGHTS_UPDATED_EVENT } from '../lib/freightQueryCache';
import { buildLocationMapUrl } from '../lib/locationMap';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import './ClientesView.css';
import { CustomerDuplicatesPanel } from './clientes/CustomerDuplicatesPanel';
import { openDeliveryReport } from './clientes/deliveryReport';

/* ------------------------------------------------------------------ tipos */
interface FreightRow {
  id: string;
  protocol: string;
  empresaMarca?: string;
  situacao: string;
  situacaoLabel: string;
  monitoramento: string;
  monitoramentoLabel: string;
  origem: string;
  destino: string;
  dataColetaIso: string;
  entregaPrevistaIso: string;
  entregaComprovadaEm: string;
  motorista: string;
  placa: string;
  tipoCarga: string;
  pesoKg: number;
  cte: string;
  ultimaLocalizacao: string;
  ultimaLocalizacaoEm: string;
  ocorrenciasAbertas: number;
  atualizadoEm: string;
  valorCentavos: number | null;
}
interface Customer {
  key: string;
  nome: string;
  nomeFantasia: string;
  cnpj: string;
  contato: string;
  telefone: string;
  email: string;
  endereco: string;
  observacoes: string;
  cidadeBase: string;
  destinoFrequente: string;
  totalFretes: number;
  emAndamento: number;
  emPreparacao: number;
  entregues: number;
  ocorrenciasAbertas: number;
  primeiroFreteIso: string;
  ultimaAtividadeIso: string;
  status: 'EM_ROTA' | 'ATIVO' | 'INATIVO';
  temCapa: boolean;
  capaVersao?: string;
  ultimoFrete: FreightRow | null;
  ultimaEntrega: FreightRow | null;
  faturamentoCentavos: number | null;
}
interface Canhoto {
  id: string;
  fileName: string;
  mimeType: string;
  isImage: boolean;
  enviadoEm: string;
  enviadoPor: string;
  conferido: boolean;
  conferidoPor: string;
}
interface FreightDetail {
  linhaDoTempo: { id: string; quando: string; quem: string; setor: string; tipo: string; resumo: string; motivo: string }[];
  ocorrencias: { id: string; titulo: string; descricao: string; gravidade: string; resolvida: boolean; criadaEm: string; criadaPor: string; resolvidaEm: string }[];
  canhotos: Canhoto[];
}

/* ------------------------------------------------------------------ utilitários */
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (iso?: string) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const formatDoc = (v: string) => {
  const d = v.replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v;
};
const initials = (n: string) => {
  const words = n.replace(/\b(S\.?A\.?|LTDA|ME|EPP|EIRELI)\b\.?/gi, '').split(/\s+/).filter((w) => /\w/.test(w));
  if (words.length === 1) return words[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
  return words.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
};
const hue = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const whatsapp = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.length >= 10 ? `https://wa.me/${d.startsWith('55') ? d : '55' + d}` : '';
};
const timeAgo = (iso?: string) => {
  if (!iso) return '';
  const diff = (Date.now() - Date.parse(iso)) / 60000;
  if (!Number.isFinite(diff)) return '';
  if (diff < 1) return 'agora';
  if (diff < 60) return `há ${Math.floor(diff)} min`;
  if (diff < 1440) return `há ${Math.floor(diff / 60)} h`;
  return `há ${Math.floor(diff / 1440)} dia(s)`;
};

const STEPS = [
  { key: 'NOVO_PARA_CARREGAR', label: 'Liberado' },
  { key: 'EM_DESLOCAMENTO_COLETA', label: 'Indo coletar' },
  { key: 'NO_LOCAL_COLETA', label: 'Na coleta' },
  { key: 'AGUARDANDO_EMISSAO', label: 'Documentos' },
  { key: 'CARREGADO_EM_TRANSPORTE', label: 'Em viagem' },
  { key: 'NO_LOCAL_ENTREGA', label: 'No destino' },
  { key: 'ENTREGUE', label: 'Entregue' },
];
function stepIndex(f: FreightRow) {
  if (f.situacao === 'CONCLUIDO' || f.monitoramento === 'FINALIZADO') return STEPS.length - 1;
  const i = STEPS.findIndex((s) => s.key === f.monitoramento);
  return i < 0 ? 0 : i;
}

function useAuthBlobUrl(url: string | null) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!url) return;
    let revoked = '';
    let alive = true;
    fetch(url, { headers: getAuthHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!alive || !b) return;
        revoked = URL.createObjectURL(b);
        setSrc(revoked);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [url]);
  return src;
}

/* ------------------------------------------------------------------ peças visuais */
function CustomerCoverArt({ customer, tall = false }: { customer: Customer; tall?: boolean }) {
  const src = useAuthBlobUrl(customer.temCapa ? `/api/clientes/${encodeURIComponent(customer.key)}/capa?v=${encodeURIComponent(customer.capaVersao || '1')}` : null);
  const h = hue(customer.nome);
  return (
    <div className={`cv-cover ${tall ? 'cv-cover--tall' : ''}`} style={{ ['--h' as string]: h }}>
      {src ? <img src={src} alt="" /> : <span className="cv-monogram">{initials(customer.nomeFantasia || customer.nome) || <Building2 />}</span>}
      <div className="cv-cover-shade" />
    </div>
  );
}

function StatusPill({ c }: { c: Customer }) {
  if (c.status === 'EM_ROTA')
    return (
      <span className="cv-pill cv-pill--live">
        <i /> {c.emAndamento} em rota
      </span>
    );
  if (c.status === 'ATIVO') return <span className="cv-pill cv-pill--ok">Ativo</span>;
  return <span className="cv-pill cv-pill--idle">Sem fretes há 90+ dias</span>;
}

function CanhotoThumb({ freightId, c }: { freightId: string; c: Canhoto }) {
  const url = `/api/clientes/canhoto/${encodeURIComponent(freightId)}/${encodeURIComponent(c.id)}`;
  const src = useAuthBlobUrl(c.isImage ? url : null);
  const open = async () => {
    const r = await fetch(url, { headers: getAuthHeaders() });
    if (!r.ok) return;
    const u = URL.createObjectURL(await r.blob());
    window.open(u, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  };
  return (
    <button type="button" className="cv-canhoto" onClick={() => void open()} title={`Abrir ${c.fileName}`}>
      {c.isImage && src ? <img src={src} alt="Canhoto" /> : <span className="cv-canhoto-pdf">{c.isImage ? <FileImage size={22} /> : <FileText size={22} />}{c.isImage ? '' : 'PDF'}</span>}
      <span className="cv-canhoto-meta">
        <strong>{c.conferido ? 'Conferido' : 'Aguardando conferência'}</strong>
        <small>{c.enviadoEm}{c.enviadoPor ? ` · ${c.enviadoPor}` : ''}</small>
      </span>
      {c.conferido && <CheckCircle2 className="cv-canhoto-ok" size={16} />}
    </button>
  );
}

function TrackingCard({ f }: { f: FreightRow }) {
  const idx = stepIndex(f);
  const map = buildLocationMapUrl(f.ultimaLocalizacao);
  return (
    <div className="cv-track">
      <div className="cv-track-head">
        <div>
          <strong>{f.protocol}</strong>
          <span>{f.origem} <ArrowRight size={12} /> {f.destino}</span>
        </div>
        <span className="cv-track-actions">
          <span className="cv-pill cv-pill--live"><i /> {f.monitoramentoLabel || f.situacaoLabel}</span>
          <ShareTrackingButton freightId={f.id} protocol={f.protocol} destino={f.destino} />
        </span>
      </div>
      <ol className="cv-steps" style={{ ['--p' as any]: `${(idx / (STEPS.length - 1)) * 86}%` }} aria-label={`Etapa ${idx + 1} de ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <li key={s.key} className={i < idx || (i === idx && i === STEPS.length - 1) ? 'is-done' : i === idx ? 'is-now' : ''} aria-current={i === idx ? 'step' : undefined}>
            <span />
            <small>{s.label}</small>
          </li>
        ))}
      </ol>
      <div className="cv-track-info">
        <span><User size={13} /> {f.motorista || 'Motorista a definir'}{f.placa ? ` · ${f.placa}` : ''}</span>
        <span><CalendarDays size={13} /> Coleta {dateBr(f.dataColetaIso)} · Previsão {dateBr(f.entregaPrevistaIso)}</span>
        {f.ultimaLocalizacao && (
          <span className="cv-track-loc">
            <MapPin size={13} /> {f.ultimaLocalizacao}
            {f.ultimaLocalizacaoEm ? <em> · {f.ultimaLocalizacaoEm}</em> : null}
            {map && (
              <a href={map} target="_blank" rel="noopener noreferrer"><Navigation size={12} /> Mapa</a>
            )}
          </span>
        )}
        {f.ocorrenciasAbertas > 0 && <span className="cv-warn"><AlertTriangle size={13} /> {f.ocorrenciasAbertas} ocorrência(s) em aberto</span>}
      </div>
    </div>
  );
}

function FreightHistoryRow({ f, showValues }: { f: FreightRow; showValues: boolean }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<FreightDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !detail) {
      setLoading(true);
      try {
        const r = await fetch(`/api/clientes/frete/${encodeURIComponent(f.id)}`, { headers: getAuthHeaders() });
        if (r.ok) setDetail(await r.json());
      } finally {
        setLoading(false);
      }
    }
  };
  const tone = f.situacao === 'CONCLUIDO' ? 'ok' : f.situacao === 'CANCELADO' ? 'off' : ['EM_TRANSPORTE', 'AGUARDANDO_COLETA', 'LIBERADO_MONITORAMENTO'].includes(f.situacao) ? 'live' : 'prep';
  return (
    <li className={`cv-hrow ${open ? 'is-open' : ''}`}>
      <button type="button" className="cv-hrow-main" onClick={() => void toggle()} aria-expanded={open}>
        <span className={`cv-dot cv-dot--${tone}`} />
        <span className="cv-hrow-proto">
          <strong>{f.protocol}</strong>
          <small>{dateBr(f.dataColetaIso)}</small>
        </span>
        <span className="cv-hrow-route">{f.origem} <ArrowRight size={12} /> {f.destino}</span>
        <span className="cv-hrow-status">{f.situacao === 'CONCLUIDO' ? `Entregue ${f.entregaComprovadaEm ? dateBr(f.entregaComprovadaEm) : ''}` : f.situacao === 'CANCELADO' ? 'Cancelado' : f.monitoramentoLabel || f.situacaoLabel}</span>
        {showValues && f.valorCentavos !== null && <span className="cv-hrow-val">{brl(f.valorCentavos)}</span>}
        <ChevronDown size={16} className="cv-hrow-chev" />
      </button>
      {open && (
        <div className="cv-hrow-detail">
          <div className="cv-hrow-facts">
            <span><Truck size={13} /> {f.motorista || '—'} {f.placa && `· ${f.placa}`}</span>
            <span><Package size={13} /> {f.tipoCarga || '—'}{f.pesoKg ? ` · ${f.pesoKg.toLocaleString('pt-BR')} kg` : ''}</span>
            {f.cte && <span><FileText size={13} /> CT-e {f.cte}</span>}
            {f.empresaMarca && <span className="cv-brand"><CarrierBrandLogo brand={f.empresaMarca as any} size="sm" /></span>}
          </div>
          {loading && <p className="cv-muted"><Loader2 size={14} className="cv-spin" /> Carregando registros do Monitoramento…</p>}
          {detail && (
            <div className="cv-hrow-grid">
              <div>
                <h5><History size={14} /> Linha do tempo</h5>
                {detail.linhaDoTempo.length === 0 ? (
                  <p className="cv-muted">Sem registros.</p>
                ) : (
                  <ol className="cv-timeline">
                    {detail.linhaDoTempo.slice(0, 25).map((h) => (
                      <li key={h.id}>
                        <strong>{h.resumo}</strong>
                        <small>{h.quando} · {h.quem}{h.setor ? ` (${h.setor})` : ''}</small>
                        {h.motivo && <p>{h.motivo}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              <div className="space-y-3">
                <div>
                  <h5><FileImage size={14} /> Canhotos</h5>
                  {detail.canhotos.length === 0 ? <p className="cv-muted">Nenhum canhoto anexado.</p> : (
                    <div className="cv-canhotos">{detail.canhotos.map((c) => <CanhotoThumb key={c.id} freightId={f.id} c={c} />)}</div>
                  )}
                </div>
                <div>
                  <h5><AlertTriangle size={14} /> Ocorrências</h5>
                  {detail.ocorrencias.length === 0 ? <p className="cv-muted">Nenhuma ocorrência.</p> : (
                    <ul className="cv-occ">
                      {detail.ocorrencias.map((o) => (
                        <li key={o.id} className={o.resolvida ? 'is-resolved' : o.gravidade === 'IMPEDITIVA' ? 'is-critical' : ''}>
                          <strong>{o.titulo}</strong>
                          <p>{o.descricao}</p>
                          <small>{o.criadaEm} · {o.criadaPor}{o.resolvida ? ` · resolvida ${o.resolvidaEm}` : ' · em aberto'}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ ficha do cliente */
function CustomerDrawer({ customerKey, version, reportBy, onClose }: { customerKey: string; version: string; reportBy: string; onClose: () => void }) {
  const [reporting, setReporting] = useState(false);
  const [data, setData] = useState<{ cliente: Customer; fretes: FreightRow[]; canhotosUltimaEntrega: Canhoto[]; showValues: boolean } | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'todos' | 'andamento' | 'entregues' | 'cancelados'>('todos');
  const [period, setPeriod] = useState<'tudo' | '30' | '90' | '365'>('tudo');
  const [limit, setLimit] = useState(15);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/clientes/${encodeURIComponent(customerKey)}`, { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível abrir o cliente.');
      setData(j);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar.');
    }
  }, [customerKey]);
  // Recarrega sempre que algum frete muda (tempo real)
  useEffect(() => {
    void load();
  }, [load, version]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const history = useMemo(() => {
    if (!data) return [];
    const qq = norm(q.trim());
    const since = period === 'tudo' ? '' : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
    return data.fretes.filter((f) => {
      if (filter === 'andamento' && !['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE'].includes(f.situacao)) return false;
      if (filter === 'entregues' && f.situacao !== 'CONCLUIDO') return false;
      if (filter === 'cancelados' && f.situacao !== 'CANCELADO') return false;
      if (since && (f.dataColetaIso || '') < since) return false;
      if (!qq) return true;
      return norm([f.protocol, f.origem, f.destino, f.motorista, f.placa, f.cte, f.tipoCarga, f.situacaoLabel].join(' ')).includes(qq);
    });
  }, [data, q, filter, period]);

  const c = data?.cliente;
  const active = data?.fretes.filter((f) => ['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE'].includes(f.situacao)) || [];
  const wa = c ? whatsapp(c.telefone) : '';

  return (
    <div className="cv-drawer-backdrop" onClick={onClose}>
      <aside className="cv-drawer" role="dialog" aria-modal="true" aria-label={c ? `Cliente ${c.nome}` : 'Cliente'} onClick={(e) => e.stopPropagation()}>
        {!data && !error && <div className="cv-drawer-loading"><Loader2 className="cv-spin" /> Abrindo cliente…</div>}
        {error && <div className="cv-drawer-loading cv-error"><AlertTriangle /> {error}</div>}
        {c && data && (
          <>
            <header className="cv-drawer-hero">
              <CustomerCoverArt customer={c} tall />
              <button type="button" className="cv-close" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
              <div className="cv-drawer-title">
                <StatusPill c={c} />
                <h2>{c.nomeFantasia || c.nome}</h2>
                {c.nomeFantasia && c.nomeFantasia !== c.nome && <p>{c.nome}</p>}
                <p className="cv-doc">{c.cnpj ? formatDoc(c.cnpj) : 'CNPJ não informado'}</p>
              </div>
            </header>

            <div className="cv-drawer-body">
              <section className="cv-contact">
                {c.contato && <span><User size={14} /> {c.contato}</span>}
                {c.telefone && <a href={`tel:${c.telefone.replace(/\D/g, '')}`}><Phone size={14} /> {c.telefone}</a>}
                {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="cv-wa"><MessageCircle size={14} /> WhatsApp</a>}
                {c.email && <a href={`mailto:${c.email}`}><Mail size={14} /> {c.email}</a>}
                {c.endereco && <span className="cv-contact-wide"><MapPin size={14} /> {c.endereco}</span>}
              </section>

              <section className="cv-mini-kpis">
                <div><strong>{c.totalFretes}</strong><span>fretes</span></div>
                <div><strong>{c.entregues}</strong><span>entregues</span></div>
                <div className={c.emAndamento ? 'is-live' : ''}><strong>{c.emAndamento}</strong><span>em rota</span></div>
                <div><strong>{c.emPreparacao}</strong><span>em preparação</span></div>
                {data.showValues && c.faturamentoCentavos !== null && <div className="is-money"><strong>{brl(c.faturamentoCentavos)}</strong><span>faturado</span></div>}
              </section>
              <p className="cv-since">
                Cliente desde {dateBr(c.primeiroFreteIso)} · rota mais comum {c.cidadeBase || '—'} <ArrowRight size={11} /> {c.destinoFrequente || '—'}
              </p>

              {active.length > 0 && (
                <section>
                  <h4 className="cv-h4"><Radio size={15} className="cv-live-ico" /> Acompanhamento ao vivo</h4>
                  <div className="space-y-3">{active.map((f) => <TrackingCard key={f.id} f={f} />)}</div>
                </section>
              )}

              <section>
                <h4 className="cv-h4"><CheckCircle2 size={15} /> Última entrega</h4>
                {c.ultimaEntrega ? (
                  <div className="cv-lastdelivery">
                    <div className="cv-ld-head">
                      <div>
                        <strong>{c.ultimaEntrega.protocol}</strong>
                        <span>{c.ultimaEntrega.origem} <ArrowRight size={12} /> {c.ultimaEntrega.destino}</span>
                      </div>
                      <span className="cv-pill cv-pill--ok">Entregue {c.ultimaEntrega.entregaComprovadaEm ? dateBr(c.ultimaEntrega.entregaComprovadaEm) : ''}</span>
                    </div>
                    <div className="cv-ld-facts">
                      <span><User size={13} /> {c.ultimaEntrega.motorista || '—'} {c.ultimaEntrega.placa && `· ${c.ultimaEntrega.placa}`}</span>
                      <span><Package size={13} /> {c.ultimaEntrega.tipoCarga || '—'}</span>
                      <span><CalendarDays size={13} /> Coleta {dateBr(c.ultimaEntrega.dataColetaIso)}</span>
                      {c.ultimaEntrega.cte && <span><FileText size={13} /> CT-e {c.ultimaEntrega.cte}</span>}
                      {c.ultimaEntrega.ultimaLocalizacao && <span><MapPin size={13} /> {c.ultimaEntrega.ultimaLocalizacao}</span>}
                    </div>
                    <p className="cv-label">Canhotos da entrega</p>
                    {data.canhotosUltimaEntrega.length === 0 ? (
                      <p className="cv-muted">O canhoto ainda não foi anexado pelo Monitoramento.</p>
                    ) : (
                      <div className="cv-canhotos">
                        {data.canhotosUltimaEntrega.map((k) => <CanhotoThumb key={k.id} freightId={c.ultimaEntrega!.id} c={k} />)}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="cv-muted">Ainda não há entrega concluída para este cliente.</p>
                )}
              </section>

              <section>
                <div className="cv-hist-head">
                  <h4 className="cv-h4"><History size={15} /> Histórico de fretes</h4>
                  <button
                    type="button"
                    className="cv-report-btn"
                    disabled={reporting}
                    title="Relatório com as entregas do filtro atual e os canhotos"
                    onClick={() => {
                      const win = window.open('', '_blank');
                      if (!win) return alert('Libere as janelas pop-up do navegador para gerar o relatório.');
                      setReporting(true);
                      const periodoLabel = period === 'tudo' ? 'Todo o período' : period === '365' ? 'Último ano' : `Últimos ${period} dias`;
                      void openDeliveryReport({ win, cliente: c, fretes: history, periodoLabel, showValues: data.showValues, geradoPor: reportBy, formatDoc })
                        .catch(() => win.close())
                        .finally(() => setReporting(false));
                    }}
                  >
                    {reporting ? <Loader2 size={14} className="cv-spin" /> : <Download size={14} />} Relatório de entregas + canhotos
                  </button>
                </div>
                <div className="cv-hist-tools">
                  <label className="cv-search cv-search--sm">
                    <Search size={14} />
                    <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(15); }} placeholder="Protocolo, cidade, motorista, placa, CT-e…" />
                  </label>
                  <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Situação">
                    <option value="todos">Todas as situações</option>
                    <option value="andamento">Em andamento</option>
                    <option value="entregues">Entregues</option>
                    <option value="cancelados">Cancelados</option>
                  </select>
                  <select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} aria-label="Período">
                    <option value="tudo">Todo o período</option>
                    <option value="30">Últimos 30 dias</option>
                    <option value="90">Últimos 90 dias</option>
                    <option value="365">Último ano</option>
                  </select>
                </div>
                <p className="cv-muted">{history.length} frete(s) encontrado(s)</p>
                <ul className="cv-history">
                  {history.slice(0, limit).map((f) => <FreightHistoryRow key={f.id} f={f} showValues={data.showValues} />)}
                </ul>
                {history.length > limit && (
                  <button type="button" className="cv-more" onClick={() => setLimit((l) => l + 20)}>Ver mais fretes ({history.length - limit})</button>
                )}
              </section>

              {c.observacoes && (
                <section>
                  <h4 className="cv-h4"><FileText size={15} /> Observações comerciais</h4>
                  <p className="cv-obs">{c.observacoes}</p>
                </section>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ página */
type Filter = 'todos' | 'rota' | 'ativos' | 'inativos' | 'ocorrencia';
type Sort = 'atividade' | 'fretes' | 'az';

// currentUser fica disponível para ações futuras (ex.: editar a capa do cliente)
export function ClientesView(_props: { currentUser: Employee }) {
  const reportBy = _props.currentUser?.name || 'Portal';
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [showValues, setShowValues] = useState(false);
  const [version, setVersion] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('todos');
  const [sort, setSort] = useState<Sort>('atividade');
  const [openKey, setOpenKey] = useState('');
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const versionRef = useRef('');
  const prevActivity = useRef<Map<string, string>>(new Map());

  const load = useCallback(async (force = false) => {
    try {
      const qs = !force && versionRef.current ? `?versao=${encodeURIComponent(versionRef.current)}` : '';
      const r = await fetch(`/api/clientes${qs}`, { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível carregar os clientes.');
      setUpdatedAt(new Date());
      setError('');
      if (j.unchanged) return;
      const list: Customer[] = j.customers || [];
      // Destaca os cartões que mudaram desde a última leitura
      if (prevActivity.current.size > 0) {
        const changed = new Set<string>();
        for (const c of list) {
          const before = prevActivity.current.get(c.key);
          if (before !== undefined && before !== c.ultimaAtividadeIso) changed.add(c.key);
        }
        if (changed.size) {
          setFlash(changed);
          window.setTimeout(() => setFlash(new Set()), 4500);
        }
      }
      prevActivity.current = new Map(list.map((c) => [c.key, c.ultimaAtividadeIso]));
      versionRef.current = j.version;
      setVersion(j.version);
      setShowValues(Boolean(j.showValues));
      setCustomers(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 12000);
    const onChange = () => void load();
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onChange);
    window.addEventListener('focus', onChange);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, onChange);
      window.removeEventListener('focus', onChange);
    };
  }, [load]);

  // Abre direto quando vier ?registro=<chave> na URL
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get('registro');
    if (k && (k.startsWith('doc-') || k.startsWith('nm-'))) setOpenKey(k);
  }, []);

  const kpis = useMemo(() => {
    const month = new Date().toISOString().slice(0, 7);
    return {
      total: customers.length,
      rota: customers.reduce((s, c) => s + c.emAndamento, 0),
      clientesRota: customers.filter((c) => c.status === 'EM_ROTA').length,
      entregasMes: customers.filter((c) => (c.ultimaEntrega?.entregaComprovadaEm || '').slice(0, 7) === month).length,
      ocorrencias: customers.reduce((s, c) => s + c.ocorrenciasAbertas, 0),
    };
  }, [customers]);

  const visible = useMemo(() => {
    const qq = norm(q.trim());
    const qd = q.replace(/\D/g, '');
    const list = customers.filter((c) => {
      if (filter === 'rota' && c.status !== 'EM_ROTA') return false;
      if (filter === 'ativos' && c.status === 'INATIVO') return false;
      if (filter === 'inativos' && c.status !== 'INATIVO') return false;
      if (filter === 'ocorrencia' && c.ocorrenciasAbertas === 0) return false;
      if (!qq) return true;
      if (qd.length >= 4 && c.cnpj.replace(/\D/g, '').includes(qd)) return true;
      return norm(
        [c.nome, c.nomeFantasia, c.contato, c.telefone, c.email, c.cidadeBase, c.destinoFrequente, c.ultimoFrete?.protocol, c.ultimaEntrega?.protocol].join(' ')
      ).includes(qq);
    });
    return list.sort((a, b) =>
      sort === 'az'
        ? (a.nomeFantasia || a.nome).localeCompare(b.nomeFantasia || b.nome, 'pt-BR')
        : sort === 'fretes'
        ? b.totalFretes - a.totalFretes
        : Number(b.status === 'EM_ROTA') - Number(a.status === 'EM_ROTA') || b.ultimaAtividadeIso.localeCompare(a.ultimaAtividadeIso)
    );
  }, [customers, q, filter, sort]);

  const FILTERS: { id: Filter; label: string; n: number }[] = [
    { id: 'todos', label: 'Todos', n: customers.length },
    { id: 'rota', label: 'Em rota agora', n: kpis.clientesRota },
    { id: 'ativos', label: 'Ativos', n: customers.filter((c) => c.status !== 'INATIVO').length },
    { id: 'inativos', label: 'Inativos', n: customers.filter((c) => c.status === 'INATIVO').length },
    { id: 'ocorrencia', label: 'Com ocorrência', n: customers.filter((c) => c.ocorrenciasAbertas > 0).length },
  ];

  return (
    <div className="cv">
      <header className="cv-hero">
        <div className="cv-hero-glow" />
        <div className="cv-hero-copy">
          <span className="cv-live-badge"><i /> Ao vivo{updatedAt ? ` · atualizado ${updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}</span>
          <h1>Carteira de Clientes</h1>
          <p>Cada cliente da RODOVAR com as viagens em tempo real, a última entrega, os canhotos e o histórico completo.</p>
        </div>
        <div className="cv-hero-kpis">
          <div><strong>{kpis.total}</strong><span>clientes</span></div>
          <div className="is-live"><strong>{kpis.rota}</strong><span>fretes em rota</span></div>
          <div><strong>{kpis.entregasMes}</strong><span>entregas no mês</span></div>
          <div className={kpis.ocorrencias ? 'is-warn' : ''}><strong>{kpis.ocorrencias}</strong><span>ocorrências</span></div>
        </div>
      </header>

      {customers.some((c) => c.emAndamento > 0 && c.ultimoFrete && c.ultimoFrete.situacao !== 'CONCLUIDO') && (
        <div className="cv-ticker" aria-label="Clientes com frete em rota agora">
          <span className="cv-ticker-label"><i /> Em rota agora</span>
          <div className="cv-ticker-track">
            <div className="cv-ticker-run">
              {[0, 1].map((rep) =>
                customers
                  .filter((c) => c.emAndamento > 0 && c.ultimoFrete && c.ultimoFrete.situacao !== 'CONCLUIDO')
                  .map((c) => (
                    <button key={`${rep}-${c.key}`} type="button" tabIndex={rep ? -1 : 0} aria-hidden={rep ? true : undefined} onClick={() => setOpenKey(c.key)}>
                      <b>{c.nomeFantasia || c.nome}</b>
                      <span>{c.ultimoFrete!.protocol}</span>
                      {c.ultimoFrete!.origem} <ArrowRight size={11} /> {c.ultimoFrete!.destino}
                      <em>{c.ultimoFrete!.monitoramentoLabel || c.ultimoFrete!.situacaoLabel}</em>
                    </button>
                  )),
              )}
            </div>
          </div>
        </div>
      )}

      <div className="cv-toolbar">
        <label className="cv-search">
          <Search size={17} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente, CNPJ, contato, cidade ou protocolo do frete…" aria-label="Buscar cliente" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Limpar busca"><X size={15} /></button>}
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
          <option value="atividade">Atividade recente</option>
          <option value="fretes">Mais fretes</option>
          <option value="az">Nome (A–Z)</option>
        </select>
        <button type="button" className="cv-refresh" onClick={() => void load(true)} aria-label="Atualizar agora"><RefreshCw size={16} /></button>
      </div>
      <div className="cv-chips" role="tablist" aria-label="Filtrar clientes">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className="cv-chip" onClick={() => setFilter(f.id)}>
            {f.label} <span>{f.n}</span>
          </button>
        ))}
      </div>

      <CustomerDuplicatesPanel version={version} onChanged={() => void load(true)} />
      {error && <div className="cv-alert"><AlertTriangle size={16} /> {error}</div>}

      {loading ? (
        <div className="cv-grid">{[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="cv-card cv-skel" />)}</div>
      ) : visible.length === 0 ? (
        <div className="cv-empty">
          <Building2 size={34} />
          <strong>{customers.length === 0 ? 'Nenhum cliente ainda' : 'Nenhum cliente encontrado'}</strong>
          <span>{customers.length === 0 ? 'Os clientes aparecem aqui assim que o Comercial cadastra o primeiro frete.' : 'Tente outro nome, CNPJ ou filtro.'}</span>
        </div>
      ) : (
        <div className="cv-grid">
          {visible.map((c) => (
            <button key={c.key} type="button" className={`cv-card ${flash.has(c.key) ? 'is-flash' : ''} ${c.status === 'EM_ROTA' ? 'is-live' : ''}`} onClick={() => setOpenKey(c.key)}>
              <CustomerCoverArt customer={c} />
              <span className="cv-avatar" style={{ ['--h' as string]: hue(c.nome) }} aria-hidden="true">{initials(c.nomeFantasia || c.nome) || <Building2 size={18} />}</span>
              <div className="cv-card-top">
                <StatusPill c={c} />
                {flash.has(c.key) && <span className="cv-pill cv-pill--new">Atualizado agora</span>}
              </div>
              <div className="cv-card-body">
                <div className="cv-card-title">
                  <h3>{c.nomeFantasia || c.nome}</h3>
                  <p className="cv-card-doc">{c.cnpj ? formatDoc(c.cnpj) : c.nomeFantasia ? c.nome : 'CNPJ não informado'}</p>
                </div>
                <div className="cv-card-contact">
                  {c.contato && <span><User size={13} /> {c.contato}</span>}
                  {c.telefone && <span><Phone size={13} /> {c.telefone}</span>}
                  {c.cidadeBase && <span><MapPin size={13} /> {c.cidadeBase}</span>}
                </div>
                <div className="cv-card-stats">
                  <div><strong>{c.totalFretes}</strong><span>fretes</span></div>
                  <div><strong>{c.entregues}</strong><span>entregues</span></div>
                  <div className={c.emAndamento ? 'is-live' : ''}><strong>{c.emAndamento}</strong><span>em rota</span></div>
                </div>
                {c.ultimoFrete ? (
                  <div className={`cv-route ${c.ultimoFrete.situacao === 'CONCLUIDO' ? 'is-done' : 'is-moving'}`}>
                    <div className="cv-route-head">
                      <span><Clock size={12} /> Último frete · {timeAgo(c.ultimaAtividadeIso)}</span>
                      <b>{c.ultimoFrete.protocol}</b>
                    </div>
                    <div className="cv-route-line">
                      <span className="cv-route-city">{c.ultimoFrete.origem}</span>
                      <span className="cv-route-track" aria-hidden="true"><i /></span>
                      <span className="cv-route-city cv-route-city--end">{c.ultimoFrete.destino}</span>
                    </div>
                    <span className="cv-route-status">{c.ultimoFrete.situacao === 'CONCLUIDO' ? 'Entregue' : c.ultimoFrete.monitoramentoLabel || c.ultimoFrete.situacaoLabel}</span>
                  </div>
                ) : (
                  <div className="cv-route cv-route--empty"><span className="cv-muted">Sem fretes ainda</span></div>
                )}
                <div className="cv-card-foot">
                  {showValues && c.faturamentoCentavos !== null && c.faturamentoCentavos > 0 ? <span className="cv-card-money">{brl(c.faturamentoCentavos)} faturado</span> : <span />}
                  <span className="cv-card-cta">Abrir ficha <ArrowRight size={14} /></span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {openKey && <CustomerDrawer customerKey={openKey} version={version} reportBy={reportBy} onClose={() => setOpenKey('')} />}
    </div>
  );
}
