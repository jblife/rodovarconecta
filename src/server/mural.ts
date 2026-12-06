import { publishNotification } from './realtimeBus.ts';
import {registerPolls} from './muralPolls.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {Express} from 'express';
import {canPublishMural,hasPagePermission,shouldUserReceiveNotification} from '../lib/permissions.ts';
import type {Announcement,Employee} from '../types/index.ts';
import {resolveDataRoot} from './dataRoot.ts';
import {registerMuralVideos} from './muralVideos.ts';
import {sanitizeAbertura,sanitizeVideo,shouldShowOpening} from '../lib/muralOpening.ts';
import {persistAnnouncementToNeon,deleteAnnouncementFromNeon,persistSystemAssetToNeon,getSystemAssetFromNeon} from '../../neon.ts';
/** Ganchos para o servidor publicar/arquivar comunicados automaticamente. */
export const muralSystemHooks:{publish?:(input:any)=>Promise<any>;archiveWhere?:(pred:(a:any)=>boolean)=>number;list?:()=>any[]}={};
export function registerMural(app:Express,guard:any,db:any,save:()=>void,initial:Announcement[]){
 registerPolls(app,guard);
 const directory=path.join(resolveDataRoot(),'data','mural-attachments');
 db.mural ||= {announcements:structuredClone(initial),notifications:[],keys:{},audit:[],imported:false};
 const state=db.mural;
 // Publicam: Monitoramento, Diretoria, Financeiro e Administrador (Comercial/Expedição/Logística não)
 const publisher=(u:Employee)=>hasPagePermission(u,'comunicados')&&canPublishMural(u);
 const matchesSector=(target:string,u:Employee)=>target==='Todos'||target===u.department||(target==='Comercial'&&u.accessProfile==='COMERCIAL')||(target==='Expedição'&&u.accessProfile==='EXPEDICAO')||(target==='Monitoramento'&&u.accessProfile==='MONITORAMENTO');
 const visible=(a:any,u:Employee)=>hasPagePermission(u,'comunicados')&&(publisher(u)||(!a.draft&&matchesSector(a.targetAudience,u)));
 const stamp=()=>new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
 // Escala: mantém os registros mais recentes (auditoria 50 mil; avisos 30 mil, priorizando os não lidos)
 const trimMural=()=>{if(state.audit.length>50000)state.audit.splice(0,state.audit.length-50000);if(state.notifications.length>30000){const unread=state.notifications.filter((n:any)=>!n.read);const read=state.notifications.filter((n:any)=>n.read);state.notifications=[...read.slice(Math.max(0,read.length-(30000-Math.min(unread.length,30000)))),...unread.slice(-30000)];}};
 const audit=(u:Employee,id:string,action:string)=>{state.audit.push({id:crypto.randomUUID(),announcementId:id,actorId:u.id,actorName:u.name,action,at:new Date().toISOString()});trimMural();};
 const fail=(res:any,status:number,error:string)=>res.status(status).json({error});
 // Vídeos do Mural (YouTube ou MP4 convertido em versão leve) e comunicados de abertura
 registerMuralVideos(app,guard,()=>true,(u:Employee)=>publisher(u));
 state.aberturaVistos ||= {};
 app.get('/api/mural/abertura',guard,(req:any,res)=>{const u=req.sessionUser;res.setHeader('Cache-Control','no-store');const now=new Date();const list=state.announcements.filter((a:any)=>!a.draft&&!a.archived&&a.abertura?.ativo&&matchesSector(a.targetAudience,u)&&shouldShowOpening(a.abertura,state.aberturaVistos[a.id+':'+u.id],now)).sort((a:any,b:any)=>['Urgente','Importante','Normal'].indexOf(a.priority)-['Urgente','Importante','Normal'].indexOf(b.priority)||String(b.createdAtIso).localeCompare(String(a.createdAtIso))).slice(0,5).map((a:any)=>({id:a.id,title:a.title,summary:a.summary,content:a.content,category:a.category,priority:a.priority,authorName:a.authorName,department:a.department,dateFormatted:a.dateFormatted,bannerImage:a.bannerImage,coverImage:a.coverImage,video:a.video||null,abertura:a.abertura,requireReadConfirmation:!!a.requireReadConfirmation,lido:(a.readReceipts||[]).some((r:any)=>r.userId===u.id)}));res.json({announcements:list});});
 app.post('/api/mural/:id/abertura/visto',guard,(req:any,res)=>{const u=req.sessionUser;const a=get(req.params.id);if(!a||!a.abertura)return fail(res,404,'Comunicado indisponível.');state.aberturaVistos[a.id+':'+u.id]=new Date().toISOString();audit(u,a.id,'Comunicado de abertura visualizado');save();res.json({ok:true});});
 const check=(req:any,res:any,next:any)=>hasPagePermission(req.sessionUser,'comunicados')?(res.setHeader('Cache-Control','no-store'),next()):fail(res,403,'Sem acesso ao Mural.');
 const get=(id:string)=>state.announcements.find((a:any)=>a.id===id);
 const notify=(a:any)=>{if(a.draft||a.archived)return;const existingIds=new Set(state.notifications.map((n:any)=>n.id));for(const u of db.users.filter((u:Employee)=>u.active&&u.approvalStatus==='APROVADO'&&visible(a,u)&&matchesSector(a.targetAudience,u))){const id='mural:'+a.id+':'+u.id;if(!existingIds.has(id)){publishNotification(u.id);}if(!existingIds.has(id))state.notifications.push({id,recipientId:u.id,targetId:a.id,publicationId:a.id,type:'comunicado',title:'Novo comunicado publicado',subtitle:a.title,read:false,timeLabel:'Mural',targetSection:'comunicados',createdAtIso:new Date().toISOString()});}trimMural();};
 const publicRecord=(a:any,u:Employee)=>{const copy=structuredClone(a);if(!publisher(u)){copy.readReceipts=copy.readReceipts.filter((r:any)=>r.userId===u.id);copy.readCount=a.readReceipts.length;delete copy.editHistory;delete copy.versions;}return copy;};
 const cleanFile=(input:any)=>{
  if(!input.dataUrl)return input.url&&/^\/(assets|uploads)\/[a-zA-Z0-9_./%() -]+$/.test(input.url)&&!input.url.includes('..')?{name:String(input.name).slice(0,160),size:String(input.size||''),type:String(input.type||''),url:input.url}:null;
  const match=/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(input.dataUrl);if(!match)throw Error('Arquivo inválido.');const bytes=Buffer.from(match[2],'base64');
  const extension=String(input.name||'').split('.').pop()?.toLowerCase();const signature=bytes.subarray(0,8);
  const allowed=extension==='pdf'?bytes.subarray(0,5).toString()==='%PDF-':['docx','xlsx'].includes(extension||'')?bytes[0]===80&&bytes[1]===75:['doc','xls'].includes(extension||'')?signature.equals(Buffer.from([208,207,17,224,161,177,26,225])):['png'].includes(extension||'')?signature.equals(Buffer.from([137,80,78,71,13,10,26,10])):['jpg','jpeg'].includes(extension||'')?bytes[0]===255&&bytes[1]===216:extension==='webp'?bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP':false;
  if(!allowed||!bytes.length||bytes.length>5*1024*1024)throw Error('Envie PDF, Word, Excel ou imagem válida de até 5 MB.');
  const mime:Record<string,string>={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',doc:'application/msword',xls:'application/vnd.ms-excel',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
  const id=crypto.randomUUID();fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,id),bytes,{mode:0o600});
  void persistSystemAssetToNeon({id,slot:'mural-attachment',mimeType:mime[extension!],dataBase64:bytes.toString('base64')});
  return{id,name:String(input.name).replace(/[\r\n<>"/\\]/g,'_').slice(0,160),size:Math.ceil(bytes.length/1024)+' KB',type:extension!.toUpperCase(),mimeType:mime[extension!],hash:crypto.createHash('sha256').update(bytes).digest('hex')};
 };
 // Publicações automáticas do sistema (ex.: Radar de notícias da estrada)
 muralSystemHooks.publish=async(input:{title:string;summary:string;content:string;image?:string;featured?:boolean;source?:any;category?:string})=>{
  const now=new Date();
  const record:any={id:crypto.randomUUID(),title:String(input.title).slice(0,180),summary:String(input.summary||'').slice(0,500),content:String(input.content).slice(0,20000),category:input.category||'Notícias da Estrada',priority:'Normal',targetAudience:'Todos',requireReadConfirmation:false,pinned:false,featured:!!input.featured,draft:false,versions:[],coverImage:input.image||'',bannerImage:input.image||'/assets/banner-rodovar-conecta-highway.png',attachments:[],authorId:'radar-rodovar',authorName:'Radar RODOVAR',department:'Logística',createdAtIso:now.toISOString(),dateFormatted:now.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),readReceipts:[],comments:[],likes:[],editHistory:[],autoNews:true,source:input.source||null};
  if(record.featured)for(const a of state.announcements)if(a.autoNews)a.featured=false;
  state.announcements.unshift(record);save();await persistAnnouncementToNeon(record).catch(()=>{});return record;
 };
 muralSystemHooks.archiveWhere=(pred:(a:any)=>boolean)=>{let n=0;for(const a of state.announcements){if(!a.archived&&pred(a)){a.archived=true;a.featured=false;n++;void persistAnnouncementToNeon(a).catch(()=>{});}}if(n)save();return n;};
 muralSystemHooks.list=()=>state.announcements; app.get('/api/mural',guard,check,(req:any,res)=>res.json({announcements:state.announcements.filter((a:any)=>visible(a,req.sessionUser)).map((a:any)=>publicRecord(a,req.sessionUser)),notifications:state.notifications.filter((n:any)=>n.recipientId===req.sessionUser.id&&!n.dismissed&&shouldUserReceiveNotification(req.sessionUser,{type:'comunicado',targetSection:'comunicados',title:n.title,subtitle:n.subtitle})),canPublish:publisher(req.sessionUser)}));
 app.post('/api/mural/notifications/read',guard,check,(req:any,res)=>{const ids=req.body?.ids;if(!Array.isArray(ids)||ids.length>500)return fail(res,400,'Notificações inválidas.');for(const n of state.notifications.filter((n:any)=>n.recipientId===req.sessionUser.id&&ids.includes(n.id))){n.read=true;if(req.body.dismiss)n.dismissed=true;}save();res.json({ok:true});});
 app.post('/api/mural/notifications/read-all',guard,check,(req:any,res)=>{let changed=false;for(const n of state.notifications){if(n.recipientId===req.sessionUser.id&&!n.read){n.read=true;changed=true;}}if(changed)save();res.json({ok:true});});
 app.post('/api/mural/import',guard,check,(req:any,res)=>{
  if(req.sessionUser.accessLevel!=='ADMINISTRADOR')return fail(res,403,'Importação exclusiva do administrador.');
  if(!state.imported){const incoming=req.body?.announcements;if(!Array.isArray(incoming)||incoming.length>1000)return fail(res,400,'Origem inválida.');for(const old of incoming){if(!old?.id||!old.title||!Array.isArray(old.readReceipts)||!Array.isArray(old.comments)||!Array.isArray(old.likes))continue;const current=get(old.id);if(current){const reads=current.readReceipts,comments=current.comments,likes=current.likes,history=current.editHistory||[];Object.assign(current,structuredClone(old));current.editHistory=[...new Map([...history,...(old.editHistory||[])].map((h:any)=>[h.id,h])).values()];current.readReceipts=[...new Map([...reads,...old.readReceipts].map((r:any)=>[r.userId,r])).values()];current.comments=[...new Map([...comments,...old.comments].map((c:any)=>[c.id,c])).values()];current.likes=[...new Set([...likes,...old.likes])];}else state.announcements.push(structuredClone(old));}state.imported=true;audit(req.sessionUser,'migration','Histórico existente importado sem substituir registros');save();}res.json({ok:true});
 });
 app.post('/api/mural',guard,check,async(req:any,res)=>{
  if(!publisher(req.sessionUser))return fail(res,403,'Publicação não autorizada.');const b=req.body||{},u=req.sessionUser;
  const key=String(req.headers['x-idempotency-key']||'');if(!key||key.length>160)return fail(res,400,'Identificador do envio obrigatório.');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(b)).digest('hex'),composite=u.id+':'+key;if(state.keys[composite])return state.keys[composite].fingerprint===fingerprint?res.json({announcement:get(state.keys[composite].id)}):fail(res,409,'Envio repetido com dados diferentes.');
  const existing=b.id?get(b.id):null;if(b.id&&!existing)return fail(res,404,'Comunicado não encontrado.');
  if(typeof b.title!=='string'||!b.title.trim()||b.title.length>180||typeof b.content!=='string'||(!b.draft&&!b.content.trim())||b.content.length>20000||!['Normal','Importante','Urgente'].includes(b.priority)||!['Notícias da Estrada','Comunicado Geral','Importante','Urgente','Recursos Humanos','Segurança','Operacional','Logística','Comercial','Expedição','Monitoramento','Financeiro','Administrativo','Eventos','Diretoria'].includes(b.category)||!['Todos','Operacional','Logística','Comercial','Expedição','Monitoramento','Administrativo','Financeiro','Recursos Humanos','Segurança','Diretoria'].includes(b.targetAudience))return fail(res,400,'Confira título, conteúdo, categoria, prioridade e público.');
  try{const attachments=(b.attachments||[]);if(!Array.isArray(attachments)||attachments.length>12)throw Error('Limite de 12 anexos.');const stored=attachments.map((item:any)=>{if(item.id){const known=existing?.attachments?.find((d:any)=>d.id===item.id);if(!known)throw Error('Anexo não autorizado.');return known;}const legacy=existing?.attachments?.find((d:any)=>!d.id&&d.name===item.name&&d.url===item.url);return legacy||cleanFile(item)||{name:String(item.name).slice(0,160),size:String(item.size||''),type:String(item.type||'')};}).filter(Boolean);
   const cover=String(b.coverImage||'');const banner=String(b.bannerImage||'');if(banner&&!/^\/(assets|uploads|api)\//.test(banner)&&!/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(banner))throw Error('Imagem do banner inválida.');if(banner.length>7*1024*1024)throw Error('Imagem do banner muito grande.');if(cover&&!/^\/(assets|uploads|api)\//.test(cover)&&!/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(cover))throw Error('Imagem de capa inválida.');if(cover.length>7*1024*1024)throw Error('Imagem muito grande.');
   const validImage=(value:string)=>{if(!value)return true;if(value.startsWith('/assets/')||value.startsWith('/uploads/')||value.startsWith('/api/'))return !value.includes('..')&&!/[\r\n]/.test(value);const match=/^data:image\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value);if(!match)return false;const data=Buffer.from(match[2],'base64');if(data.length>5*1024*1024||data.length<4)return false;return match[1]==='png'?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):match[1]==='jpeg'||match[1]==='jpg'?data[0]===255&&data[1]===216:match[1]==='webp'?data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WEBP':true;};if(!validImage(cover)||!validImage(banner))throw Error('Imagem inválida: envie imagem válida de até 5 MB.');const versions=[...(existing?.versions||[])];if(existing)versions.push({id:crypto.randomUUID(),at:stamp(),editorName:u.name,title:existing.title,content:existing.content,attachments:structuredClone(existing.attachments||[])});const now=new Date(),record={...(existing||{}),id:existing?.id||crypto.randomUUID(),title:b.title.trim(),summary:String(b.summary||'').slice(0,500),content:b.content.trim(),category:b.category,priority:b.priority,targetAudience:b.targetAudience,requireReadConfirmation:!!b.requireReadConfirmation,abertura:sanitizeAbertura(b.abertura,now),video:sanitizeVideo(b.video),pinned:!!b.pinned,featured:!!b.featured,draft:!!b.draft,versions,coverImage:cover,bannerImage:String(b.bannerImage||cover||'/assets/login-rodovar-sunset-v2.png'),attachments:stored,authorId:existing?.authorId||u.id,authorName:existing?.authorName||u.name,department:existing?.department||u.department,createdAtIso:existing?.createdAtIso||now.toISOString(),dateFormatted:existing?.dateFormatted||now.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),readReceipts:existing?.readReceipts||[],comments:existing?.comments||[],likes:existing?.likes||[],editHistory:[{id:crypto.randomUUID(),editedAt:stamp(),editorName:u.name,editorRole:u.accessLevel,note:String(b.editNote||'Publicação atualizada').slice(0,1000)},...(existing?.editHistory||[])]};
   if(existing)Object.assign(existing,record);else state.announcements.unshift(record);state.keys[composite]={id:record.id,fingerprint};audit(u,record.id,record.draft?'Rascunho salvo':'Publicação salva');notify(record);await Promise.resolve(save());await persistAnnouncementToNeon(record).catch(()=>{});res.status(201).json({announcement:record});
  }catch(e){fail(res,400,(e as Error).message);}
 });
 app.post('/api/mural/:id/action',guard,check,(req:any,res)=>{
  const a=get(req.params.id),u=req.sessionUser;if(!a||!visible(a,u))return fail(res,404,'Comunicado indisponível.');const b=req.body||{};
  if(b.action==='READ'){if(a.draft||a.archived)return fail(res,409,'Publicação indisponível para confirmação.');if(!a.readReceipts.some((r:any)=>r.userId===u.id)){a.readReceipts.push({userId:u.id,userName:u.name,department:u.department,confirmedAt:stamp()});audit(u,a.id,'Leitura confirmada explicitamente');}for(const n of state.notifications.filter((n:any)=>n.recipientId===u.id&&n.targetId===a.id))n.read=true;}
  else if(b.action==='LIKE'){a.likes=a.likes.includes(u.id)?a.likes.filter((id:string)=>id!==u.id):[...a.likes,u.id];}
  else if(b.action==='COMMENT'){const text=String(b.text||'').trim();if(!text||text.length>3000)return fail(res,400,'Comentário de até 3000 caracteres.');const key=String(req.headers['x-idempotency-key']||'');if(!key)return fail(res,400,'Identificador obrigatório.');const prior=a.comments.find((c:any)=>c.key===u.id+':'+key);if(prior){if(prior.content!==text)return fail(res,409,'Comentário repetido com conteúdo diferente.');return res.json({announcement:publicRecord(a,u)});}a.comments.push({id:crypto.randomUUID(),key:u.id+':'+key,authorId:u.id,authorName:u.name,authorRole:u.roleTitle||u.accessLevel,authorAvatar:u.avatar,content:text,createdAt:stamp()});audit(u,a.id,'Comentário registrado');}
  else if(b.action==='DELETE_COMMENT'){const c=a.comments.find((c:any)=>c.id===b.commentId);if(!c||(!publisher(u)&&c.authorId!==u.id))return fail(res,403,'Comentário não autorizado.');a.comments=a.comments.filter((c:any)=>c.id!==b.commentId);audit(u,a.id,'Comentário removido');}
  else{if(!publisher(u))return fail(res,403,'Ação administrativa não autorizada.');if(b.action==='PIN')a.pinned=!a.pinned;else if(b.action==='FEATURE')a.featured=!a.featured;else if(b.action==='ARCHIVE')a.archived=!a.archived;else return fail(res,400,'Ação inválida.');audit(u,a.id,b.action);}
  save();void persistAnnouncementToNeon(a);res.json({announcement:publicRecord(a,u)});
 });
 app.get('/api/mural/:id/attachments/:fileId',guard,check,async(req:any,res)=>{
  const a=get(req.params.id),u=req.sessionUser;if(!a||!visible(a,u))return fail(res,404,'Documento indisponível.');const d=a.attachments?.find((d:any)=>d.id===req.params.fileId)||(publisher(u)?a.versions?.flatMap((v:any)=>v.attachments).find((d:any)=>d.id===req.params.fileId):undefined);if(!d)return fail(res,404,'Arquivo não encontrado.');res.setHeader('X-Content-Type-Options','nosniff');audit(u,a.id,'Download autorizado de anexo');save();
  const localPath=path.join(directory,d.id);
  if(fs.existsSync(localPath)){return res.type(d.mimeType).attachment(d.name).sendFile(localPath);}
  const neonAsset=await getSystemAssetFromNeon(d.id);
  if(neonAsset){try{fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(localPath,neonAsset.buffer,{mode:0o600});}catch{}return res.type(d.mimeType||neonAsset.mimeType).attachment(d.name).send(neonAsset.buffer);}
  return fail(res,404,'Arquivo não encontrado.');
 });
 app.delete('/api/mural/:id',guard,check,async(req:any,res)=>{
  const u=req.sessionUser;if(!publisher(u))return fail(res,403,'Exclusão autorizada apenas para Diretoria e Administração.');
  const idx=state.announcements.findIndex((a:any)=>a.id===req.params.id);if(idx<0)return fail(res,404,'Comunicado não encontrado.');
  const [removed]=state.announcements.splice(idx,1);
  for(const att of (removed.attachments||[])){if(att?.id){try{const safe=path.join(directory,path.basename(String(att.id)));if(fs.existsSync(safe))fs.unlinkSync(safe);}catch{}}}
  state.notifications=state.notifications.filter((n:any)=>n.targetId!==removed.id&&n.publicationId!==removed.id);
  audit(u,removed.id,'Comunicado excluído permanentemente');
  await Promise.resolve(save());
  void deleteAnnouncementFromNeon(removed.id).catch(()=>{});
  res.json({ok:true,deletedId:removed.id});
 });
}
