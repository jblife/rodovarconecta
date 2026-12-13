// Visão "Diária" da Agenda: o que vai acontecer no dia escolhido (linha do tempo de eventos,
// aniversariantes) e, quando o dia está livre, os próximos compromissos para não ficar em branco.
import React from 'react';
import { CalendarClock, CalendarPlus, CheckCircle2, ChevronRight, Clock, Gift, MapPin, Sparkles, User, Users, XCircle } from 'lucide-react';
import type { Birthday } from './AgendaBirthdays';

const CAT_COLOR: Record<string, string> = {
  Reunião: '#2563eb',
  Treinamento: '#7c3aed',
  'Evento Corporativo': '#d97706',
  'Comunicado de Agenda': '#0891b2',
  Outro: '#475569',
};

const timesOf = (e: any): { start: string; end: string; allDay: boolean } => {
  const allDay = !!e.allDay || e.time === 'Dia inteiro';
  const t = String(e.time || '').match(/\d\d:\d\d/g) || [];
  return { allDay, start: e.start || t[0] || '', end: e.end || t[1] || '' };
};
const longDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 86_400_000);
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

function relative(date: string, today: string): { label: string; tone: string } {
  const n = daysBetween(today, date);
  if (n === 0) return { label: 'Hoje', tone: 'is-today' };
  if (n === 1) return { label: 'Amanhã', tone: 'is-soon' };
  if (n === -1) return { label: 'Ontem', tone: 'is-past' };
  return n > 0 ? { label: `Em ${n} dias`, tone: 'is-soon' } : { label: `Há ${-n} dias`, tone: 'is-past' };
}

export function AgendaDayView({
  date,
  today,
  events,
  birthdays,
  upcoming,
  categoryOf,
  canCreate,
  onOpen,
  onCreate,
  onGoTo,
}: {
  date: string;
  today: string;
  events: any[];
  birthdays: Birthday[];
  upcoming: { date: string; event: any }[];
  categoryOf: (e: any) => string;
  canCreate: boolean;
  onOpen: (id: string) => void;
  onCreate: (date: string) => void;
  onGoTo: (date: string) => void;
}) {
  const rel = relative(date, today);
  const active = events.filter((e) => !e.cancelled);
  const now = new Date();
  const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dayNum = Number(date.slice(8, 10));
  const month = new Date(date + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long' });
  const weekday = new Date(date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' });

  return (
    <div className="agd">
      {/* Cabeçalho do dia */}
      <header className="agd-hero">
        <div className="agd-hero-date">
          <strong>{dayNum}</strong>
          <span>
            <b>{weekday}</b>
            {month} de {date.slice(0, 4)}
          </span>
        </div>
        <div className="agd-hero-info">
          <span className={`agd-rel ${rel.tone}`}>{rel.label}</span>
          <div className="agd-hero-stats">
            <span><CalendarClock size={15} /> {active.length} evento{active.length === 1 ? '' : 's'}</span>
            <span><Gift size={15} /> {birthdays.length} aniversário{birthdays.length === 1 ? '' : 's'}</span>
          </div>
        </div>
        {canCreate && (
          <button type="button" className="agd-create" onClick={() => onCreate(date)}>
            <CalendarPlus size={17} /> Criar evento neste dia
          </button>
        )}
      </header>

      {/* Aniversariantes do dia */}
      {birthdays.length > 0 && (
        <section className="agd-bdays" aria-label="Aniversariantes do dia">
          <span className="agd-bdays-icon"><Sparkles size={18} /></span>
          <div className="agd-bdays-text">
            <b>{birthdays.length === 1 ? 'Aniversariante do dia' : 'Aniversariantes do dia'}</b>
            <span>Deixe uma mensagem de parabéns!</span>
          </div>
          <div className="agd-bdays-people">
            {birthdays.map((b) => (
              <span key={b.id} className="agd-person" title={[b.nome, b.cargo, b.setor].filter(Boolean).join(' · ')}>
                {b.foto ? <img src={b.foto} alt="" /> : <i>{initials(b.nome)}</i>}
                <span><b>{b.nome.split(/\s+/)[0]}{b.voce ? ' (você)' : ''}</b><small>{b.setor || b.cargo}</small></span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Linha do tempo de eventos */}
      {events.length > 0 ? (
        <ol className="agd-timeline" aria-label={`Eventos de ${longDate(date)}`}>
          {events.map((e) => {
            const t = timesOf(e);
            const cat = categoryOf(e);
            const color = CAT_COLOR[cat] || CAT_COLOR.Outro;
            const live = date === today && !t.allDay && t.start && t.end && nowHm >= t.start && nowHm < t.end && !e.cancelled;
            const done = (date < today || (date === today && !t.allDay && t.end && nowHm >= t.end)) && !e.cancelled;
            return (
              <li key={e.id} className={`agd-item ${e.cancelled ? 'is-cancelled' : ''} ${live ? 'is-live' : ''} ${done ? 'is-done' : ''}`} style={{ '--cat': color } as React.CSSProperties}>
                <div className="agd-time">
                  {t.allDay ? <b>Dia inteiro</b> : <><b>{t.start || '—'}</b>{t.end && <small>até {t.end}</small>}</>}
                </div>
                <span className="agd-dot" aria-hidden="true" />
                <button type="button" className="agd-card" onClick={() => onOpen(e.id)}>
                  <span className="agd-card-top">
                    <span className="agd-cat">{e.cancelled ? 'Cancelado' : cat}</span>
                    {live && <span className="agd-live">● Acontecendo agora</span>}
                    {done && <span className="agd-done">Concluído</span>}
                    {e.priority && e.priority !== 'Normal' && <span className="agd-prio">{e.priority}</span>}
                  </span>
                  <strong className="agd-title">{e.title}</strong>
                  {e.description && <span className="agd-desc">{e.description}</span>}
                  <span className="agd-meta">
                    {e.location && <span><MapPin size={13} /> {e.location}</span>}
                    {e.organizer && <span><User size={13} /> {e.organizer}</span>}
                    {typeof e.participantCount === 'number' && <span><Users size={13} /> {e.confirmedCount ?? 0} de {e.participantCount} confirmados</span>}
                  </span>
                  <span className="agd-card-foot">
                    {e.response === 'Confirmado' ? (
                      <span className="agd-rsvp is-yes"><CheckCircle2 size={13} /> Você confirmou</span>
                    ) : e.response === 'Recusado' ? (
                      <span className="agd-rsvp is-no"><XCircle size={13} /> Você recusou</span>
                    ) : (
                      <span className="agd-rsvp"><Clock size={13} /> Aguardando sua resposta</span>
                    )}
                    <span className="agd-open">Ver detalhes <ChevronRight size={14} /></span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <section className="agd-empty">
          <span className="agd-empty-icon"><CalendarClock size={28} /></span>
          <b>{birthdays.length ? 'Nenhum evento marcado para este dia' : 'Dia livre na agenda'}</b>
          <p>Não há reuniões, treinamentos ou eventos em {longDate(date)}.</p>
          {canCreate && (
            <button type="button" className="agd-create is-ghost" onClick={() => onCreate(date)}>
              <CalendarPlus size={16} /> Criar evento neste dia
            </button>
          )}
        </section>
      )}

      {/* Próximos compromissos (para o dia nunca ficar em branco) */}
      {upcoming.length > 0 && (
        <section className="agd-next" aria-label="Próximos eventos">
          <h3>Próximos na agenda</h3>
          <div className="agd-next-list">
            {upcoming.map(({ date: d, event: e }) => {
              const t = timesOf(e);
              const cat = categoryOf(e);
              return (
                <button key={e.id + d} type="button" className="agd-next-item" style={{ '--cat': CAT_COLOR[cat] || CAT_COLOR.Outro } as React.CSSProperties} onClick={() => onGoTo(d)}>
                  <span className="agd-next-date">
                    <b>{Number(d.slice(8, 10))}</b>
                    <small>{new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small>
                  </span>
                  <span className="agd-next-body">
                    <strong>{e.title}</strong>
                    <small>{shortDate(d)} · {t.allDay ? 'Dia inteiro' : t.start}{e.location ? ` · ${e.location}` : ''}</small>
                  </span>
                  <span className="agd-cat">{cat}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
