import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Headphones,
  LifeBuoy,
  Lock,
  Mail,
  Megaphone,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Truck,
  Wallet,
  X,
  MapPinned,
  Video,
} from 'lucide-react';
import { CorporateModal } from './ui/CorporateModal';
import './HelpCenterMeta.css';
import { HelpRulesAndNews, MacroFlowGuide } from './help/MacroFlowGuide';
import { emitPortalToast, inferToastTypeFromMessage } from './ui/GlobalToastViewport';
import { hasPagePermission } from '../lib/permissions';
import { getAuthHeaders } from '../lib/serverApi';
import { newRequestKey } from '../lib/requestKey';
import type { Department, Employee, InternalRequest, MenuSection, RequestStatus } from '../types';

export interface HelpCenterPremiumProps {
  currentUser: Employee;
  onNavigate: (section: MenuSection) => void;
}

type FaqCategory =
  | 'Todas'
  | 'Acesso e Senha'
  | 'Comunicados'
  | 'Fretes e Operações'
  | 'Solicitações e RH'
  | 'Agenda e Privacidade'
  | 'Rastreamento e GPS'
  | 'Reuniões e Conversas';

interface FaqItem {
  id: string;
  category: Exclude<FaqCategory, 'Todas'>;
  question: string;
  answer: string;
  featured: boolean;
}

const VALID_DEPARTMENTS: { value: Department; label: string; hint: string }[] = [
  { value: 'Administrativo', label: 'Suporte de TI e Administrativo', hint: 'Acessos, senhas e sistemas' },
  { value: 'Recursos Humanos', label: 'Recursos Humanos (RH)', hint: 'Cadastro, férias e benefícios' },
  { value: 'Financeiro', label: 'Financeiro', hint: 'Pagamentos, reembolsos e comprovantes' },
];

const PRIORITIES: { value: 'Baixa' | 'Média' | 'Alta' | 'Urgente'; tone: string }[] = [
  { value: 'Baixa', tone: 'text-slate-700 border-slate-200 bg-slate-50' },
  { value: 'Média', tone: 'text-blue-800 border-blue-200 bg-blue-50' },
  { value: 'Alta', tone: 'text-amber-800 border-amber-200 bg-amber-50' },
  { value: 'Urgente', tone: 'text-red-800 border-red-200 bg-red-50' },
];

const FAQ_CATEGORIES: FaqCategory[] = [
  'Todas',
  'Acesso e Senha',
  'Comunicados',
  'Fretes e Operações',
  'Solicitações e RH',
  'Agenda e Privacidade',
  'Rastreamento e GPS',
  'Reuniões e Conversas',
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-gps-link',
    category: 'Rastreamento e GPS',
    featured: true,
    question: 'Como pedir a localização do motorista em tempo real?',
    answer:
      'No MONITORA 2XR, toque no frete e, no quadro "Rastreio do motorista", em "Ativar rastreio e gerar link do motorista" e depois "Enviar no WhatsApp" (em Fretes Ativos o botão é "GPS do motorista"). O motorista abre o link, toca em "Permitir e ativar localização" e o caminhão aparece no mapa do frete, com velocidade e cidade, atualizando sozinho. O link precisa ser o endereço com cadeado (https): o portal já gera o certo. O cliente vê só o caminhão e a cidade no rastreio, nunca o telefone do motorista. Para parar, use "Desativar" no mesmo lugar.',
  },
  {
    id: 'faq-gps-problemas',
    category: 'Rastreamento e GPS',
    featured: false,
    question: 'O caminhão parou de aparecer no mapa. O que conferir?',
    answer:
      '1) Veja a hora da última posição no "GPS do motorista". 2) O motorista precisa manter a página do link aberta e a tela acesa: se bloquear o celular, o envio pausa e volta quando ele abrir de novo. 3) Se o link foi desativado, gere um novo e envie de novo pelo WhatsApp.',
  },
  {
    id: 'faq-chapa-ajudantes',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como programar chapa e ajudantes com valores diferentes?',
    answer:
      'No MONITORA 2XR, abra o frete e em "Chapa" informe quantos chapas e quantos ajudantes, com o valor de cada um. Escolha como pagar: "Uma pessoa recebe por todos" (informe o nome e o PIX de quem recebe o total) ou "Cada um recebe o seu" (uma linha por pessoa com nome, função, valor e PIX; "Montar pelas quantidades" cria as linhas para você). O total é somado sozinho.',
  },
  {
    id: 'faq-chapa-financeiro',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Quando o pagamento do chapa, ajudantes e Munk vai para o Financeiro?',
    answer:
      'Quando o frete fica Entregue (descarregado). Nesse momento o Financeiro recebe um pagamento separado para cada pessoa (ou um só, se uma pessoa recebe por todos), com o código do frete e final -CH (chapa/equipe) ou -MK (Munk), marcado com a etiqueta amarela. Programações canceladas não geram pagamento.',
  },
  {
    id: 'faq-pwa-instalar',
    category: 'Acesso e Senha',
    featured: false,
    question: 'Como instalar o portal como aplicativo no celular?',
    answer:
      'No celular, abra o portal pelo endereço com cadeado (https) e toque no botão "App" no topo. No Android (Chrome) confirme "Instalar"; no iPhone (Safari) toque em Compartilhar › "Adicionar à Tela de Início". O ícone RODOVAR fica na tela do celular e abre o portal em tela cheia.',
  },
  {
    id: 'faq-sala-reuniao',
    category: 'Reuniões e Conversas',
    featured: true,
    question: 'Como fazer uma reunião por vídeo na Sala de Reunião?',
    answer:
      'Abra "Sala de Reunião" no menu. A Diretoria e os gerentes tocam em "Nova reunião", escrevem o assunto e escolhem o tipo: Diretoria + Comercial, Diretoria + Expedição ou Geral (o portal já sugere as pessoas do setor). Marque os funcionários (até 10 pessoas com você), os fretes e os clientes que serão debatidos e toque em "Criar e chamar os participantes". Cada convidado recebe o aviso no sino e entra pelo botão "Entrar". Não há limite de tempo. Na chamada: microfone, câmera, compartilhar a tela, conversa e a "Pauta" com os fretes e clientes em debate. Quem criou pode "Encerrar" para todos; "Chamar" toca o aviso de novo.',
  },
  {
    id: 'faq-sala-reuniao-problemas',
    category: 'Reuniões e Conversas',
    featured: false,
    question: 'A câmera ou o microfone não funcionam na reunião. O que fazer?',
    answer:
      'Use o portal pelo endereço com cadeado (https) e permita a câmera e o microfone quando o navegador perguntar (ou no cadeado ao lado do endereço). Sem câmera, você entra só com o microfone; sem os dois, entra para ver e ouvir. O vídeo vai direto entre os participantes, sem passar pelo servidor: em redes de empresa muito bloqueadas a conexão pode falhar (aparece "conectando"); teste pelo 4G do celular. Com muitas pessoas, o portal reduz a qualidade do vídeo para não travar a internet de ninguém.',
  },
  {
    id: 'faq-figurinhas',
    category: 'Reuniões e Conversas',
    featured: false,
    question: 'Como mandar figurinhas e emojis de transporte na conversa?',
    answer:
      'Em Mensagens, toque na carinha ao lado do campo de texto. Na aba "Figurinhas RODOVAR" estão as figurinhas animadas (Carga a caminho, Coletado, Entregue, Canhoto OK, Pagamento feito, Vai atrasar, Abastecendo, Chuva na estrada, Sem sinal, Fiscalização, Bom dia e o Rodovinho): um toque envia. Na aba "Emojis" ficam os emojis de estrada, carga, equipe e tempo para colocar no meio do texto.',
  },
  {
    id: 'faq-etapas-frete',
    category: 'Fretes e Operações',
    featured: true,
    question: 'O que significa cada etapa do frete?',
    answer:
      'Aguardando ida à coleta: liberado pela Expedição, o motorista ainda não saiu para buscar a carga. Indo para a coleta: motorista a caminho. Na coleta (carregando): caminhão sendo carregado. Carregado, aguardando documentos: espera CT-e, MDF-e e CIOT da Emissão. Em viagem: na estrada até a entrega. Na entrega (descarregando): chegou ao destino. Entregue, falta o canhoto: falta conferir o comprovante. Finalizado: entrega comprovada, o Financeiro conclui os pagamentos. No detalhe de cada frete, a linha do tempo mostra onde ele está, o próximo passo e quem cuida.',
  },
  {
    id: 'faq-centro-logistico',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como funciona o Centro Logístico (galpões de Salvador e Guarulhos)?',
    answer:
      'O Centro Logístico controla tudo que entra, fica e sai dos galpões. Na ENTRADA, registre o veículo (placa, motorista, transportadora), as fotos e as mercadorias — buscando o frete, o cliente, o CT-e, a NF-e e o destino vêm sozinhos. Cada volume ganha uma etiqueta (ex.: SSA-261202-0001) e um endereço sugerido pela rota do destino: Rua A = entregas locais, B/C/D = regiões, TRF = vai para a outra unidade. O Mapa Vivo mostra cada posição com a cor do tempo parado (verde até 24 h, amarelo até 72 h, vermelho acima). Na SAÍDA, selecione os volumes, o veículo e as fotos. As TRANSFERÊNCIAS entre Guarulhos e Salvador saem com romaneio (TRF-001) e são conferidas na chegada volume a volume (chegou, avariado ou falta). Use a busca do topo para achar qualquer mercadoria por etiqueta, CT-e, NF-e, cliente, protocolo ou placa.',
  },
  {
    id: 'faq-viagem-consolidada',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como funciona a viagem consolidada (um motorista com fretes de vários vendedores)?',
    answer:
      'Cada vendedor registra o seu frete normalmente, com o seu cliente e o seu valor. A Expedição junta os fretes em uma viagem (VG-001): informa o motorista e as placas uma vez só e o valor total combinado com o motorista, que é dividido entre os fretes (proporcional ao valor, ao peso ou manual). Cada vendedor vê só o próprio frete, com o selo da viagem. O Monitoramento acompanha a viagem parada por parada no painel "Viagens consolidadas". A Emissão emite um CT-e por frete e um MDF-e só para a viagem. O Financeiro recebe de cada cliente pelo seu frete e paga o motorista pela parte de cada frete. Cada frete é entregue e finalizado com o seu próprio canhoto; um frete pode sair da viagem só antes de ser liberado ao Monitoramento.',
  },
  {
    id: 'faq-fluxo-macro',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como funciona o fluxo do frete entre os setores?',
    answer:
      'Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro. 1) A Expedição prepara motorista, veículo e pagamento e clica em "Liberar para Monitoramento". 2) O Monitoramento acompanha a coleta e, com o caminhão carregado, marca "Carregado — aguardando emissão" com as NF-e. 3) A Emissão de Documentos assume o frete e registra CT-e, MDF-e e CIOT (ou dispensa com motivo). 4) O Monitoramento libera "Em transporte", acompanha a viagem e finaliza com o comprovante de entrega conferido. Na entrega, a Emissão de Documentos, que emitiu o manifesto, encerra o MDF-e e dá baixa no CT-e. 5) O Financeiro paga adiantamento e saldo. Cada passagem avisa o próximo setor no sino. O passo a passo ilustrado está no topo da Central de Ajuda.',
  },
  {
    id: 'faq-mural-prioridade',
    category: 'Comunicados',
    featured: false,
    question: 'Por que os comunicados internos aparecem antes das notícias?',
    answer:
      'O Mural prioriza sempre as informações da RODOVAR. Comunicados internos (RH, Operacional, Segurança, Diretoria e demais) vêm primeiro na lista, no banner e no Início. As Notícias da Estrada, trazidas pelo Radar RODOVAR, aparecem logo depois, mesmo quando são mais recentes.',
  },
  {
    id: 'faq-mensagens',
    category: 'Comunicados',
    featured: true,
    question: 'Como enviar uma mensagem para outro colaborador?',
    answer:
      'Abra Mensagens no menu lateral e clique em Nova mensagem. Escolha o colaborador pelo nome, cargo ou setor e escreva. Enter envia e Shift+Enter quebra a linha. A conversa é privada: só vocês dois leem. Você também pode abrir o perfil de alguém em Colaboradores e usar a caixa de mensagens do perfil. Mensagens não lidas aparecem com um número vermelho no menu.',
  },
  {
    id: 'faq-mensagem-lida',
    category: 'Comunicados',
    featured: false,
    question: 'Como saber se minha mensagem foi lida?',
    answer:
      'Abaixo de cada mensagem enviada aparece um sinal. Um tique significa enviada. Dois tiques significam que a outra pessoa abriu a conversa e leu.',
  },
  {
    id: 'faq-saldo-canhoto',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Por que não consigo pagar o saldo de um frete?',
    answer:
      'O saldo só é liberado depois que o canhoto (comprovante de entrega) é anexado e conferido no frete. Enquanto isso, o botão de pagamento mostra o motivo do bloqueio. Anexe o canhoto na aba Documentos do frete ou direto na tela de comprovante do Financeiro, marque como conferido e o saldo fica liberado. Toda tentativa bloqueada e toda conferência ficam registradas na auditoria. Se o canhoto não vier, o Financeiro pode tocar em "Ignorar canhoto e pagar" no card: o saldo é liberado e fica registrado quem ignorou o canhoto.',
  },
  {
    id: 'faq-financeiro-cards',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como funciona o novo card do Financeiro?',
    answer:
      'Cada frete é um card com as cores da RODOVAR. Em cima: protocolo, situação (Pagar adiantamento, Em viagem, Pagar saldo, Atrasado ou Pago integral), cliente e rota. No meio: quem recebe, com a chave PIX, e as duas parcelas lado a lado: adiantamento e saldo, cada uma com valor, vencimento e o botão Ver comprovante quando já foi paga. A barra verde mostra quanto já foi pago. Embaixo vem o próximo passo em amarelo (Pagar adiantamento, Confirmar entrega, Anexar canhoto, Ignorar canhoto e pagar, ou Pagar saldo) e os atalhos WhatsApp, Comprovante, Detalhes e Canhoto. O adiantamento chega ao Financeiro quando o caminhão sai para a viagem. No celular, o card ocupa a tela inteira e os botões são grandes para o dedo.',
  },
  {
    id: 'faq-financeiro-whatsapp',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Como mando o comprovante de pagamento para o motorista pelo WhatsApp?',
    answer:
      'Depois de pagar e guardar o comprovante (adiantamento ou saldo), toque em WhatsApp no card. No celular (iPhone ou Android) abre a tela de compartilhar já com o arquivo: escolha o WhatsApp e a conversa do motorista. No computador, o comprovante é baixado e abre a conversa do WhatsApp com o motorista com a mensagem pronta; é só anexar o arquivo baixado. O sistema manda o comprovante mais recente (o do saldo, se já foi pago).',
  },
  {
    id: 'faq-margem',
    category: 'Fretes e Operações',
    featured: false,
    question: 'O que significa o alerta de margem amarelo ou vermelho?',
    answer:
      'O índice de margem é o frete cobrado da empresa dividido pelo frete pago ao motorista. Abaixo de 1,5 o frete fica amarelo e abaixo de 1,2 fica vermelho (margem crítica). É só um alerta, não bloqueia nada. O vendedor responsável e o Financeiro recebem o aviso.',
  },
  {
    id: 'faq-comprovante-iphone',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Como anexar o comprovante de pagamento pelo celular (iPhone ou Android)?',
    answer:
      'No Financeiro, toque em Comprovante no card do frete. A tela já vem com o frete escolhido e a próxima parcela pendente. Use Tirar foto ou Escolher arquivo e confirme. No iPhone dá para criar um Atalho que envia o comprovante direto do aplicativo do banco: as instruções e o endereço para copiar estão na própria tela de comprovante.',
  },
  {
    id: 'faq-frota-foto',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Como colocar a foto de um veículo da frota?',
    answer:
      'Em Frota Rodovar, use + Foto ao cadastrar o veículo ou abra o veículo e clique em Trocar no topo. Aceita JPG, PNG ou WebP de até 3 MB. A foto pequena aparece na lista da frota e na escolha de veículos da Roteirização.',
  },
  {
    id: 'faq-roteirizacao-estatisticas',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Como funcionam as estatísticas da Roteirização e como zerá-las?',
    answer:
      'Os totais somam apenas rotas salvas e não canceladas. Diesel, pedágio e manutenção usam os Parâmetros de custo, que o gestor pode ajustar. Pedágio só é cobrado em trechos rodoviários acima de 45 km. O botão Zerar estatísticas recomeça a contagem a partir de agora, sem apagar rotas, e fica registrado na auditoria. Só Administração, Diretoria e gestores de logística podem usar.',
  },
  {
    id: 'faq-backup',
    category: 'Acesso e Senha',
    featured: false,
    question: 'O portal faz backup dos dados?',
    answer:
      'Sim. Todo dia de madrugada o servidor faz um backup completo automático e guarda os últimos 14. O administrador pode criar, verificar, baixar e restaurar backups em Administração, aba Backups. A restauração cria antes um backup de segurança e é aplicada quando o servidor reinicia.',
  },
  {
    id: 'faq-acesso-senha',
    category: 'Acesso e Senha',
    featured: true,
    question: 'Como alterar minha senha ou recuperar o acesso ao portal?',
    answer:
      'Acesse Meu Perfil no menu lateral para atualizar sua senha de acesso. Caso esteja bloqueado ou tenha esquecido sua credencial corporativa, abra um chamado para TI/Administrativo ou ligue para (71) 9914-5629.',
  },
  {
    id: 'faq-chamados-sla',
    category: 'Solicitações e RH',
    featured: true,
    question: 'Qual é o prazo padrão de atendimento para chamados internos?',
    answer:
      'Todas as solicitações abertas na Central geram um protocolo oficial no sistema com prazo padrão de 48 horas corridas. Você pode acompanhar cada etapa em "Meus chamados".',
  },
  {
    id: 'faq-mural-leitura',
    category: 'Comunicados',
    featured: true,
    question: 'Como funciona a confirmação de leitura obrigatória nos Comunicados?',
    answer:
      'Comunicados com exigência de leitura exibem o botão "Confirmar leitura". Apenas abrir o Mural não registra a ciência — é necessário clicar no botão para registrar data, hora e usuário.',
  },
  {
    id: 'faq-fretes-fluxo',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Onde acompanho fretes ativos, pagamentos e comprovantes?',
    answer:
      'Os painéis de Comercial, Expedição, Fretes Ativos e Financeiro ficam disponíveis no menu lateral conforme o perfil do seu setor, concentrando a situação das viagens, documentos e comprovantes.',
  },
  {
    id: 'faq-alerta-adiantamento-6h',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Como funciona o alerta vermelho de Adiantamento atrasado (> 6 horas)?',
    answer:
      'Todo frete com adiantamento pendente que ultrapassar 6 horas de atraso após o vencimento dispara automaticamente um Alerta Vermelho para Financeiro, Diretoria, Gerência e Monitoramento, destacando o protocolo na Central de Notificações, no Financeiro e nos cards de Fretes Ativos até o pagamento ser confirmado.',
  },
  {
    id: 'faq-alerta-saldo-24h',
    category: 'Fretes e Operações',
    featured: true,
    question: 'Qual a diferença entre o destaque Amarelo de Saldo e o Alerta Vermelho (> 24h)?',
    answer:
      'Fretes com pendência de saldo dentro do prazo de 24 horas aparecem com destaque Amarelo (Pendência de Saldo) para Financeiro, Diretoria, Gerência e Monitoramento. Se o saldo ultrapassar 24 horas de atraso após o vencimento ou comprovação de entrega, o sistema eleva automaticamente para Alerta Vermelho (> 24h).',
  },
  {
    id: 'faq-multi-coleta-motoristas',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Posso cadastrar múltiplas coletas/entregas ou 2 motoristas em um mesmo frete?',
    answer:
      'Sim. Na ficha do Comercial, na seção de Rota e Motoristas, você pode adicionar paradas adicionais de coleta e entrega para o mesmo motorista e também incluir um segundo motorista vinculado ao mesmo protocolo.',
  },
  {
    id: 'faq-agenda-eventos',
    category: 'Agenda e Privacidade',
    featured: true,
    question: 'Como confirmar presença em reuniões e treinamentos da Agenda?',
    answer:
      'Na seção Agenda Corporativa, selecione o compromisso desejado e clique para confirmar participação. Também é possível exportar o evento para seu calendário pessoal (.ICS).',
  },
  {
    id: 'faq-privacidade-lgpd',
    category: 'Agenda e Privacidade',
    featured: false,
    question: 'Como funcionam as permissões de acesso e proteção de dados (LGPD)?',
    answer:
      'Cada colaborador visualiza somente os módulos e registros compatíveis com sua função. Sessões autenticadas e registros operacionais seguem controle de acesso e auditoria interna da RODOVAR.',
  },
  {
    id: 'faq-chamado-acompanhar',
    category: 'Solicitações e RH',
    featured: false,
    question: 'Como acompanhar as respostas do RH, TI ou Financeiro no meu chamado?',
    answer:
      'Clique em "Meus chamados" aqui na Central de Ajuda para consultar a situação, o prazo restante e o histórico de respostas de cada protocolo aberto por você.',
  },
  {
    id: 'faq-manual-pops',
    category: 'Fretes e Operações',
    featured: false,
    question: 'Onde encontro o Manual do Colaborador e documentos vigentes?',
    answer:
      'O Manual do Colaborador em PDF está disponível diretamente no card "Contatos e Documentos" ao lado. Normas e guias adicionais também ficam no módulo Documentos, quando habilitado para seu perfil.',
  },
];

const MANUAL_PDF_URL = '/assets/aistudio/02_Manual_da_Equipe_2027_5f4304a6.pdf';
const MANUAL_PDF_FILENAME = 'Manual_da_Equipe_RODOVAR_2027.pdf';
const SUPPORT_PHONE = '(71) 9914-5629';
const RH_EMAIL = 'rh@rodovar.com.br';
const TRAINING_STORAGE_KEY = 'rodovar_training_progress_v1';

type TrainingCategory = 'Todas' | 'Fretes & Logística' | 'Financeiro & Docs' | 'Pessoas & Gestão' | 'Sistema & Suporte';

interface TrainingScenario {
  id: string;
  title: string;
  level: 'Essencial' | 'Operacional' | 'Avançado' | 'Conferência & Exclusão';
  duration: string;
  steps: string[];
  expectedResult: string;
  /** Prints da tela tirados do ambiente de demonstração (public/assets/treinamento/). */
  imagens?: { src: string; legenda: string }[];
}

/** Perguntas e respostas rápidas por tela do treinamento. */
const TRAINING_FAQ: Partial<Record<MenuSection, { q: string; a: string }[]>> = {
  inicio: [
    { q: 'Onde vejo os indicadores e gráficos?', a: 'Na página Estatísticas (menu lateral), disponível para Gerência, Diretoria, Financeiro e Monitoramento.' },
    { q: 'O que é a Minha Central de Ações?', a: 'São as pendências do seu fluxo, das mais urgentes para as demais. Clique em um item para ir direto ao registro.' },
  ],
  fretes_comercial: [
    { q: 'Como cadastro um frete mais rápido?', a: 'Ao digitar o cliente, escolha um cliente já atendido: CNPJ, contato, rota e carga do último frete são preenchidos. As preferências (transportadora, unidade) também ficam memorizadas.' },
    { q: 'Ainda existe "Importar Script"?', a: 'Não. O cadastro é feito direto no formulário, com memória de clientes.' },
    { q: 'Quando o frete vai para a Expedição?', a: 'Ao clicar em "Confirmar contratação e enviar à Expedição". "Salvar rascunho" mantém em negociação.' },
  ],
  fretes_expedicao: [
    { q: 'Preciso anexar CT-e, MDF-e ou RPA?', a: 'Não. A Expedição anexa só os documentos do motorista e do veículo. CT-e, MDF-e e CIOT são emitidos pelo setor Emissão de Documentos, depois que o Monitoramento marca o caminhão como carregado.' },
    { q: 'O que significa o aviso vermelho no valor do motorista?', a: 'O valor contratado com o motorista está acima do valor do frete fechado com o cliente (prejuízo). Revise com o Comercial antes de liberar.' },
    { q: 'Como divido o pagamento?', a: 'Somente por percentual: use os atalhos 70/30, 80/20, 50/50, 100% ou "Personalizado" e digite o % do adiantamento.' },
  ],
  fretes_ativos: [
    { q: 'Como vejo o caminhão no mapa em tempo real?', a: 'Toque em "GPS do motorista" no frete e envie o link. O motorista deixa a página do link aberta durante a viagem.' },
    { q: 'Quem emite o CT-e, o MDF-e e o CIOT?', a: 'O setor Emissão de Documentos. O Monitoramento marca "Carregado — aguardando emissão (CT-e, MDF-e, CIOT)" com as NF-e da carga; a Emissão registra os documentos e o Monitoramento é avisado para liberar a viagem.' },
    { q: 'Como acompanho uma viagem com vários fretes?', a: 'No topo de Fretes Ativos aparece o painel "Viagens consolidadas": cada viagem mostra o motorista, as paradas em ordem, quantas entregas faltam e a próxima parada. Use "Todos saíram para coleta" e "Liberar viagem · Em transporte" para avançar todos juntos; carregamento (NF-e), entrega e canhoto são feitos em cada frete, pelo botão "Abrir".' },
    { q: 'Por que não consigo marcar "Em transporte"?', a: 'A viagem só é liberada com CT-e, MDF-e e CIOT emitidos ou dispensados com motivo. Veja no frete o quadro "Emissão de documentos" com o que ainda falta.' },
    { q: 'Quem aparece na lista de operadores?', a: 'Pessoas do perfil Monitoramento, gerentes de logística e quem tiver a chave MONITORAMENTO ligada na Administração.' },
  ],
  roteirizacao: [
    { q: 'Como sinalizo uma operação com Munk?', a: 'No planejamento da rota, marque "Precisa de Munk" e informe data, horário, fornecedor, valor e se o pagamento é antecipado. O card da rota passa a mostrar a faixa amarela "Haverá operação Munk".' },
  ],
  propostas_frete: [
    { q: 'Quem vê as minhas propostas?', a: 'Só você. A Diretoria, os gerentes e o Administrador veem as propostas de todos os vendedores.' },
    { q: 'Para que serve o valor da mercadoria?', a: 'É a soma das notas fiscais que o cliente vai carregar. Sai no PDF como valor declarado e serve de base para o seguro. No carregamento, confira se as notas do motorista batem com esse valor.' },
    { q: 'Posso alterar uma proposta aprovada?', a: 'Não. Use "Duplicar" para fazer uma nova versão com outro número. Rascunhos e propostas enviadas podem ser editados.' },
    { q: 'Como transformo a proposta aprovada em frete?', a: 'Na proposta aprovada, toque em "Gerar frete". Cliente, rota, carga, veículo, valor e mercadoria já vêm preenchidos: informe só o endereço da coleta e a data. Sai um frete por veículo, direto na fila da Expedição, com o número da proposta.' },
    { q: 'O que é o alerta vermelho de divergência da mercadoria?', a: 'Aparece quando o valor da carga informado pela Expedição ou no CT-e foge do valor da proposta (mais de 1% ou de R$ 100). O vendedor e a Expedição recebem aviso no sino. Confira com o cliente: o seguro é calculado sobre esse valor.' },
  ],
  sala_reuniao: [
    { q: 'Quem pode criar uma reunião?', a: 'Diretoria, gerentes e o Administrador (ou quem o Administrador liberar). Todos podem entrar nas reuniões para as quais foram chamados.' },
    { q: 'Quantas pessoas cabem e por quanto tempo?', a: 'Até 10 pessoas por reunião, sem limite de tempo.' },
    { q: 'O cliente pode participar?', a: 'Nesta versão, o cliente é escolhido como assunto da reunião (aparece na Pauta). A chamada é só para funcionários com acesso ao portal.' },
  ],
  monitora_2xr: [
    { q: 'O caminhão não aparece no mapa. O que faço?', a: 'Veja o quadro "Rastreio do motorista": se está em "Aguardando o motorista autorizar", reenvie o link pelo WhatsApp. Se está "Sem sinal", o motorista fechou a página ou bloqueou o celular: peça para abrir o link de novo.' },
    { q: 'De onde vem o clima do mapa?', a: 'Da previsão numérica Open-Meteo, para o horário combinado em cada parada. Se o horário já passou, mostra o tempo de agora. A previsão alcança até 16 dias.' },
    { q: 'O que significam 🦺, 🚛 e 🏗️ no mapa?', a: '🦺 é chapa/ajudantes, 🚛 é munk e 🏗️ é guindaste, na parada onde foram programados (programe nos quadros Chapa, Munk e Guindaste do frete). Amarelo = a programar, azul = agendado, verde = confirmado.' },
    { q: 'O motorista precisa instalar algum aplicativo?', a: 'Não. Ele só abre o link no navegador do celular e toca em "Permitir". O link precisa ser https (com cadeado): o portal já gera o certo.' },
    { q: 'Como pago chapa e ajudantes separados?', a: 'No campo Chapa, escolha "Cada um recebe o seu" e preencha nome, função, valor e PIX de cada pessoa. Com "Uma pessoa recebe por todos", sai um pagamento só.' },
    { q: 'Quando o Financeiro vê o pagamento do chapa, munk ou guindaste?', a: 'Quando o frete fica Entregue. Aparece um pagamento separado com final -CH (chapa), -MK (munk) ou -GD (guindaste).' },
  ],
  mensagens: [
    { q: 'Como mando figurinha?', a: 'Toque na carinha ao lado do campo de texto e escolha uma figurinha RODOVAR ou um emoji de transporte.' },
    { q: 'Como cito um frete na conversa?', a: 'Use o botão do caminhão e escolha o frete: aparece um cartão com cliente, rota, motorista e situação.' },
    { q: 'Posso enviar arquivos e áudio?', a: 'Sim. Use o clipe para fotos, PDF e planilhas (até 10 MB) e o microfone para gravar mensagem de voz (até 3 minutos).' },
    { q: 'Apagar a conversa apaga para os dois?', a: 'Não. "Excluir conversa" some só para você. "Apagar mensagem" (suas mensagens) apaga para os dois.' },
  ],
  solicitacoes: [
    { q: 'Qual o prazo de atendimento?', a: '48 horas a partir da abertura. O prazo aparece em cada chamado.' },
    { q: 'Como abro um chamado mais rápido?', a: 'Escolha o setor e um tipo de solicitação pronto (férias, holerite, reembolso…): o assunto e um roteiro da descrição são preenchidos.' },
  ],
  centro_logistico: [
    { q: 'Como acho uma mercadoria no galpão?', a: 'Digite na busca do topo a etiqueta, o CT-e, a NF-e, o cliente, o protocolo do frete ou a placa. O resultado mostra a unidade e o endereço (ex.: B-04). Toque para ver o histórico completo com fotos.' },
    { q: 'Por que o sistema sugeriu esse endereço?', a: 'É o endereçamento por rota: mercadoria do mesmo destino fica junta. Rua A são entregas locais, B, C e D são regiões, e a zona TRF guarda o que vai para a outra unidade. Você pode escolher outro endereço na entrada ou mover depois.' },
    { q: 'O que significam as cores do Mapa Vivo?', a: 'Tempo da mercadoria mais antiga naquela posição: verde até 24 h, amarelo de 24 a 72 h e vermelho acima de 72 h (aparece também em Alertas).' },
    { q: 'Chegou transferência faltando volume, e agora?', a: 'Em "Conferir chegada", marque cada volume como Chegou, Avariado ou Falta. A transferência fica "recebida com divergência" e a unidade de origem é avisada na hora.' },
  ],
  emissao_documentos: [
    { q: 'Como o sistema preenche os dados sozinho?', a: 'Ao anexar o PDF ou o XML, o sistema lê a chave de acesso de 44 dígitos (que traz modelo, série e número) e os dados do documento: valor da carga, placa, motorista, notas fiscais e CT-es vinculados. Depois confere com o frete e mostra ✓ ou ✗.' },
    { q: 'Posso anexar foto do documento?', a: 'Pode anexar, mas foto não dá para ler automaticamente: digite os dados à mão. Prefira o PDF ou o XML do sistema emissor.' },
    { q: 'Quando uso o RPA do sistema e quando anexo o de fora?', a: 'O padrão é o RPA do sistema, que já sai com os dados do frete. Se o RPA foi feito em outro sistema (ex.: GW), anexe o PDF: contrato, valores e CT-es são lidos sozinhos.' },
    { q: 'Quando um frete aparece na minha fila?', a: 'Assim que o Monitoramento marca o caminhão como "Carregado — aguardando emissão". Você recebe um aviso vermelho no sino com o protocolo do frete.' },
    { q: 'O que significam as cores do cronômetro?', a: 'Tempo que o caminhão está carregado esperando os documentos: verde até 30 min, amarelo até 1 h e vermelho acima de 1 h.' },
    { q: 'Quando o CIOT é exigido?', a: 'Para terceiro, autônomo ou veículo contratado. Para frota própria o CIOT já vem dispensado automaticamente.' },
    { q: 'Errei um número, e agora?', a: 'Enquanto a viagem não foi liberada, use "Reabrir" no documento e registre de novo. Depois de "Em transporte" o documento fica travado.' },
    { q: 'Quem dá baixa no CT-e e encerra o MDF-e?', a: 'A própria Emissão de Documentos, que emitiu o manifesto. Quando o Monitoramento marca "Entregue", o frete aparece na aba "Baixas pendentes" e você recebe aviso. Encerre o MDF-e e dê baixa no CT-e no sistema emissor e clique em "Registrar baixa". O Financeiro não faz essa baixa.' },
  ],
  financeiro: [
    { q: 'Onde vejo os dados para pagar o motorista?', a: 'Em "Ver Detalhes": a aba Resumo mostra favorecido, banco e PIX com botão de copiar, além do andamento do pagamento.' },
  ],
};

/** Print da tela no treinamento: só aparece se a imagem existir em public/assets/treinamento/. */
function TrainingScreenshot({ section, title }: { section: MenuSection; title: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [section]);
  if (failed) return null;
  return (
    <figure style={{ margin: '0 0 12px', border: '1px solid #e3e8ef', borderRadius: 14, overflow: 'hidden', background: '#10151c' }}>
      <img
        src={`/assets/treinamento/${section}.png`}
        alt={`Print da tela ${title}`}
        loading="lazy"
        onError={() => setFailed(true)}
        style={{ display: 'block', width: '100%', height: 'auto' }}
      />
      <figcaption style={{ padding: '8px 12px', fontSize: 12, color: '#cbd5e1', background: '#10151c' }}>Tela: {title}</figcaption>
    </figure>
  );
}

interface TrainingPageModule {
  section: MenuSection;
  title: string;
  category: Exclude<TrainingCategory, 'Todas'>;
  sectorBadge: string;
  objective: string;
  scenarios: TrainingScenario[];
}

const TRAINING_CATEGORIES: TrainingCategory[] = [
  'Todas',
  'Fretes & Logística',
  'Financeiro & Docs',
  'Pessoas & Gestão',
  'Sistema & Suporte',
];

const TRAINING_MODULES: TrainingPageModule[] = [
  {
    section: 'inicio',
    title: 'Início (Painel Executivo)',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Todos os setores',
    objective: 'Consultar indicadores rápidos, comunicados recentes, alertas financeiros pendentes e acessar rapidamente os módulos permitidos ao seu usuário.',
    scenarios: [
      {
        id: 'ini-1',
        title: 'Cenário 1: Conferência matinal de indicadores e pendências do dia',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. Acesse o menu "Início" na barra lateral esquerda.',
          '2. Confira os cards de resumo (fretes ativos, comunicados pendentes de leitura, eventos próximos e chamados).',
          '3. Verifique os badges de alertas financeiros ou operacionais caso seu perfil possua acesso.',
          '4. Clique diretamente em qualquer cartão de atalho para saltar para a operação prioritária.',
        ],
        expectedResult: 'Panorama completo das tarefas e alertas do turno em menos de 3 minutos.',
      },
      {
        id: 'ini-2',
        title: 'Cenário 2: Navegação segura e saída da sessão (Logout)',
        level: 'Conferência & Exclusão',
        duration: '2 min',
        steps: [
          '1. Observe seu nome, setor e nível de acesso exibidos no cabeçalho/rodapé lateral.',
          '2. Utilize o ícone de sino para revisar notificações não lidas antes de encerrar o expediente.',
          '3. Ao finalizar o turno ou trocar de colaborador no computador compartilhado, clique em "Sair".',
        ],
        expectedResult: 'Sessão encerrada com proteção total contra acessos indevidos no terminal.',
      },
    ],
  },
  {
    section: 'comunicados',
    title: 'Comunicados (Mural Oficial e Enquetes)',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Todos / Diretoria & RH',
    objective: 'Ler comunicados corporativos, confirmar ciência obrigatória, votar em enquetes e publicar/gerenciar comunicados (perfis autorizados).',
    scenarios: [
      {
        id: 'com-1',
        title: 'Cenário 1: Leitura obrigatória e reação em comunicado oficial',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. Abra a página "Comunicados" e filtre por "Urgentes", "Importantes" ou use a busca.',
          '2. Clique no card do comunicado desejado para abrir o modal completo.',
          '3. Baixe os anexos se houver documentos vinculados.',
          '4. Clique em "Confirmar leitura" no rodapé para gravar sua ciência com data/hora.',
          '5. Caso queira interagir, envie um comentário ou clique no ícone de curtida.',
        ],
        expectedResult: 'Situação atualizada para "Leitura registrada" e histórico de ciência salvo no servidor.',
      },
      {
        id: 'com-2',
        title: 'Cenário 2: Criar enquete ou publicar e excluir comunicado (Gestão)',
        level: 'Conferência & Exclusão',
        duration: '5 min',
        steps: [
          '1. Com perfil Diretoria/Administrador/RH, clique em "Publicar Comunicado".',
          '2. Preencha título, categoria, prioridade, público-alvo e anexe documentos se necessário.',
          '3. Marque "Exigir confirmação de leitura" quando a diretriz for obrigatória e clique em Publicar.',
          '4. Para testes ou avisos obsoletos, abra o menu do comunicado (três pontos) e selecione "Excluir comunicado", confirmando na barra vermelha.',
          '5. Na lateral direita ("Enquetes Corporativas"), vote nas pesquisas ativas ou clique em "Excluir" dentro de uma enquete de teste para removê-la.',
        ],
        expectedResult: 'Equipe notificada em tempo real e domínio completo sobre criação e exclusão segura.',
      },
    ],
  },
  {
    section: 'fretes_comercial',
    title: 'Fretes — Comercial',
    category: 'Fretes & Logística',
    sectorBadge: 'Comercial / Diretoria',
    objective: 'Cadastrar contratações de fretes (FreteBras, Cliente Direto ou Contrato), vincular múltiplos pontos de coleta/entrega e até 2 motoristas, e enviar para a Expedição.',
    scenarios: [
      {
        id: 'fcom-1',
        title: 'Cenário 1: Novo frete com múltiplas coletas/entregas e 2 motoristas',
        level: 'Operacional',
        duration: '7 min',
        steps: [
          '1. Clique em "Novo frete". Ao digitar o cliente, escolha um cliente já atendido para preencher CNPJ, contato, rota e carga automaticamente.',
          '2. Selecione a Origem Comercial (FreteBras, Cliente direto, Contrato ou Outras) e a Modalidade de Execução (Frota própria, Terceirizado, Autônomo ou Contratado).',
          '3. Na busca de Cliente, selecione ou cadastre Razão Social, CNPJ, contato e telefone.',
          '4. Na etapa de Rota, adicione pontos extras usando "+ Adicionar Coleta Extra" e "+ Adicionar Entrega Extra" para o mesmo motorista.',
          '5. Informe o Motorista Principal e clique em "+ Adicionar 2º Motorista" quando a viagem operar em revezamento ou dupla.',
          '6. Salve como rascunho ("Em negociação") ou clique em "Confirmar contratação e enviar à Expedição".',
        ],
        expectedResult: 'Protocolo gerado com rota multi-paradas e motoristas vinculados na fila da Expedição.',
      },
      {
        id: 'fcom-2',
        title: 'Cenário 2: Editar, cancelar, reativar ou excluir um frete comercial',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Localize o frete no Quadro Kanban ou alterne para o modo "Lista".',
          '2. Use os filtros por Origem, Modalidade, CT-e ou Situação para encontrar o protocolo.',
          '3. Clique no ícone de lápis para corrigir valores/observações (informe o motivo da alteração).',
          '4. Caso seja um frete de treinamento ou lançado por engano, clique no ícone vermelho de lixeira ("Excluir") no card, na lista ou dentro dos detalhes e confirme a exclusão permanente.',
        ],
        expectedResult: 'Registro atualizado com histórico auditado ou removido permanentemente sem resíduos.',
      },
    ],
  },
  {
    section: 'fretes_expedicao',
    title: 'Fretes — Expedição',
    category: 'Fretes & Logística',
    sectorBadge: 'Expedição / Operacional',
    objective: 'Assumir fretes da fila comercial, definir motorista/veículo ou Carro da Casa, validar os 5 itens de conferência, emitir a Ordem de Coleta e liberar ao Monitoramento.',
    scenarios: [
      {
        id: 'fexp-1',
        title: 'Cenário 1: Assumir frete, dados do motorista e pagamento por percentual',
        level: 'Operacional',
        duration: '8 min',
        steps: [
          '1. Na fila da Expedição, clique em "Assumir frete" ou abra um card da coluna "Recebidos".',
          '2. Na aba "Preparação", escolha a Modalidade de Execução; se for Frota Própria, vincule o veículo oficial RODOVAR.',
          '3. Informe o valor do motorista e a divisão do pagamento por % (70/30, 80/20, 50/50, 100% ou Personalizado). Confira o aviso verde (margem) ou vermelho (motorista acima do frete).',
          '4. Na aba "Anexos", envie os documentos do motorista e do veículo (CNH/RG, ANTT, CRLV, comprovante de residência). O CT-e é informado depois pelo Monitoramento.',
          '5. Clique em "Salvar Dados de Preparação".',
        ],
        expectedResult: 'Dados operacionais, pagamento e documentos do motorista salvos no frete.',
      },
      {
        id: 'fexp-2',
        title: 'Cenário 2: Checklist 5/5, Ordem de Coleta, liberação ou exclusão',
        level: 'Avançado',
        duration: '6 min',
        steps: [
          '1. Acesse a aba "Verificações" e marque os itens conferidos (motorista, veículo, condições e documentos do motorista).',
          '2. Anexe o print da videochamada com o motorista ou registre dispensa auditada.',
          '3. Clique em "Gerar Ordem de Coleta", confira o PDF A4 oficial e marque como enviada ao motorista.',
          '4. Escolha o Operador de Monitoramento responsável e clique em "Confirmar e Liberar p/ Monitoramento".',
          '5. Se o frete estiver incompleto ou errado, use "Devolver ao Comercial" no rodapé: a Expedição não exclui fretes. O Comercial é o responsável pelo frete; só ele (ou um gerente) pode excluir.',
        ],
        expectedResult: 'Frete liberado com segurança para Monitoramento e projetado no Financeiro.',
      },
      {
        id: 'fexp-3',
        title: 'Cenário 3: Consolidar fretes de vários vendedores em uma viagem (um motorista)',
        level: 'Avançado',
        duration: '6 min',
        steps: [
          '1. Assuma os fretes que vão no mesmo caminhão (podem ser de vendedores diferentes, com valores diferentes).',
          '2. No painel "Viagens consolidadas", clique em "Consolidar em viagem" e marque os fretes.',
          '3. Informe o motorista, as placas e o valor total combinado com ele pela viagem.',
          '4. Escolha o rateio: proporcional ao valor de cada frete (padrão), ao peso, ou valores manuais. Confira o aviso de margem.',
          '5. Opcional: anexe CNH e foto da videochamada uma vez só (vão para todos os fretes) e marque o checklist.',
          '6. Clique em "Criar viagem": o motorista e a parte do valor são aplicados em cada frete.',
          '7. Ajuste a ordem das entregas com as setas, escolha o operador do Monitoramento e clique em "Liberar viagem para o Monitoramento".',
        ],
        expectedResult: 'Viagem VG-… criada; cada vendedor recebe aviso e vê o selo no próprio frete, sem ver o valor do colega.',
      },
    ],
  },
  {
    section: 'fretes_ativos',
    title: 'Fretes Ativos (Monitoramento)',
    category: 'Fretes & Logística',
    sectorBadge: 'Monitoramento / Gerência',
    objective: 'Acompanhar cargas em trânsito etapa por etapa, registrar localização e ocorrências, monitorar alertas de atraso 6h/24h e concluir a viagem.',
    scenarios: [
      {
        id: 'fati-1',
        title: 'Cenário 1: Avançar etapas da viagem e registrar ocorrência com anexo',
        level: 'Operacional',
        duration: '5 min',
        steps: [
          '1. Abra "Fretes Ativos" e clique em um card na etapa "Aguardando ida à coleta" (motorista ainda não saiu para buscar a carga) ou "Em viagem".',
          '2. Confira na aba "Resumo" e "Cliente" os dados completos do embarcador, CNPJ e telefone.',
          '3. Acesse a aba "Acompanhamento", informe o endereço atualizado, horário real do evento e localização real comunicada pelo motorista.',
          '4. Ao terminar o carregamento, escolha "Carregado — aguardando emissão (CT-e, MDF-e, CIOT)" e informe as NF-e: o frete vai para a fila da Emissão de Documentos.',
          '5. Quando chegar o aviso "Documentos emitidos — liberar viagem", avance para "Em transporte" e siga até "Entregue" / "Finalizado" com o comprovante conferido.',
          '6. Em caso de imprevisto na estrada, abra a aba "Ocorrências", escolha a severidade, anexe evidência e salve.',
        ],
        expectedResult: 'Linha do tempo atualizada em tempo real, viagem liberada só com os 4 documentos (CT-e, MDF-e, CIOT e RPA) e histórico operacional completo.',
      },
      {
        id: 'fati-2',
        title: 'Cenário 2: Interpretar alertas Amarelo/Vermelho (6h/24h), Finalizados e Exclusão',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Observe no topo do card os banners de alerta financeiro: Vermelho (> 6h adiantamento ou > 24h saldo) e Amarelo (pendência de saldo dentro de 24h).',
          '2. Note que o Monitoramento visualiza os prazos sem exposição de valores sigilosos.',
          '3. Clique em "Ver Finalizados" para consultar cargas já entregues e encerradas.',
          '4. Caso precise corrigir algo após a conclusão, clique em "Reabrir frete"; para remover um frete de teste, use o botão vermelho de lixeira no card, tabela ou rodapé.',
        ],
        expectedResult: 'Controle ágil de ocorrências, prazos financeiros e base de finalizados.',
      },
    ],
  },
  {
    section: 'roteirizacao',
    title: 'Roteirização Inteligente',
    category: 'Fretes & Logística',
    sectorBadge: 'Logística / Expedição',
    objective: 'Montar rotas com múltiplas paradas para a frota própria, validar capacidade/gabarito, verificar conflitos de agenda e gerar mapa/custo estimado.',
    scenarios: [
      {
        id: 'rot-1',
        title: 'Cenário 1: Criar rota multi-paradas no mapa e vincular fretes',
        level: 'Operacional',
        duration: '7 min',
        steps: [
          '1. Acesse "Roteirização" e selecione um veículo da Frota Rodovar na lista à esquerda (verificando a data do último frete).',
          '2. Adicione as paradas de Origem, Coletas Intermediárias e Entregas no formulário da rota.',
          '3. Vincule fretes compatíveis em "Vincular Fretes à Rota" e clique em "Recalcular Km/Custos".',
          '4. Confira no mapa interativo OpenStreetMap a distância, tempo estimado, diesel e pedágio.',
          '5. Salve como rascunho ou clique em "Publicar Rota".',
        ],
        expectedResult: 'Rota otimizada publicada com previsão de conclusão, custos estimados e link Google Maps.',
      },
      {
        id: 'rot-2',
        title: 'Cenário 2: Consultar visão "Por Veículo" e excluir rota de teste',
        level: 'Conferência & Exclusão',
        duration: '3 min',
        steps: [
          '1. Alterne para a aba "Por Veículo" para inspecionar a agenda consolidada de cada caminhão.',
          '2. Se uma rota tiver conflito ou tiver sido criada apenas para treinamento, clique em "Excluir" no card da rota (ou na linha da tabela "Por Veículo").',
          '3. Confirme a exclusão no modal para liberar o veículo imediatamente.',
        ],
        expectedResult: 'Agenda da frota limpa e veículo liberado sem conflitos operacionais.',
      },
    ],
  },
  {
    section: 'frota_rodovar',
    title: 'Frota Própria Rodovar',
    category: 'Fretes & Logística',
    sectorBadge: 'Logística / Frota / Diretoria',
    objective: 'Gerenciar os veículos próprios da Rodovar, documentação (CRLV, ANTT, Seguro), manutenções, motorista titular e histórico de viagens com data do último frete.',
    scenarios: [
      {
        id: 'frt-1',
        title: 'Cenário 1: Cadastrar veículo próprio e registrar manutenção/documento',
        level: 'Operacional',
        duration: '5 min',
        steps: [
          '1. Clique em "Novo Veículo da Frota" no topo da página.',
          '2. Preencha código interno (ex.: FROTA-05), placa, modelo, capacidade em kg, volume (m³) e dimensões.',
          '3. Vincule o Motorista Titular e salve o veículo.',
          '4. Abra o card do veículo para conferir as abas "Especificações & Datas", "Histórico de Viagens", "Documentos" e "Manutenção".',
          '5. Registre uma nova manutenção preventiva ou anexe CRLV/ANTT com data de validade.',
        ],
        expectedResult: 'Veículo cadastrado com cálculo real da última viagem e alertas de vencimento documental.',
      },
      {
        id: 'frt-2',
        title: 'Cenário 2: Alterar status operacional e excluir veículo de teste',
        level: 'Conferência & Exclusão',
        duration: '3 min',
        steps: [
          '1. Utilize os filtros de busca e situação (Disponível, Em Rota, Reservado, Manutenção).',
          '2. Caso o veículo entre em oficina, atualize a situação para "Manutenção".',
          '3. Para remover um veículo criado para treinamento, clique no botão "Excluir" no rodapé do card ou no cabeçalho do modal e confirme.',
        ],
        expectedResult: 'Cadastro de frota atualizado em tempo real com a Roteirização e Expedição.',
      },
    ],
  },
  {
    section: 'autorizacoes_coleta',
    title: 'Autorizações de Coleta (Carro da Casa)',
    category: 'Fretes & Logística',
    sectorBadge: 'Comercial / Expedição / Diretoria',
    objective: 'Solicitar autorizações de coleta com veículo próprio Rodovar, enviar para aprovação da gestão e emitir o Comprovante Interno em PDF com identidade Rodovar.',
    scenarios: [
      {
        id: 'aut-1',
        title: 'Cenário 1: Solicitar, aprovar e gerar PDF da Autorização de Coleta',
        level: 'Operacional',
        duration: '5 min',
        steps: [
          '1. Clique em "+ Nova Solicitação de Coleta".',
          '2. Preencha cliente, CNPJ/CPF, endereços de origem e destino, descrição do material, peso/volumes, data/horário e urgência.',
          '3. Caso deseje vincular um veículo da casa disponível e motorista, selecione-os e envie para aprovação.',
          '4. Com perfil aprovador (Diretoria/Gerência/Admin), clique em "Analisar / Aprovar" e confirme a liberação.',
          '5. Clique em "PDF Autorização" para baixar/imprimir o comprovante oficial preto e dourado sem erros de alinhamento.',
        ],
        expectedResult: 'Protocolo AUT-RDV aprovado com PDF oficial RODOVAR gerado corretamente.',
      },
      {
        id: 'aut-2',
        title: 'Cenário 2: Cancelar ou excluir uma autorização de coleta',
        level: 'Conferência & Exclusão',
        duration: '3 min',
        steps: [
          '1. Filtre os cartões por situação (Solicitada, Em Análise, Autorizada, Concluída, Recusada).',
          '2. Para cancelar ou excluir um registro criado para treinamento, clique em "Excluir" na barra de ações do card.',
          '3. Leia o resumo no modal de confirmação e clique em "Confirmar Exclusão".',
        ],
        expectedResult: 'Autorização removida permanentemente do histórico e da fila operacional.',
      },
    ],
  },
  {
    section: 'monitora_2xr',
    title: 'MONITORA 2XR (mapa inteligente e rastreio ao vivo)',
    category: 'Fretes & Logística',
    sectorBadge: 'Monitoramento',
    objective: 'Acompanhar cada frete do carregamento à entrega em uma tela só: fila ao vivo, mapa com a rota, clima e chapa, caminhão em tempo real pelo GPS do motorista e a equipe do frete em foto.',
    scenarios: [
      {
        id: 'm2x-mapa',
        title: 'Cenário 1: Abrir o frete e ler o Mapa inteligente',
        level: 'Essencial',
        duration: '2 min',
        steps: [
          '1. Abra "MONITORA 2XR" e toque no frete na fila (use as etapas no topo ou a busca para achar rápido).',
          '2. Acima da fila aparece o Mapa inteligente: a linha amarela é a rota pela estrada, 📦 é a coleta e 🏁 cada entrega.',
          '3. Em cada parada aparece o clima previsto para o horário combinado (☀️ 🌧️ ⛈️ e a temperatura), 🦺 se tem chapa, 🚛 se tem munk e 🏗️ se tem guindaste. A cor diz a situação: amarelo a programar, azul agendado, verde confirmado.',
          '4. Embaixo do mapa, os cartões do roteiro mostram cidade, horário, chance de chuva e a chegada estimada (já contando as pausas da Lei do Motorista).',
          '5. No canto, o selo do clima resume a rota: verde tempo bom, amarelo atenção, vermelho risco. Use ⤢ para abrir o mapa em tela cheia.',
        ],
        expectedResult: 'Em segundos você vê o caminho todo, o tempo em cada ponto e o que está programado em cada parada, sem abrir outra tela.',
        imagens: [
          { src: '/assets/treinamento/monitora-mapa.jpg', legenda: 'Mapa inteligente: rota, caminhão ao vivo, clima e roteiro' },
          { src: '/assets/treinamento/monitora-tela-cheia.jpg', legenda: 'Mapa em tela cheia' },
        ],
      },
      {
        id: 'm2x-gps',
        title: 'Cenário 2: Ligar o rastreio do motorista (ele autoriza pelo link)',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. No quadro "Rastreio do motorista", toque em "Ativar rastreio e gerar link do motorista".',
          '2. Toque em "Enviar no WhatsApp": a mensagem já vai pronta com o link para o telefone do motorista. Sem telefone, use "Copiar link".',
          '3. Os três passos mostram onde está: 🔗 Link criado → ✋ Motorista autorizou → 📡 Posição ao vivo.',
          '4. O motorista abre o link, lê o que será compartilhado e toca em "Permitir". Ele pode pausar ou parar quando quiser.',
          '5. Quando fica "AO VIVO", o caminhão aparece no mapa e o mapa desce até ele (efeito de aproximação). O botão "Seguindo" faz o mapa acompanhar o caminhão a cada posição nova.',
          '6. Para encerrar, toque em "Parar": o link deixa de funcionar.',
        ],
        expectedResult: 'Caminhão no mapa em tempo real, com velocidade, endereço e o rastro azul do que já andou.',
        imagens: [{ src: '/assets/treinamento/monitora-rastreio.jpg', legenda: 'Rastreio do motorista ao vivo e equipe do frete em foto' }],
      },
      {
        id: 'm2x-local',
        title: 'Cenário 3: Localização automática nas etapas',
        level: 'Operacional',
        duration: '1 min',
        steps: [
          '1. Com o rastreio ao vivo, a "Última posição" do frete é atualizada sozinha pelo GPS. Não precisa digitar.',
          '2. Em "Mudar etapa do frete" aparece "📡 Localização automática pelo GPS" com o endereço atual: ela vai junto no registro da etapa.',
          '3. Só escreva no campo de localização se quiser corrigir o que o GPS mostrou.',
        ],
        expectedResult: 'Cada etapa fica registrada com o lugar certo, sem digitação.',
      },
      {
        id: 'm2x-etapas',
        title: 'Cenário 4: Avançar as etapas até a entrega (sem pular)',
        level: 'Essencial',
        duration: '4 min',
        steps: [
          '1. Em "Mudar etapa do frete", só a próxima etapa fica liberada: o sistema não deixa pular.',
          '2. Ao terminar o carregamento, escolha "Carregado, aguardando documentos" e anexe a foto ou o PDF da nota fiscal (obrigatório). Os números das notas são opcionais.',
          '3. Toque em "Aplicar": o frete vai para a fila da Emissão, que recebe aviso no sino.',
          '4. Quando a Emissão termina, você recebe "Documentos emitidos — liberar viagem". No frete aparece "Documentos da viagem": baixe cada arquivo e confirme o envio ao motorista.',
          '5. Avance para "Em viagem", depois "Descarregando" e "Entregue".',
        ],
        expectedResult: 'Frete andando etapa por etapa, com a Emissão e o Comercial avisados em cada passagem.',
        imagens: [{ src: '/assets/treinamento/monitora-etapa.jpg', legenda: 'Mudar etapa: só a próxima fica liberada; nota fiscal obrigatória para a Emissão' }],
      },
      {
        id: 'm2x-equipe',
        title: 'Cenário 5: Quem cuida do frete (equipe em foto)',
        level: 'Essencial',
        duration: '1 min',
        steps: [
          '1. No topo do frete aparecem as fotos do Comercial (anel azul), da Expedição (anel roxo) e de quem acompanha no Monitoramento (anel amarelo).',
          '2. O 👁 verde na foto de quem acompanha indica que o rastreio está ao vivo.',
          '3. Passe o mouse na foto para ver o nome completo. Sem foto cadastrada, aparecem as iniciais: cada um pode pôr a sua foto em "Meu Perfil".',
        ],
        expectedResult: 'Você sabe na hora com quem falar sobre o frete.',
      },
    ],
  },
  {
    section: 'emissao_documentos',
    title: 'Emissão de Documentos (CT-e, MDF-e, CIOT e RPA)',
    category: 'Financeiro & Docs',
    sectorBadge: 'Emissão de Documentos',
    objective: 'Emitir os documentos fiscais da viagem assim que o caminhão carrega, no menor tempo possível, para o Monitoramento liberar a viagem.',
    scenarios: [
      {
        id: 'emi-1',
        title: 'Cenário 1: Assumir um frete carregado e baixar a nota fiscal',
        level: 'Essencial',
        duration: '2 min',
        steps: [
          '1. Abra "Emissão de Documentos". A fila mostra os caminhões carregados, do que espera há mais tempo para o mais novo.',
          '2. Confira o cronômetro: verde até 30 min, amarelo até 1 h, vermelho acima de 1 h.',
          '3. No card, "📎 NF" mostra quantos arquivos de nota fiscal o Monitoramento mandou. Arquivo repetido aparece uma vez só, com "enviado 2×".',
          '4. Clique em "Emitir documentos" e depois em "Assumir" para ficar responsável pelo frete.',
          '5. Na lista "Nota fiscal recebida do motorista", clique em "⬇ Baixar" em cada nota e emita os documentos no sistema emissor.',
        ],
        expectedResult: 'Você fica como responsável e tem as notas em mãos para emitir CT-e, MDF-e, CIOT e RPA.',
        imagens: [{ src: '/assets/treinamento/emissao-fila.jpg', legenda: 'Fila da Emissão: card com cronômetro, notas fiscais e o que falta emitir' }],
      },
      {
        id: 'emi-auto',
        title: 'Cenário 2: Anexar o PDF e deixar o sistema preencher tudo',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. Em cada documento (CT-e, MDF-e, CIOT), clique em "Anexar … (PDF ou XML)" e escolha o arquivo que o emissor gerou.',
          '2. Aguarde "Lendo os dados…": número, série, chave de 44 dígitos e, no CT-e, o valor da carga aparecem sozinhos na caixa verde.',
          '3. Confira a lista da caixa verde: ✓ verde = bate com o frete (placa, motorista, CT-e vinculado, notas fiscais); ✗ vermelho = diferente do sistema, com o valor certo embaixo.',
          '4. Se estiver tudo certo, clique em "Confirmar … emitido". Para mudar algo, use "Corrigir à mão".',
          '5. Arquivo no campo errado (ex.: MDF-e no campo do CT-e) é recusado com aviso. O XML do documento também é aceito e é o mais seguro.',
        ],
        expectedResult: 'Cada documento registrado em segundos, sem digitar chave nem valor, e conferido com os dados do frete.',
        imagens: [{ src: '/assets/treinamento/emissao-leitura.jpg', legenda: 'Caixa verde: dados lidos do PDF e conferência com o frete' }],
      },
      {
        id: 'emi-erro',
        title: 'Cenário 3: O sistema não conseguiu ler o arquivo',
        level: 'Operacional',
        duration: '2 min',
        steps: [
          '1. Aparece a caixa amarela "Não deu para ler automaticamente" com o motivo (PDF escaneado, foto, chave não encontrada…).',
          '2. Os campos ficam abertos: digite número, série e chave à mão.',
          '3. Clique em "Ignorar" para fechar o aviso e siga normalmente.',
          '4. Dica: foto não dá para ler. Prefira o PDF ou o XML que o sistema emissor gera.',
        ],
        expectedResult: 'O documento é registrado mesmo quando a leitura automática falha.',
      },
      {
        id: 'emi-rpa',
        title: 'Cenário 4: RPA do motorista — do sistema ou de fora',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. No quadro "RPA (recibo do motorista)", o padrão é "Gerar RPA do sistema": abre o RPA com os dados do frete, motorista e valores. Imprima ou salve em PDF.',
          '2. Clique em "Confirmar: usei o RPA do sistema".',
          '3. Se o RPA foi feito em outro sistema (ex.: GW), clique em "Anexar RPA de fora (PDF)": contrato, valor do frete, adiantamento, saldo e CT-es são lidos sozinhos.',
          '4. Frota própria já vem com o RPA dispensado.',
        ],
        expectedResult: 'RPA registrado; com CT-e, MDF-e, CIOT e RPA prontos, o Monitoramento é avisado para liberar a viagem.',
        imagens: [{ src: '/assets/treinamento/emissao-detalhe.jpg', legenda: 'Frete aberto: nota fiscal para baixar e os quatro documentos (CT-e, MDF-e, CIOT e RPA)' }],
      },
      {
        id: 'emi-2',
        title: 'Cenário 5: Dispensar um documento ou corrigir um número errado',
        level: 'Conferência & Exclusão',
        duration: '3 min',
        steps: [
          '1. Para dispensar, clique em "Dispensar" no documento e escreva o motivo (mínimo 5 caracteres).',
          '2. Para corrigir, use "Reabrir" no documento e registre de novo.',
          '3. Depois que o Monitoramento libera "Em transporte", os documentos ficam travados para edição.',
        ],
        expectedResult: 'Histórico do frete mostra quem emitiu, dispensou ou reabriu cada documento e quando.',
      },
      {
        id: 'emi-3',
        title: 'Cenário 6: Carga entregue — encerrar o MDF-e e dar baixa no CT-e',
        level: 'Operacional',
        duration: '3 min',
        steps: [
          '1. Quando o Monitoramento marca "Entregue", chega o aviso "Encerrar MDF-e e dar baixa no CT-e — RDV-…".',
          '2. Abra a aba "Baixas pendentes" em Emissão de Documentos.',
          '3. No sistema emissor, encerre o MDF-e e dê baixa no CT-e do frete.',
          '4. Volte ao portal, clique em "Registrar baixa", informe o protocolo do encerramento (opcional) e confirme.',
        ],
        expectedResult: 'Frete sai das baixas pendentes e o histórico registra quem encerrou o MDF-e e baixou o CT-e.',
      },
    ],
  },
  {
    section: 'centro_logistico',
    title: 'Centro Logístico (galpões Salvador-BA e Guarulhos-SP)',
    category: 'Fretes & Logística',
    sectorBadge: 'Expedição / Monitoramento / Gerência',
    objective:
      'Saber o que entrou, o que está guardado e o que saiu do galpão, com foto de tudo. Em resumo: chegou mercadoria → "Registrar entrada"; saiu mercadoria → "Registrar saída"; mandou para a outra filial → "Transferir". O sistema diz em qual rua guardar e avisa quando alguma coisa está parada há muito tempo.',
    scenarios: [
      {
        id: 'lc-0',
        title: 'Primeiros passos: entendendo a tela',
        level: 'Essencial',
        duration: '2 min',
        steps: [
          '1. No topo, escolha o galpão em que você está: Salvador (BA) ou Guarulhos (SP).',
          '2. Os 3 botões grandes são o que você mais vai usar: verde "Registrar entrada" (chegou carga), azul "Registrar saída" (carga foi embora) e roxo "Transferir" (mandar para a outra filial).',
          '3. As abas embaixo mostram o galpão: "Mapa Vivo" (o desenho do galpão), "Mapa de rotas" (para quais cidades vai o que está guardado), "Estoque" (lista de tudo guardado), "Entradas e saídas" (o que aconteceu hoje), "Transferências" e "Alertas".',
          '4. O galpão é dividido em ruas: Rua A guarda o que é entregue aqui no estado; Ruas B, C e D guardam o que vai para outras regiões; TRF guarda o que vai para a outra filial; e há a área de avarias.',
          '5. Para achar qualquer mercadoria, use a busca no topo: etiqueta, número do frete (RDV), CT-e, nota, cliente ou placa.',
        ],
        expectedResult: 'Você sabe onde fica cada coisa na tela e em qual rua cada mercadoria é guardada.',
      },
      {
        id: 'lc-1',
        title: 'Chegou um caminhão: registrar a entrada',
        level: 'Essencial',
        duration: '4 min',
        steps: [
          '1. Clique no botão verde "Registrar entrada".',
          '2. Diga como a mercadoria chegou: "Motorista trouxe da coleta", "Cliente veio deixar", "Chegou de outra filial" ou "Voltou (devolução)".',
          '3. Passo 1 — Quem trouxe a carga: nome do motorista, placa do caminhão (obrigatórios), e se souber o CPF, o tipo de veículo, a transportadora e a rua onde o caminhão encostou (Rua A, B, C ou D).',
          '4. Passo 2 — O que chegou: procure o frete pelo número (RDV), cliente, CT-e, placa ou cidade e toque no "+". Cliente, CT-e, nota e destino já vêm preenchidos. Se a mercadoria não tem frete no sistema, use "Mercadoria sem frete no sistema" e preencha à mão.',
          '5. Confira "Quantos volumes?" e o peso. O sistema já mostra onde guardar no galpão (pela cidade de destino). Se precisar, escolha outro lugar.',
          '6. Passo 3 — Tire fotos do caminhão, da carga, do lacre e da nota (até 6). Escreva se tiver algo errado: lacre rompido, caixa amassada, faltou volume.',
          '7. Clique em "Confirmar entrada". Cada volume ganha uma etiqueta (ex.: SSA-261205-0001) e um lugar no galpão. O vendedor do frete recebe aviso na hora.',
        ],
        expectedResult: 'A mercadoria aparece no Mapa Vivo e no Estoque, com fotos, histórico e etiqueta pronta para imprimir.',
      },
      {
        id: 'lc-2',
        title: 'A carga vai sair: registrar a saída',
        level: 'Operacional',
        duration: '3 min',
        steps: [
          '1. Na aba "Estoque", marque as mercadorias que vão sair e clique em "Saída" (ou use o botão azul "Registrar saída").',
          '2. Escolha o motivo: entrega ao cliente, redespacho/parceiro ou devolução ao remetente.',
          '3. Informe motorista, placa e a rua onde o caminhão está carregando.',
          '4. Tire fotos do caminhão carregado e do lacre e confirme.',
        ],
        expectedResult: 'A mercadoria sai do estoque e o histórico mostra quem levou, em qual caminhão e quando.',
      },
      {
        id: 'lc-3',
        title: 'Mandar ou receber da outra filial (Salvador ⇄ Guarulhos)',
        level: 'Operacional',
        duration: '5 min',
        steps: [
          '1. Para mandar: marque as mercadorias no "Estoque" e clique em "Transferir" (ou no botão roxo). Informe o caminhão e tire as fotos. O sistema gera o romaneio (ex.: TRF-001).',
          '2. A outra filial vê a transferência "a caminho" na aba "Transferências".',
          '3. Para receber: quando o caminhão chegar, abra "Transferências" e clique em "Conferir chegada".',
          '4. Confira volume por volume e marque: Chegou, Avariado ou Falta.',
        ],
        expectedResult: 'Se faltou ou chegou avariado, a filial que mandou é avisada na hora.',
      },
      {
        id: 'lc-4',
        title: 'Mercadoria avariada, mudar de lugar e imprimir etiqueta',
        level: 'Avançado',
        duration: '3 min',
        steps: [
          '1. Toque na mercadoria (no Mapa Vivo, no Estoque ou pela busca) para abrir a ficha dela.',
          '2. Avariada? Clique em "Registrar avaria", escreva o que aconteceu e tire foto. Ela vai para a área de avarias.',
          '3. Mudou de lugar? Escolha a nova posição em "Mover para…" e clique em "Mover".',
          '4. Vai carregar logo? Clique em "Separar para carregar".',
          '5. Precisa da etiqueta? Clique em "Imprimir".',
        ],
        expectedResult: 'Tudo fica registrado no "Histórico completo" da mercadoria, com data, hora e quem fez.',
      },
      {
        id: 'lc-6',
        title: 'Mapa de rotas: para onde vai o que está guardado',
        level: 'Operacional',
        duration: '2 min',
        steps: [
          '1. Abra a aba "Mapa de rotas". O galpão é o ponto amarelo; cada linha vai até uma cidade de destino.',
          '2. Linha mais grossa = mais peso para aquela cidade. A cor mostra há quanto tempo a carga está parada: verde em dia, amarelo de 1 a 3 dias, vermelho mais de 3 dias.',
          '3. A linha tracejada cinza mostra de onde a carga veio até o galpão. A roxa é transferência entre filiais a caminho.',
          '4. No alto aparecem os totais: rotas, fretes, volumes, peso a despachar, distância média e rotas paradas.',
          '5. Toque numa rota (no mapa ou na lista ao lado) para ver os fretes dela: cliente, mercadoria, CT-e/nota, volumes, peso, onde está guardado e há quanto tempo. Toque no frete para abrir a ficha completa.',
          '6. Use para montar a carga: junte as rotas próximas e despache primeiro as vermelhas.',
        ],
        expectedResult: 'Você enxerga de uma vez para quais cidades precisa mandar caminhão e o que está atrasado.',
      },
      {
        id: 'lc-5',
        title: 'Cores do Mapa Vivo e alertas: o que está parado há muito tempo',
        level: 'Avançado',
        duration: '1 min',
        steps: [
          '1. Verde: a mercadoria está no galpão há menos de 1 dia.',
          '2. Amarelo: entre 1 e 3 dias. Vale verificar.',
          '3. Vermelho: mais de 3 dias parada. Aparece também na aba "Alertas" — resolva primeiro.',
        ],
        expectedResult: 'Ninguém esquece mercadoria parada no galpão.',
      },
    ],
  },
  {
    section: 'financeiro',
    title: 'Financeiro (Pagamentos, Canhotos e Alertas 6h/24h)',
    category: 'Financeiro & Docs',
    sectorBadge: 'Financeiro / Diretoria / Operacional',
    objective: 'Executar pagamentos de adiantamentos e saldos via PIX/Banco, acompanhar alertas críticos de 6h e 24h, anexar canhotos no celular/desktop e compartilhar comprovantes.',
    scenarios: [
      {
        id: 'fin-1',
        title: 'Cenário 1: Pagar adiantamento ou saldo e anexar comprovante bancário',
        level: 'Operacional',
        duration: '6 min',
        steps: [
          '1. Identifique no topo os painéis de Alerta Vermelho (Adiantamento > 6h ou Saldo > 48h) e Destaque Amarelo (Pendência de Saldo <= 24h).',
          '2. Clique em "Pagar Adiantamento" ou "Pagar Saldo" no frete desejado.',
          '3. Copie a Chave PIX e o valor exato com os botões de cópia rápida.',
          '4. Anexe o comprovante PDF ou imagem do banco (também compatível com câmera e compartilhamento 100% mobile) e clique em "Conferir e salvar".',
          '5. Finalize a conferência para mudar a situação para Pago e encerrar os alertas.',
        ],
        expectedResult: 'Comprovante salvo no servidor, notificação disparada e alerta encerrado.',
      },
      {
        id: 'fin-2',
        title: 'Cenário 2: Anexar canhoto de entrega 100% mobile e excluir frete financeiro',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Pelo celular ou desktop, toque em "Anexar Canhoto" diretamente no card do frete ou dentro de "Ver Detalhes".',
          '2. Selecione a foto da galeria, câmera ou PDF do canhoto assinado — o sistema otimiza imagens grandes automaticamente e libera o Saldo.',
          '3. Para usar o fluxo PWA de compartilhamento do banco, clique em "Comprovante" e vincule ao frete.',
          '4. Para remover um lançamento financeiro de teste, clique no botão vermelho "Excluir" na tabela, card mobile ou painel de detalhes e confirme.',
        ],
        expectedResult: 'Canhoto anexado em segundos mesmo em 4G e registros de teste excluídos com sincronização total.',
      },
    ],
  },
  {
    section: 'solicitacoes',
    title: 'Solicitações Internas (TI, RH e Financeiro)',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Todos os colaboradores',
    objective: 'Abrir solicitações formais entre setores com prazo de 48 horas, acompanhar andamento, responder observações e excluir chamados obsoletos.',
    scenarios: [
      {
        id: 'sol-1',
        title: 'Cenário 1: Abrir solicitação, assumir atendimento e concluir protocolo',
        level: 'Essencial',
        duration: '4 min',
        steps: [
          '1. Acesse "Solicitações" no menu lateral e clique em "Nova Solicitação".',
          '2. Escolha o setor de destino (Administrativo/TI, Recursos Humanos ou Financeiro), prioridade, assunto e descrição.',
          '3. Envie para gerar o protocolo e acompanhar o prazo de 48h.',
          '4. Gestores do setor podem abrir os detalhes do chamado para mudar a situação ("Em análise", "Concluída") e registrar tratativa.',
        ],
        expectedResult: 'Chamado formal rastreável de ponta a ponta sem perda de informações em conversas paralelas.',
      },
      {
        id: 'sol-2',
        title: 'Cenário 2: Filtrar e excluir solicitação',
        level: 'Conferência & Exclusão',
        duration: '2 min',
        steps: [
          '1. Filtre por situação ("Aberta", "Em andamento", "Concluída") ou pesquise pelo número de protocolo.',
          '2. Clique em "Excluir" no card da solicitação ou no rodapé do modal de detalhes.',
          '3. Confirme a exclusão no modal para remover o registro do histórico.',
        ],
        expectedResult: 'Fila de solicitações limpa e organizada.',
      },
    ],
  },
  {
    section: 'agenda',
    title: 'Agenda Corporativa',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Todos / Organizadores',
    objective: 'Consultar reuniões, treinamentos e datas operacionais, confirmar presença, exportar compromisso para calendário (.ICS) e gerenciar eventos.',
    scenarios: [
      {
        id: 'age-1',
        title: 'Cenário 1: Confirmar presença e baixar convite .ICS',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. Abra "Agenda" e navegue pelo mês no calendário ou pela lista de próximos eventos.',
          '2. Clique no evento desejado para visualizar pauta, horário, local/link e organizador.',
          '3. Clique em "Confirmar presença" e, se desejar, baixe o arquivo .ICS para salvar no Google Calendar ou Outlook.',
        ],
        expectedResult: 'Participação registrada na lista de presentes e lembrete sincronizado.',
      },
      {
        id: 'age-2',
        title: 'Cenário 2: Criar novo evento corporativo e excluir evento de teste',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Clique em "Novo Evento" (perfis autorizados), defina título, categoria, data, horários, descrição e público.',
          '2. Salve para disponibilizar no calendário da equipe.',
          '3. Para apagar um evento criado por engano, abra os detalhes do evento, clique em "Excluir evento" no painel do organizador e confirme.',
        ],
        expectedResult: 'Calendário atualizado instantaneamente sem compromissos duplicados.',
      },
    ],
  },
  {
    section: 'documentos',
    title: 'Documentos Corporativos e POPs',
    category: 'Financeiro & Docs',
    sectorBadge: 'Todos / Administração',
    objective: 'Consultar manuais, POPs, políticas de segurança e tabelas vigentes, enviar novos documentos oficiais e excluir versões antigas.',
    scenarios: [
      {
        id: 'doc-1',
        title: 'Cenário 1: Buscar e baixar POP oficial ou política vigente',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. Acesse "Documentos" e utilize a barra de busca ou filtro por categoria.',
          '2. Clique no arquivo desejado para visualizar detalhes e baixar com segurança.',
        ],
        expectedResult: 'Acesso rápido à documentação oficial mais recente da empresa.',
      },
      {
        id: 'doc-2',
        title: 'Cenário 2: Publicar novo documento e excluir documento substituído',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Administradores podem clicar em "Novo Documento", informar título, setor e selecionar o arquivo PDF/DOCX.',
          '2. Salve o arquivo enviado no acervo oficial.',
          '3. Caso um arquivo tenha sido substituído ou enviado por engano, utilize a opção de exclusão no cartão do documento para removê-lo.',
        ],
        expectedResult: 'Acervo documental atualizado mantendo apenas versões válidas.',
      },
    ],
  },
  {
    section: 'diretorio',
    title: 'Colaboradores & Banco de Motoristas',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Todos / Operacional / RH',
    objective: 'Localizar contatos internos por setor, cadastrar e consultar motoristas parceiros/autônomos com busca rápida e gerenciar atendimentos externos de RH.',
    scenarios: [
      {
        id: 'dir-1',
        title: 'Cenário 1: Buscar colaborador e cadastrar/editar motorista na Central',
        level: 'Operacional',
        duration: '5 min',
        steps: [
          '1. Abra "Colaboradores" para filtrar colegas por nome, cargo ou setor.',
          '2. Acesse a guia de Motoristas para pesquisar motoristas por nome, CPF ou placa.',
          '3. Clique em "Novo Motorista" para cadastrar dados completos (CPF, CNH, placas, PIX e telefone).',
          '4. Caso precise remover um cadastro duplicado de motorista, abra a ficha administrativa e clique em "Excluir motorista", confirmando em seguida.',
        ],
        expectedResult: 'Motorista disponível imediatamente no seletor de buscas do Comercial e da Expedição.',
      },
      {
        id: 'dir-2',
        title: 'Cenário 2: Gerenciar atendimentos do RH Externo (Curriculos/Candidatos)',
        level: 'Conferência & Exclusão',
        duration: '3 min',
        steps: [
          '1. Com permissão de RH/Admin, abra a aba de atendimentos externos de RH.',
          '2. Atualize status e anotações do atendimento.',
          '3. Para limpar registros de teste ou spam, clique em "Excluir atendimento" e confirme inline.',
        ],
        expectedResult: 'Pipeline de RH externo organizado e livre de testes.',
      },
    ],
  },
  {
    section: 'perfil',
    title: 'Meu Perfil',
    category: 'Sistema & Suporte',
    sectorBadge: 'Todos os colaboradores',
    objective: 'Conferir informações do colaborador, atualizar foto de perfil, revisar preferências e alterar a senha de acesso pessoal (respeitando capa corporativa padrão).',
    scenarios: [
      {
        id: 'per-1',
        title: 'Cenário 1: Atualizar foto de perfil e alterar senha de acesso',
        level: 'Essencial',
        duration: '4 min',
        steps: [
          '1. Acesse "Meu Perfil" no menu lateral.',
          '2. Observe que a capa do perfil é única e padronizada pela Administração para toda a empresa.',
          '3. Clique para atualizar seu avatar/foto pessoal, caso permitido.',
          '4. Na seção de segurança, informe sua senha atual e a nova senha corporativa e salve.',
        ],
        expectedResult: 'Credenciais e foto pessoal atualizadas preservando a identidade visual única Rodovar.',
      },
    ],
  },
  {
    section: 'administracao',
    title: 'Administração (Usuários, Permissões e Capa Padrão)',
    category: 'Sistema & Suporte',
    sectorBadge: 'Exclusivo Administradores / Diretoria',
    objective: 'Aprovar novos cadastros, gerenciar permissões granulares por usuário, definir a capa única corporativa dos perfis, consultar auditoria e excluir usuários.',
    scenarios: [
      {
        id: 'adm-1',
        title: 'Cenário 1: Aprovar colaborador, configurar permissões e capa global',
        level: 'Avançado',
        duration: '6 min',
        steps: [
          '1. Acesse "Administração" no menu lateral.',
          '2. Na fila de cadastros pendentes, aprove ou recuse solicitações de acesso atribuindo setor e nível correto.',
          '3. Edite as permissões individuais por página/ação (Comercial, Expedição, Monitoramento, Financeiro, Frota, Roteirização).',
          '4. Use o seletor exclusivo de Capa Padrão Corporativa para atualizar a capa única exibida no perfil de todos os colaboradores.',
        ],
        expectedResult: 'Governança completa de acessos e padronização visual em todo o portal.',
      },
      {
        id: 'adm-2',
        title: 'Cenário 2: Auditoria operacional e exclusão segura de contas de teste',
        level: 'Conferência & Exclusão',
        duration: '4 min',
        steps: [
          '1. Consulte os logs de auditoria para rastrear alterações críticas em fretes, pagamentos e permissões.',
          '2. Para remover uma conta de teste ou colaborador desligado sem histórico ativo, clique na ação de exclusão de usuário e confirme.',
        ],
        expectedResult: 'Base de usuários higienizada e trilha de auditoria preservada.',
      },
    ],
  },
  {
    section: 'fluxo_notificacoes',
    title: 'Fluxo de Notificações e Alertas de Prazo',
    category: 'Sistema & Suporte',
    sectorBadge: 'Todos / Monitoramento & Financeiro',
    objective: 'Acompanhar o centro de notificações operacionais e financeiras em tempo real, saltar diretamente para o registro vinculado e marcar como lida ou limpar avisos.',
    scenarios: [
      {
        id: 'not-1',
        title: 'Cenário 1: Tratar alerta vermelho/amarelo direto pela Central de Notificações',
        level: 'Operacional',
        duration: '3 min',
        steps: [
          '1. Clique em "Fluxo e Notificações" ou no ícone de sino do cabeçalho.',
          '2. Identifique notificações vermelhas (Adiantamento > 6h ou Saldo > 48h) e amarelas (Saldo pendente).',
          '3. Clique sobre a notificação para abrir imediatamente o módulo e o protocolo correspondente.',
          '4. Utilize o botão de exclusão/lixeira da notificação ou "Marcar como lida" após concluir a ação.',
        ],
        expectedResult: 'Zero atrasos despercebidos entre Comercial, Expedição, Monitoramento e Financeiro.',
      },
    ],
  },
  {
    section: 'propostas_frete',
    title: 'Propostas de Frete',
    category: 'Fretes & Logística',
    sectorBadge: 'Comercial / Diretoria / Gerência',
    objective:
      'Montar a proposta comercial com a logo da empresa (RODOVAR, VL ou RCK), a filial, as rotas, os valores e o valor da mercadoria, e baixar o PDF para o cliente aprovar.',
    scenarios: [
      {
        id: 'pf-1',
        title: 'Fazer e enviar uma proposta',
        level: 'Essencial',
        duration: '4 min',
        steps: [
          '1. No menu, abra "Propostas de Frete" e toque em "Nova proposta".',
          '2. Escolha a empresa pela logo e a filial que vai atender.',
          '3. Busque o cliente na carteira (nome ou CNPJ): os dados e a última rota são preenchidos sozinhos.',
          '4. Em cada rota, informe origem, destino, carga, veículo, quantidade de viagens, valor do frete e o valor da mercadoria (soma das notas).',
          '5. Confira as condições (validade, pagamento, seguro, pedágio, ICMS) e veja a prévia ao lado.',
          '6. Toque em "Salvar e baixar PDF", envie ao cliente e marque a proposta como "Enviada".',
        ],
        expectedResult: 'PDF com a logo e a filial certas, número da proposta, rotas, total do frete e valor da mercadoria declarado.',
      },
      {
        id: 'pf-2',
        title: 'Registrar a resposta do cliente',
        level: 'Operacional',
        duration: '1 min',
        steps: [
          '1. Na proposta enviada, toque em "Aprovada" ou "Recusada" (na recusa, anote o motivo: preço, prazo...).',
          '2. Para mudar valores depois da resposta, use "Duplicar" e faça uma nova versão.',
          '3. Acompanhe no topo da página quantas estão em aberto, aprovadas e o valor aprovado.',
        ],
        expectedResult: 'Histórico de cada proposta com a situação e o motivo da recusa.',
      },
    ],
  },
  {
    section: 'sala_reuniao',
    title: 'Sala de Reunião (vídeo)',
    category: 'Pessoas & Gestão',
    sectorBadge: 'Diretoria / Gerência / Todos os convidados',
    objective:
      'Reunir até 10 pessoas por vídeo, sem limite de tempo, para decidir sobre fretes e clientes sem sair do portal.',
    scenarios: [
      {
        id: 'sr-1',
        title: 'Criar uma reunião sobre um frete atrasado',
        level: 'Essencial',
        duration: '3 min',
        steps: [
          '1. No menu, abra "Sala de Reunião" e toque em "Nova reunião".',
          '2. Escreva o assunto (ex.: Atraso do frete RDV-015) e escolha o tipo: Diretoria + Comercial, Diretoria + Expedição ou Geral.',
          '3. Confira os funcionários marcados (o portal sugere pelo setor) e ajuste. Máximo de 10 pessoas com você.',
          '4. Marque o frete e o cliente que serão debatidos e escreva a pauta, se quiser.',
          '5. Toque em "Criar e chamar os participantes": você entra na sala e todos recebem o aviso no sino.',
        ],
        expectedResult: 'Reunião aberta, convidados avisados e a pauta com os fretes e clientes visível para todos na chamada.',
      },
      {
        id: 'sr-2',
        title: 'Participar e encerrar a reunião',
        level: 'Operacional',
        duration: '2 min',
        steps: [
          '1. Toque no aviso do sino ou abra "Sala de Reunião" e toque em "Entrar".',
          '2. Permita a câmera e o microfone. Use os botões de baixo para ligar/desligar, compartilhar a tela, abrir a conversa e a pauta.',
          '3. Para sair, toque em "Sair" (a reunião continua para os outros).',
          '4. Quem criou toca em "Encerrar" na lista para fechar a reunião para todos. Ela fica em "Reuniões encerradas".',
        ],
        expectedResult: 'Todos participam sem instalar nada e a reunião fica registrada com assunto, fretes e data.',
      },
    ],
  },
  {
    section: 'ajuda',
    title: 'Ajuda, Manual e Centro de Treinamentos',
    category: 'Sistema & Suporte',
    sectorBadge: 'Todos os colaboradores',
    objective: 'Consultar o Manual 2027, pesquisar no FAQ, executar roteiros passo a passo por página e abrir/gerenciar chamados internos.',
    scenarios: [
      {
        id: 'aju-1',
        title: 'Cenário 1: Treinar um novo colaborador usando os roteiros interativos',
        level: 'Essencial',
        duration: '5 min',
        steps: [
          '1. Nesta tela ("Ajuda"), filtre o módulo desejado no "Centro de Treinamento Prático" abaixo.',
          '2. Clique em "Abrir página para treinar" para ir até a tela real e execute cada passo do cenário marcando os checkboxes.',
          '3. O seu progresso fica salvo automaticamente no navegador para acompanhamento da equipe.',
          '4. Em caso de dúvida não resolvida, clique em "Abrir chamado" ou verifique "Meus chamados" (com opção de excluir solicitações de teste).',
        ],
        expectedResult: 'Onboarding padronizado para todas as 17 telas do RODOVAR CONECTA 2027.',
      },
    ],
  },
];

function formatDateTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function getSlaSummary(req: InternalRequest): { text: string; toneClass: string } {
  if (req.status === 'Concluída') {
    return { text: 'Concluído', toneClass: 'text-emerald-700' };
  }
  if (req.status === 'Cancelada') {
    return { text: 'Cancelado', toneClass: 'text-slate-500' };
  }
  const hours = Math.ceil((Date.parse(req.currentDueAtIso) - Date.now()) / 3600000);
  if (hours < 0) {
    return { text: `Vencido há ${Math.abs(hours)}h`, toneClass: 'text-red-700' };
  }
  if (hours === 0) {
    return { text: 'Vence nesta hora', toneClass: 'text-amber-700' };
  }
  return {
    text: `Restam ${hours}h`,
    toneClass: hours <= 8 ? 'text-amber-700' : 'text-slate-600',
  };
}

function getStatusAccent(status: RequestStatus): string {
  switch (status) {
    case 'Concluída':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Cancelada':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    case 'Aberta':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    default:
      return 'bg-blue-50 text-blue-800 border-blue-200';
  }
}

export const HelpCenterPremium: React.FC<HelpCenterPremiumProps> = ({
  currentUser,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<FaqCategory>('Todas');
  const [showAllFaq, setShowAllFaq] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>(FAQ_ITEMS[0].id);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Abrir Chamado Modal
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [ticketDepartment, setTicketDepartment] = useState<Department>('Administrativo');
  const [ticketPriority, setTicketPriority] = useState<'Baixa' | 'Média' | 'Alta' | 'Urgente'>('Média');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [createdTicket, setCreatedTicket] = useState<InternalRequest | null>(null);
  const [lastCreatedTicket, setLastCreatedTicket] = useState<InternalRequest | null>(null);
  const idempotencyKeyRef = useRef<string>(newRequestKey());
  const inFlightRef = useRef<boolean>(false);

  // Meus Chamados Modal
  const [isMyTicketsOpen, setIsMyTicketsOpen] = useState(false);
  const [myTickets, setMyTickets] = useState<InternalRequest[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [ticketsSearch, setTicketsSearch] = useState('');
  const [ticketsFilter, setTicketsFilter] = useState<'Todos' | 'Abertos' | 'Concluídos'>('Todos');
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);
  const [confirmDeleteTicketId, setConfirmDeleteTicketId] = useState<string | null>(null);
  const [deletingTicketId, setDeletingTicketId] = useState<string | null>(null);

  const faqSectionRef = useRef<HTMLDivElement | null>(null);
  const manualSectionRef = useRef<HTMLElement | null>(null);
  const trainingSectionRef = useRef<HTMLElement | null>(null);
  const [activeManualChapterId, setActiveManualChapterId] = useState<
    'pagamentos' | 'fluxo' | 'documentos' | 'frota' | 'perfis'
  >('pagamentos');
  const [trainingCategory, setTrainingCategory] = useState<TrainingCategory>('Todas');
  const [trainingSearch, setTrainingSearch] = useState('');
  const [selectedTrainingSection, setSelectedTrainingSection] = useState<MenuSection>('fretes_comercial');
  const [completedTrainingSteps, setCompletedTrainingSteps] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(TRAINING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed as Record<string, boolean>;
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });
  const toastTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const scrollToManual = useCallback(
    (chapter?: 'pagamentos' | 'fluxo' | 'documentos' | 'frota' | 'perfis') => {
      if (chapter) setActiveManualChapterId(chapter);
      window.setTimeout(() => {
        manualSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    },
    []
  );

  const scrollToTraining = useCallback((section?: MenuSection) => {
    if (section) setSelectedTrainingSection(section);
    window.setTimeout(() => {
      trainingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  }, []);

  const canAccessRequests = hasPagePermission(currentUser, 'solicitacoes');

  const showToast = useCallback((message: string) => {
    setActionToast(message);
    emitPortalToast({
      type: inferToastTypeFromMessage(message),
      message,
    });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(null), 4000);
  }, []);

  const copyValue = useCallback(async (key: string, value: string, feedbackLabel: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2200);
      showToast(feedbackLabel);
    } catch {
      showToast('Não foi possível copiar automaticamente. Selecione e copie o texto.');
    }
  }, [showToast]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadMyTickets = useCallback(async () => {
    if (!canAccessRequests) {
      setMyTickets([]);
      setTicketsError(null);
      return;
    }
    setIsLoadingTickets(true);
    setTicketsError(null);
    try {
      const response = await fetch('/api/requests', { headers: getAuthHeaders() });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Não foi possível carregar seus chamados.');
      }
      const list = Array.isArray(data.requests) ? (data.requests as InternalRequest[]) : [];
      const ownOrRecent = list.filter((item) => item.requesterId === currentUser.id);
      setMyTickets(ownOrRecent);
    } catch (err) {
      setTicketsError((err as Error).message || 'Falha ao consultar chamados no servidor.');
    } finally {
      setIsLoadingTickets(false);
    }
  }, [canAccessRequests, currentUser.id]);

  const handleOpenMyTickets = useCallback(() => {
    setConfirmDeleteTicketId(null);
    setIsMyTicketsOpen(true);
    void loadMyTickets();
  }, [loadMyTickets]);

  const handleDeleteTicket = useCallback(
    async (ticket: InternalRequest) => {
      if (deletingTicketId) return;
      setDeletingTicketId(ticket.id);
      try {
        const res = await fetch(`/api/requests/${encodeURIComponent(ticket.id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Não foi possível excluir a solicitação.');
        }
        setMyTickets((prev) => prev.filter((item) => item.id !== ticket.id));
        if (expandedTicketId === ticket.id) setExpandedTicketId(null);
        setConfirmDeleteTicketId(null);
        showToast(`Solicitação ${ticket.protocol} excluída permanentemente.`);
      } catch (err) {
        setTicketsError((err as Error).message || 'Erro ao excluir solicitação.');
      } finally {
        setDeletingTicketId(null);
      }
    },
    [deletingTicketId, expandedTicketId, showToast]
  );

  const toggleTrainingStep = useCallback((stepKey: string) => {
    setCompletedTrainingSteps((prev) => {
      const next = { ...prev, [stepKey]: !prev[stepKey] };
      if (!next[stepKey]) delete next[stepKey];
      try {
        localStorage.setItem(TRAINING_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const markScenarioSteps = useCallback((scenario: TrainingScenario, done: boolean) => {
    setCompletedTrainingSteps((prev) => {
      const next = { ...prev };
      scenario.steps.forEach((_, idx) => {
        const key = `${scenario.id}:${idx}`;
        if (done) {
          next[key] = true;
        } else {
          delete next[key];
        }
      });
      try {
        localStorage.setItem(TRAINING_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const clearTrainingProgress = useCallback(() => {
    setCompletedTrainingSteps({});
    try {
      localStorage.removeItem(TRAINING_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    showToast('Progresso do treinamento reiniciado.');
  }, [showToast]);

  const handleOpenCreateTicket = useCallback(() => {
    setTicketError(null);
    setCreatedTicket(null);
    idempotencyKeyRef.current = newRequestKey();
    setIsTicketModalOpen(true);
  }, []);

  const resetTicketForm = useCallback(() => {
    setTicketDepartment('Administrativo');
    setTicketPriority('Média');
    setTicketSubject('');
    setTicketDescription('');
    setTicketError(null);
    setCreatedTicket(null);
    idempotencyKeyRef.current = newRequestKey();
  }, []);

  const handleCloseTicketModal = useCallback(() => {
    setIsTicketModalOpen(false);
    setTicketError(null);
  }, []);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isSubmittingTicket) return;

    const cleanSubject = ticketSubject.trim();
    const cleanDescription = ticketDescription.trim();

    if (!cleanSubject || cleanSubject.length < 4) {
      setTicketError('Informe um assunto claro com pelo menos 4 caracteres.');
      return;
    }
    if (cleanSubject.length > 200) {
      setTicketError('O assunto deve ter no máximo 200 caracteres.');
      return;
    }
    if (!cleanDescription || cleanDescription.length < 10) {
      setTicketError('Descreva a sua necessidade com pelo menos 10 caracteres.');
      return;
    }
    if (cleanDescription.length > 3000) {
      setTicketError('A descrição deve ter no máximo 3.000 caracteres.');
      return;
    }

    inFlightRef.current = true;
    setIsSubmittingTicket(true);
    setTicketError(null);

    try {
      const response = await fetch('/api/requests', {
        method: 'POST',
        headers: getAuthHeaders({
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKeyRef.current,
        }),
        body: JSON.stringify({
          targetDepartment: ticketDepartment,
          priority: ticketPriority,
          subject: cleanSubject,
          description: cleanDescription,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.request) {
        throw new Error(data.error || 'Não foi possível registrar o chamado.');
      }
      const saved = data.request as InternalRequest;
      setCreatedTicket(saved);
      setLastCreatedTicket(saved);
      setTicketSubject('');
      setTicketDescription('');
      idempotencyKeyRef.current = newRequestKey();
      showToast(`Chamado ${saved.protocol} registrado com prazo de 48h.`);
    } catch (err) {
      setTicketError((err as Error).message || 'Erro de comunicação ao registrar chamado.');
    } finally {
      inFlightRef.current = false;
      setIsSubmittingTicket(false);
    }
  };

  const scrollToFaqCategory = useCallback(
    (category: FaqCategory, feedback?: string) => {
      setSelectedCategory(category);
      setShowAllFaq(true);
      const firstMatch = FAQ_ITEMS.find((item) => category === 'Todas' || item.category === category);
      if (firstMatch) setOpenFaqId(firstMatch.id);
      if (feedback) showToast(feedback);
      faqSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [showToast]
  );

  const permittedFreightModule = useMemo((): MenuSection | null => {
    const candidates: MenuSection[] = [
      'fretes_comercial',
      'fretes_expedicao',
      'fretes_ativos',
      'financeiro',
    ];
    return candidates.find((mod) => hasPagePermission(currentUser, mod)) ?? null;
  }, [currentUser]);

  const quickAccessCards = useMemo(
    () => [
      {
        id: 'acesso',
        icon: Lock,
        title: 'Acesso e Senha',
        description: 'Credenciais, alteração de senha e segurança da conta.',
        ctaLabel: 'Ir para Meu Perfil',
        onClick: () => onNavigate('perfil'),
      },
      {
        id: 'comunicados',
        icon: Megaphone,
        title: 'Comunicados',
        description: 'Avisos oficiais da diretoria e confirmação de leitura.',
        ctaLabel: hasPagePermission(currentUser, 'comunicados')
          ? 'Abrir Mural'
          : 'Ver dúvidas do Mural',
        onClick: () => {
          if (hasPagePermission(currentUser, 'comunicados')) {
            onNavigate('comunicados');
          } else {
            scrollToFaqCategory(
              'Comunicados',
              'Exibindo orientações sobre Comunicados para o seu perfil.'
            );
          }
        },
      },
      {
        id: 'fretes',
        icon: Truck,
        title: 'Fretes e Operações',
        description: 'Acompanhamento de cargas, viagens e comprovantes.',
        ctaLabel: permittedFreightModule ? 'Abrir Fretes' : 'Ver dúvidas de Fretes',
        onClick: () => {
          if (permittedFreightModule) {
            onNavigate(permittedFreightModule);
          } else {
            scrollToFaqCategory(
              'Fretes e Operações',
              'Exibindo dúvidas de Fretes e Operações para o seu perfil.'
            );
          }
        },
      },
      {
        id: 'solicitacoes',
        icon: ClipboardList,
        title: 'Solicitações e RH',
        description: 'Abertura de chamados, prazos de 48h e protocolos.',
        ctaLabel: canAccessRequests ? 'Ver meus chamados' : 'Ver atendimento RH',
        onClick: () => {
          if (canAccessRequests) {
            handleOpenMyTickets();
          } else {
            scrollToFaqCategory('Solicitações e RH');
          }
        },
      },
      {
        id: 'agenda',
        icon: Calendar,
        title: 'Agenda Corporativa',
        description: 'Reuniões, treinamentos e compromissos internos.',
        ctaLabel: hasPagePermission(currentUser, 'agenda')
          ? 'Abrir Agenda'
          : 'Ver dúvidas da Agenda',
        onClick: () => {
          if (hasPagePermission(currentUser, 'agenda')) {
            onNavigate('agenda');
          } else {
            scrollToFaqCategory(
              'Agenda e Privacidade',
              'Exibindo orientações sobre a Agenda Corporativa.'
            );
          }
        },
      },
      {
        id: 'manual',
        icon: BookOpen,
        title: 'Manual do Sistema',
        description: 'Guia oficial de pagamentos, alertas 6h/24h e operação.',
        ctaLabel: 'Ler manual completo',
        onClick: () => scrollToManual('pagamentos'),
      },
      {
        id: 'treinamentos',
        icon: GraduationCap,
        title: 'Treinamentos Passo a Passo',
        description: 'Roteiros práticos guiados, passo a passo, para cada tela do portal.',
        ctaLabel: 'Iniciar treinamento prático',
        onClick: () => scrollToTraining(),
      },
      {
        id: 'seguranca',
        icon: ShieldCheck,
        title: 'Segurança e Privacidade',
        description: 'Proteção de dados LGPD, sessões e permissões.',
        ctaLabel: 'Ver orientações LGPD',
        onClick: () => scrollToFaqCategory('Agenda e Privacidade'),
      },
    ],
    [
      canAccessRequests,
      currentUser,
      handleOpenMyTickets,
      onNavigate,
      permittedFreightModule,
      scrollToFaqCategory,
      scrollToManual,
      scrollToTraining,
    ]
  );

  const manualChapters = useMemo(
    () => [
      {
        id: 'pagamentos' as const,
        label: 'Pagamentos & Alertas de Prazo',
        icon: Wallet,
        title: 'Fluxo de Pagamentos de Fretes e Regras de Alertas (6h / 24h)',
        subtitle:
          'Entenda como funcionam adiantamentos, saldos, comprovantes PIX e o semáforo automático de alertas.',
        highlights: [
          {
            badge: 'ALERTA VERMELHO • ADIANTAMENTO > 6H',
            badgeClass: 'bg-[#C81E1E] text-white',
            cardClass: 'border-[#C81E1E] bg-[#FEF2F2]',
            titleClass: 'text-[#7F1D1D]',
            title: 'Adiantamento atrasado há mais de 6 horas',
            detail:
              'Quando o adiantamento previsto não é quitado em até 6 horas após o vencimento, o sistema dispara alerta vermelho automático para Financeiro, Diretoria, Gerência e Monitoramento.',
          },
          {
            badge: 'ALERTA VERMELHO • SALDO > 48H',
            badgeClass: 'bg-[#C81E1E] text-white',
            cardClass: 'border-[#C81E1E] bg-[#FEF2F2]',
            titleClass: 'text-[#7F1D1D]',
            title: 'Saldo atrasado há mais de 24 horas',
            detail:
              'Se o saldo pendente ultrapassar 24 horas do vencimento (ou da entrega comprovada), o frete recebe destaque vermelho crítico no Financeiro, Fretes Ativos e Notificações.',
          },
          {
            badge: 'DESTAQUE AMARELO • PENDÊNCIA DE SALDO',
            badgeClass: 'bg-[#FFD400] text-[#080B0D] border border-amber-500',
            cardClass: 'border-[#FFD400] bg-amber-50/90',
            titleClass: 'text-[#78350F]',
            title: 'Saldo pendente dentro do prazo de 24 horas',
            detail:
              'Após o adiantamento pago (ou entrega registrada), fretes aguardando quitação de saldo ficam destacados em amarelo para acompanhamento preventivo por todas as áreas.',
          },
          {
            badge: 'QUITADO • PAGO INTEGRALMENTE',
            badgeClass: 'bg-[#15803D] text-white',
            cardClass: 'border-emerald-300 bg-emerald-50/70',
            titleClass: 'text-emerald-950',
            title: 'Pagamento confirmado e alerta encerrado',
            detail:
              'Assim que o Financeiro anexa e confirma o comprovante do adiantamento/saldo, a situação muda para Pago e todos os alertas de atraso daquela parcela são encerrados automaticamente.',
          },
        ],
        steps: [
          '1. Definição da condição comercial: no Comercial ou Financeiro, informe a regra (70%/30%, 80%/20%, Integral 100% ou divisão personalizada por valor/percentual) e as datas de vencimento.',
          '2. Liberação para o Financeiro: assim que o frete é liberado pela Expedição para o Monitoramento, ele projeta automaticamente no painel Financeiro com dados bancários/PIX do favorecido.',
          '3. Realização do Adiantamento (Prazo 6h): o Financeiro clica em "Realizar Pagamento", anexa o comprovante bancário e confirma a quitação. Atrasos acima de 6h acendem o Alerta Vermelho.',
          '4. Comprovação de Entrega e Pagamento do Saldo (Prazo 24h): após a entrega confirmada pelo Monitoramento ou Financeiro, o saldo entra em fila amarela (Pendência de Saldo) e precisa ser quitado em até 24h para evitar o Alerta Vermelho.',
          '5. Sigilo financeiro garantido: Diretoria e Financeiro visualizam os valores em reais (R$) nos alertas; Monitoramento e Gerência operacional recebem os alertas de prazo e protocolo sem exposição de valores sigilosos.',
        ],
      },
      {
        id: 'fluxo' as const,
        label: 'Fluxo de Fretes',
        icon: Truck,
        title: 'Ciclo Completo do Frete: Comercial → Expedição → Monitoramento → Finalização',
        subtitle:
          'Padronização ponta a ponta com protocolo único, múltiplas coletas/entregas e controle de dois motoristas.',
        highlights: [],
        steps: [
          '1. Comercial (Contratação): registre cliente, origem comercial (FreteBras, Cliente Direto, Contrato ou Outras) e modalidade de execução (Frota Própria, Terceirizado, Autônomo ou Veículo Contratado).',
          '2. Múltiplas Paradas e 2 Motoristas: na ficha do Comercial, adicione pontos extras de coleta e/ou entrega para o mesmo motorista e, quando necessário, cadastre um segundo motorista no mesmo frete.',
          '3. Expedição (Conferência e Liberação): confira os 5 itens do checklist operacional (motorista, veículo, condições/documentos, videochamada e envio da Ordem de Coleta) antes de liberar ao Monitoramento.',
          '4. Monitoramento (Fretes Ativos): acompanhe cada etapa da viagem (Aguardando ida à coleta → Indo para a coleta → Na coleta → Carregado, aguardando documentos → Em viagem → Na entrega → Entregue → Finalizado) com registro real de localização e ocorrências.',
          '5. Reabertura e Auditoria: qualquer devolução à Expedição, alteração pós-fechamento ou reabertura exige justificativa registrada automaticamente no histórico do frete.',
        ],
      },
      {
        id: 'documentos' as const,
        label: 'CT-e e Documentos',
        icon: FileText,
        title: 'Controle Fiscal de CT-e, MDF-e, RPA e Comprovantes',
        subtitle:
          'Número do CT-e pelo Monitoramento, documentos do motorista pela Expedição e comprovantes no Financeiro.',
        highlights: [],
        steps: [
          '1. Número do CT-e: quando o frete entra na fase de coleta, o Monitoramento (ou gerente habilitado) informa o número e a série do CT-e no frete.',
          '2. Detecção de Duplicidade: o sistema verifica automaticamente chaves de acesso e combinações de número/série/emitente já registradas em outros fretes para evitar lançamento duplicado.',
          '3. Documentos: a Expedição anexa os documentos do motorista e do veículo; CT-e, MDF-e e RPA ficam com o Monitoramento e não bloqueiam a liberação.',
          '4. Ordem de Coleta Oficial: emita o documento PDF padronizado (RODOVAR ou VL TRANSPORTES) com numeração sequencial e dados completos de remetente, destinatário, carga e motorista.',
          '5. Comprovantes de Pagamento e Entrega: comprovantes anexados no Financeiro ficam automaticamente vinculados à aba de documentos do frete para consulta rápida.',
        ],
      },
      {
        id: 'frota' as const,
        label: 'Frota & Roteirização',
        icon: Route,
        title: 'Frota Própria Rodovar, Roteirização Inteligente e Autorizações de Coleta',
        subtitle:
          'Gestão dedicada de veículos da casa, datas do último frete, planejamento de rotas e aprovações.',
        highlights: [],
        steps: [
          '1. Frota Rodovar: acompanhe disponibilidade dos veículos próprios, vencimentos de CRLV/ANTT/Seguro, histórico de manutenções e a Data do Último Frete calculada automaticamente a partir dos registros reais.',
          '2. Custos de Frota Própria: fretes executados pela Frota Própria registram combustível, pedágio, despesas operacionais e quilometragem separados dos pagamentos a terceiros.',
          '3. Roteirização Inteligente: selecione veículo e motorista, organize coletas e entregas no mapa interativo, verifique capacidade (peso/volume) e conflitos de agenda, otimize a sequência e gere link de navegação.',
          '4. Autorizações de Coleta: solicite coletas com nível de urgência, encaminhe para análise/aprovação da gestão e acompanhe a situação até a conclusão com histórico auditável.',
        ],
      },
      {
        id: 'perfis' as const,
        label: 'Perfis e Privacidade',
        icon: ShieldCheck,
        title: 'Controle de Acesso por Perfil (RBAC), Notificações e LGPD',
        subtitle:
          'Quem vê cada tela, como funcionam os alertas por setor e boas práticas de segurança.',
        highlights: [],
        steps: [
          '1. Diretoria e Administração: acesso amplo aos painéis estratégicos, valores financeiros completos, alertas críticos de Adiantamento (> 6h) e Saldo (> 24h) e gestão de usuários.',
          '2. Financeiro: opera pagamentos de adiantamentos e saldos, anexa/confere comprovantes PIX e monitora o painel de vencimentos e alertas vermelhos/amarelos.',
          '3. Gerência e Monitoramento: acompanham Fretes Ativos, ocorrências, entregas e recebem alertas de Pendência de Saldo (amarelo) e atrasos críticos (vermelho) com sigilo dos valores financeiros.',
          '4. Comercial e Expedição: atuam na contratação, conferência de motorista/veículo, emissão de Ordem de Coleta e liberação segura para a viagem.',
          '5. Segurança e Sessão: utilize sempre sua conta nominal, nunca compartilhe sua senha e registre solicitações de ajuste de acesso pela Central de Ajuda (prazo padrão de 48h).',
        ],
      },
    ],
    []
  );

  const activeManualChapter =
    manualChapters.find((c) => c.id === activeManualChapterId) || manualChapters[0];

  // Filter FAQs based on search and category
  const matchingFaqs = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('pt-BR');
    return FAQ_ITEMS.filter((item) => {
      const matchesCat = selectedCategory === 'Todas' || item.category === selectedCategory;
      const matchesQuery =
        !q ||
        item.question.toLocaleLowerCase('pt-BR').includes(q) ||
        item.answer.toLocaleLowerCase('pt-BR').includes(q) ||
        item.category.toLocaleLowerCase('pt-BR').includes(q);
      return matchesCat && matchesQuery;
    });
  }, [searchQuery, selectedCategory]);

  const isDefaultUnfiltered = selectedCategory === 'Todas' && !searchQuery.trim();
  const visibleFaqs = useMemo(() => {
    if (!isDefaultUnfiltered || showAllFaq) return matchingFaqs;
    return matchingFaqs.slice(0, 5);
  }, [isDefaultUnfiltered, matchingFaqs, showAllFaq]);

  const hiddenFaqCount = isDefaultUnfiltered && !showAllFaq
    ? Math.max(0, matchingFaqs.length - 5)
    : 0;

  const filteredTrainingModules = useMemo(() => {
    const q = trainingSearch.trim().toLocaleLowerCase('pt-BR');
    return TRAINING_MODULES.filter((mod) => {
      const matchesCat = trainingCategory === 'Todas' || mod.category === trainingCategory;
      const matchesQuery =
        !q ||
        mod.title.toLocaleLowerCase('pt-BR').includes(q) ||
        mod.objective.toLocaleLowerCase('pt-BR').includes(q) ||
        mod.sectorBadge.toLocaleLowerCase('pt-BR').includes(q) ||
        mod.scenarios.some(
          (sc) =>
            sc.title.toLocaleLowerCase('pt-BR').includes(q) ||
            sc.expectedResult.toLocaleLowerCase('pt-BR').includes(q) ||
            sc.steps.some((st) => st.toLocaleLowerCase('pt-BR').includes(q))
        );
      return matchesCat && matchesQuery;
    });
  }, [trainingCategory, trainingSearch]);

  const activeTrainingModule = useMemo(() => {
    return (
      filteredTrainingModules.find((m) => m.section === selectedTrainingSection) ||
      filteredTrainingModules[0] ||
      TRAINING_MODULES[0]
    );
  }, [filteredTrainingModules, selectedTrainingSection]);

  const globalTrainingStats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const mod of TRAINING_MODULES) {
      for (const sc of mod.scenarios) {
        total += sc.steps.length;
        sc.steps.forEach((_, idx) => {
          if (completedTrainingSteps[`${sc.id}:${idx}`]) done += 1;
        });
      }
    }
    return {
      total,
      done,
      percent: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  }, [completedTrainingSteps]);

  const filteredMyTickets = useMemo(() => {
    const q = ticketsSearch.trim().toLocaleLowerCase('pt-BR');
    return myTickets.filter((ticket) => {
      const isClosed = ticket.status === 'Concluída' || ticket.status === 'Cancelada';
      const matchesStatus =
        ticketsFilter === 'Todos' ||
        (ticketsFilter === 'Abertos' ? !isClosed : isClosed);
      const matchesText =
        !q ||
        ticket.protocol.toLocaleLowerCase('pt-BR').includes(q) ||
        ticket.subject.toLocaleLowerCase('pt-BR').includes(q) ||
        ticket.targetDepartment.toLocaleLowerCase('pt-BR').includes(q);
      return matchesStatus && matchesText;
    });
  }, [myTickets, ticketsFilter, ticketsSearch]);

  const hasUnsavedTicketDraft =
    !createdTicket &&
    (ticketSubject.trim().length > 0 || ticketDescription.trim().length > 0);

  // ── Navegação da Central de Ajuda (estilo central de ajuda corporativa) ──
  type HelpView =
    | { kind: 'home' }
    | { kind: 'topic'; category: Exclude<FaqCategory, 'Todas'> }
    | { kind: 'article'; id: string }
    | { kind: 'manual'; chapterId: string }
    | { kind: 'training' };
  const [helpView, setHelpViewState] = useState<HelpView>({ kind: 'home' });
  const [articleFeedback, setArticleFeedback] = useState<Record<string, 'sim' | 'nao'>>({});
  const setHelpView = useCallback((v: HelpView) => {
    setHelpViewState(v);
    window.requestAnimationFrame(() => {
      document.querySelector(v.kind === 'home' ? '.hc2-hero' : '.hc2-crumbs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);
  const openArticle = useCallback((id: string) => setHelpView({ kind: 'article', id }), [setHelpView]);
  const activeArticle = helpView.kind === 'article' ? FAQ_ITEMS.find((f) => f.id === helpView.id) || null : null;
  const relatedArticles = useMemo(
    () => (activeArticle ? FAQ_ITEMS.filter((f) => f.category === activeArticle.category && f.id !== activeArticle.id).slice(0, 4) : []),
    [activeArticle]
  );

  const HELP_TOPICS = useMemo(() => {
    const count = (c: string) => FAQ_ITEMS.filter((f) => f.category === c).length;
    const topic = (id: string, icon: typeof Lock, title: Exclude<FaqCategory, 'Todas'>, description: string) => ({
      id,
      icon,
      title: title as string,
      description,
      count: `${count(title)} artigo${count(title) === 1 ? '' : 's'}`,
      open: () => setHelpView({ kind: 'topic', category: title }),
    });
    return [
      topic('acesso', Lock, 'Acesso e Senha', 'Entrar no portal, trocar senha e segurança da conta.'),
      topic('fretes', Truck, 'Fretes e Operações', 'Comercial, Expedição, Monitoramento e comprovantes.'),
      topic('rh', ClipboardList, 'Solicitações e RH', 'Chamados, prazos de atendimento e protocolos.'),
      topic('comunicados', Megaphone, 'Comunicados', 'Mural, avisos oficiais e confirmação de leitura.'),
      topic('agenda', Calendar, 'Agenda e Privacidade', 'Reuniões, eventos e proteção de dados (LGPD).'),
      topic('gps', MapPinned, 'Rastreamento e GPS', 'Motorista ao vivo no mapa, registrado no frete e na página do cliente.'),
      topic('reunioes', Video, 'Reuniões e Conversas', 'Sala de Reunião por vídeo, figurinhas e emojis.'),
      {
        id: 'manual',
        icon: BookOpen,
        title: 'Manual do sistema',
        description: 'Pagamentos, alertas de prazo e regras de operação.',
        count: `${manualChapters.length} capítulos`,
        open: () => setHelpView({ kind: 'manual', chapterId: manualChapters[0].id }),
      },
      {
        id: 'treinamento',
        icon: GraduationCap,
        title: 'Treinamento por tela',
        description: 'Roteiros práticos, passo a passo, para cada página.',
        count: `${TRAINING_MODULES.length} telas`,
        open: () => setHelpView({ kind: 'training' }),
      },
      {
        id: 'suporte',
        icon: Headphones,
        title: 'Falar com o suporte',
        description: 'Abrir chamado, acompanhar protocolos e contatos.',
        count: canAccessRequests ? 'Chamados' : 'Contatos',
        open: () => document.querySelector('.hc2-contact')?.scrollIntoView({ behavior: 'smooth' }),
      },
    ];
  }, [manualChapters, setHelpView, canAccessRequests]);

  const globalSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('pt-BR');
    if (q.length < 2) return [] as Array<{ key: string; kind: string; title: string; open: () => void }>;
    const hit = (...parts: string[]) => parts.some((p) => p.toLocaleLowerCase('pt-BR').includes(q));
    const out: Array<{ key: string; kind: string; title: string; open: () => void }> = [];
    for (const f of FAQ_ITEMS) if (hit(f.question, f.answer)) out.push({ key: f.id, kind: 'Artigo', title: f.question, open: () => openArticle(f.id) });
    for (const c of manualChapters) if (hit(c.label, c.title, c.subtitle, ...c.steps)) out.push({ key: `man-${c.id}`, kind: 'Manual', title: c.title, open: () => setHelpView({ kind: 'manual', chapterId: c.id }) });
    for (const m of TRAINING_MODULES)
      if (hit(m.title, m.objective, ...m.scenarios.flatMap((s) => [s.title, ...s.steps])))
        out.push({ key: `tr-${m.section}`, kind: 'Treinamento', title: m.title, open: () => { setSelectedTrainingSection(m.section); setHelpView({ kind: 'training' }); } });
    return out.slice(0, 10);
  }, [searchQuery, manualChapters, openArticle, setHelpView]);

  return (
    <div className="hc2">
      {actionToast && (
        <div role="status" aria-live="polite" className="hc2-toast">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{actionToast}</span>
          <button type="button" onClick={() => setActionToast(null)} aria-label="Fechar aviso"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* ── Cabeçalho com busca ── */}
      <header className={'hc2-hero' + (helpView.kind !== 'home' ? ' hc2-hero--compact' : '')}>
        {helpView.kind === 'home' && (
          <figure className="hc2-mascot" aria-hidden="true">
            <img src="/assets/rodovinho/rodovinho.webp" alt="" className="rodovinho-bob" />
            <figcaption>Oi! Eu sou o Rodovinho. Bora resolver juntos?</figcaption>
          </figure>
        )}
        <div className="hc2-hero-inner">
          <p className="hc2-eyebrow"><LifeBuoy size={15} /> Central de Ajuda RODOVAR</p>
          <h1>Como podemos ajudar, {currentUser.name.split(' ')[0]}?</h1>
          <div className="hc2-search-wrap">
            <label className="hc2-search">
              <Search size={20} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquise artigos, telas e procedimentos"
                aria-label="Pesquisar na Central de Ajuda"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} aria-label="Limpar busca"><X size={16} /></button>
              )}
            </label>
            {searchQuery.trim().length >= 2 && (
              <div className="hc2-results" role="listbox" aria-label="Resultados da busca">
                {globalSearchResults.length === 0 && (
                  <p className="hc2-results-empty">Nenhum resultado para “{searchQuery.trim()}”. Tente outra palavra ou abra um chamado.</p>
                )}
                {globalSearchResults.map((r) => (
                  <button key={r.key} type="button" className="hc2-result" onClick={() => { r.open(); setSearchQuery(''); }}>
                    <span className="hc2-result-kind">{r.kind}</span>
                    <span className="hc2-result-title">{r.title}</span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="hc2-hero-chips" hidden={helpView.kind !== 'home'}>
            <span>Populares:</span>
            {FAQ_ITEMS.filter((f) => f.featured).slice(0, 3).map((f) => (
              <button key={f.id} type="button" onClick={() => openArticle(f.id)}>{f.question.replace(/\?$/, '')}</button>
            ))}
          </div>
        </div>
      </header>

      {/* ── Navegação (trilha) ── */}
      {helpView.kind !== 'home' && (
        <nav className="hc2-crumbs" aria-label="Você está em">
          <button type="button" onClick={() => setHelpView({ kind: 'home' })}>Central de Ajuda</button>
          <ChevronRight size={14} />
          {helpView.kind === 'topic' && <span>{helpView.category}</span>}
          {helpView.kind === 'article' && activeArticle && (
            <>
              <button type="button" onClick={() => setHelpView({ kind: 'topic', category: activeArticle.category })}>{activeArticle.category}</button>
              <ChevronRight size={14} />
              <span className="hc2-crumb-current">{activeArticle.question}</span>
            </>
          )}
          {helpView.kind === 'manual' && <span>Manual do sistema</span>}
          {helpView.kind === 'training' && <span>Treinamento por tela</span>}
        </nav>
      )}

      {/* ── INÍCIO DA CENTRAL ── */}
      {helpView.kind === 'home' && (
        <>
          <section className="hc2-section" aria-labelledby="hc2-topics">
            <div className="hc2-section-head">
              <h2 id="hc2-topics">Navegue por assunto</h2>
              <p>Artigos, manual e treinamento organizados por área.</p>
            </div>
            <div className="hc2-topics">
              {HELP_TOPICS.map((t) => (
                <button key={t.id} type="button" className="hc2-topic" onClick={t.open}>
                  <span className="hc2-topic-icon"><t.icon size={22} /></span>
                  <strong>{t.title}</strong>
                  <p>{t.description}</p>
                  <span className="hc2-topic-count">{t.count}</span>
                </button>
              ))}
            </div>
          </section>

          <MacroFlowGuide onNavigate={onNavigate} canOpen={(sec) => hasPagePermission(currentUser, sec)} />

          <div className="hc2-two">
            <section className="hc2-panel" aria-labelledby="hc2-popular">
              <h2 id="hc2-popular">Artigos populares</h2>
              <ul className="hc2-article-list">
                {FAQ_ITEMS.filter((f) => f.featured).concat(FAQ_ITEMS.filter((f) => !f.featured)).slice(0, 8).map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => openArticle(f.id)}>
                      <FileText size={16} />
                      <span>{f.question}</span>
                      <ChevronRight size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="hc2-panel hc2-panel--accent" aria-labelledby="hc2-training">
              <h2 id="hc2-training">Seu treinamento</h2>
              <p className="hc2-muted">Roteiros práticos para cada tela do portal. Seu progresso fica salvo neste aparelho.</p>
              <div className="hc2-progress" aria-label={`${globalTrainingStats.percent}% concluído`}>
                <i style={{ width: `${globalTrainingStats.percent}%` }} />
              </div>
              <p className="hc2-progress-text"><b>{globalTrainingStats.percent}%</b> concluído · {globalTrainingStats.done} de {globalTrainingStats.total} passos</p>
              <button type="button" className="hc2-btn hc2-btn--primary" onClick={() => setHelpView({ kind: 'training' })}>
                <GraduationCap size={16} /> {globalTrainingStats.done > 0 ? 'Continuar treinamento' : 'Começar treinamento'}
              </button>
            </section>
          </div>

          <HelpRulesAndNews />
        </>
      )}

      {/* ── LISTA DE UM ASSUNTO ── */}
      {helpView.kind === 'topic' && (
        <div className="hc2-layout">
          <aside className="hc2-sidenav" aria-label="Assuntos">
            {FAQ_CATEGORIES.filter((c) => c !== 'Todas').map((c) => (
              <button key={c} type="button" className={helpView.category === c ? 'is-active' : ''} onClick={() => setHelpView({ kind: 'topic', category: c as Exclude<FaqCategory, 'Todas'> })}>
                {c}
              </button>
            ))}
            <hr />
            <button type="button" onClick={() => setHelpView({ kind: 'manual', chapterId: manualChapters[0].id })}>Manual do sistema</button>
            <button type="button" onClick={() => setHelpView({ kind: 'training' })}>Treinamento por tela</button>
          </aside>
          <section className="hc2-content">
            <h2 className="hc2-title">{helpView.category}</h2>
            <ul className="hc2-article-list hc2-article-list--big">
              {FAQ_ITEMS.filter((f) => f.category === helpView.category).map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => openArticle(f.id)}>
                    <span>
                      <strong>{f.question}</strong>
                      <small>{f.answer.slice(0, 140)}{f.answer.length > 140 ? '…' : ''}</small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* ── ARTIGO ── */}
      {helpView.kind === 'article' && activeArticle && (
        <div className="hc2-layout">
          <aside className="hc2-sidenav" aria-label={`Artigos de ${activeArticle.category}`}>
            <p className="hc2-sidenav-title">{activeArticle.category}</p>
            {FAQ_ITEMS.filter((f) => f.category === activeArticle.category).map((f) => (
              <button key={f.id} type="button" className={f.id === activeArticle.id ? 'is-active' : ''} onClick={() => openArticle(f.id)}>
                {f.question}
              </button>
            ))}
          </aside>
          <article className="hc2-content hc2-article">
            <h1>{activeArticle.question}</h1>
            <p className="hc2-article-meta">Central de Ajuda RODOVAR · {activeArticle.category}</p>
            <div className="hc2-article-body">
              {activeArticle.answer.split(/(?<=\.)\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/).map((p, i) => <p key={i}>{p}</p>)}
            </div>
            <div className="hc2-feedback">
              {articleFeedback[activeArticle.id] ? (
                <p><CheckCircle2 size={16} /> Obrigado pelo retorno!{articleFeedback[activeArticle.id] === 'nao' && ' Se ainda precisar, abra um chamado abaixo.'}</p>
              ) : (
                <>
                  <span>Este artigo foi útil?</span>
                  <button type="button" onClick={() => setArticleFeedback((p) => ({ ...p, [activeArticle.id]: 'sim' }))}>Sim</button>
                  <button type="button" onClick={() => setArticleFeedback((p) => ({ ...p, [activeArticle.id]: 'nao' }))}>Não</button>
                </>
              )}
            </div>
            {relatedArticles.length > 0 && (
              <div className="hc2-related">
                <h3>Artigos relacionados</h3>
                {relatedArticles.map((f) => (
                  <button key={f.id} type="button" onClick={() => openArticle(f.id)}><FileText size={15} /> {f.question}</button>
                ))}
              </div>
            )}
          </article>
        </div>
      )}

      {/* ── MANUAL ── */}
      {helpView.kind === 'manual' && (
        <div className="hc2-layout">
          <aside className="hc2-sidenav" aria-label="Capítulos do manual">
            <p className="hc2-sidenav-title">Manual do sistema</p>
            {manualChapters.map((c) => (
              <button key={c.id} type="button" className={helpView.chapterId === c.id ? 'is-active' : ''} onClick={() => setHelpView({ kind: 'manual', chapterId: c.id })}>
                {c.label}
              </button>
            ))}
            <hr />
            <a className="hc2-sidenav-link" href={MANUAL_PDF_URL} download={MANUAL_PDF_FILENAME}><Download size={15} /> Baixar manual em PDF</a>
          </aside>
          {(() => {
            const ch = manualChapters.find((c) => c.id === helpView.chapterId) || manualChapters[0];
            return (
              <article className="hc2-content hc2-article">
                <h1>{ch.title}</h1>
                <p className="hc2-article-meta">{ch.subtitle}</p>
                {ch.highlights.length > 0 && (
                  <div className="hc2-callouts">
                    {ch.highlights.map((h) => (
                      <div key={h.badge} className="hc2-callout">
                        <span className={`hc2-callout-badge ${h.badgeClass}`}>{h.badge}</span>
                        <strong>{h.title}</strong>
                        <p>{h.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
                <h3 className="hc2-h3">Passo a passo</h3>
                <ol className="hc2-steps">
                  {ch.steps.map((s, i) => <li key={i}>{s.replace(/^\d+\.\s*/, '')}</li>)}
                </ol>
              </article>
            );
          })()}
        </div>
      )}

      {/* ── TREINAMENTO POR TELA ── */}
      {helpView.kind === 'training' && (
        <div className="hc2-layout">
          <aside className="hc2-sidenav" aria-label="Telas do portal">
            <label className="hc2-mini-search">
              <Search size={14} />
              <input value={trainingSearch} onChange={(e) => setTrainingSearch(e.target.value)} placeholder="Filtrar telas" aria-label="Filtrar telas" />
            </label>
            {filteredTrainingModules.map((m) => {
              let total = 0;
              let done = 0;
              m.scenarios.forEach((sc) => sc.steps.forEach((_, i) => { total += 1; if (completedTrainingSteps[`${sc.id}:${i}`]) done += 1; }));
              return (
                <button key={m.section} type="button" className={activeTrainingModule.section === m.section ? 'is-active' : ''} onClick={() => setSelectedTrainingSection(m.section)}>
                  <span>{m.title}</span>
                  <small>{done}/{total}</small>
                </button>
              );
            })}
            <hr />
            <button type="button" className="hc2-danger-link" onClick={clearTrainingProgress}>Zerar meu progresso</button>
          </aside>
          <section className="hc2-content">
            <div className="hc2-training-head">
              <div>
                <p className="hc2-article-meta">{activeTrainingModule.category} · {activeTrainingModule.sectorBadge}</p>
                <h2 className="hc2-title">{activeTrainingModule.title}</h2>
                <p className="hc2-muted">{activeTrainingModule.objective}</p>
              </div>
              {hasPagePermission(currentUser, activeTrainingModule.section) && (
                <button type="button" className="hc2-btn" onClick={() => onNavigate(activeTrainingModule.section)}>Abrir esta tela <ArrowRight size={15} /></button>
              )}
            </div>
            {activeTrainingModule.scenarios.map((sc) => {
              const doneCount = sc.steps.filter((_, i) => completedTrainingSteps[`${sc.id}:${i}`]).length;
              const allDone = doneCount === sc.steps.length;
              return (
                <div key={sc.id} className={'hc2-scenario' + (allDone ? ' is-done' : '')}>
                  <header>
                    <div>
                      <strong>{sc.title.replace(/^Cenário \d+:\s*/, '')}</strong>
                      <small>{sc.level} · {sc.duration} · {doneCount}/{sc.steps.length} passos</small>
                    </div>
                    <button type="button" className="hc2-btn hc2-btn--small" onClick={() => markScenarioSteps(sc, !allDone)}>
                      {allDone ? 'Desmarcar' : 'Marcar como concluído'}
                    </button>
                  </header>
                  <ol>
                    {sc.steps.map((st, i) => {
                      const key = `${sc.id}:${i}`;
                      const checked = Boolean(completedTrainingSteps[key]);
                      return (
                        <li key={key}>
                          <label className={checked ? 'is-checked' : ''}>
                            <input type="checkbox" checked={checked} onChange={() => toggleTrainingStep(key)} />
                            <span>{st.replace(/^\d+\.\s*/, '')}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ol>
                  {!!sc.imagens?.length && (
                    <div style={{ display: 'grid', gap: 10, gridTemplateColumns: sc.imagens.length > 1 ? 'repeat(auto-fit, minmax(260px, 1fr))' : '1fr', margin: '4px 0 10px' }}>
                      {sc.imagens.map((im) => (
                        <figure key={im.src} style={{ margin: 0, border: '1px solid #e3e8ef', borderRadius: 14, overflow: 'hidden', background: '#10151c' }}>
                          <a href={im.src} target="_blank" rel="noreferrer" title="Abrir o print em tamanho grande">
                            <img src={im.src} alt={im.legenda} loading="lazy" style={{ display: 'block', width: '100%', height: 'auto' }} />
                          </a>
                          <figcaption style={{ padding: '8px 12px', fontSize: 12, color: '#cbd5e1', background: '#10151c' }}>{im.legenda}</figcaption>
                        </figure>
                      ))}
                    </div>
                  )}
                  <p className="hc2-expected"><CheckCircle2 size={14} /> Resultado esperado: {sc.expectedResult}</p>
                </div>
              );
            })}

            {/* Print da tela (aparece quando existe a imagem em /assets/treinamento/<tela>.png) */}
            <TrainingScreenshot section={activeTrainingModule.section} title={activeTrainingModule.title} />

            {(TRAINING_FAQ[activeTrainingModule.section] || []).length > 0 && (
              <div className="hc2-scenario">
                <header>
                  <div>
                    <strong>Perguntas e respostas</strong>
                    <small>Dúvidas comuns sobre esta tela</small>
                  </div>
                </header>
                <div style={{ display: 'grid', gap: 8 }}>
                  {(TRAINING_FAQ[activeTrainingModule.section] || []).map((f) => (
                    <details key={f.q} style={{ border: '1px solid #e3e8ef', borderRadius: 12, padding: '10px 12px', background: '#fafbfc' }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 13.5 }}>{f.q}</summary>
                      <p style={{ margin: '8px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{f.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ── Ainda precisa de ajuda ── */}
      <section className="hc2-contact" aria-labelledby="hc2-contact-title">
        <div className="hc2-contact-text">
          <h2 id="hc2-contact-title">Ainda precisa de ajuda?</h2>
          <p>Abra um chamado e acompanhe o protocolo. O prazo padrão de atendimento é de 48 horas.</p>
        </div>
        <div className="hc2-contact-actions">
          {canAccessRequests && (
            <>
              <button type="button" className="hc2-btn hc2-btn--primary" onClick={handleOpenCreateTicket}><Plus size={16} /> Abrir chamado</button>
              <button type="button" className="hc2-btn" onClick={handleOpenMyTickets}><ClipboardList size={16} /> Meus chamados</button>
            </>
          )}
        </div>
        <div className="hc2-contact-cards">
          <button type="button" className="hc2-contact-card" onClick={() => void copyValue('phone', SUPPORT_PHONE, 'Telefone do suporte copiado.')}>
            <Phone size={18} />
            <span><strong>Suporte de TI</strong><small>{SUPPORT_PHONE}</small></span>
            {copiedKey === 'phone' ? <Check size={16} /> : <Copy size={16} />}
          </button>
          <button type="button" className="hc2-contact-card" onClick={() => void copyValue('rh', RH_EMAIL, 'E-mail do RH copiado.')}>
            <Mail size={18} />
            <span><strong>Recursos Humanos</strong><small>{RH_EMAIL}</small></span>
            {copiedKey === 'rh' ? <Check size={16} /> : <Copy size={16} />}
          </button>
          <a className="hc2-contact-card" href={MANUAL_PDF_URL} download={MANUAL_PDF_FILENAME}>
            <BookOpen size={18} />
            <span><strong>Manual da Equipe</strong><small>PDF oficial</small></span>
            <Download size={16} />
          </a>
        </div>
      </section>

      {/* MODAL 1: ABRIR CHAMADO */}
      <CorporateModal
        isOpen={isTicketModalOpen}
        onClose={handleCloseTicketModal}
        title={createdTicket ? 'Chamado registrado' : 'Abrir chamado interno'}
        subtitle={
          createdTicket
            ? `Protocolo ${createdTicket.protocol} gerado com sucesso`
            : 'Prazo padrão de atendimento: 48 horas'
        }
        icon={<Headphones className="w-5 h-5" />}
        maxWidth="lg"
        hasUnsavedChanges={hasUnsavedTicketDraft}
        isLoading={isSubmittingTicket}
        loadingMessage="Registrando chamado e gerando protocolo..."
      >
        {!canAccessRequests ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-950 space-y-1 leading-relaxed">
                <p className="font-bold text-sm">Fila de solicitações não habilitada neste perfil</p>
                <p>
                  Seu perfil operacional não possui o módulo de Solicitações habilitado. Utilize os
                  canais diretos abaixo para atendimento imediato de TI ou RH.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <p className="text-xs font-bold text-[#15191D]">Suporte de TI</p>
                <p className="text-xs font-mono text-slate-700">{SUPPORT_PHONE}</p>
                <button
                  type="button"
                  onClick={() => copyValue('modal-ti', SUPPORT_PHONE, 'Telefone de TI copiado.')}
                  className="text-xs font-bold text-[#080B0D] underline underline-offset-2 cursor-pointer"
                >
                  {copiedKey === 'modal-ti' ? 'Copiado' : 'Copiar telefone'}
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <p className="text-xs font-bold text-[#15191D]">Atendimento de RH</p>
                <p className="text-xs text-slate-700">{RH_EMAIL}</p>
                <button
                  type="button"
                  onClick={() => copyValue('modal-rh', RH_EMAIL, 'E-mail de RH copiado.')}
                  className="text-xs font-bold text-[#080B0D] underline underline-offset-2 cursor-pointer"
                >
                  {copiedKey === 'modal-rh' ? 'Copiado' : 'Copiar e-mail'}
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleCloseTicketModal}
                className="px-4 py-2 rounded-xl bg-[#080B0D] text-white text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        ) : createdTicket ? (
          <div className="space-y-5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-extrabold text-emerald-950">
                  Solicitação enviada para {createdTicket.targetDepartment}
                </p>
                <p className="text-xs text-emerald-900">
                  Seu protocolo oficial foi salvo no sistema com prazo de atendimento até{' '}
                  <span className="font-semibold tabular-nums">
                    {formatDateTime(createdTicket.currentDueAtIso)}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F3F5F7] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-semibold text-slate-500">Protocolo</span>
                  <p className="text-lg font-extrabold font-mono text-[#15191D] tabular-nums">
                    {createdTicket.protocol}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyValue(
                      'protocol-copy',
                      createdTicket.protocol,
                      `Protocolo ${createdTicket.protocol} copiado.`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#15191D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'protocol-copy' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar protocolo</span>
                    </>
                  )}
                </button>
              </div>

              <div className="text-xs text-slate-700 space-y-1 border-t border-slate-200 pt-2.5">
                <p>
                  <span className="font-semibold text-slate-500">Assunto:</span>{' '}
                  <span className="font-bold text-[#15191D]">{createdTicket.subject}</span>
                </p>
                <p>
                  <span className="font-semibold text-slate-500">Prioridade:</span>{' '}
                  {createdTicket.priority} ·{' '}
                  <span className="font-semibold text-slate-500">Situação:</span>{' '}
                  {createdTicket.status}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={resetTicketForm}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#15191D] cursor-pointer"
              >
                Abrir outro chamado
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseTicketModal}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsTicketModalOpen(false);
                    setExpandedTicketId(createdTicket.id);
                    handleOpenMyTickets();
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#FFD400] hover:bg-[#f2c900] text-xs font-extrabold text-[#080B0D] cursor-pointer"
                >
                  Acompanhar em Meus chamados
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitTicket} className="space-y-4">
            {ticketError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{ticketError}</span>
              </div>
            )}

            <div>
              <label htmlFor="help-ticket-dept" className="block text-xs font-bold text-[#15191D] mb-1.5">
                Setor responsável *
              </label>
              <select
                id="help-ticket-dept"
                value={ticketDepartment}
                onChange={(e) => setTicketDepartment(e.target.value as Department)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-[#15191D] focus:border-[#080B0D] focus:outline-none focus:ring-2 focus:ring-[#FFD400]/60"
              >
                {VALID_DEPARTMENTS.map((dept) => (
                  <option key={dept.value} value={dept.value}>
                    {dept.label} — {dept.hint}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-bold text-[#15191D] mb-1.5">Prioridade *</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PRIORITIES.map((p) => {
                  const active = ticketPriority === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setTicketPriority(p.value)}
                      aria-pressed={active}
                      className={`h-9 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'border-[#080B0D] bg-[#080B0D] text-[#FFD400]'
                          : `${p.tone} hover:border-slate-400`
                      }`}
                    >
                      {p.value}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="help-ticket-subject" className="text-xs font-bold text-[#15191D]">
                  Assunto *
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {ticketSubject.length}/200
                </span>
              </div>
              <input
                id="help-ticket-subject"
                type="text"
                maxLength={200}
                required
                value={ticketSubject}
                onChange={(e) => {
                  setTicketSubject(e.target.value);
                  if (ticketError) setTicketError(null);
                }}
                placeholder="Ex: Ajuste de acesso ao sistema ou dúvida sobre folha"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-[#15191D] focus:border-[#080B0D] focus:outline-none focus:ring-2 focus:ring-[#FFD400]/60"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="help-ticket-desc" className="text-xs font-bold text-[#15191D]">
                  Descrição *
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {ticketDescription.length}/3000
                </span>
              </div>
              <textarea
                id="help-ticket-desc"
                rows={4}
                maxLength={3000}
                required
                value={ticketDescription}
                onChange={(e) => {
                  setTicketDescription(e.target.value);
                  if (ticketError) setTicketError(null);
                }}
                placeholder="Detalhe o que aconteceu ou o que você precisa para agilizar o atendimento..."
                className="w-full p-3 rounded-xl border border-slate-300 bg-white text-sm text-[#15191D] focus:border-[#080B0D] focus:outline-none focus:ring-2 focus:ring-[#FFD400]/60 resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                <Clock3 className="w-3.5 h-3.5 text-slate-400" />
                Prazo padrão: 48 horas
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseTicketModal}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingTicket}
                  className="px-5 py-2.5 rounded-xl bg-[#FFD400] hover:bg-[#f2c900] disabled:opacity-50 text-xs font-extrabold text-[#080B0D] cursor-pointer"
                >
                  Enviar chamado
                </button>
              </div>
            </div>
          </form>
        )}
      </CorporateModal>

      {/* MODAL 2: MEUS CHAMADOS */}
      <CorporateModal
        isOpen={isMyTicketsOpen}
        onClose={() => setIsMyTicketsOpen(false)}
        title="Meus chamados"
        subtitle="Acompanhamento de protocolos registrados por você"
        icon={<ClipboardList className="w-5 h-5" />}
        maxWidth="3xl"
        headerRight={
          canAccessRequests && (
            <button
              type="button"
              onClick={() => void loadMyTickets()}
              disabled={isLoadingTickets}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Atualizar lista de chamados"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTickets ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
          )
        }
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              Prazo padrão de atendimento: 48 horas
            </span>
            <div className="flex items-center gap-2">
              {canAccessRequests && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMyTicketsOpen(false);
                    onNavigate('solicitacoes');
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#15191D] cursor-pointer"
                >
                  Abrir Central de Solicitações
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsMyTicketsOpen(false);
                  handleOpenCreateTicket();
                }}
                className="px-4 py-2 rounded-xl bg-[#FFD400] hover:bg-[#f2c900] text-xs font-extrabold text-[#080B0D] cursor-pointer"
              >
                Abrir chamado
              </button>
            </div>
          </div>
        }
      >
        {!canAccessRequests ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
            <p className="font-bold text-sm">Módulo de solicitações não habilitado neste perfil</p>
            <p>
              Para acompanhar ou solicitar atendimento, entre em contato com TI ({SUPPORT_PHONE}) ou
              RH ({RH_EMAIL}).
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Search & Status filter */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={ticketsSearch}
                  onChange={(e) => setTicketsSearch(e.target.value)}
                  placeholder="Filtrar por protocolo, assunto ou setor..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-[#F3F5F7] text-xs text-[#15191D] focus:bg-white focus:border-[#080B0D] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['Todos', 'Abertos', 'Concluídos'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTicketsFilter(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      ticketsFilter === tab
                        ? 'bg-[#080B0D] text-[#FFD400]'
                        : 'bg-[#F3F5F7] text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {/* States: Loading / Error / Empty / List */}
            {isLoadingTickets && myTickets.length === 0 ? (
              <div className="space-y-2.5" aria-busy="true">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-16 rounded-xl border border-slate-200 bg-slate-100/70 animate-pulse"
                  />
                ))}
              </div>
            ) : ticketsError ? (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-red-900">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ticketsError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadMyTickets()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-bold text-red-900 hover:bg-red-100/60 cursor-pointer shrink-0"
                >
                  Tentar novamente
                </button>
              </div>
            ) : filteredMyTickets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-[#F3F5F7]/70 p-6 text-center space-y-2">
                <p className="text-sm font-bold text-[#15191D]">
                  {myTickets.length === 0
                    ? 'Você ainda não possui chamados registrados'
                    : 'Nenhum chamado encontrado para o filtro aplicado'}
                </p>
                <p className="text-xs text-slate-600">
                  Quando abrir uma solicitação, o protocolo e o prazo aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[52dvh] overflow-y-auto pr-0.5">
                {filteredMyTickets.map((ticket) => {
                  const sla = getSlaSummary(ticket);
                  const expanded = expandedTicketId === ticket.id;
                  return (
                    <div
                      key={ticket.id}
                      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                    >
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpandedTicketId(expanded ? null : ticket.id)}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-[#F3F5F7]/70 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-[#15191D] tabular-nums">
                              {ticket.protocol}
                            </span>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${getStatusAccent(
                                ticket.status
                              )}`}
                            >
                              {ticket.status}
                            </span>
                            <span className={`text-[11px] font-semibold ${sla.toneClass}`}>
                              {sla.text}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-[#15191D] truncate">
                            {ticket.subject}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {ticket.targetDepartment} · Prioridade {ticket.priority} · Aberto em{' '}
                            {formatDateTime(ticket.createdAtIso)}
                          </p>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 mt-1 transition-transform duration-150 ${
                            expanded ? 'rotate-180 text-[#080B0D]' : ''
                          }`}
                        />
                      </button>

                      {expanded && (
                        <div className="px-3.5 pb-3.5 pt-2 bg-[#F8FAFC] border-t border-slate-100 space-y-2.5 text-xs">
                          <p className="text-slate-700 whitespace-pre-line leading-relaxed">
                            {ticket.description}
                          </p>
                          {ticket.assignedToName && (
                            <p className="text-[11px] text-slate-600">
                              <span className="font-semibold">Responsável:</span>{' '}
                              {ticket.assignedToName}
                            </p>
                          )}
                          {ticket.history && ticket.history.length > 0 && (
                            <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
                              <span className="text-[11px] font-bold text-slate-500">
                                Histórico recente
                              </span>
                              {ticket.history.slice(-3).map((entry) => (
                                <div
                                  key={entry.id}
                                  className="text-[11px] text-slate-700 flex flex-wrap justify-between gap-2"
                                >
                                  <span>
                                    <strong>{entry.action}</strong> — {entry.actorName}
                                    {entry.note ? `: ${entry.note}` : ''}
                                  </span>
                                  <span className="text-slate-400 tabular-nums">
                                    {formatDateTime(entry.timestamp)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                            {confirmDeleteTicketId === ticket.id ? (
                              <div className="w-full rounded-xl border border-red-200 bg-red-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-900">
                                <span>
                                  Confirmar exclusão permanente do chamado <strong>{ticket.protocol}</strong>?
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={deletingTicketId === ticket.id}
                                    onClick={() => setConfirmDeleteTicketId(null)}
                                    className="px-2.5 py-1 rounded-lg border border-red-200 bg-white font-bold text-slate-700 cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingTicketId === ticket.id}
                                    onClick={() => void handleDeleteTicket(ticket)}
                                    className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
                                  >
                                    {deletingTicketId === ticket.id ? 'Excluindo...' : 'Confirmar Exclusão'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTicketId(ticket.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir solicitação</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CorporateModal>
    </div>
  );
};
