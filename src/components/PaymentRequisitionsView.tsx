import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Banknote,
  Camera,
  CheckCircle2,
  Clock,
  Construction,
  Copy,
  FileText,
  Fuel,
  Hammer,
  HandCoins,
  Loader2,
  MapPin,
  Moon,
  Package,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { Employee } from '../types';
import { useCarrierGroups } from '../lib/carrierGroups';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import { canCreatePaymentRequisition } from '../lib/permissions';

/** Logo da empresa do grupo (RODOVAR, VL, RCK ou filial cadastrada com logo) */
function EmpresaLogo({ empresa, size = 'sm' }: { empresa?: string; size?: 'sm' | 'md' }) {
  if (!empresa) return null;
  return <CarrierBrandLogo brand={empresa as any} size={size} className="prq-empresa-logo" />;
}
import { CorporateModal } from './ui/CorporateModal';
import { emitPortalToast } from './ui/GlobalToastViewport';
import { useNotificationRecord } from '../hooks/useNotificationRecord';
import {
  apiCreatePaymentRequisition,
  apiDeletePaymentRequisition,
  apiListPaymentRequisitions,
  apiPaymentRequisitionAction,
  fetchRequisitionFileBlob,
  formatCents,
  formatDateBr,
  openProfessionalReceipt,
  prepareUpload,
  REQUISITION_STATUS_META,
  REQUISITION_TYPE_META,
  type PaymentRequisition,
  type PaymentRequisitionFile,
  type PaymentRequisitionStatus,
  type PaymentRequisitionType,
} from '../lib/paymentRequisitions';
import './PaymentRequisitionsView.css';

const TYPE_ICONS: Record<PaymentRequisitionType, React.ComponentType<{ size?: number }>> = {
  CHAPA: Users,
  DESCARGA: Package,
  MUNK: Construction,
  DIARIA: Moon,
  PEDAGIO: Wallet,
  MANUTENCAO: Hammer,
  ABASTECIMENTO: Fuel,
  OUTROS: HandCoins,
};

type Filter = 'abertas' | 'analise' | 'devolvidas' | 'pagas' | 'encerradas' | 'todas';
const FILTERS: { id: Filter; label: string; match: (s: PaymentRequisitionStatus) => boolean }[] = [
  { id: 'abertas', label: 'Aguardando', match: (s) => s === 'ENVIADA' },
  { id: 'analise', label: 'Em análise', match: (s) => s === 'EM_ANALISE' },
  { id: 'devolvidas', label: 'Devolvidas', match: (s) => s === 'DEVOLVIDA' },
  { id: 'pagas', label: 'Pagas', match: (s) => s === 'PAGA' },
  { id: 'encerradas', label: 'Recusadas/Canceladas', match: (s) => s === 'RECUSADA' || s === 'CANCELADA' },
  { id: 'todas', label: 'Todas', match: () => true },
];

interface UploadItem {
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
  isImage: boolean;
}

const MAX_UPLOADS = 10;
const MAX_TOTAL_BYTES = 14 * 1024 * 1024;
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });

const maskMoney = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const moneyToCents = (masked: string) => Number(masked.replace(/\D/g, '') || 0);

function StatusBadge({ status }: { status: PaymentRequisitionStatus }) {
  const meta = REQUISITION_STATUS_META[status];
  return (
    <span className="prq-status" style={{ background: meta.bg, color: meta.fg }}>
      {meta.label}
    </span>
  );
}

function TypeIcon({ tipo, size = 18 }: { tipo: PaymentRequisitionType; size?: number }) {
  const Icon = TYPE_ICONS[tipo];
  return (
    <span className="prq-type-icon" style={{ background: REQUISITION_TYPE_META[tipo].color }}>
      <Icon size={size} />
    </span>
  );
}

function UploadPicker({
  items,
  onChange,
  label,
  max = MAX_UPLOADS,
  accept = 'image/jpeg,image/png,image/webp,application/pdf',
}: {
  items: UploadItem[];
  onChange: (items: UploadItem[]) => void;
  label: string;
  max?: number;
  accept?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async (files: FileList | File[] | null) => {
    if (!files) return;
    setError('');
    setBusy(true);
    const next = [...items];
    try {
      for (const file of Array.from(files)) {
        if (next.length >= max) {
          setError(`Máximo de ${max} arquivo(s).`);
          break;
        }
        const prepared = await prepareUpload(file);
        const total = next.reduce((s, f) => s + f.sizeBytes, 0) + prepared.sizeBytes;
        if (total > MAX_TOTAL_BYTES) {
          setError('Os arquivos somam mais de 14 MB. Remova algum ou envie PDFs menores.');
          break;
        }
        next.push(prepared);
      }
      onChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <label
        className="prq-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void add(e.dataTransfer.files);
        }}
      >
        <input type="file" multiple={max > 1} accept={accept} className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
        {busy ? <Loader2 size={20} className="prq-spin" /> : <Upload size={20} />}
        <span>
          <strong>{label}</strong>
          <small>Fotos ou PDF · arraste aqui ou clique · até {max} arquivo(s)</small>
        </span>
      </label>
      {error && <p className="prq-field-error">{error}</p>}
      {items.length > 0 && (
        <div className="prq-thumbs">
          {items.map((f, i) => (
            <div key={i} className="prq-thumb">
              {f.isImage ? <img src={f.dataUrl} alt="" /> : <span className="prq-thumb-pdf"><FileText size={22} />PDF</span>}
              <small title={f.fileName}>{f.fileName}</small>
              <button type="button" aria-label="Remover arquivo" onClick={() => onChange(items.filter((_, j) => j !== i))}>
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RemoteFileThumb({ reqId, file }: { reqId: string; file: PaymentRequisitionFile }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (file.kind !== 'imagem') return;
    let revoked = '';
    let alive = true;
    fetchRequisitionFileBlob(reqId, file.id)
      .then((b) => {
        if (!alive) return;
        revoked = URL.createObjectURL(b);
        setUrl(revoked);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [reqId, file.id, file.kind]);
  const open = async () => {
    try {
      const blob = await fetchRequisitionFileBlob(reqId, file.id);
      const u = URL.createObjectURL(blob);
      window.open(u, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(u), 60_000);
    } catch (err) {
      emitPortalToast({ type: 'error', message: err instanceof Error ? err.message : 'Arquivo indisponível.' });
    }
  };
  return (
    <button type="button" className="prq-thumb prq-thumb--remote" onClick={() => void open()} title={`Abrir ${file.fileName}`}>
      {file.kind === 'imagem' && url ? <img src={url} alt="" /> : <span className="prq-thumb-pdf"><FileText size={22} />{file.kind === 'pdf' ? 'PDF' : '…'}</span>}
      <small>{file.fileName}</small>
    </button>
  );
}

const emptyForm = () => ({
  empresa: '',
  tipo: 'CHAPA' as PaymentRequisitionType,
  titulo: '',
  cteNumero: '',
  local: '',
  dataServico: todayIso(),
  valor: '',
  urgente: false,
  nome: '',
  documento: '',
  chavePix: '',
  dadosBancarios: '',
  telefone: '',
  descricao: '',
});

function NewRequisitionModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (r: PaymentRequisition) => void }) {
  const [form, setForm] = useState(emptyForm);
  const [files, setFiles] = useState<UploadItem[]>([]);
  // Empresas ativas do grupo: entra sozinha quando a Administração cadastra uma nova filial
  const { groups: empresas } = useCarrierGroups();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setForm(emptyForm());
      setFiles([]);
      setError('');
    }
  }, [open]);
  const set = (k: keyof ReturnType<typeof emptyForm>, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = Boolean(form.valor || form.nome || form.descricao || files.length);
  const submit = async () => {
    setError('');
    if (!form.empresa) return setError('Escolha a empresa: RODOVAR, VL, RCK ou outra filial.');
    if (moneyToCents(form.valor) <= 0) return setError('Informe o valor a pagar.');
    if (form.nome.trim().length < 3) return setError('Informe o nome de quem vai receber.');
    if (!form.chavePix.trim() && !form.dadosBancarios.trim()) return setError('Informe a chave PIX ou os dados bancários.');
    if (form.descricao.trim().length < 5) return setError('Descreva o serviço realizado.');
    setSaving(true);
    try {
      const item = await apiCreatePaymentRequisition({
        empresa: form.empresa,
        tipo: form.tipo,
        titulo: form.titulo.trim() || REQUISITION_TYPE_META[form.tipo].label,
        cteNumero: form.cteNumero.trim(),
        local: form.local.trim(),
        dataServico: form.dataServico,
        valor: moneyToCents(form.valor),
        urgente: form.urgente,
        descricao: form.descricao.trim(),
        beneficiario: {
          nome: form.nome.trim(),
          documento: form.documento.trim(),
          chavePix: form.chavePix.trim(),
          dadosBancarios: form.dadosBancarios.trim(),
          telefone: form.telefone.trim(),
        },
        anexos: files.map((f) => ({ dataUrl: f.dataUrl, fileName: f.fileName })),
      });
      emitPortalToast({ type: 'success', title: 'Requisição enviada', message: `${item.numero} foi enviada ao Financeiro.` });
      onCreated(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <CorporateModal
      isOpen={open}
      onClose={onClose}
      title="Nova requisição de pagamento"
      subtitle="O Financeiro confere, paga e anexa o comprovante. Você acompanha tudo por aqui."
      icon={<Banknote size={20} />}
      maxWidth="4xl"
      hasUnsavedChanges={dirty && !saving}
      unsavedChangesMessage="A requisição ainda não foi enviada. Deseja descartar?"
      isLoading={saving}
      loadingMessage="Enviando requisição…"
      footer={
        <div className="prq-modal-footer">
          {error ? <p className="prq-field-error">{error}</p> : <span className="prq-total">Total: <strong>{form.valor ? `R$ ${form.valor}` : 'R$ 0,00'}</strong></span>}
          <button type="button" className="prq-btn prq-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="prq-btn prq-btn--primary" disabled={saving} onClick={() => void submit()}>
            <Send size={16} /> Enviar ao Financeiro
          </button>
        </div>
      }
    >
      <div className="prq-form">
        <section>
          <h3 className="prq-step"><span>1</span> Qual empresa vai pagar?</h3>
          <div className="prq-empresa-grid" role="radiogroup" aria-label="Empresa">
            {empresas.map((g) => (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={form.empresa === g.nome}
                className="prq-empresa-card"
                onClick={() => set('empresa', g.nome)}
              >
                <EmpresaLogo empresa={g.nome} size="md" />
                <strong>{g.sigla || g.nome}</strong>
                <small>{g.rotulo || g.nome}</small>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="prq-step"><span>2</span> O que vai ser pago?</h3>
          <div className="prq-type-grid">
            {(Object.keys(REQUISITION_TYPE_META) as PaymentRequisitionType[]).map((t) => (
              <button key={t} type="button" className="prq-type-card" aria-pressed={form.tipo === t} onClick={() => set('tipo', t)}>
                <TypeIcon tipo={t} />
                <strong>{REQUISITION_TYPE_META[t].label}</strong>
                <small>{REQUISITION_TYPE_META[t].hint}</small>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="prq-step"><span>3</span> Dados do serviço</h3>
          <div className="prq-grid">
            <label className="prq-col-2">Referência
              <input value={form.titulo} maxLength={120} placeholder={`Ex.: ${REQUISITION_TYPE_META[form.tipo].label} – descarga cliente XPTO`} onChange={(e) => set('titulo', e.target.value)} />
            </label>
            <label>Número do CT-e (opcional)
              <input value={form.cteNumero} maxLength={40} placeholder="Ex.: 000123" inputMode="numeric" onChange={(e) => set('cteNumero', e.target.value.replace(/[^\d./-]/g, ''))} />
            </label>
            <label>Data do serviço
              <input type="date" value={form.dataServico} onChange={(e) => set('dataServico', e.target.value)} />
            </label>
            <label className="prq-col-2">Local
              <input value={form.local} maxLength={160} placeholder="Cidade/UF ou endereço" onChange={(e) => set('local', e.target.value)} />
            </label>
            <label>Valor a pagar
              <span className="prq-money"><b>R$</b><input inputMode="numeric" value={form.valor} placeholder="0,00" onChange={(e) => set('valor', maskMoney(e.target.value))} /></span>
            </label>
            <label className="prq-urgent">
              <input type="checkbox" checked={form.urgente} onChange={(e) => set('urgente', e.target.checked)} />
              <span><strong>Urgente</strong><small>Precisa ser pago hoje</small></span>
            </label>
            <label className="prq-col-4">Descrição do serviço
              <textarea rows={3} value={form.descricao} maxLength={2000} placeholder="Ex.: 2 chapas para descarga de 28 pallets no cliente, das 8h às 12h." onChange={(e) => set('descricao', e.target.value)} />
            </label>
          </div>
        </section>

        <section>
          <h3 className="prq-step"><span>4</span> Quem vai receber</h3>
          <div className="prq-grid">
            <label className="prq-col-2">Nome completo / Razão social
              <input value={form.nome} maxLength={120} onChange={(e) => set('nome', e.target.value)} />
            </label>
            <label>CPF / CNPJ
              <input value={form.documento} maxLength={20} inputMode="numeric" onChange={(e) => set('documento', e.target.value)} />
            </label>
            <label>Telefone
              <input value={form.telefone} maxLength={20} inputMode="tel" onChange={(e) => set('telefone', e.target.value)} />
            </label>
            <label className="prq-col-2">Chave PIX
              <input value={form.chavePix} maxLength={140} placeholder="CPF, e-mail, telefone ou chave aleatória" onChange={(e) => set('chavePix', e.target.value)} />
            </label>
            <label className="prq-col-2">Ou dados bancários
              <input value={form.dadosBancarios} maxLength={300} placeholder="Banco, agência e conta" onChange={(e) => set('dadosBancarios', e.target.value)} />
            </label>
          </div>
        </section>

        <section>
          <h3 className="prq-step"><span>5</span> Fotos e documentos</h3>
          <UploadPicker items={files} onChange={setFiles} label="Anexar nota, recibo ou fotos do serviço" />
        </section>
      </div>
    </CorporateModal>
  );
}

function RequisitionDetail({
  item,
  currentUser,
  canProcess,
  canDelete = false,
  onClose,
  onUpdated,
  onDeleted,
}: {
  item: PaymentRequisition;
  currentUser: Employee;
  canProcess: boolean;
  canDelete?: boolean;
  onClose: () => void;
  onUpdated: (r: PaymentRequisition) => void;
  onDeleted?: (id: string) => void;
}) {
  const [mode, setMode] = useState<'none' | 'pagar' | 'devolver' | 'recusar' | 'cancelar' | 'reenviar' | 'excluir'>('none');
  const [senhaExcluir, setSenhaExcluir] = useState('');
  const [nota, setNota] = useState('');
  const [forma, setForma] = useState('PIX');
  const [dataPagamento, setDataPagamento] = useState(todayIso());
  const [valorPago, setValorPago] = useState(maskMoney(String(item.valorCentavos)));
  const [comprovante, setComprovante] = useState<UploadItem[]>([]);
  const [fix, setFix] = useState({ valor: maskMoney(String(item.valorCentavos)), descricao: item.descricao, chavePix: item.beneficiario.chavePix || '', dadosBancarios: item.beneficiario.dadosBancarios || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isOwner = item.solicitante.id === currentUser.id;
  const open = item.status === 'ENVIADA' || item.status === 'EM_ANALISE';
  const meta = REQUISITION_TYPE_META[item.tipo];

  useEffect(() => {
    setMode('none');
    setNota('');
    setError('');
    setComprovante([]);
    setValorPago(maskMoney(String(item.valorCentavos)));
  }, [item.id, item.status, item.valorCentavos]);

  // Ao abrir pagar/devolver/recusar, leva o formulário para a vista
  useEffect(() => {
    if (mode === 'none') return;
    requestAnimationFrame(() => document.querySelector('.prq-block--action')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [mode]);

  const act = async (acao: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError('');
    try {
      const updated = await apiPaymentRequisitionAction(item.id, { acao, nota, ...extra });
      onUpdated(updated);
      emitPortalToast({ type: 'success', message: `${updated.numero}: ${REQUISITION_STATUS_META[updated.status].label}.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };

  const copy = (text?: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => emitPortalToast({ type: 'info', title: 'Copiado', message: text }),
      () => {}
    );
  };

  return (
    <div className="prq-drawer-backdrop" onClick={onClose}>
      <aside className="prq-drawer" role="dialog" aria-modal="true" aria-label={`Requisição ${item.numero}`} onClick={(e) => e.stopPropagation()}>
        <header className="prq-drawer-head" style={{ ['--accent' as string]: meta.color }}>
          <div className="prq-drawer-title">
            <TypeIcon tipo={item.tipo} size={20} />
            <div>
              <small>{item.numero} · {meta.label}{item.empresa ? ` · ${item.empresa}` : ''}</small>
              <h2>{item.titulo}</h2>
            </div>
          </div>
          {item.empresa && <EmpresaLogo empresa={item.empresa} />}
          <button type="button" className="prq-icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
          <div className="prq-drawer-amount">
            <span>{item.status === 'PAGA' ? 'Valor pago' : 'Valor solicitado'}</span>
            <strong>{formatCents(item.pagamento?.valorPagoCentavos ?? item.valorCentavos)}</strong>
            <div className="prq-drawer-tags">
              <StatusBadge status={item.status} />
              {item.urgente && <span className="prq-urgent-tag"><AlertTriangle size={12} /> Urgente</span>}
            </div>
          </div>
        </header>

        <div className="prq-drawer-body">
          {item.motivo && (item.status === 'DEVOLVIDA' || item.status === 'RECUSADA' || item.status === 'CANCELADA') && (
            <div className="prq-alert"><AlertTriangle size={16} /><div><strong>Motivo</strong><p>{item.motivo}</p></div></div>
          )}

          {item.status === 'PAGA' && item.pagamento && (
            <div className="prq-paid-card">
              <BadgeCheck size={28} />
              <div>
                <strong>Pago em {formatDateBr(item.pagamento.dataPagamento)} via {item.pagamento.forma}</strong>
                <small>por {item.pagamento.pagoPor.name} · autenticação {item.pagamento.codigoAutenticacao}</small>
              </div>
              <button type="button" className="prq-btn prq-btn--dark" onClick={() => void openProfessionalReceipt(item).catch((e) => emitPortalToast({ type: 'error', message: e.message }))}>
                <Printer size={15} /> Comprovante
              </button>
            </div>
          )}

          <section className="prq-block">
            <h3><UserRound size={15} /> Favorecido</h3>
            <dl>
              <div><dt>Nome</dt><dd>{item.beneficiario.nome}</dd></div>
              {item.beneficiario.documento && <div><dt>CPF/CNPJ</dt><dd>{item.beneficiario.documento}</dd></div>}
              {item.beneficiario.chavePix && (
                <div><dt>Chave PIX</dt><dd className="prq-copy">{item.beneficiario.chavePix}<button type="button" onClick={() => copy(item.beneficiario.chavePix)} aria-label="Copiar chave PIX"><Copy size={13} /></button></dd></div>
              )}
              {item.beneficiario.dadosBancarios && (
                <div><dt>Banco</dt><dd className="prq-copy">{item.beneficiario.dadosBancarios}<button type="button" onClick={() => copy(item.beneficiario.dadosBancarios)} aria-label="Copiar dados bancários"><Copy size={13} /></button></dd></div>
              )}
              {item.beneficiario.telefone && <div><dt>Telefone</dt><dd>{item.beneficiario.telefone}</dd></div>}
            </dl>
          </section>

          <section className="prq-block">
            <h3><Truck size={15} /> Serviço</h3>
            <dl>
              {item.cteNumero && <div><dt>CT-e</dt><dd>{item.cteNumero}</dd></div>}
              {item.local && <div><dt>Local</dt><dd><MapPin size={12} /> {item.local}</dd></div>}
              {item.dataServico && <div><dt>Data</dt><dd>{formatDateBr(item.dataServico)}</dd></div>}
              <div><dt>Solicitante</dt><dd>{item.solicitante.name}{item.solicitante.department ? ` · ${item.solicitante.department}` : ''}</dd></div>
              {item.responsavel && <div><dt>Financeiro</dt><dd>{item.responsavel.name}</dd></div>}
            </dl>
            <p className="prq-desc">{item.descricao}</p>
          </section>

          {(item.anexos.length > 0 || item.pagamento?.comprovante) && (
            <section className="prq-block">
              <h3><Camera size={15} /> Arquivos</h3>
              <div className="prq-thumbs">
                {item.pagamento?.comprovante && <RemoteFileThumb reqId={item.id} file={item.pagamento.comprovante} />}
                {item.anexos.map((f) => <RemoteFileThumb key={f.id} reqId={item.id} file={f} />)}
              </div>
            </section>
          )}

          <section className="prq-block">
            <h3><Clock size={15} /> Histórico</h3>
            <ol className="prq-timeline">
              {[...item.historico].reverse().map((h, i) => (
                <li key={i}>
                  <strong>{h.acao}</strong>
                  <small>{h.byName} · {formatDateBr(h.atIso)}</small>
                  {h.nota && <p>{h.nota}</p>}
                </li>
              ))}
            </ol>
          </section>

          {mode === 'pagar' && (
            <section className="prq-block prq-block--action">
              <h3><Receipt size={15} /> Registrar pagamento</h3>
              <div className="prq-grid">
                <label>Forma
                  <select value={forma} onChange={(e) => setForma(e.target.value)}>
                    {['PIX', 'TED', 'Transferência', 'Boleto', 'Dinheiro'].map((f) => <option key={f}>{f}</option>)}
                  </select>
                </label>
                <label>Data do pagamento
                  <input type="date" value={dataPagamento} onChange={(e) => setDataPagamento(e.target.value)} />
                </label>
                <label className="prq-col-2">Valor pago
                  <span className="prq-money"><b>R$</b><input inputMode="numeric" value={valorPago} onChange={(e) => setValorPago(maskMoney(e.target.value))} /></span>
                </label>
                <label className="prq-col-4">Observação (opcional)
                  <input value={nota} maxLength={600} onChange={(e) => setNota(e.target.value)} />
                </label>
              </div>
              <UploadPicker items={comprovante} onChange={setComprovante} label="Anexar comprovante do banco" max={1} />
            </section>
          )}

          {mode === 'excluir' && (
            <section className="prq-block prq-block--action prq-block--danger">
              <h3><Trash2 size={15} /> Excluir requisição {item.numero}</h3>
              <p className="prq-desc" style={{ marginTop: 0 }}>
                {item.status === 'PAGA'
                  ? 'Esta requisição já foi paga. O recibo e o comprovante serão apagados do sistema (fica o registro na auditoria). Não dá para desfazer.'
                  : 'A requisição e os anexos serão apagados (fica o registro na auditoria). Não dá para desfazer.'}
              </p>
              <textarea rows={2} value={nota} maxLength={300} placeholder="Motivo da exclusão (opcional)" onChange={(e) => setNota(e.target.value)} />
              <div className="prq-grid">
                <label className="prq-col-4">Sua senha de administrador
                  <input type="password" autoComplete="current-password" value={senhaExcluir} onChange={(e) => setSenhaExcluir(e.target.value)} />
                </label>
              </div>
            </section>
          )}

          {(mode === 'devolver' || mode === 'recusar' || mode === 'cancelar') && (
            <section className="prq-block prq-block--action">
              <h3>{mode === 'devolver' ? 'Devolver para ajuste' : mode === 'recusar' ? 'Recusar requisição' : 'Cancelar requisição'}</h3>
              <textarea rows={3} value={nota} maxLength={600} placeholder={mode === 'cancelar' ? 'Motivo (opcional)' : 'Explique o motivo para o solicitante'} onChange={(e) => setNota(e.target.value)} />
            </section>
          )}

          {mode === 'reenviar' && (
            <section className="prq-block prq-block--action">
              <h3><RotateCcw size={15} /> Corrigir e reenviar</h3>
              <div className="prq-grid">
                <label className="prq-col-2">Valor
                  <span className="prq-money"><b>R$</b><input inputMode="numeric" value={fix.valor} onChange={(e) => setFix((f) => ({ ...f, valor: maskMoney(e.target.value) }))} /></span>
                </label>
                <label className="prq-col-2">Chave PIX
                  <input value={fix.chavePix} onChange={(e) => setFix((f) => ({ ...f, chavePix: e.target.value }))} />
                </label>
                <label className="prq-col-4">Dados bancários
                  <input value={fix.dadosBancarios} onChange={(e) => setFix((f) => ({ ...f, dadosBancarios: e.target.value }))} />
                </label>
                <label className="prq-col-4">Descrição
                  <textarea rows={3} value={fix.descricao} onChange={(e) => setFix((f) => ({ ...f, descricao: e.target.value }))} />
                </label>
                <label className="prq-col-4">O que foi ajustado?
                  <input value={nota} maxLength={600} onChange={(e) => setNota(e.target.value)} />
                </label>
              </div>
            </section>
          )}
          {error && <p className="prq-field-error">{error}</p>}
        </div>

        <footer className="prq-drawer-foot">
          {mode !== 'none' ? (
            <>
              <button type="button" className="prq-btn prq-btn--ghost" onClick={() => { setMode('none'); setError(''); }}>Voltar</button>
              {mode === 'pagar' && (
                <button
                  type="button"
                  className="prq-btn prq-btn--success"
                  disabled={busy}
                  onClick={() => {
                    if (!comprovante[0]) return setError('Anexe o comprovante do banco.');
                    void act('pagar', { forma, dataPagamento, valorPago: moneyToCents(valorPago), comprovante: { dataUrl: comprovante[0].dataUrl, fileName: comprovante[0].fileName } });
                  }}
                >
                  {busy ? <Loader2 size={15} className="prq-spin" /> : <CheckCircle2 size={15} />} Confirmar pagamento
                </button>
              )}
              {(mode === 'devolver' || mode === 'recusar') && (
                <button type="button" className={'prq-btn ' + (mode === 'recusar' ? 'prq-btn--danger' : 'prq-btn--warn')} disabled={busy} onClick={() => void act(mode)}>
                  {mode === 'devolver' ? 'Devolver' : 'Recusar'}
                </button>
              )}
              {mode === 'excluir' && (
                <button
                  type="button"
                  className="prq-btn prq-btn--danger"
                  disabled={busy || !senhaExcluir}
                  onClick={async () => {
                    setBusy(true);
                    setError('');
                    try {
                      await apiDeletePaymentRequisition(item.id, senhaExcluir, nota);
                      emitPortalToast({ type: 'success', message: `Requisição ${item.numero} excluída.` });
                      onDeleted?.(item.id);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Não foi possível excluir.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? <Loader2 size={15} className="prq-spin" /> : <Trash2 size={15} />} Excluir definitivamente
                </button>
              )}
              {mode === 'cancelar' && (
                <button type="button" className="prq-btn prq-btn--danger" disabled={busy} onClick={() => void act('cancelar')}>
                  <Trash2 size={15} /> Cancelar requisição
                </button>
              )}
              {mode === 'reenviar' && (
                <button
                  type="button"
                  className="prq-btn prq-btn--primary"
                  disabled={busy}
                  onClick={() => void act('reenviar', { valor: moneyToCents(fix.valor), descricao: fix.descricao, beneficiario: { ...item.beneficiario, chavePix: fix.chavePix, dadosBancarios: fix.dadosBancarios } })}
                >
                  <Send size={15} /> Reenviar
                </button>
              )}
            </>
          ) : (
            <>
              {canProcess && item.status === 'ENVIADA' && (
                <button type="button" className="prq-btn prq-btn--ghost" disabled={busy} onClick={() => void act('assumir')}>
                  <ShieldCheck size={15} /> Assumir análise
                </button>
              )}
              {canProcess && open && (
                <>
                  <button type="button" className="prq-btn prq-btn--warn-ghost" onClick={() => setMode('devolver')}>Devolver</button>
                  <button type="button" className="prq-btn prq-btn--danger-ghost" onClick={() => setMode('recusar')}><Ban size={14} /> Recusar</button>
                  <button type="button" className="prq-btn prq-btn--success" onClick={() => setMode('pagar')}><Banknote size={15} /> Pagar e anexar comprovante</button>
                </>
              )}
              {isOwner && item.status === 'DEVOLVIDA' && (
                <button type="button" className="prq-btn prq-btn--primary" onClick={() => setMode('reenviar')}><RotateCcw size={15} /> Corrigir e reenviar</button>
              )}
              {isOwner && (open || item.status === 'DEVOLVIDA') && (
                <button type="button" className="prq-btn prq-btn--danger-ghost" onClick={() => setMode('cancelar')}>Cancelar</button>
              )}
              {canDelete && (
                <button type="button" className="prq-btn prq-btn--danger-ghost prq-btn--left" onClick={() => { setNota(''); setSenhaExcluir(''); setMode('excluir'); }}>
                  <Trash2 size={14} /> Excluir
                </button>
              )}
              {item.status === 'PAGA' && (
                <button type="button" className="prq-btn prq-btn--dark" onClick={() => void openProfessionalReceipt(item).catch((e) => emitPortalToast({ type: 'error', message: e.message }))}>
                  <Printer size={15} /> Gerar comprovante profissional
                </button>
              )}
            </>
          )}
        </footer>
      </aside>
    </div>
  );
}

export function PaymentRequisitionsView({ currentUser }: { currentUser: Employee }) {
  const [items, setItems] = useState<PaymentRequisition[]>([]);
  const [canProcess, setCanProcess] = useState(false);
  const [canViewAll, setCanViewAll] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('todas');
  const [typeFilter, setTypeFilter] = useState<PaymentRequisitionType | ''>('');
  const [empresaFilter, setEmpresaFilter] = useState('');
  const { groups: empresas } = useCarrierGroups();
  const canCreate = canCreatePaymentRequisition(currentUser);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [creating, setCreating] = useState(false);
  const { id: recordId, revision } = useNotificationRecord();

  const load = useCallback(async () => {
    try {
      const data = await apiListPaymentRequisitions();
      setItems(data.items);
      setCanProcess(data.canProcess);
      setCanViewAll(data.canViewAll);
      setCanDelete(data.canDelete);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 20000);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (recordId && recordId.startsWith('preq-')) setSelectedId(recordId);
  }, [recordId, revision]);

  // O Financeiro começa pelas que aguardam; o solicitante vê tudo dele
  useEffect(() => {
    if (canProcess) setFilter('abertas');
  }, [canProcess]);

  const upsert = (r: PaymentRequisition) => setItems((prev) => [r, ...prev.filter((x) => x.id !== r.id)].sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)));

  const stats = useMemo(() => {
    const month = todayIso().slice(0, 7);
    const sum = (list: PaymentRequisition[]) => list.reduce((s, r) => s + r.valorCentavos, 0);
    const aguardando = items.filter((r) => r.status === 'ENVIADA');
    const analise = items.filter((r) => r.status === 'EM_ANALISE');
    const devolvidas = items.filter((r) => r.status === 'DEVOLVIDA');
    const pagasMes = items.filter((r) => r.status === 'PAGA' && (r.pagamento?.dataPagamento || '').startsWith(month));
    return {
      aguardando: { n: aguardando.length, v: sum(aguardando), urg: aguardando.filter((r) => r.urgente).length },
      analise: { n: analise.length, v: sum(analise) },
      devolvidas: { n: devolvidas.length },
      pagasMes: { n: pagasMes.length, v: pagasMes.reduce((s, r) => s + (r.pagamento?.valorPagoCentavos || 0), 0) },
    };
  }, [items]);

  const visible = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return items
      .filter((r) => f.match(r.status))
      .filter((r) => !typeFilter || r.tipo === typeFilter)
      .filter((r) => !empresaFilter || (r.empresa || '') === empresaFilter)
      .filter(
        (r) =>
          !q ||
          [r.numero, r.titulo, r.descricao, r.beneficiario.nome, r.solicitante.name, r.cteNumero, r.local]
            .join(' ')
            .toLocaleLowerCase('pt-BR')
            .includes(q)
      )
      .sort((a, b) => Number(b.urgente && b.status === 'ENVIADA') - Number(a.urgente && a.status === 'ENVIADA') || b.createdAtIso.localeCompare(a.createdAtIso));
  }, [items, filter, typeFilter, empresaFilter, search]);

  const selected = items.find((r) => r.id === selectedId);

  return (
    <div className="prq">
      <header className="prq-hero">
        <div className="prq-hero-copy">
          <span className="prq-kicker"><Banknote size={14} /> Central de solicitações</span>
          <h1>Requisições de pagamento</h1>
          <p>
            Chapa, descarga, Munk, diárias e outros pagamentos operacionais. {canProcess ? 'Confira, pague e anexe o comprovante.' : 'Envie ao Financeiro e acompanhe até o comprovante.'}
          </p>
        </div>
        {canCreate ? (
          <button type="button" className="prq-btn prq-btn--primary prq-btn--lg" onClick={() => setCreating(true)}>
            <Plus size={18} /> Nova requisição
          </button>
        ) : (
          <p className="prq-readonly-note">O Comercial e a Expedição não registram requisições. Peça ao Monitoramento ou ao Financeiro.</p>
        )}
      </header>

      <div className="prq-kpis">
        <button type="button" className="prq-kpi" data-tone="amber" onClick={() => setFilter('abertas')}>
          <span>Aguardando Financeiro</span>
          <strong>{formatCents(stats.aguardando.v)}</strong>
          <small>{stats.aguardando.n} requisição(ões){stats.aguardando.urg ? ` · ${stats.aguardando.urg} urgente(s)` : ''}</small>
        </button>
        <button type="button" className="prq-kpi" data-tone="blue" onClick={() => setFilter('analise')}>
          <span>Em análise</span>
          <strong>{formatCents(stats.analise.v)}</strong>
          <small>{stats.analise.n} requisição(ões)</small>
        </button>
        <button type="button" className="prq-kpi" data-tone="orange" onClick={() => setFilter('devolvidas')}>
          <span>Devolvidas p/ ajuste</span>
          <strong>{stats.devolvidas.n}</strong>
          <small>aguardando o solicitante</small>
        </button>
        <button type="button" className="prq-kpi" data-tone="green" onClick={() => setFilter('pagas')}>
          <span>Pago neste mês</span>
          <strong>{formatCents(stats.pagasMes.v)}</strong>
          <small>{stats.pagasMes.n} comprovante(s)</small>
        </button>
      </div>

      <div className="prq-toolbar">
        <div className="prq-chips" role="tablist" aria-label="Filtrar por situação">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className="prq-chip" onClick={() => setFilter(f.id)}>
              {f.label}
              <span>{items.filter((r) => f.match(r.status)).length}</span>
            </button>
          ))}
        </div>
        <div className="prq-search">
          <Search size={15} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar número, favorecido, CT-e…" />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as PaymentRequisitionType | '')} aria-label="Tipo">
            <option value="">Todos os tipos</option>
            {(Object.keys(REQUISITION_TYPE_META) as PaymentRequisitionType[]).map((t) => (
              <option key={t} value={t}>{REQUISITION_TYPE_META[t].label}</option>
            ))}
          </select>
          <select value={empresaFilter} onChange={(e) => setEmpresaFilter(e.target.value)} aria-label="Empresa">
            <option value="">Todas as empresas</option>
            {empresas.map((g) => (
              <option key={g.id} value={g.nome}>{g.sigla ? `${g.sigla} · ${g.nome}` : g.nome}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="prq-alert"><AlertTriangle size={16} /><div><strong>Erro</strong><p>{error}</p></div><button type="button" className="prq-btn prq-btn--ghost" onClick={() => void load()}>Tentar de novo</button></div>
      )}

      {loading ? (
        <div className="prq-empty"><Loader2 size={22} className="prq-spin" /> Carregando requisições…</div>
      ) : visible.length === 0 ? (
        <div className="prq-empty">
          <Receipt size={30} />
          <strong>Nenhuma requisição aqui</strong>
          <span>{items.length === 0 ? (canCreate ? 'Clique em “Nova requisição” para pedir um pagamento ao Financeiro.' : 'Nenhuma requisição para você acompanhar.') : 'Troque o filtro para ver outras situações.'}</span>
        </div>
      ) : (
        <div className="prq-list">
          {visible.map((r) => (
            <button key={r.id} type="button" className={'prq-card' + (r.urgente && (r.status === 'ENVIADA' || r.status === 'EM_ANALISE') ? ' is-urgent' : '')} onClick={() => setSelectedId(r.id)}>
              <TypeIcon tipo={r.tipo} />
              <div className="prq-card-main">
                <div className="prq-card-top">
                  <small>{r.numero} · {REQUISITION_TYPE_META[r.tipo].label}</small>
                  {r.empresa && <EmpresaLogo empresa={r.empresa} />}
                  {r.urgente && <span className="prq-urgent-tag"><AlertTriangle size={11} /> Urgente</span>}
                </div>
                <strong>{r.titulo}</strong>
                <span className="prq-card-meta">
                  Para <b>{r.beneficiario.nome}</b>
                  {canViewAll && <> · por {r.solicitante.name}</>}
                  {r.cteNumero && <> · CT-e {r.cteNumero}</>}
                  {' · '}{formatDateBr(r.createdAtIso)}
                </span>
              </div>
              <div className="prq-card-side">
                <strong>{formatCents(r.pagamento?.valorPagoCentavos ?? r.valorCentavos)}</strong>
                <StatusBadge status={r.status} />
              </div>
            </button>
          ))}
        </div>
      )}

      <NewRequisitionModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(r) => {
          upsert(r);
          setCreating(false);
          setFilter('todas');
          setSelectedId(r.id);
        }}
      />

      {selected && (
        <RequisitionDetail
          item={selected}
          currentUser={currentUser}
          canProcess={canProcess}
          canDelete={canDelete}
          onClose={() => setSelectedId('')}
          onUpdated={upsert}
          onDeleted={(id) => {
            setItems((prev) => prev.filter((r) => r.id !== id));
            setSelectedId('');
          }}
        />
      )}
    </div>
  );
}
