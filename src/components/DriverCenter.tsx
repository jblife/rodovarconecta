import React,{useEffect,useState} from 'react';
import {Truck,Search,ShieldAlert,Award,Plus,Trash2,Lock} from 'lucide-react';
import {CorporateModal} from './ui/CorporateModal';
import {getAuthHeaders} from '../lib/serverApi';
import './DriverCenter.css';
import {DriverPhoto} from './drivers/DriverPhoto';

const DRIVER_STATUS_LABELS: Record<string, string> = {
  LIBERADO: 'Liberado',
  BLOQUEADO: 'Bloqueado',
  DESTAQUE: 'Destaque',
  EM_ANALISE: 'Em Análise',
};

const DRIVER_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Cadastro de Motorista',
  BLOCK: 'Bloqueio Aplicado',
  UNBLOCK: 'Desbloqueio Autorizado',
  HIGHLIGHT: 'Destaque Adicionado',
  REMOVE_HIGHLIGHT: 'Destaque Removido',
  REVIEW: 'Justificativa Atualizada',
  DOCUMENT: 'Documento Anexado',
  DELETE: 'Exclusão de Motorista',
};

const formatDriverStatusLabel = (status?: string) =>
  DRIVER_STATUS_LABELS[String(status || '').trim().toUpperCase()] || status || 'Em Análise';

const formatDriverActionLabel = (action?: string) =>
  DRIVER_ACTION_LABELS[String(action || '').trim().toUpperCase()] || action || 'Registro Operacional';

export function DriverCenter({admin=false}:{admin?:boolean}){
  const [metrics,setMetrics]=useState<Record<string,number>>({});
  const [rows,setRows]=useState<any[]>([]);
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('Todos');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState<any>(null);
  const [reason,setReason]=useState('');
  const [creating,setCreating]=useState(false);
  const [form,setForm]=useState({name:'',cpf:'',phone:'',plates:'',status:'EM_ANALISE',reason:'',highlight:false});
  const [confirmDeleteId,setConfirmDeleteId]=useState('');
  const [deletePassword,setDeletePassword]=useState('');
  const [deleteError,setDeleteError]=useState('');

  const request=async(url='',body?:any)=>{
    const r=await fetch('/api/drivers'+url,{
      method:body?'POST':'GET',
      headers:getAuthHeaders(),
      ...(body?{body:JSON.stringify(body)}:{})
    });
    const data=await r.json();
    if(!r.ok)throw Error(data.error||'Falha ao consultar motoristas.');
    return data;
  };

  const deleteDriver=async(driver:any)=>{
    if(busy)return;
    if(!deletePassword.trim()){
      setDeleteError('Informe sua senha de acesso para confirmar a exclusão.');
      return;
    }
    setBusy(true);
    setDeleteError('');
    try{
      const r=await fetch('/api/drivers/'+driver.id,{
        method:'DELETE',
        headers:{...getAuthHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({confirmPassword:deletePassword}),
      });
      const data=await r.json();
      if(!r.ok)throw Error(data.error||'Falha ao excluir motorista.');
      setConfirmDeleteId('');
      setDeletePassword('');
      setDeleteError('');
      setSelected(null);
      await load();
    }catch(e){
      const msg=(e as Error).message;
      setDeleteError(msg);
      setError(msg);
    }finally{
      setBusy(false);
    }
  };

  const load=async()=>{
    setLoading(true);
    try{
      const data=await request('?q='+encodeURIComponent(query));
      setRows(data.drivers);
      setMetrics(data.metrics||{});
      setError('');
    }catch(e){
      setError((e as Error).message);
    }finally{
      setLoading(false);
    }
  };

  useEffect(()=>{if(admin)void load();},[]);

  const action=async(name:string)=>{
    if(busy||!selected)return;
    if(name==='UNBLOCK'&&!window.confirm('Autorizar o desbloqueio deste motorista? A ação será registrada.'))return;
    setBusy(true);
    try{
      const data=await request('/'+selected.id+'/action',{
        action:name,
        reason,
        name:selected.name,
        phone:selected.phone,
        confirm:name==='UNBLOCK'
      });
      setSelected(data.driver);
      setReason('');
      await load();
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy(false);
    }
  };

  return (
    <div className="dc-center">
      {admin&&(
        <div className="dc-stats">
          {[['LIBERADO','Liberados'],['BLOQUEADO','Bloqueados'],['DESTAQUE','Destaques'],['EM_ANALISE','Em análise']].map(([value,label])=>(
            <div key={value} data-status={value}>
              <strong>{metrics[value]||0}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}
      <form className="dc-search" onSubmit={e=>{e.preventDefault();void load();}}>
        <input aria-label="Buscar motorista" placeholder="Nome, CPF, telefone ou placa" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button disabled={loading||!admin&&query.trim().length<3}><Search size={17}/>Consultar</button>
        {admin&&<button type="button" onClick={()=>setCreating(true)}><Plus size={17}/>Cadastrar</button>}
      </form>
      <select aria-label="Situação do motorista" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="Todos">Todos</option>
        <option value="LIBERADO">Liberado</option>
        <option value="BLOQUEADO">Bloqueado</option>
        <option value="DESTAQUE">Destaque</option>
        <option value="EM_ANALISE">Em Análise</option>
      </select>
      {error&&<p role="alert" className="dc-error">{error}</p>}
      {loading?<p role="status">Consultando...</p>:(
        <div className="dc-grid">
          {rows
            .filter(d=>status==='Todos'||status==='DESTAQUE'&&d.highlight&&d.status!=='BLOQUEADO'||d.status===status)
            .map(d=>(
              <article key={d.id} data-status={d.status}>
                <DriverPhoto cpf={d.cpf} nome={d.name} size={56} editable={admin}/>
                <div>
                  <h3>{d.name}</h3>
                  <strong>{formatDriverStatusLabel(d.status)}</strong>
                  {d.highlight&&d.status!=='BLOQUEADO'&&<span className="dc-gold"><Award size={16}/>Destaque</span>}
                  <p>CPF: {d.cpf}</p>
                  {d.phone&&<p>{d.phone}</p>}
                </div>
                <button onClick={()=>{setSelected(d);setReason('');setConfirmDeleteId('');setDeletePassword('');setDeleteError('');}}>
                  {admin&&d.status==='BLOQUEADO'?'Revisar Bloqueio':'Ver histórico'}
                </button>
              </article>
            ))}
        </div>
      )}
      {!loading&&!rows.length&&(
        <p>{admin?'Nenhum motorista cadastrado.':'Não encontrado — validação necessária. Informe os dados e consulte antes de prosseguir.'}</p>
      )}
      <CorporateModal
        isOpen={!!selected}
        onClose={()=>{setSelected(null);setConfirmDeleteId('');setDeletePassword('');setDeleteError('');}}
        title={selected?.name||'Motorista'}
        maxWidth="2xl"
      >
        {selected&&(
          <div className="dc-center">
            <div className="flex items-center gap-4 p-3 rounded-2xl bg-[#0B1015] text-white">
              <DriverPhoto cpf={selected.cpf} nome={selected.name} size={84} editable={admin}/>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-[#FFD400]">Foto do motorista</p>
                <p className="font-black text-base leading-tight truncate">{selected.name}</p>
                <p className="text-xs text-slate-300">{admin?'Toque na câmera amarela para trocar a foto. Ela aparece em todos os fretes deste motorista.':'A foto é trocada pela Administração, Expedição ou Monitoramento.'}</p>
              </div>
            </div>
            <strong className={selected.status==='BLOQUEADO'?'dc-error':''}>{formatDriverStatusLabel(selected.status)}</strong>
            {admin&&(
              <>
                <label>Nome<input value={selected.name} onChange={e=>setSelected({...selected,name:e.target.value})}/></label>
                <label>Telefone<input value={selected.phone} onChange={e=>setSelected({...selected,phone:e.target.value})}/></label>
                <p>{selected.reason}</p>
                <label>Justificativa / avaliação<textarea value={reason} minLength={5} maxLength={3000} onChange={e=>setReason(e.target.value)}/></label>
                <div className="dc-actions">
                  {['BLOCK','UNBLOCK','HIGHLIGHT','REMOVE_HIGHLIGHT','REVIEW'].map((name,i)=>(
                    <button key={name} disabled={busy||reason.trim().length<5||name==='UNBLOCK'&&selected.status!=='BLOQUEADO'} onClick={()=>void action(name)}>
                      {['Bloquear','Autorizar Desbloqueio','Adicionar destaque','Retirar destaque','Editar justificativa'][i]}
                    </button>
                  ))}
                  <button onClick={()=>setSelected(null)}>Manter situação</button>
                  {confirmDeleteId===selected.id?(
                    <div className="w-full mt-2 p-3 rounded-xl border border-rose-200 bg-rose-50 space-y-2">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                        <Lock size={14}/>Senha do seu login para confirmar a exclusão *
                      </label>
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={deletePassword}
                        onChange={e=>{setDeletePassword(e.target.value);if(deleteError)setDeleteError('');}}
                        placeholder="Digite sua senha de acesso..."
                        className="w-full px-3 py-2 rounded-lg border border-rose-300 bg-white text-sm text-slate-900"
                      />
                      {deleteError&&<p className="text-xs font-bold text-rose-700">{deleteError}</p>}
                      <div className="flex items-center gap-2">
                        <button type="button" disabled={busy||!deletePassword.trim()} onClick={()=>void deleteDriver(selected)} className="bg-rose-600 text-white disabled:opacity-50">
                          {busy?'Excluindo...':'Confirmar exclusão'}
                        </button>
                        <button type="button" disabled={busy} onClick={()=>{setConfirmDeleteId('');setDeletePassword('');setDeleteError('');}}>Cancelar</button>
                      </div>
                    </div>
                  ):(
                    <button type="button" disabled={busy} onClick={()=>{setConfirmDeleteId(selected.id);setDeletePassword('');setDeleteError('');}} className="text-rose-700">
                      <Trash2 size={15}/>Excluir motorista
                    </button>
                  )}
                </div>
                <label>Documento comprobatório (PDF, PNG, JPEG até 5 MB)<input type="file" accept="application/pdf,image/png,image/jpeg" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>5*1024*1024)throw Error('Arquivo acima de 5 MB.');const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file);});const result=await request('/'+selected.id+'/document',{name:file.name,dataUrl});setSelected(result.driver);}catch(e){setError((e as Error).message);}}}/></label>
                {selected.documents?.map((d:any)=><a key={d.id} href={d.dataUrl} download={d.name}>{d.name}</a>)}
              </>
            )}
            {selected.history.map((h:any)=>(
              <article className="dc-history" key={h.id||h.at}>
                <strong>{formatDriverActionLabel(h.action)}</strong>
                <p>{h.actorName} · {new Date(h.at).toLocaleString('pt-BR')}</p>
                {admin&&<p>{h.note}</p>}
              </article>
            ))}
          </div>
        )}
      </CorporateModal>
      <CorporateModal isOpen={creating} onClose={()=>setCreating(false)} title="Cadastrar motorista" maxWidth="2xl">
        <form className="dc-center" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);try{await request('',form);setCreating(false);setForm({name:'',cpf:'',phone:'',plates:'',status:'EM_ANALISE',reason:'',highlight:false});await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
          {error&&<p role="alert" className="dc-error">{error}</p>}
          {(['name','cpf','phone','plates','reason'] as const).map((key,i)=>(
            <label key={key}>
              {['Nome completo','CPF (11 dígitos)','Telefone','Placas conhecidas (opcional)','Justificativa / evidência operacional'][i]}
              <input required={key!=='phone'&&key!=='plates'} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/>
            </label>
          ))}
          <label>Situação
            <select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>
              <option value="EM_ANALISE">Em Análise</option>
              <option value="LIBERADO">Liberado</option>
              <option value="BLOQUEADO">Bloqueado</option>
            </select>
          </label>
          <label><input type="checkbox" checked={form.highlight} onChange={e=>setForm({...form,highlight:e.target.checked})}/>Destaque com evidência na justificativa</label>
          <button disabled={busy}>Salvar cadastro</button>
        </form>
      </CorporateModal>
    </div>
  );
}

export function DriverLookupButton({onOpen}:{onOpen?:()=>void}={}){
  const [open,setOpen]=useState(false);
  const [blocked,setBlocked]=useState<any>(null);
  useEffect(()=>{
    const receive=(e:Event)=>setBlocked((e as CustomEvent).detail);
    window.addEventListener('rodovar:driver-blocked',receive);
    return()=>window.removeEventListener('rodovar:driver-blocked',receive);
  },[]);
  return (
    <>
      <button type="button" className="dc-open" onClick={()=>onOpen?onOpen():setOpen(true)}><Truck size={17}/>Consultar Motorista</button>
      <CorporateModal isOpen={open} onClose={()=>setOpen(false)} title="Consultar Motorista" maxWidth="4xl"><DriverCenter/></CorporateModal>
      <CorporateModal isOpen={!!blocked} onClose={()=>setBlocked(null)} title="Motorista bloqueado" maxWidth="lg">
        <div className="dc-error">
          <ShieldAlert size={32}/>
          <strong>{blocked?.name}</strong>
          <p>Motorista bloqueado — Procure a Administração para revisão. O vínculo não foi realizado.</p>
        </div>
      </CorporateModal>
    </>
  );
}

