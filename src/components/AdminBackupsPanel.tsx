import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudUpload, Download, ShieldCheck, RotateCcw, Zap, Layers, Replace, Trash2, RefreshCw, Loader2, CheckCircle2, AlertTriangle, Clock, HardDrive, Upload, X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import './AdminBackupsPanel.css';

interface BackupEntry {
  id: string;
  fileName: string;
  kind: 'manual' | 'automatico' | 'seguranca' | 'importado';
  createdAtIso: string;
  createdBy: string;
  sizeBytes: number;
  fileCount: number;
  dataBytes: number;
  counts: Record<string, number>;
  verifiedAtIso?: string;
  verifiedOk?: boolean;
  note?: string;
}

interface BackupsResponse {
  entries: BackupEntry[];
  lastAutoIso: string | null;
  lastDownloadIso?: string | null;
  lastAutoError?: { atIso: string; message: string } | null;
  offsite?: { configured: boolean; lastIso: string | null; lastError: { atIso: string; message: string } | null };
  schedule: { enabled: boolean; hour: number; keep: number; lockedByEnv?: boolean };
  pendingRestore: { backupId: string; fileName: string; requestedAtIso: string; requestedBy: string; safetyBackupId: string; modo?: 'mesclar' | 'substituir' } | null;
  restaurarAgoraDisponivel?: boolean;
  lastRestore: { fileName: string; ok: boolean; message: string; appliedAtIso: string } | null;
  folder: string;
  current: { fileCount: number; dataBytes: number; counts: Record<string, number> };
  disk: { freeBytes: number; totalBytes: number } | null;
}

const KIND_LABEL: Record<BackupEntry['kind'], string> = {
  manual: 'Manual',
  automatico: 'Automático',
  seguranca: 'Segurança',
  importado: 'Importado',
};

function fmtBytes(n: number): string {
  if (!n) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}

/** Avalia se os dados estão protegidos: backup recente, verificado e com cópia fora do servidor. */
export function assessBackupHealth(
  s: Pick<BackupsResponse, 'entries' | 'lastDownloadIso' | 'lastAutoError' | 'schedule'> & Partial<Pick<BackupsResponse, 'offsite'>>,
  now = Date.now()
): { level: 'ok' | 'atencao' | 'risco'; items: { ok: boolean; text: string }[] } {
  const latest = s.entries[0];
  const hours = latest ? (now - Date.parse(latest.createdAtIso)) / 3_600_000 : Infinity;
  const lastDl = s.lastDownloadIso ? (now - Date.parse(s.lastDownloadIso)) / 86_400_000 : Infinity;
  const lastOff = s.offsite?.lastIso ? (now - Date.parse(s.offsite.lastIso)) / 86_400_000 : Infinity;
  // Fora do servidor: vale a cópia automática na pasta de segurança OU a cópia baixada por um administrador
  const foraOk = lastOff <= 2 || lastDl <= 7;
  const items = [
    { ok: hours <= 26, text: latest ? `Último backup há ${hours < 1 ? 'menos de 1 hora' : `${Math.floor(hours)} h`}` : 'Nenhum backup criado ainda' },
    { ok: Boolean(latest?.verifiedOk), text: latest?.verifiedAtIso ? (latest.verifiedOk ? 'Último backup conferido (íntegro)' : 'Último backup com problemas na conferência') : 'Último backup ainda não conferido' },
    { ok: s.schedule.enabled, text: s.schedule.enabled ? `Automático ligado (todo dia às ${String(s.schedule.hour).padStart(2, '0')}:00)` : 'Backup automático desligado' },
    {
      ok: foraOk,
      text: s.offsite?.configured
        ? Number.isFinite(lastOff)
          ? `Cópia automática na pasta de segurança há ${Math.floor(lastOff)} dia(s)`
          : 'Pasta de segurança configurada, aguardando a primeira cópia'
        : Number.isFinite(lastDl)
          ? `Cópia baixada para fora do servidor há ${Math.floor(lastDl)} dia(s)`
          : 'Nenhuma cópia fora do servidor (configure RODOVAR_BACKUP_COPY_DIR ou baixe um backup)',
    },
    ...(s.offsite?.lastError ? [{ ok: false, text: s.offsite.lastError.message }] : []),
    ...(s.lastAutoError ? [{ ok: false, text: `Falha no automático em ${fmtDate(s.lastAutoError.atIso)}: ${s.lastAutoError.message}` }] : []),
  ];
  const fails = items.filter((i) => !i.ok).length;
  const level = !latest || hours > 72 || latest.verifiedOk === false ? 'risco' : fails === 0 ? 'ok' : 'atencao';
  return { level, items };
}

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(path, { credentials: 'include', ...init, headers: { ...getAuthHeaders(), ...(init.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Erro ${res.status}`), { data });
  return data;
}

/** Administração › Backups: backup completo do servidor, verificação, download, importação e restauração. */
export function AdminBackupsPanel() {
  const [state, setState] = useState<BackupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'erro'; text: string } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [restoreMode, setRestoreMode] = useState<'mesclar' | 'substituir'>('mesclar');
  const [deleteTarget, setDeleteTarget] = useState<BackupEntry | null>(null);
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [schedDraft, setSchedDraft] = useState<{ enabled: boolean; hour: number; keep: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api('/api/admin/backups'));
    } catch (err) {
      setMessage({ tone: 'erro', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setMessage(null);
    try {
      const text = await fn();
      setMessage({ tone: 'ok', text });
      await load();
    } catch (err) {
      const problems: string[] = (err as any).data?.problems || [];
      setMessage({ tone: 'erro', text: (err as Error).message + (problems.length ? ` (${problems.slice(0, 3).join('; ')})` : '') });
    } finally {
      setBusy(null);
    }
  };

  const createNow = () =>
    run('create', async () => {
      const r = await api('/api/admin/backups', { method: 'POST', body: JSON.stringify({ observacao: note }) });
      setNote('');
      if (r.entry.verifiedOk === false) throw new Error('O backup foi criado, mas apresentou problemas na conferência. Crie outro.');
      return `Backup criado e conferido: ${r.entry.fileCount} arquivos, ${fmtBytes(r.entry.sizeBytes)}. Recomendado: baixe uma cópia e guarde fora do servidor.`;
    });

  const saveSchedule = () =>
    run('schedule', async () => {
      if (!schedDraft) return 'Nada a salvar.';
      const r = await api('/api/admin/backups/agenda', { method: 'PUT', body: JSON.stringify(schedDraft) });
      setSchedDraft(null);
      return r.schedule.enabled
        ? `Backup automático salvo: todo dia às ${String(r.schedule.hour).padStart(2, '0')}:00, guardando os últimos ${r.schedule.keep}.`
        : 'Backup automático desligado.';
    });

  const verify = (e: BackupEntry) =>
    run(`verify-${e.id}`, async () => {
      const r = await api(`/api/admin/backups/${e.id}/verificar`, { method: 'POST', body: '{}' });
      if (!r.valid) throw Object.assign(new Error('O backup apresentou problemas na verificação.'), { data: r });
      return `Backup íntegro: ${r.fileCount} arquivos conferidos pelo SHA-256.`;
    });

  const download = async (e: BackupEntry) => {
    setBusy(`dl-${e.id}`);
    try {
      const res = await fetch(`/api/admin/backups/${e.id}/download`, { credentials: 'include', headers: getAuthHeaders() });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Erro ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = e.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setMessage({ tone: 'erro', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const importFile = (file: File) =>
    run('import', async () => {
      const headers = { ...getAuthHeaders(), 'Content-Type': 'application/octet-stream' };
      const res = await fetch('/api/admin/backups/importar', { method: 'POST', credentials: 'include', headers, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || `Erro ${res.status}`), { data });
      return `Arquivo importado e verificado (${data.entry.fileCount} arquivos). Agora você pode restaurá-lo.`;
    });

  const waitForServer = async () => {
    // O servidor fecha, aplica a restauração antes de carregar os dados e volta sozinho
    await new Promise((r) => setTimeout(r, 4000));
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        if (r.ok) return true;
      } catch {
        /* ainda reiniciando */
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  };

  const confirmRestore = (agora: boolean) => {
    if (!restoreTarget) return;
    const target = restoreTarget;
    const modo = restoreMode;
    void run(`restore-${target.id}`, async () => {
      await api(`/api/admin/backups/${target.id}/restaurar`, { method: 'POST', body: JSON.stringify({ confirmacao: confirmText, modo, agora }) });
      setRestoreTarget(null);
      setConfirmText('');
      if (!agora) return 'Restauração agendada. Ela será aplicada no próximo início do servidor (um backup de segurança do estado atual já foi criado).';
      setMessage({ tone: 'ok', text: 'Restaurando agora… o servidor está reiniciando. Aguarde, leva poucos segundos.' });
      const voltou = await waitForServer();
      if (!voltou) throw new Error('O servidor ainda não voltou. Aguarde um pouco e atualize a página (F5).');
      return 'Restauração concluída e servidor de volta. Veja o resultado no aviso "Última restauração".';
    });
  };

  const cancelRestore = () =>
    run('cancel', async () => {
      await api('/api/admin/backups/restauracao-pendente', { method: 'DELETE' });
      return 'Restauração pendente cancelada.';
    });

  const remove = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    void run(`del-${target.id}`, async () => {
      await api(`/api/admin/backups/${target.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      return 'Backup excluído.';
    });
  };

  if (loading) return <div className="abk-state"><Loader2 className="abk-spin" size={18} /> Carregando backups…</div>;
  if (!state) return <div className="abk-state abk-state--error">{message?.text || 'Não foi possível carregar os backups.'}</div>;

  const latest = state.entries[0];
  const c = state.current.counts || {};
  const health = assessBackupHealth(state);
  const sched = schedDraft || { enabled: state.schedule.enabled, hour: state.schedule.hour, keep: state.schedule.keep };

  return (
    <div className="abk">
      {message && (
        <div className={`abk-msg abk-msg--${message.tone}`} role={message.tone === 'erro' ? 'alert' : 'status'}>
          {message.tone === 'ok' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Fechar"><X size={14} /></button>
        </div>
      )}

      {state.pendingRestore && (
        <div className="abk-pending" role="alert">
          <RotateCcw size={20} />
          <div>
            <strong>Restauração agendada ({state.pendingRestore.modo === 'substituir' ? 'substituir tudo' : 'só o que falta'}): {state.pendingRestore.fileName}</strong>
            <p>
              Será aplicada no próximo início do servidor. No computador local, feche a janela do servidor e abra o
              <b> iniciar-local</b> de novo. Pedido por {state.pendingRestore.requestedBy} em {fmtDate(state.pendingRestore.requestedAtIso)}.
            </p>
          </div>
          <button type="button" className="abk-btn" disabled={busy === 'cancel'} onClick={cancelRestore}>Cancelar restauração</button>
        </div>
      )}
      {state.lastRestore && !state.pendingRestore && (
        <div className={`abk-msg abk-msg--${state.lastRestore.ok ? 'ok' : 'erro'}`}>
          {state.lastRestore.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>Última restauração ({fmtDate(state.lastRestore.appliedAtIso)}): {state.lastRestore.message}</span>
        </div>
      )}

      {/* Situação da proteção */}
      <section className={`abk-health abk-health--${health.level}`} aria-label="Situação da proteção dos dados">
        <div className="abk-health-head">
          {health.level === 'ok' ? <ShieldCheck size={22} /> : <AlertTriangle size={22} />}
          <div>
            <strong>
              {health.level === 'ok' ? 'Dados protegidos' : health.level === 'atencao' ? 'Proteção precisa de atenção' : 'Dados em risco'}
            </strong>
            <span>
              {health.level === 'ok'
                ? 'Backup recente, conferido e com cópia fora do servidor.'
                : 'Resolva os itens marcados abaixo para garantir a recuperação dos dados.'}
            </span>
          </div>
          {latest && (
            <button type="button" className="abk-btn" disabled={!!busy} onClick={() => void download(latest)}>
              <Download size={15} /> Baixar último backup
            </button>
          )}
        </div>
        <ul>
          {health.items.map((i) => (
            <li key={i.text} className={i.ok ? 'is-ok' : 'is-bad'}>
              {i.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {i.text}
            </li>
          ))}
        </ul>
      </section>

      {/* Agenda do automático */}
      <section className="abk-schedule" aria-label="Backup automático">
        <label className="abk-switch">
          <input
            type="checkbox"
            checked={sched.enabled}
            disabled={state.schedule.lockedByEnv}
            onChange={(e) => setSchedDraft({ ...sched, enabled: e.target.checked })}
          />
          <span>Backup automático diário</span>
        </label>
        <label>
          Horário
          <select value={sched.hour} disabled={!sched.enabled} onChange={(e) => setSchedDraft({ ...sched, hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
            ))}
          </select>
        </label>
        <label>
          Guardar os últimos
          <select value={sched.keep} disabled={!sched.enabled} onChange={(e) => setSchedDraft({ ...sched, keep: Number(e.target.value) })}>
            {[7, 14, 30, 60, 90].concat([7, 14, 30, 60, 90].includes(sched.keep) ? [] : [sched.keep]).map((k) => (
              <option key={k} value={k}>{k} backups</option>
            ))}
          </select>
        </label>
        <button type="button" className="abk-btn abk-btn--primary" disabled={!schedDraft || busy === 'schedule'} onClick={saveSchedule}>
          {busy === 'schedule' ? <Loader2 className="abk-spin" size={16} /> : <CheckCircle2 size={16} />} Salvar agenda
        </button>
        {state.schedule.lockedByEnv && <small>Desligado na configuração do servidor (RODOVAR_DISABLE_AUTO_BACKUP).</small>}
      </section>

      {/* Resumo */}
      <div className="abk-summary">
        <article>
          <span className="abk-ico"><ShieldCheck size={18} /></span>
          <div>
            <small>Último backup</small>
            <strong>{latest ? fmtDate(latest.createdAtIso) : 'Nenhum ainda'}</strong>
            <p>{latest ? `${KIND_LABEL[latest.kind]} · ${fmtBytes(latest.sizeBytes)}` : 'Crie o primeiro backup agora'}</p>
          </div>
        </article>
        <article>
          <span className="abk-ico"><Clock size={18} /></span>
          <div>
            <small>Backup automático</small>
            <strong>{state.schedule.enabled ? `Todo dia às ${String(state.schedule.hour).padStart(2, '0')}:00` : 'Desativado'}</strong>
            <p>Guarda os últimos {state.schedule.keep} · último: {fmtDate(state.lastAutoIso)}</p>
          </div>
        </article>
        <article>
          <span className="abk-ico"><HardDrive size={18} /></span>
          <div>
            <small>Dados atuais</small>
            <strong>{fmtBytes(state.current.dataBytes)} · {state.current.fileCount} arquivos</strong>
            <p>{c.usuarios ?? 0} usuários · {c.fretes ?? 0} fretes · {c.pagamentos ?? 0} pagamentos · {c.requisicoes ?? 0} requisições · {c.anexos ?? 0} anexos · {c.imagensDocumentos ?? 0} imagens e documentos</p>
          </div>
        </article>
        <article>
          <span className="abk-ico"><CloudUpload size={18} /></span>
          <div>
            <small>Espaço livre no disco</small>
            <strong>{state.disk ? fmtBytes(state.disk.freeBytes) : '—'}</strong>
            <p title={state.folder}>Pasta: {state.folder}</p>
          </div>
        </article>
      </div>

      {/* Ações */}
      <div className="abk-actions">
        <div className="abk-create">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Observação (opcional), ex.: antes da atualização" aria-label="Observação do backup" />
          <button type="button" className="abk-btn abk-btn--primary" disabled={busy === 'create'} onClick={createNow}>
            {busy === 'create' ? <Loader2 className="abk-spin" size={16} /> : <ShieldCheck size={16} />} Criar backup agora
          </button>
        </div>
        <div className="abk-side-actions">
          <input ref={fileRef} type="file" accept=".gz,.tgz,application/gzip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
          <button type="button" className="abk-btn" disabled={busy === 'import'} onClick={() => fileRef.current?.click()}>
            {busy === 'import' ? <Loader2 className="abk-spin" size={16} /> : <Upload size={16} />} Importar arquivo de backup
          </button>
          <button type="button" className="abk-btn abk-btn--ghost" onClick={() => void load()} aria-label="Atualizar lista"><RefreshCw size={16} /></button>
        </div>
      </div>

      {/* Lista */}
      <div className="abk-table-wrap">
        <table className="abk-table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Tipo</th>
              <th>Conteúdo</th>
              <th>Tamanho</th>
              <th>Verificação</th>
              <th aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {state.entries.length === 0 && (
              <tr><td colSpan={6} className="abk-empty">Nenhum backup ainda. Clique em <b>Criar backup agora</b>.</td></tr>
            )}
            {state.entries.map((e) => (
              <tr key={e.id}>
                <td>
                  <strong>{fmtDate(e.createdAtIso)}</strong>
                  <small>{e.createdBy}{e.note ? ` · ${e.note}` : ''}</small>
                </td>
                <td><span className={`abk-kind abk-kind--${e.kind}`}>{KIND_LABEL[e.kind]}</span></td>
                <td><small>{e.counts?.usuarios ?? 0} usuários · {e.counts?.fretes ?? 0} fretes · {e.counts?.pagamentos ?? 0} pagamentos · {e.fileCount} arquivos</small></td>
                <td>{fmtBytes(e.sizeBytes)}</td>
                <td>
                  {e.verifiedAtIso ? (
                    <span className={e.verifiedOk ? 'abk-ok' : 'abk-bad'}>{e.verifiedOk ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}{e.verifiedOk ? 'Íntegro' : 'Com problemas'}</span>
                  ) : (
                    <span className="abk-muted">Não verificado</span>
                  )}
                </td>
                <td>
                  <div className="abk-row-actions">
                    <button type="button" title="Verificar integridade" aria-label="Verificar integridade" disabled={!!busy} onClick={() => void verify(e)}>
                      {busy === `verify-${e.id}` ? <Loader2 className="abk-spin" size={15} /> : <ShieldCheck size={15} />}
                    </button>
                    <button type="button" title="Baixar" aria-label="Baixar" disabled={!!busy} onClick={() => void download(e)}>
                      {busy === `dl-${e.id}` ? <Loader2 className="abk-spin" size={15} /> : <Download size={15} />}
                    </button>
                    <button type="button" title="Restaurar" aria-label="Restaurar" disabled={!!busy || !!state.pendingRestore} onClick={() => { setRestoreTarget(e); setConfirmText(''); setRestoreMode('mesclar'); }}>
                      <RotateCcw size={15} />
                    </button>
                    <button type="button" title="Excluir" aria-label="Excluir" className="abk-danger" disabled={!!busy} onClick={() => setDeleteTarget(e)}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="abk-note">
        O backup inclui todos os dados do portal e as imagens e documentos enviados — compactados (.tar.gz) e conferidos arquivo por arquivo (usuários, fretes, pagamentos, comprovantes, anexos, fotos de motoristas e de perfil, PDFs, mural, agenda, solicitações,
        frota, mensagens e RH). Não inclui o segredo de sessão nem a chave de criptografia do RH: guarde a chave
        <code> data/rh-external/encryption.key </code> (ou a variável RODOVAR_RH_ENCRYPTION_KEY) em local seguro, separada do backup.
        Para proteger contra perda do servidor, baixe um backup periodicamente e guarde fora dele.
      </p>

      {/* Confirmar restauração */}
      {restoreTarget && (
        <div className="abk-modal-backdrop" role="dialog" aria-modal="true" aria-label="Restaurar backup">
          <div className="abk-modal">
            <h3><RotateCcw size={18} /> Restaurar backup</h3>
            <p>
              Backup de <b>{fmtDate(restoreTarget.createdAtIso)}</b> ({restoreTarget.counts?.usuarios ?? 0} usuários,{' '}
              {restoreTarget.counts?.fretes ?? 0} fretes). Como restaurar?
            </p>
            <div className="abk-mode" role="radiogroup" aria-label="Modo de restauração">
              <label className={`abk-mode-opt ${restoreMode === 'mesclar' ? 'is-on' : ''}`}>
                <input type="radio" name="abk-modo" checked={restoreMode === 'mesclar'} onChange={() => setRestoreMode('mesclar')} />
                <span className="abk-mode-ico"><Layers size={18} /></span>
                <span>
                  <b>Só o que falta (recomendado)</b>
                  <small>Traz do backup apenas arquivos e registros que não existem hoje. O que for igual é ignorado e nada é sobrescrito: não cria duplicidade.</small>
                </span>
              </label>
              <label className={`abk-mode-opt is-danger ${restoreMode === 'substituir' ? 'is-on' : ''}`}>
                <input type="radio" name="abk-modo" checked={restoreMode === 'substituir'} onChange={() => setRestoreMode('substituir')} />
                <span className="abk-mode-ico"><Replace size={18} /></span>
                <span>
                  <b>Substituir tudo</b>
                  <small>Os dados atuais são trocados pelos do backup. O que foi lançado depois dele fica só no backup de segurança.</small>
                </span>
              </label>
            </div>
            <ul>
              <li>Antes, o sistema cria um backup de segurança do estado atual.</li>
              <li><b>Restaurar agora</b>: o servidor reinicia sozinho em poucos segundos e quem estiver usando pode ver uma breve queda de conexão.</li>
            </ul>
            <label>
              Digite <b>RESTAURAR</b> para confirmar
              <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoFocus />
            </label>
            <div className="abk-modal-actions">
              <button type="button" className="abk-btn" onClick={() => setRestoreTarget(null)}>Cancelar</button>
              <button type="button" className="abk-btn" disabled={confirmText.trim().toUpperCase() !== 'RESTAURAR' || !!busy} onClick={() => confirmRestore(false)}>
                <Clock size={16} /> Agendar
              </button>
              {state.restaurarAgoraDisponivel && (
                <button type="button" className="abk-btn abk-btn--primary" disabled={confirmText.trim().toUpperCase() !== 'RESTAURAR' || !!busy} onClick={() => confirmRestore(true)}>
                  {busy?.startsWith('restore') ? <Loader2 className="abk-spin" size={16} /> : <Zap size={16} />} Restaurar agora
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="abk-modal-backdrop" role="dialog" aria-modal="true" aria-label="Excluir backup">
          <div className="abk-modal">
            <h3><Trash2 size={18} /> Excluir backup</h3>
            <p>O arquivo de <b>{fmtDate(deleteTarget.createdAtIso)}</b> ({fmtBytes(deleteTarget.sizeBytes)}) será apagado do servidor. Não dá para desfazer.</p>
            <div className="abk-modal-actions">
              <button type="button" className="abk-btn" onClick={() => setDeleteTarget(null)}>Cancelar</button>
              <button type="button" className="abk-btn abk-btn--danger" disabled={!!busy} onClick={remove}>Excluir</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
