import React, { useState, useRef, useEffect } from 'react';
import {
  Megaphone,
  Pin,
  CheckCircle2,
  Sparkles,
  Paperclip,
  UploadCloud,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Trash2,
  X,
  Send,
  AlertCircle,
  HelpCircle,
  Info,
  Layers,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { boardStatus } from '../lib/tvBoardStatus';
import { MuralOpeningFields } from './mural/MuralOpeningFields';
import type { MuralAbertura, MuralVideo } from '../lib/muralOpening';

export interface MuralAttachment {
  id?: string;
  name: string;
  size: string;
  type: string;
  dataUrl?: string;
  url?: string;
}

export interface MuralFormData {
  id?: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  priority: string;
  targetAudience: string;
  requireReadConfirmation: boolean;
  pinned: boolean;
  featured: boolean;
  coverImage: string;
  bannerImage: string;
  attachments: MuralAttachment[];
  editNote: string;
  draft?: boolean;
  abertura?: MuralAbertura;
  video?: MuralVideo;
}

interface MuralEditorModalProps {
  editing: { id?: string; new?: boolean };
  initialForm: MuralFormData;
  busy: boolean;
  serverError?: string;
  onClose: () => void;
  onSaveDraft: (form: MuralFormData) => Promise<void>;
  onPublish: (form: MuralFormData) => Promise<void>;
}

const CATEGORIES = [
  'Comunicado Geral',
  'Importante',
  'Urgente',
  'Recursos Humanos',
  'Segurança',
  'Operacional',
  'Eventos',
  'Diretoria',
] as const;

const PRIORITIES = ['Normal', 'Importante', 'Urgente'] as const;

const AUDIENCES = [
  'Todos',
  'Operacional',
  'Logística',
  'Administrativo',
  'Financeiro',
  'Recursos Humanos',
  'Segurança',
  'Diretoria',
] as const;


function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function getFileIcon(typeOrName: string) {
  const ext = (typeOrName || '').split('.').pop()?.toUpperCase() || typeOrName?.toUpperCase() || '';
  if (ext === 'PDF') {
    return <FileText className="w-5 h-5 text-red-600 shrink-0" />;
  }
  if (['DOC', 'DOCX'].includes(ext)) {
    return <FileText className="w-5 h-5 text-blue-600 shrink-0" />;
  }
  if (['XLS', 'XLSX'].includes(ext)) {
    return <FileSpreadsheet className="w-5 h-5 text-emerald-600 shrink-0" />;
  }
  if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(ext)) {
    return <ImageIcon className="w-5 h-5 text-purple-600 shrink-0" />;
  }
  return <Paperclip className="w-5 h-5 text-gray-500 shrink-0" />;
}

export const MuralEditorModal: React.FC<MuralEditorModalProps> = ({
  editing,
  initialForm,
  busy,
  serverError,
  onClose,
  onSaveDraft,
  onPublish,
}) => {
  const [form, setForm] = useState<MuralFormData>(() => ({
    title: initialForm?.title || '',
    summary: initialForm?.summary || '',
    content: initialForm?.content || '',
    category: initialForm?.category || 'Comunicado Geral',
    priority: initialForm?.priority || 'Normal',
    targetAudience: initialForm?.targetAudience || 'Todos',
    requireReadConfirmation: initialForm?.requireReadConfirmation ?? true,
    pinned: !!initialForm?.pinned,
    featured: !!initialForm?.featured,
    coverImage: initialForm?.coverImage || '',
    bannerImage:
      initialForm?.bannerImage ||
      initialForm?.coverImage ||
      '/assets/login-rodovar-sunset-v2.png',
    attachments: Array.isArray(initialForm?.attachments)
      ? initialForm.attachments.map((a) => ({ ...a }))
      : [],
    editNote: initialForm?.editNote || '',
    abertura: initialForm?.abertura,
    video: initialForm?.video,
  }));

  const [localError, setLocalError] = useState<string>('');
  const [readingFiles, setReadingFiles] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus and ESC handling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  const readFileAsDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error(`O arquivo "${file.name}" ultrapassa o limite de 5 MB.`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () =>
        reject(new Error(`Não foi possível processar o arquivo "${file.name}".`));
      reader.readAsDataURL(file);
    });
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError('');
    try {
      const { processImageFileForUpload } = await import('../lib/imageUploadUtils');
      const processed = await processImageFileForUpload(file, {
        maxWidth: 1600,
        maxHeight: 900,
        maxDataUrlBytes: 1_500_000,
      });
      setForm((prev) => ({
        ...prev,
        coverImage: processed.dataUrl,
        bannerImage: prev.bannerImage.startsWith('/assets/') ? prev.bannerImage : processed.dataUrl,
      }));
    } catch (err: any) {
      setLocalError(err.message || 'Erro ao carregar imagem de capa.');
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleMultipleFiles = async (files: FileList | File[]) => {
    const fileList = Array.from(files);
    if (!fileList.length) return;

    if (form.attachments.length + fileList.length > 12) {
      setLocalError('Limite máximo de 12 anexos por comunicado.');
      return;
    }

    setReadingFiles(true);
    setLocalError('');

    try {
      const allowedExts = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'png', 'jpg', 'jpeg', 'webp'];
      const newAttachments: MuralAttachment[] = [];

      for (const file of fileList) {
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (!allowedExts.includes(ext)) {
          throw new Error(
            `Arquivo "${file.name}" não permitido. Aceitos: PDF, DOC/DOCX, XLS/XLSX, PNG, JPG, WEBP.`
          );
        }
        const dataUrl = await readFileAsDataUrl(file);
        newAttachments.push({
          name: file.name,
          size: formatBytes(file.size),
          type: ext.toUpperCase(),
          dataUrl,
        });
      }

      setForm((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...newAttachments],
      }));
    } catch (err: any) {
      setLocalError(err.message || 'Falha ao processar anexos.');
    } finally {
      setReadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeAttachment = (indexToRemove: number) => {
    setForm((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((_, idx) => idx !== indexToRemove),
    }));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleMultipleFiles(e.dataTransfer.files);
    }
  };

  const validateForm = (isDraft: boolean): boolean => {
    if (!form.title.trim()) {
      setLocalError('O título do comunicado é obrigatório.');
      return false;
    }
    if (!isDraft && !form.content.trim()) {
      setLocalError('O conteúdo completo do comunicado é obrigatório para publicação.');
      return false;
    }
    if (!editing.new && !form.editNote.trim()) {
      setLocalError('Informe o motivo da alteração para registro no histórico de governança.');
      return false;
    }
    setLocalError('');
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm(false)) return;
    void onPublish(form);
  };

  const handleSaveDraft = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!validateForm(true)) return;
    void onSaveDraft(form);
  };

  const displayError = localError || serverError;

  // Frete de referência: fretes ativos (em viagem), parados (oficina/ocorrência) ou em coleta
  type RefRow = { id: string; protocol: string; cliente: string; origem: string; destino: string; motorista: string; placa: string; label: string; grupo: 'viagem' | 'parado' | 'coleta' };
  const [refRows, setRefRows] = useState<RefRow[] | null>(null);
  const [refErr, setRefErr] = useState('');
  const [refGrupo, setRefGrupo] = useState<RefRow['grupo']>('viagem');
  const [refSel, setRefSel] = useState<RefRow | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch('/api/painel-fretes', { headers: getAuthHeaders(), credentials: 'include' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) {
          setRefErr(r.status === 403 ? 'Você não tem acesso à lista de fretes.' : 'Não foi possível carregar os fretes.');
          setRefRows([]);
          return;
        }
        const rows: RefRow[] = [];
        for (const x of Array.isArray(j.rows) ? j.rows : []) {
          const mon = String(x.monitoramento || '');
          const grupo: RefRow['grupo'] | null = x.veiculoStatus
            ? 'parado'
            : ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO'].includes(mon)
            ? 'coleta'
            : ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA'].includes(mon)
            ? 'viagem'
            : null;
          if (!grupo) continue;
          const st = boardStatus({ situacao: x.situacao, monitoramento: mon, ocorrenciasAbertas: grupo === 'parado' ? Number(x.ocorrenciasAbertas || 0) : 0, veiculoStatus: x.veiculoStatus || '' });
          const label = `${st.label}${grupo !== 'parado' && Number(x.ocorrenciasAbertas || 0) > 0 ? ' · ocorrência' : ''}`;
          rows.push({ id: x.id, protocol: x.protocol, cliente: x.cliente || '', origem: x.origem || '', destino: x.destino || '', motorista: x.motorista || '', placa: x.placa || '', label, grupo });
        }
        setRefRows(rows);
      })
      .catch(() => vivo && (setRefErr('Não foi possível carregar os fretes.'), setRefRows([])));
    return () => {
      vivo = false;
    };
  }, []);
  const refCount = (g: RefRow['grupo']) => (refRows || []).filter((r) => r.grupo === g).length;
  const usarFrete = (r: RefRow) => {
    setRefSel(r);
    const linha = `Frete de referência: ${r.protocol} · ${r.cliente} · ${r.origem} → ${r.destino} · ${r.label}${r.motorista ? ` · Motorista ${r.motorista}` : ''}${r.placa ? ` (${r.placa})` : ''}`;
    setForm((prev) => ({
      ...prev,
      title: prev.title.trim() ? prev.title : `${r.protocol} — ${r.label.replace(" · ocorrência", "")}: ${r.cliente}`.slice(0, 180),
      summary: prev.summary.trim() ? prev.summary : `${r.cliente} · ${r.origem} → ${r.destino} · ${r.label}`.slice(0, 500),
      content: prev.content.includes(`Frete de referência: ${r.protocol}`) ? prev.content : `${prev.content.trim() ? `${prev.content.trim()}\n\n` : ''}${linha}`.slice(0, 20000),
    }));
  };

  const inp = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white text-[#080B0D] placeholder:text-gray-400 focus:outline-none focus:border-[#080B0D] focus:ring-2 focus:ring-[#FFD400]/50 transition';
  const lab = 'text-[12px] font-semibold text-gray-600';
  const Toggle = ({ on, onClick, icon: Icon, title, hint }: { on: boolean; onClick: () => void; icon: any; title: string; hint: string }) => (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition ${on ? 'bg-[#FFFBEA] border-[#FFD400]' : 'bg-white border-gray-200 hover:border-gray-300'}`}>
      <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${on ? 'bg-[#080B0D] text-[#FFD400]' : 'bg-gray-100 text-gray-500'}`}><Icon className="w-4 h-4" /></span>
      <span className="flex-1 min-w-0"><b className="block text-[13px] text-[#080B0D]">{title}</b><span className="block text-[11.5px] text-gray-500 leading-snug">{hint}</span></span>
      <span className={`w-9 h-5 rounded-full p-0.5 flex shrink-0 transition ${on ? 'bg-[#080B0D] justify-end' : 'bg-gray-300 justify-start'}`}><i className={`w-4 h-4 rounded-full ${on ? 'bg-[#FFD400]' : 'bg-white'}`} /></span>
    </button>
  );
  const prioCls = form.priority === 'Urgente' ? 'bg-red-600 text-white' : form.priority === 'Importante' ? 'bg-amber-400 text-[#080B0D]' : 'bg-white/90 text-[#080B0D]';

  return (
    <div className="fixed inset-0 z-50 bg-[#05070a]/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mural-editor-modal-title"
        className="bg-[#F6F7F9] rounded-3xl shadow-[0_40px_90px_-30px_rgba(0,0,0,.7)] w-full max-w-6xl h-[94dvh] flex flex-col overflow-hidden text-[#080B0D]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="relative px-5 sm:px-7 py-5 flex items-center gap-4 text-white bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.2),transparent_45%),linear-gradient(120deg,#07090c,#151b24)] shrink-0">
          <span className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#FFD400] via-[#FFD400]/60 to-transparent" aria-hidden="true" />
          <div className="w-11 h-11 rounded-2xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shadow-[0_10px_24px_-10px_rgba(255,212,0,.8)]">
            <Megaphone className="w-5 h-5 stroke-[2.5]" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="mural-editor-modal-title" className="text-lg sm:text-xl font-black tracking-tight">
              {editing.new ? 'Publicar comunicado' : 'Editar comunicado'}
            </h2>
            <p className="text-xs text-gray-400">Mural Corporativo · RODOVAR CONECTA</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Fechar janela" className="w-10 h-10 rounded-xl flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition">
            <X className="w-5 h-5" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 grid lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Coluna principal */}
          <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4">
            {displayError && (
              <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-800 text-xs font-semibold">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <span className="flex-1">{displayError}</span>
                <button type="button" onClick={() => setLocalError('')} className="text-red-500 hover:text-red-700 p-0.5"><X className="w-4 h-4" /></button>
              </div>
            )}

            <section className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1"><label className={lab}>Título <span className="text-red-500">*</span></label><span className="text-[11px] text-gray-400 tabular-nums">{form.title.length}/180</span></div>
                <input type="text" required maxLength={180} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: Escala de plantão do fim de semana" className={`${inp} text-base font-bold`} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1"><label className={lab}>Resumo <span className="font-normal text-gray-400">(aparece no cartão e no aviso)</span></label><span className="text-[11px] text-gray-400 tabular-nums">{form.summary.length}/500</span></div>
                <input type="text" maxLength={500} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} placeholder="Uma frase curta para a equipe entender rápido" className={inp} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1"><label className={lab}>Texto completo <span className="text-red-500">*</span></label><span className="text-[11px] text-gray-400 tabular-nums">{form.content.length}/20.000</span></div>
                <textarea rows={7} required maxLength={20000} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Escreva o comunicado: o que muda, quando, quem deve agir e com quem falar." className={`${inp} leading-relaxed`} />
              </div>
            </section>

            {/* Frete de referência */}
            <section className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2"><Truck className="w-4 h-4 text-amber-600" /> Frete de referência <span className="font-normal text-gray-400 text-xs">(opcional)</span></h3>
                  <p className="text-[11.5px] text-gray-500">Escolha um frete para usar no comunicado. O protocolo, a rota e a situação entram no texto.</p>
                </div>
                <div className="inline-flex p-1 rounded-xl bg-gray-100" role="tablist" aria-label="Situação do frete">
                  {([['viagem', 'Em viagem'], ['parado', 'Parados'], ['coleta', 'Em coleta']] as const).map(([g, l]) => (
                    <button key={g} type="button" role="tab" aria-selected={refGrupo === g} onClick={() => setRefGrupo(g)} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${refGrupo === g ? 'bg-[#080B0D] text-[#FFD400]' : 'text-gray-600 hover:text-gray-900'}`}>
                      {l} <span className="opacity-70 tabular-nums">{refCount(g)}</span>
                    </button>
                  ))}
                </div>
              </div>
              {refRows === null ? (
                <p className="text-xs text-gray-400 py-3">Carregando fretes…</p>
              ) : refErr ? (
                <p className="text-xs text-gray-500 py-3">{refErr}</p>
              ) : refCount(refGrupo) === 0 ? (
                <p className="text-xs text-gray-400 py-3 text-center rounded-xl border border-dashed border-gray-200">Nenhum frete nesta situação agora.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2 max-h-[188px] overflow-y-auto pr-1">
                  {refRows.filter((r) => r.grupo === refGrupo).map((r) => {
                    const on = refSel?.id === r.id;
                    return (
                      <button key={r.id} type="button" onClick={() => usarFrete(r)} className={`text-left rounded-xl border p-3 transition ${on ? 'border-[#080B0D] bg-[#FFFBEA] ring-2 ring-[#FFD400]/50' : 'border-gray-200 hover:border-gray-400 bg-white'}`}>
                        <span className="flex items-center justify-between gap-2">
                          <b className="text-[13px] tracking-wide">{r.protocol}</b>
                          <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${r.grupo === 'parado' ? 'bg-red-50 text-red-700' : r.grupo === 'viagem' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'}`}>{r.label}</span>
                        </span>
                        <span className="block text-xs font-semibold text-gray-800 truncate mt-1">{r.cliente || 'Cliente'}</span>
                        <span className="block text-[11.5px] text-gray-500 truncate">{r.origem} → {r.destino}</span>
                        {on && <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Usado no comunicado</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Capa */}
            <section className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2"><ImageIcon className="w-4 h-4 text-amber-600" /> Imagem de capa</h3>
                  <p className="text-[11.5px] text-gray-500">PNG, JPG ou WebP · até 5 MB</p>
                </div>
                {form.coverImage && (
                  <button type="button" onClick={() => setForm({ ...form, coverImage: '' })} className="text-xs font-bold text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Remover</button>
                )}
              </div>
              {form.coverImage ? (
                <div className="relative rounded-xl overflow-hidden border border-gray-200 group">
                  <img src={form.coverImage} alt="Pré-visualização da capa" className="w-full h-40 object-cover" />
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="absolute right-3 bottom-3 px-3 py-1.5 bg-white/95 text-gray-800 text-xs font-bold rounded-lg shadow">Trocar imagem</button>
                </div>
              ) : (
                <button type="button" onClick={() => coverInputRef.current?.click()} className="w-full flex items-center justify-center gap-2 py-6 border-2 border-dashed border-gray-300 hover:border-[#FFD400] rounded-xl bg-gray-50/60 hover:bg-[#FFFBEA] transition text-sm font-semibold text-gray-700">
                  <UploadCloud className="w-5 h-5 text-gray-500" /> Carregar imagem do computador ou celular
                </button>
              )}
              <input ref={coverInputRef} type="file" accept="image/*, .png, .jpg, .jpeg, .webp, .gif, .bmp, .avif, .ico" className="hidden" onChange={handleCoverUpload} />
            </section>

            {/* Anexos */}
            <section className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2"><Paperclip className="w-4 h-4 text-blue-600" /> Anexos <span className="font-normal text-gray-400 text-xs tabular-nums">{form.attachments.length}/12</span></h3>
                  <p className="text-[11.5px] text-gray-500">PDF, Word, Excel e imagens · até 5 MB cada</p>
                </div>
                {form.attachments.length > 0 && (
                  <button type="button" onClick={() => setForm({ ...form, attachments: [] })} className="text-xs font-bold text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Limpar</button>
                )}
              </div>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition flex items-center justify-center gap-3 ${dragActive ? 'border-[#FFD400] bg-[#FFD400]/10' : 'border-gray-300 hover:border-[#FFD400] bg-gray-50/60'}`}
              >
                <input ref={fileInputRef} type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => { if (e.target.files) void handleMultipleFiles(e.target.files); }} />
                <UploadCloud className="w-5 h-5 text-gray-500" />
                <span className="text-sm font-semibold text-gray-700">{readingFiles ? 'Processando arquivos…' : 'Clique ou arraste os arquivos aqui'}</span>
              </div>
              {form.attachments.length > 0 && (
                <div className="grid sm:grid-cols-2 gap-2 mt-3">
                  {form.attachments.map((file, idx) => {
                    const isImg = file.dataUrl?.startsWith('data:image/') || ['PNG', 'JPG', 'JPEG', 'WEBP'].includes(file.type?.toUpperCase());
                    return (
                      <div key={file.id || idx} className="flex items-center gap-2.5 p-2.5 bg-white border border-gray-200 rounded-xl">
                        {isImg && file.dataUrl ? <img src={file.dataUrl} alt="" className="w-9 h-9 object-cover rounded-lg border border-gray-200 shrink-0" /> : <span className="w-9 h-9 rounded-lg bg-gray-50 border border-gray-200 flex items-center justify-center shrink-0">{getFileIcon(file.name || file.type)}</span>}
                        <span className="min-w-0 flex-1"><b className="block text-xs text-gray-800 truncate" title={file.name}>{file.name}</b><span className="text-[10.5px] text-gray-400">{file.type || 'ARQUIVO'} · {file.size}</span></span>
                        <button type="button" onClick={() => removeAttachment(idx)} aria-label={`Remover anexo ${file.name}`} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {!editing.new && (
              <section className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5">
                <label className={lab}>Motivo da alteração <span className="text-red-500">*</span> <span className="font-normal text-gray-400">(fica no histórico)</span></label>
                <input type="text" required value={form.editNote} onChange={(e) => setForm({ ...form, editNote: e.target.value })} placeholder="Ex.: ajuste no cronograma e na redação" className={`${inp} mt-1`} />
              </section>
            )}
          </div>

          {/* Lateral: prévia e configurações */}
          <aside className="min-h-0 overflow-y-auto overscroll-contain border-t lg:border-t-0 lg:border-l border-gray-200 bg-white p-5 space-y-5">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Prévia no mural</span>
              <div className="mt-2 rounded-2xl overflow-hidden border border-gray-200 shadow-sm">
                <div className="relative h-28 bg-[linear-gradient(135deg,#0b0f14,#2a2410)]">
                  {form.coverImage && <img src={form.coverImage} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                  <span className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                  <span className={`absolute left-3 top-3 px-2 py-0.5 rounded-full text-[10.5px] font-black ${prioCls}`}>{form.priority}</span>
                  <span className="absolute left-3 bottom-2 text-[11px] font-bold text-[#FFD400]">{form.category}</span>
                  {form.pinned && <Pin className="absolute right-3 top-3 w-4 h-4 text-[#FFD400]" />}
                </div>
                <div className="p-3">
                  <b className="block text-[14px] leading-snug line-clamp-2">{form.title || 'Título do comunicado'}</b>
                  <p className="text-xs text-gray-500 mt-1 line-clamp-2">{form.summary || form.content || 'O resumo aparece aqui.'}</p>
                  {refSel && <span className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-[11px] font-semibold text-gray-700"><Truck className="w-3 h-3" /> {refSel.protocol} · {refSel.label}</span>}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5"><Layers className="w-3.5 h-3.5" /> Classificação</span>
              <label className="block"><span className={lab}>Categoria</span>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={`${inp} mt-1 py-2`}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              </label>
              <div>
                <span className={lab}>Prioridade</span>
                <div className="mt-1 grid grid-cols-3 gap-1.5">
                  {PRIORITIES.map((p) => (
                    <button key={p} type="button" aria-pressed={form.priority === p} onClick={() => setForm({ ...form, priority: p })} className={`py-2 rounded-xl text-xs font-bold border transition ${form.priority === p ? (p === 'Urgente' ? 'bg-red-600 border-red-600 text-white' : p === 'Importante' ? 'bg-amber-400 border-amber-400 text-[#080B0D]' : 'bg-[#080B0D] border-[#080B0D] text-[#FFD400]') : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'}`}>{p}</button>
                  ))}
                </div>
              </div>
              <label className="block"><span className={lab}>Quem recebe</span>
                <select value={form.targetAudience} onChange={(e) => setForm({ ...form, targetAudience: e.target.value })} className={`${inp} mt-1 py-2`}>{AUDIENCES.map((a) => <option key={a} value={a}>{a === 'Todos' ? 'Todos os colaboradores' : a}</option>)}</select>
              </label>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Exibição</span>
              <Toggle on={form.pinned} onClick={() => setForm((f) => ({ ...f, pinned: !f.pinned }))} icon={Pin} title="Fixar no topo" hint="Fica primeiro no mural para todos." />
              <Toggle on={form.featured} onClick={() => setForm((f) => ({ ...f, featured: !f.featured }))} icon={Megaphone} title="Destacar no banner" hint="Aparece no carrossel do topo." />
              <Toggle on={form.requireReadConfirmation} onClick={() => setForm((f) => ({ ...f, requireReadConfirmation: !f.requireReadConfirmation }))} icon={CheckCircle2} title="Pedir confirmação de leitura" hint="Registra quem leu, com data e hora." />
            </div>
            <MuralOpeningFields abertura={form.abertura} video={form.video} onAbertura={(abertura) => setForm((f) => ({ ...f, abertura }))} onVideo={(video) => setForm((f) => ({ ...f, video }))} />
          </aside>

          <footer className="lg:col-span-2 border-t border-gray-200 bg-white px-5 sm:px-6 py-3.5 flex items-center justify-between gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs text-gray-500">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> Ambiente corporativo seguro
            </div>
            <div className="flex items-center gap-2.5 ml-auto w-full sm:w-auto justify-end">
              <button type="button" disabled={busy} onClick={handleSaveDraft} className="flex-1 sm:flex-none px-4 py-2.5 text-sm font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-300 rounded-xl transition disabled:opacity-50">Salvar rascunho</button>
              <button type="submit" disabled={busy || !form.title.trim() || !form.content.trim()} className="flex-1 sm:flex-none px-6 py-2.5 text-sm font-black text-[#080B0D] bg-[#FFD400] hover:brightness-105 rounded-xl transition shadow-[0_10px_24px_-12px_rgba(255,212,0,.9)] inline-flex items-center justify-center gap-2 disabled:opacity-50">
                {busy ? (<><span className="w-3.5 h-3.5 border-2 border-[#080B0D] border-t-transparent rounded-full animate-spin" /> Salvando…</>) : (<><Send className="w-4 h-4 stroke-[2.5]" /> {editing.new ? 'Publicar comunicado' : 'Salvar alterações'}</>)}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );

};
