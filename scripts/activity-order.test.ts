import test from 'node:test';import assert from 'node:assert/strict';import {compareRecent,activityTime} from '../src/lib/activityOrder';import {orderedNotifications} from '../src/lib/notificationNavigation';
test('Novidades recentes precedem registros antigos, fixados e datas futuras de demonstração',()=>{const now=Date.now();const old={id:'old',createdAtIso:new Date(now-86400000).toISOString(),pinned:true};const recent={id:'new',createdAtIso:new Date(now-1000).toISOString(),pinned:false};const future={id:'demo',createdAtIso:new Date(now+365*86400000).toISOString(),pinned:true};assert.deepEqual([future,old,recent].sort(compareRecent).map(e=>e.id),['new','old','demo']);assert.equal(activityTime('inválida'),0);const notices:any[]=[future,old,recent].map(n=>({...n,recipientId:'user',type:'comunicado',targetSection:'comunicados',read:n.id!=='new'}));assert.deepEqual(orderedNotifications(notices,'user').map(n=>n.id),['new','old','demo']);});

import {compareInternalFirst,isExternalNews} from '../src/lib/activityOrder';
test('Mural: comunicados internos sempre antes das notícias, mesmo quando a notícia é mais nova',()=>{const now=Date.now();const iso=(min:number)=>new Date(now-min*60000).toISOString();
 const newsRobot={id:'radar',autoNews:true,authorId:'radar-rodovar',category:'Notícias da Estrada',createdAtIso:iso(1)};
 const newsManual={id:'estrada',category:'Notícias da Estrada',createdAtIso:iso(2)};
 const rhOld={id:'rh',category:'Recursos Humanos',createdAtIso:iso(600)};
 const opNew={id:'op',category:'Operacional',createdAtIso:iso(30)};
 assert.equal(isExternalNews(newsRobot),true);assert.equal(isExternalNews(rhOld),false);
 assert.deepEqual([newsRobot,rhOld,newsManual,opNew].sort((a,b)=>compareInternalFirst(a,b)).map(a=>a.id),['op','rh','radar','estrada']);
 // Ordem "mais antigos" continua com internos primeiro
 assert.deepEqual([newsRobot,rhOld,newsManual,opNew].sort((a,b)=>compareInternalFirst(a,b,(x,y)=>-compareRecent(x,y))).map(a=>a.id),['rh','op','estrada','radar']);
});
