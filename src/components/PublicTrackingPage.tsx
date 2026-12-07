// Página pública de rastreio (sem login): o cliente acompanha o frete pelo link enviado pela RODOVAR.
// Mapa com a rota, origem, destino e o caminhão ao vivo (quando o motorista compartilha o GPS).
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, CloudSun, MapPin, MessageCircle, Navigation, Package, RefreshCw, ShieldCheck, Truck, User, XCircle } from 'lucide-react';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import { TrackingMap, type LatLng } from './tracking/TrackingMap';
import './PublicTrackingPage.css';

interface Etapa { key: string; label: string; status: 'feito' | 'atual' | 'pendente' | 'cancelado' }
interface Rastreio {
  protocolo: string;
  marca: any;
  unidade: string;
  cliente: string;
  origem: string;
  destino: string;
  carga: { tipo: string; volumes: number; pesoKg: number };
  coleta: { data: string; janela: string; realizadaEm: string };
  previsao: { data: string; janela: string; atrasado: boolean };
  entregueEm: string;
  cancelado: boolean;
  etapa: number;
  etapas: Etapa[];
  progresso: number;
  ultimaPosicao: { local: string; em: string } | null;
  motorista: string;
  veiculo: string;
  eventos: { quando: string; titulo: string; detalhe?: string }[];
  atualizadoEm: string;
  clima: { cidade: string; descricao: string; temperatura: number | null; chanceChuva: number | null; risco?: string } | null;
  mapa?: {
    origem: LatLng | null;
    destino: LatLng | null;
    linha: LatLng[];
    motorista: { lat: number; lng: number; em: string; precisaoM: number | null; velocidadeKmh: number | null; local: string } | null;
  };
}

const SUPPORT_PHONE = '(71) 9914-5629';
const SUPPORT_WA = '557199145629';

const fmtDate = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  const s = dt.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const fmtWhen = (v: string) => {
  if (!v) return '';
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return v;
  return new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return 'agora mesmo';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  return `há ${Math.round(s / 3600)} h`;
};
/** Ponto ao longo da linha da rota na fração p (0–1), para a posição estimada. */
function alongLine(line: LatLng[], p: number): LatLng | null {
  if (line.length < 2) return null;
  const seg = line.slice(1).map((b, i) => Math.hypot(b[0] - line[i][0], b[1] - line[i][1]));
  const total = seg.reduce((a, b) => a + b, 0);
  let target = total * Math.min(1, Math.max(0, p));
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i]) {
      const t = seg[i] ? target / seg[i] : 0;
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
    }
    target -= seg[i];
  }
  return line[line.length - 1];
}

export default function PublicTrackingPage({ token }: { token: string }) {
  const [data, setData] = useState<Rastreio | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/publico/rastreio/${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.rastreio) throw new Error(json?.error || 'Não foi possível carregar o rastreio.');
      setData(json.rastreio);
      setError('');
      setCheckedAt(new Date());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const live = !!data?.mapa?.motorista;
  useEffect(() => {
    document.title = 'Rastreio de carga · RODOVAR';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  useEffect(() => {
    void load();
    // Com o motorista ao vivo atualiza a cada 20s; sem ele, a cada minuto
    const id = window.setInterval(() => document.visibilityState === 'visible' && void load(), live ? 20_000 : 60_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, live]);

  const mapInfo = useMemo(() => {
    const m = data?.mapa;
    if (!data || !m) return null;
    if (m.motorista) return { pos: [m.motorista.lat, m.motorista.lng] as LatLng, estimado: false };
    // Sem GPS: em trânsito mostra a posição estimada pela rota (marcada como estimada)
    const line = m.linha.length > 1 ? m.linha : m.origem && m.destino ? [m.origem, m.destino] : [];
    if (!data.cancelado && (data.etapa === 3 || data.etapa === 4) && line.length > 1) {
      const p = alongLine(line, (data.progresso - 35) / 55);
      return p ? { pos: p, estimado: true } : null;
    }
    return { pos: null, estimado: false };
  }, [data]);

  if (!data) {
    return (
      <main className="ptk ptk-center">
        <img src="/assets/aistudio/RODOVAR-LOGO-recortado.png" alt="RODOVAR" className="ptk-center-logo" />
        {error ? (
          <div className="ptk-error" role="alert">
            <img src="/assets/rodovinho/rodovinho.webp" alt="Rodovinho, mascote da RODOVAR" className="ptk-mascot-err" />
            <h1>Link indisponível</h1>
            <p>{error}</p>
            <a href={`https://wa.me/${SUPPORT_WA}`} target="_blank" rel="noopener noreferrer" className="ptk-btn">Falar com a RODOVAR</a>
          </div>
        ) : (
          <p className="ptk-loading" aria-live="polite"><RefreshCw size={16} className="ptk-spin" /> Carregando rastreio…</p>
        )}
      </main>
    );
  }

  const entregue = data.etapa === 5 && !data.cancelado;
  const statusLabel = data.cancelado ? 'Frete cancelado' : data.etapas[data.etapa]?.label || 'Em andamento';
  const tone = data.cancelado ? 'cancel' : entregue ? 'done' : data.previsao.atrasado ? 'late' : 'go';
  const gps = data.mapa?.motorista || null;
  const hasMap = !!(data.mapa && (data.mapa.origem || data.mapa.destino || gps));

  return (
    <main className="ptk">
      <div className="ptk-shell">
        <header className="ptk-top">
          <CarrierBrandLogo brand={data.marca} size="lg" />
          <span className="ptk-secure"><ShieldCheck size={14} /> Rastreio oficial</span>
        </header>

        <section className="ptk-hero" data-tone={tone}>
          <div className="ptk-hero-main">
            <p className="ptk-kicker">Frete {data.protocolo} · {data.cliente}</p>
            <h1 className="ptk-status">
              <span className="ptk-status-icon">{data.cancelado ? <XCircle size={26} /> : entregue ? <CheckCircle2 size={26} /> : <Truck size={26} />}</span>
              {statusLabel}
            </h1>
            <div className="ptk-route">
              <span className="ptk-route-city"><i className="ptk-a">A</i>{data.origem}</span>
              {!data.cancelado && (
                <div className="ptk-progress" role="progressbar" aria-valuenow={data.progresso} aria-valuemin={0} aria-valuemax={100} aria-label="Andamento do frete">
                  <div className="ptk-progress-fill" style={{ width: `${data.progresso}%` }} />
                  <span className="ptk-progress-truck" style={{ left: `${data.progresso}%` }}><Truck size={15} /></span>
                </div>
              )}
              <span className="ptk-route-city ptk-route-city--end"><i className="ptk-b">B</i>{data.destino}</span>
            </div>
          </div>
          <div className="ptk-hero-side">
            <div className="ptk-eta">
              <span>{entregue ? 'Entregue em' : 'Previsão de entrega'}</span>
              <strong>{entregue ? fmtWhen(data.entregueEm) || fmtDate(data.previsao.data) : fmtDate(data.previsao.data)}</strong>
              {!entregue && data.previsao.janela && <small>Janela {data.previsao.janela}</small>}
              {data.previsao.atrasado && <small className="ptk-late">Previsão em revisão pela equipe</small>}
            </div>
            {!data.cancelado && (
              <div className="ptk-ring" style={{ ['--p' as string]: data.progresso }}>
                <b>{data.progresso}%</b>
                <small>andamento</small>
              </div>
            )}
          </div>
        </section>

        <div className="ptk-layout">
          <div className="ptk-col-main">
            {hasMap && (
              <section className="ptk-map-card">
                <div className="ptk-map-head">
                  {gps ? (
                    <span className="ptk-live"><i /> Motorista ao vivo · {ago(gps.em)}</span>
                  ) : mapInfo?.estimado ? (
                    <span className="ptk-est"><Navigation size={13} /> Posição estimada pela rota</span>
                  ) : (
                    <span className="ptk-est"><MapPin size={13} /> Rota do frete</span>
                  )}
                  {gps?.local && <span className="ptk-map-place">{gps.local}</span>}
                </div>
                <div className="ptk-map">
                  <TrackingMap
                    origem={data.mapa!.origem}
                    destino={data.mapa!.destino}
                    linha={data.mapa!.linha}
                    motorista={mapInfo?.pos || null}
                    motoristaPrecisaoM={gps?.precisaoM ?? null}
                    motoristaLabel={gps ? (data.motorista ? `${data.motorista}${gps.velocidadeKmh ? ` · ${gps.velocidadeKmh} km/h` : ''}` : 'Caminhão') : mapInfo?.estimado ? 'Estimado' : undefined}
                    origemLabel={data.origem}
                    destinoLabel={data.destino}
                  />
                </div>
              </section>
            )}

            <section className="ptk-steps" aria-label="Etapas do frete">
              {data.etapas.map((s, i) => (
                <div key={s.key} className="ptk-step" data-status={s.status}>
                  <span className="ptk-dot">{s.status === 'feito' ? <CheckCircle2 size={15} /> : i + 1}</span>
                  <span className="ptk-step-label">{s.label}</span>
                </div>
              ))}
            </section>

            {data.eventos.length > 0 && (
              <section className="ptk-card ptk-timeline" aria-label="Histórico">
                <h2><Clock size={15} /> Histórico</h2>
                <ol>
                  {data.eventos.map((e, i) => (
                    <li key={i} data-first={i === 0 || undefined}>
                      <span className="ptk-tl-dot" />
                      <div>
                        <strong>{e.titulo}</strong>
                        {e.detalhe && <p>{e.detalhe}</p>}
                        <time>{fmtWhen(e.quando)}</time>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          <aside className="ptk-col-side">
            {(data.motorista || data.veiculo || data.ultimaPosicao) && (
              <article className="ptk-card ptk-card-dark">
                <h2><User size={15} /> Na estrada</h2>
                {data.motorista && <p className="ptk-big">{data.motorista}</p>}
                {data.veiculo && <p className="ptk-muted">Veículo {data.veiculo}</p>}
                {gps ? (
                  <p className="ptk-muted">GPS ao vivo{gps.local ? ` · ${gps.local}` : ''}</p>
                ) : (
                  data.ultimaPosicao && <p className="ptk-muted">Última posição: {data.ultimaPosicao.local}{data.ultimaPosicao.em ? ` · ${fmtWhen(data.ultimaPosicao.em)}` : ''}</p>
                )}
              </article>
            )}
            <article className="ptk-card">
              <h2><CalendarClock size={15} /> Coleta</h2>
              <p className="ptk-big">{data.coleta.realizadaEm ? fmtWhen(data.coleta.realizadaEm) : fmtDate(data.coleta.data)}</p>
              <p className="ptk-muted">{data.coleta.realizadaEm ? 'Coleta realizada' : data.coleta.janela ? `Programada · ${data.coleta.janela}` : 'Programada'}</p>
              <p className="ptk-muted">{data.origem}</p>
            </article>
            <article className="ptk-card">
              <h2><Clock size={15} /> Entrega</h2>
              <p className="ptk-big">{entregue ? fmtWhen(data.entregueEm) || 'Concluída' : fmtDate(data.previsao.data)}</p>
              <p className="ptk-muted">{entregue ? 'Entrega realizada' : data.previsao.janela ? `Previsão · ${data.previsao.janela}` : 'Previsão'}</p>
              <p className="ptk-muted">{data.destino}</p>
            </article>
            <article className="ptk-card">
              <h2><Package size={15} /> Carga</h2>
              <p className="ptk-big">{data.carga.tipo || 'Carga geral'}</p>
              <p className="ptk-muted">
                {data.carga.volumes ? `${data.carga.volumes} volume${data.carga.volumes > 1 ? 's' : ''}` : ''}
                {data.carga.volumes && data.carga.pesoKg ? ' · ' : ''}
                {data.carga.pesoKg ? `${data.carga.pesoKg.toLocaleString('pt-BR')} kg` : ''}
              </p>
            </article>
            {data.clima && (
              <article className="ptk-card">
                <h2><CloudSun size={15} /> Clima no destino</h2>
                <p className="ptk-big">{data.clima.temperatura != null ? `${Math.round(data.clima.temperatura)}°C · ` : ''}{data.clima.descricao}</p>
                <p className="ptk-muted">{data.clima.cidade}{data.clima.chanceChuva != null ? ` · chance de chuva ${data.clima.chanceChuva}%` : ''}</p>
              </article>
            )}
            <article className="ptk-mascot-card">
              <img src="/assets/rodovinho/rodovinho.webp" alt="Rodovinho, mascote da RODOVAR" className="rodovinho-bob" />
              <div>
                <strong>Sua carga em primeiro lugar.</strong>
                <p>{entregue ? 'Entregue com cuidado. Obrigado por confiar na RODOVAR!' : gps ? 'Estou de olho no caminhão com você, em tempo real!' : 'Nossa equipe acompanha cada etapa até a entrega.'}</p>
              </div>
            </article>
            <a className="ptk-wa" href={`https://wa.me/${SUPPORT_WA}?text=${encodeURIComponent(`Olá! Gostaria de informações sobre o frete ${data.protocolo}.`)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={18} /> Falar com a RODOVAR <small>{SUPPORT_PHONE}</small>
            </a>
          </aside>
        </div>

        <footer className="ptk-footer">
          <button type="button" className="ptk-btn ptk-btn-ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'ptk-spin' : ''} /> Atualizar
          </button>
          <p>Atualizado automaticamente{live ? ' a cada 20 segundos' : ' a cada minuto'}{checkedAt ? ` · última consulta ${checkedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}.</p>
          <p className="ptk-legal">Transportadora RODOVAR · unidade {data.unidade}. Este link mostra somente o andamento do frete.</p>
        </footer>
      </div>
    </main>
  );
}
