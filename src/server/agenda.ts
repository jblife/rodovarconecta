import { publishNotification } from './realtimeBus.ts';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import type {Express} from 'express';import {resolveDataRoot} from './dataRoot.ts';
import {persistStateSnapshotToNeon,persistAgendaEventToNeon,deleteAgendaEventFromNeon} from '../../neon.ts';
import {hasPagePermission,shouldUserReceiveNotification} from '../lib/permissions.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import { pruneModuleNotifications } from './notificationPrune.ts';
export const agendaCreator=(u:any)=>u.accessLevel==='ADMINISTRADOR'||['DIRETORIA','RH'].includes(u.accessProfile)||u.accessLevel==='DIRETORIA'||u.roleTitle==='Gerência Administrativa'||u.permissoesPaginas?.includes('agenda_criar');
let activeAgendaState:any=null;
export function hydrateAgendaFromPayload(payload:any){
 if(!activeAgendaState||!payload||typeof payload!=='object')return;
 if(Array.isArray(payload.events))activeAgendaState.events=payload.events;
 if(Array.isArray(payload.notifications))activeAgendaState.notifications=payload.notifications;
 if(typeof payload.imported==='boolean')activeAgendaState.imported=payload.imported;
 if(payload.keys&&typeof payload.keys==='object')activeAgendaState.keys=payload.keys;
}
export function registerAgenda(app:Express,guard:any,users:()=>any[]){
 const file=path.join(resolveDataRoot(),'data','agenda-local.json');const state:any=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{events:[],notifications:[],imported:false,keys:{}};
 activeAgendaState=state;
 const save=()=>{state.notifications=pruneModuleNotifications(state.notifications);scheduleJsonFileWrite(file,()=>state);void persistStateSnapshotToNeon('rodovar-agenda',state);};
 const checkAgenda=(req:any,res:any,next:any)=>hasPagePermission(req.sessionUser,'agenda')?next():res.status(403).json({error:'Sem acesso ao módulo Agenda.'});
 const manage=(e:any,u:any)=>u.accessLevel==='ADMINISTRADOR'||agendaCreator(u)&&(e.ownerId===u.id||!e.ownerId&&['DIRETORIA','RH'].includes(u.accessProfile));
 const invited=(e:any,u:any)=>e.visibility==='Todos'||e.invitees?.includes(u.id)||e.sectors?.includes(u.department)||e.ownerId===u.id||(!e.visibility);
 const visible=(e:any,u:any)=>hasPagePermission(u,'agenda')&&(manage(e,u)||invited(e,u));
 const audience=(e:any)=>users().filter(u=>u.active&&u.approvalStatus==='APROVADO'&&hasPagePermission(u,'agenda')&&invited(e,u));
 // Empresas grandes: público acima de LAZY_AGENDA_AUDIENCE vira um único "modelo" de aviso; cada pessoa
 // recebe o seu quando abre a Agenda (materializeAgenda). Contagem de participantes fica em cache.
 const LAZY_AGENDA_AUDIENCE=Math.max(50,Number(process.env.RODOVAR_LAZY_AUDIENCE)||300);
 const notifIds=new Set<string>(state.notifications.map((n:any)=>n.id));
 const hasNotif=(id:string)=>{if(notifIds.size>state.notifications.length){notifIds.clear();for(const n of state.notifications)notifIds.add(n.id);}return notifIds.has(id);};
 const reminderTemplates=new Map<string,{e:any;title:string;key:string}>();
 const audienceCount=new Map<string,{at:number;n:number}>();
 const countAudience=(e:any)=>{const c=audienceCount.get(e.id);if(c&&Date.now()-c.at<60000)return c.n;const n=audience(e).length;audienceCount.set(e.id,{at:Date.now(),n});return n;};
 const pushNotif=(e:any,title:string,key:string,u:any)=>{const id='agenda:'+key+':'+u.id;if(hasNotif(id))return false;notifIds.add(id);publishNotification(u.id);state.notifications.push({id,recipientId:u.id,targetId:e.id,type:'agenda',title,subtitle:e.title,targetSection:'agenda',read:false,createdAtIso:new Date().toISOString(),timeLabel:'Agenda'});return true;};
 const notify=(e:any,title:string,key:string)=>{audienceCount.delete(e.id);if(countAudience(e)>LAZY_AGENDA_AUDIENCE){reminderTemplates.set(key,{e,title,key});return;}for(const u of audience(e))pushNotif(e,title,key,u);};
 const materializeAgenda=(u:any)=>{let ch=false;for(const t of reminderTemplates.values()){if(t.e.cancelled||!state.events.includes(t.e)){reminderTemplates.delete(t.key);continue;}if(u.active&&u.approvalStatus==='APROVADO'&&hasPagePermission(u,'agenda')&&invited(t.e,u)&&pushNotif(t.e,t.title,t.key,u))ch=true;}return ch;};
 let lastReminderPass=0;
 const audit=(e:any,u:any,action:string)=>{e.history||=[];e.history.push({id:crypto.randomUUID(),actor:u.name,action,at:new Date().toISOString()});};
 const view=(e:any,u:any)=>{const c=structuredClone(e);c.canManage=manage(e,u);c.participantCount=countAudience(e);c.confirmedCount=(e.attendees||[]).length;c.response=e.responses?.[u.id]||(e.attendees?.includes(u.id)?'Confirmado':'Pendente');if(!c.canManage&&!['ADMINISTRADOR','DIRETORIA'].includes(u.accessLevel)){delete c.responses;delete c.attendees;delete c.invitees;delete c.confirmedCount;delete c.participantCount;c.history=(c.history||[]).filter((h:any)=>!h.action.startsWith('Participação:')||h.actor===u.name);}return c;};
 app.get('/api/agenda',guard,checkAgenda,(req:any,res)=>{let changed=false;const doReminders=Date.now()-lastReminderPass>300000;if(doReminders)lastReminderPass=Date.now();for(const e of doReminders?state.events:[]){const hours=(Date.parse(e.dateIso+'T'+(e.start||e.time?.match(/\d\d:\d\d/)?.[0]||'00:00')+':00-03:00')-Date.now())/3600000;if(!e.cancelled&&hours>0&&hours<=24){const before=state.notifications.length;notify(e,'Lembrete: evento nas próximas 24h','upcoming:'+e.id+':'+e.dateIso);if(state.notifications.length>before)changed=true;}}if(materializeAgenda(req.sessionUser))changed=true;if(changed)save();res.setHeader('Cache-Control','no-store');res.json({events:state.events.filter((e:any)=>visible(e,req.sessionUser)).map((e:any)=>view(e,req.sessionUser)),canCreate:agendaCreator(req.sessionUser),notifications:state.notifications.filter((n:any)=>n.recipientId===req.sessionUser.id&&!n.dismissed&&shouldUserReceiveNotification(req.sessionUser,{type:'evento',targetSection:'agenda',title:n.title,subtitle:n.subtitle}))});});
 app.post('/api/agenda/import',guard,(req:any,res)=>{if(req.sessionUser.accessLevel!=='ADMINISTRADOR')return res.status(403).json({error:'Importação não autorizada.'});if(!state.imported){for(const e of req.body.events||[]){if(e.id&&!state.events.some((r:any)=>r.id===e.id))state.events.push({...e,history:e.history||[],responses:e.responses||{},visibility:e.visibility||'Todos'});}state.imported=true;save();}res.json({ok:true});});
 app.post('/api/agenda/read',guard,checkAgenda,(req:any,res)=>{for(const n of state.notifications)if(n.recipientId===req.sessionUser.id&&req.body.ids?.includes(n.id)){n.read=true;if(req.body.dismiss)n.dismissed=true;}save();res.json({ok:true});});
 app.post('/api/agenda/notifications/read-all',guard,checkAgenda,(req:any,res)=>{let changed=false;for(const n of state.notifications){if(n.recipientId===req.sessionUser.id&&!n.read){n.read=true;changed=true;}}if(changed)save();res.json({ok:true});});
 app.post('/api/agenda',guard,(req:any,res)=>{const b=req.body||{},u=req.sessionUser;let e=state.events.find((r:any)=>r.id===b.id);if(!agendaCreator(u)||e&&!manage(e,u))return res.status(403).json({error:'Evento não autorizado.'});if(u.accessProfile==='FINANCEIRO'&&b.department!==u.department)return res.status(403).json({error:'Criação restrita ao próprio setor.'});if(b.id&&!e)return res.status(404).json({error:'Evento não encontrado.'});if(e?.cancelled)return res.status(409).json({error:'Evento cancelado.'});if(!b.id&&!req.headers['x-idempotency-key'])return res.status(400).json({error:'Identificador obrigatório.'});if(!String(b.title||'').trim()||String(b.title).length>200||!/^\d{4}-\d{2}-\d{2}$/.test(b.dateIso)||!Number.isFinite(Date.parse(b.dateIso))||new Date(b.dateIso).toISOString().slice(0,10)!==b.dateIso||!b.allDay&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.end)||b.end<=b.start))return res.status(400).json({error:'Confira título, data e horários inicial/final.'});if(!['Reunião','Treinamento','Evento Corporativo','Comunicado de Agenda','Outro'].includes(b.category))return res.status(400).json({error:'Categoria inválida.'});if((b.attachments||[]).some((a:any)=>!/^data:(application\/pdf|image\/png|image\/jpeg);base64,/.test(a.dataUrl)||a.dataUrl.length>7e6))return res.status(400).json({error:'Anexo inválido: PDF, PNG ou JPEG até 5 MB.'});const key=u.id+':'+String(req.headers['x-idempotency-key']||'');if(!b.id&&state.keys[key])return res.json(view(state.events.find((r:any)=>r.id===state.keys[key]),u));const id=e?.id||crypto.randomUUID();const prior=e;if(!e){e={id,ownerId:u.id,attendees:[],responses:{},history:[]};state.events.push(e);}for(const field of ['title','description','category','dateIso','start','end','allDay','location','organizer','department','invitees','sectors','priority','visibility','attachments','recurrence','requireRsvp'])e[field]=b[field];e.time=b.allDay?'Dia inteiro':b.start+' - '+b.end;e.day=b.dateIso.slice(8);e.monthShort=new Date(b.dateIso+'T12:00:00').toLocaleString('pt-BR',{month:'short'}).toUpperCase();audit(e,u,prior?'Evento atualizado':'Evento criado');state.keys[key]=id;notify(e,prior?'Evento alterado':'Novo convite recebido',crypto.randomUUID());save();void persistAgendaEventToNeon(e);res.json(view(e,u));});
 app.post('/api/agenda/:id/:action',guard,(req:any,res)=>{const e=state.events.find((r:any)=>r.id===req.params.id),u=req.sessionUser,a=req.params.action;if(!e||!visible(e,u))return res.status(404).json({error:'Evento indisponível.'});if(a==='rsvp'){if(e.cancelled||!invited(e,u))return res.status(409).json({error:'Convite indisponível.'});const response=req.body.response;if(!['Confirmado','Recusado','Pendente'].includes(response))return res.status(400).json({error:'Resposta inválida.'});e.responses||={};if(e.responses[u.id]===response)return res.json({ok:true});e.responses[u.id]=response;e.attendees=(e.attendees||[]).filter((id:string)=>id!==u.id);if(response==='Confirmado')e.attendees.push(u.id);audit(e,u,'Participação: '+response);if(e.ownerId)state.notifications.push({id:'agenda:'+crypto.randomUUID(),recipientId:e.ownerId,targetId:e.id,targetSection:'agenda',type:'agenda',title:u.name+' — '+response,subtitle:e.title,read:false,createdAtIso:new Date().toISOString()});}else{if(!manage(e,u))return res.status(403).json({error:'Gerenciamento não autorizado.'});if(a==='cancel'){e.cancelled=true;audit(e,u,'Evento cancelado');notify(e,'Evento cancelado',crypto.randomUUID());}else if(a==='remind'){audit(e,u,'Lembrete enviado');notify(e,'Lembrete de participação',crypto.randomUUID());}else return res.status(400).json({error:'Ação inválida.'});}save();void persistAgendaEventToNeon(e);res.json({ok:true});});
 app.delete('/api/agenda/:id',guard,(req:any,res)=>{const idx=state.events.findIndex((r:any)=>r.id===req.params.id),u=req.sessionUser;if(idx<0)return res.status(404).json({error:'Evento não encontrado.'});const ev=state.events[idx];if(!manage(ev,u))return res.status(403).json({error:'Exclusão não autorizada.'});state.events.splice(idx,1);state.notifications=state.notifications.filter((n:any)=>n.targetId!==ev.id);save();void deleteAgendaEventFromNeon(ev.id);res.json({ok:true,deletedId:ev.id});});
}

export function getAgendaEventsSnapshot(u: any) {
  if (!activeAgendaState || !hasPagePermission(u, 'agenda')) return [];
  const manage = (e: any) =>
    u.accessLevel === 'ADMINISTRADOR' ||
    (agendaCreator(u) && (e.ownerId === u.id || (!e.ownerId && ['DIRETORIA', 'RH'].includes(u.accessProfile))));
  const invited = (e: any) =>
    e.visibility === 'Todos' ||
    e.invitees?.includes(u.id) ||
    e.sectors?.includes(u.department) ||
    e.ownerId === u.id ||
    !e.visibility;
  return (activeAgendaState.events || [])
    .filter((e: any) => manage(e) || invited(e))
    .map((e: any) => ({
      id: e.id,
      title: e.title,
      dateIso: e.dateIso,
      start: e.start,
      end: e.end,
      allDay: Boolean(e.allDay),
      department: e.department,
      organizer: e.organizer,
      category: e.category,
      badgeLabel: e.badgeLabel,
      cancelled: Boolean(e.cancelled),
    }));
}
