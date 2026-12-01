// Página pública de rastreio (sem login): o cliente acompanha o frete pelo link enviado pela RODOVAR.
import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, CloudSun, MapPin, Package, RefreshCw, ShieldCheck, Truck, XCircle } from 'lucide-react';
import { CarrierBrandLogo } from '../lib/carrierLogos';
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
}

const SUPPORT_PHONE = '71 98231-9773';
const SUPPORT_WA = '5571982319773';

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

  useEffect(() => {
    document.title = 'Rastreio de carga · RODOVAR';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    return () => {
      window.clearInterval(id);
      meta.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!data) {
    return (
      <main className="ptk ptk-center">
        <img src="/assets/aistudio/RODOVAR-LOGO-recortado.png" alt="RODOVAR" className="ptk-center-logo" />
        {error ? (
          <div className="ptk-error" role="alert">
            <XCircle size={28} />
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

  return (
    <main className="ptk">
      <header className="ptk-hero" data-tone={tone}>
        <div className="ptk-hero-top">
          <CarrierBrandLogo brand={data.marca} size="lg" />
          <span className="ptk-secure"><ShieldCheck size={14} /> Rastreio oficial</span>
        </div>
        <p className="ptk-kicker">Frete {data.protocolo} · {data.cliente}</p>
        <h1 className="ptk-status">
          {data.cancelado ? <XCircle size={30} /> : entregue ? <CheckCircle2 size={30} /> : <Truck size={30} />}
          {statusLabel}
        </h1>
        <p className="ptk-route">
          <span>{data.origem}</span>
          <span className="ptk-route-line" aria-hidden="true" />
          <span>{data.destino}</span>
        </p>
        {!data.cancelado && (
          <div className="ptk-progress" role="progressbar" aria-valuenow={data.progresso} aria-valuemin={0} aria-valuemax={100} aria-label="Andamento do frete">
            <div className="ptk-progress-fill" style={{ width: `${data.progresso}%` }} />
            <span className="ptk-progress-truck" style={{ left: `${data.progresso}%` }}><Truck size={18} /></span>
          </div>
        )}
        <div className="ptk-hero-meta">
          <div>
            <span>{entregue ? 'Entregue em' : 'Previsão de entrega'}</span>
            <strong>{entregue ? fmtWhen(data.entregueEm) || fmtDate(data.previsao.data) : fmtDate(data.previsao.data)}</strong>
            {!entregue && data.previsao.janela && <small>Janela {data.previsao.janela}</small>}
          </div>
          {!data.cancelado && <div><span>Andamento</span><strong>{data.progresso}%</strong>{data.previsao.atrasado && <small className="ptk-late">Previsão em revisão pela equipe</small>}</div>}
        </div>
      </header>

      <section className="ptk-steps" aria-label="Etapas do frete">
        {data.etapas.map((s, i) => (
          <div key={s.key} className="ptk-step" data-status={s.status}>
            <span className="ptk-dot">{s.status === 'feito' ? <CheckCircle2 size={16} /> : i + 1}</span>
            <span className="ptk-step-label">{s.label}</span>
          </div>
        ))}
      </section>

      <section className="ptk-grid">
        {data.ultimaPosicao && (
          <article className="ptk-card ptk-card-wide">
            <h2><MapPin size={16} /> Última posição informada</h2>
            <p className="ptk-big">{data.ultimaPosicao.local}</p>
            {data.ultimaPosicao.em && <p className="ptk-muted">Atualizada em {fmtWhen(data.ultimaPosicao.em)}</p>}
            {(data.motorista || data.veiculo) && <p className="ptk-muted">{data.motorista && `Motorista ${data.motorista}`}{data.motorista && data.veiculo && ' · '}{data.veiculo && `Veículo ${data.veiculo}`}</p>}
          </article>
        )}
        <article className="ptk-card">
          <h2><CalendarClock size={16} /> Coleta</h2>
          <p className="ptk-big">{data.coleta.realizadaEm ? fmtWhen(data.coleta.realizadaEm) : fmtDate(data.coleta.data)}</p>
          <p className="ptk-muted">{data.coleta.realizadaEm ? 'Coleta realizada' : data.coleta.janela ? `Programada · ${data.coleta.janela}` : 'Programada'}</p>
          <p className="ptk-muted">{data.origem}</p>
        </article>
        <article className="ptk-card">
          <h2><Clock size={16} /> Entrega</h2>
          <p className="ptk-big">{entregue ? fmtWhen(data.entregueEm) || 'Concluída' : fmtDate(data.previsao.data)}</p>
          <p className="ptk-muted">{entregue ? 'Entrega realizada' : data.previsao.janela ? `Previsão · ${data.previsao.janela}` : 'Previsão'}</p>
          <p className="ptk-muted">{data.destino}</p>
        </article>
        <article className="ptk-card">
          <h2><Package size={16} /> Carga</h2>
          <p className="ptk-big">{data.carga.tipo || 'Carga geral'}</p>
          <p className="ptk-muted">
            {data.carga.volumes ? `${data.carga.volumes} volume${data.carga.volumes > 1 ? 's' : ''}` : ''}
            {data.carga.volumes && data.carga.pesoKg ? ' · ' : ''}
            {data.carga.pesoKg ? `${data.carga.pesoKg.toLocaleString('pt-BR')} kg` : ''}
          </p>
        </article>
        {data.clima && (
          <article className="ptk-card">
            <h2><CloudSun size={16} /> Clima no destino</h2>
            <p className="ptk-big">{data.clima.temperatura != null ? `${Math.round(data.clima.temperatura)}°C · ` : ''}{data.clima.descricao}</p>
            <p className="ptk-muted">{data.clima.cidade}{data.clima.chanceChuva != null ? ` · chance de chuva ${data.clima.chanceChuva}%` : ''}</p>
          </article>
        )}
      </section>

      {data.eventos.length > 0 && (
        <section className="ptk-card ptk-timeline" aria-label="Histórico">
          <h2><Clock size={16} /> Histórico</h2>
          <ol>
            {data.eventos.map((e, i) => (
              <li key={i}>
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

      <footer className="ptk-footer">
        <button type="button" className="ptk-btn ptk-btn-ghost" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'ptk-spin' : ''} /> Atualizar
        </button>
        <p>Atualizado automaticamente a cada minuto{checkedAt ? ` · última consulta ${checkedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}.</p>
        <p>Dúvidas sobre a sua carga? <a href={`https://wa.me/${SUPPORT_WA}`} target="_blank" rel="noopener noreferrer">WhatsApp {SUPPORT_PHONE}</a></p>
        <p className="ptk-legal">Transportadora RODOVAR · unidade {data.unidade}. Este link mostra somente o andamento do frete.</p>
      </footer>
    </main>
  );
}
