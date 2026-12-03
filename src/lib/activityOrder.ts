/** Publication time only: future-dated legacy/demo records must not outrank new activity. */
export function activityTime(value?: string, now=Date.now()): number {
 const time=Date.parse(value||'');
 return Number.isFinite(time)&&time<=now?time:0;
}
export function compareRecent(a:{createdAtIso?:string;publishedAtIso?:string},b:{createdAtIso?:string;publishedAtIso?:string}){
 return activityTime(b.publishedAtIso||b.createdAtIso)-activityTime(a.publishedAtIso||a.createdAtIso);
}

/** Notícia externa (robô Radar RODOVAR ou categoria "Notícias da Estrada"); o resto é comunicado interno. */
export function isExternalNews(a:{autoNews?:boolean;authorId?:string;category?:string}|null|undefined):boolean{
 return Boolean(a&&(a.autoNews===true||a.authorId==='radar-rodovar'||a.category==='Notícias da Estrada'));
}
/** Mural: comunicados internos SEMPRE antes das notícias; dentro de cada grupo vale o critério informado (padrão: mais recente). */
export function compareInternalFirst<T extends {autoNews?:boolean;authorId?:string;category?:string;createdAtIso?:string;publishedAtIso?:string}>(a:T,b:T,within:(a:T,b:T)=>number=compareRecent):number{
 return Number(isExternalNews(a))-Number(isExternalNews(b))||within(a,b);
}
