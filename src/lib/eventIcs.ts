import type { CorporateEvent } from '../types';

/** Baixa um evento da agenda como arquivo .ics (Google Agenda, Outlook, iPhone). */
export function exportEventIcs(evt: CorporateEvent): void {
  const cleanDate = (evt.dateIso || '2027-02-15').replace(/-/g, '');
  const icsContent = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Transportadora RODOVAR//RODOVAR CONECTA v2.0//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${evt.id}@rodovar.com.br`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
    `DTSTART;VALUE=DATE:${cleanDate}`,
    `SUMMARY:[RODOVAR] ${evt.title}`,
    `LOCATION:${evt.location}`,
    `DESCRIPTION:${evt.description} (Horário: ${evt.time} | Organizador: ${evt.organizer})`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `evento-rodovar-${evt.id}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
