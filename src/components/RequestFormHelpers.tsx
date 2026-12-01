import React from 'react';
import { Briefcase, Building2, Wallet } from 'lucide-react';
import type { Department } from '../types';

/** Setores que atendem solicitações internas, com descrição para quem abre o chamado. */
export const REQUEST_AREAS: { id: Department; label: string; hint: string; icon: typeof Briefcase }[] = [
  { id: 'Recursos Humanos', label: 'Recursos Humanos', hint: 'Férias, holerite, declarações, benefícios e cadastro', icon: Briefcase },
  { id: 'Administrativo', label: 'Administrativo', hint: 'Equipamentos, acessos, materiais e manutenção', icon: Building2 },
  { id: 'Financeiro', label: 'Financeiro', hint: 'Reembolsos, adiantamentos e comprovantes', icon: Wallet },
];

/** Modelos de solicitação mais comuns por setor (preenchem assunto e roteiro da descrição). */
export const REQUEST_TEMPLATES: Record<string, { label: string; subject: string; description: string }[]> = {
  'Recursos Humanos': [
    { label: 'Declaração de vínculo', subject: 'Declaração de vínculo empregatício', description: 'Finalidade da declaração (banco, aluguel, curso…):\nPrecisa de reconhecimento de firma? (sim/não):\nPrazo desejado:' },
    { label: 'Férias', subject: 'Solicitação de férias', description: 'Período desejado (início e fim):\nQuantidade de dias:\nDeseja adiantamento do 13º? (sim/não):' },
    { label: 'Holerite / contracheque', subject: 'Envio de holerite', description: 'Mês(es) de referência:\nMotivo (opcional):' },
    { label: 'Atualização cadastral', subject: 'Atualização de dados cadastrais', description: 'Dado a alterar (endereço, telefone, conta bancária, dependentes…):\nNovo dado:\nAnexe o comprovante, se houver.' },
    { label: 'Atestado médico', subject: 'Entrega de atestado médico', description: 'Data(s) de afastamento:\nAnexe o atestado (foto ou PDF).' },
    { label: 'Benefícios', subject: 'Dúvida ou solicitação sobre benefícios', description: 'Benefício (vale-transporte, plano de saúde, vale-alimentação…):\nO que você precisa:' },
  ],
  Administrativo: [
    { label: 'Equipamento', subject: 'Solicitação de equipamento', description: 'Equipamento necessário:\nMotivo / uso:\nUrgência:' },
    { label: 'Acesso a sistema', subject: 'Liberação de acesso a sistema', description: 'Sistema ou pasta:\nTipo de acesso (leitura/edição):\nJustificativa:' },
    { label: 'Material de escritório', subject: 'Pedido de material de escritório', description: 'Itens e quantidades:\nSetor de entrega:' },
    { label: 'Manutenção', subject: 'Pedido de manutenção', description: 'Local / equipamento:\nProblema observado:\nDesde quando:' },
  ],
  Financeiro: [
    { label: 'Reembolso', subject: 'Solicitação de reembolso de despesa', description: 'Despesa (combustível, pedágio, alimentação…):\nValor total:\nData da despesa:\nAnexe o comprovante.' },
    { label: 'Adiantamento', subject: 'Solicitação de adiantamento', description: 'Valor solicitado:\nMotivo:\nFrete relacionado (RDV-…), se houver:' },
    { label: 'Comprovante de pagamento', subject: 'Envio/solicitação de comprovante de pagamento', description: 'Pagamento / frete relacionado (RDV-…):\nData do pagamento:' },
  ],
};

export const PRIORITY_INFO: { id: string; label: string; hint: string; cls: string }[] = [
  { id: 'Baixa', label: 'Baixa', hint: 'Pode aguardar', cls: 'border-gray-300 text-gray-700' },
  { id: 'Média', label: 'Média', hint: 'Prazo normal de 48h', cls: 'border-blue-300 text-blue-800' },
  { id: 'Alta', label: 'Alta', hint: 'Afeta o trabalho', cls: 'border-amber-400 text-amber-900' },
  { id: 'Urgente', label: 'Urgente', hint: 'Impede a operação', cls: 'border-red-400 text-red-800' },
];

export function RequestAreaPicker({ value, onChange }: { value: Department; onChange: (d: Department) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-bold text-gray-600">Para qual setor? *</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {REQUEST_AREAS.map((a) => {
          const Icon = a.icon;
          const on = value === a.id;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onChange(a.id)}
              aria-pressed={on}
              className={`text-left rounded-xl border-2 p-3 transition ${
                on ? 'border-[#080B0D] bg-[#FFFBEA]' : 'border-gray-200 bg-white hover:border-gray-300'
              }`}
            >
              <span className={`mb-1.5 grid h-8 w-8 place-items-center rounded-lg ${on ? 'bg-[#080B0D] text-[#FFD400]' : 'bg-gray-100 text-gray-600'}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="block text-[13px] font-extrabold text-[#15191D]">{a.label}</span>
              <span className="block text-[11px] leading-snug text-gray-500">{a.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RequestTemplateChips({
  area,
  onPick,
}: {
  area: Department;
  onPick: (t: { subject: string; description: string }) => void;
}) {
  const list = REQUEST_TEMPLATES[area] || [];
  if (list.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-bold text-gray-600">Tipo de solicitação (opcional — preenche o formulário)</p>
      <div className="flex flex-wrap gap-1.5">
        {list.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => onPick(t)}
            className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:border-[#080B0D] hover:bg-[#FFFBEA]"
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RequestPriorityPicker({ value, onChange }: { value: string; onChange: (p: string) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-bold text-gray-600">Prioridade</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PRIORITY_INFO.map((p) => {
          const on = value === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(p.id)}
              className={`rounded-lg border-2 px-2.5 py-2 text-left ${p.cls} ${on ? 'bg-[#080B0D] !text-[#FFD400] !border-[#080B0D]' : 'bg-white'}`}
            >
              <span className="block text-[12.5px] font-extrabold">{p.label}</span>
              <span className={`block text-[10.5px] ${on ? 'text-white/80' : 'text-gray-500'}`}>{p.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
