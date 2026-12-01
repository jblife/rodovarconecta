/** Respostas rápidas para conversa entre colegas, agrupadas por situação. */
export const QUICK_REPLY_GROUPS: { title: string; items: string[] }[] = [
  {
    title: 'Saudação',
    items: ['Bom dia! Tudo bem?', 'Boa tarde! Você tem um minuto?', 'Oi! Posso tirar uma dúvida rápida?'],
  },
  {
    title: 'Confirmar',
    items: [
      'Recebido, obrigado!',
      'Combinado! Vou verificar e te retorno ainda hoje.',
      'Feito! Já está atualizado no sistema.',
      'Pode confirmar, por favor?',
    ],
  },
  {
    title: 'Pedir',
    items: [
      'Consegue me enviar esse documento, por favor?',
      'Preciso da sua aprovação para seguir com isso.',
      'Pode me ligar quando tiver um tempinho?',
      'Podemos alinhar isso em uma reunião rápida?',
    ],
  },
  {
    title: 'Disponibilidade',
    items: [
      'Estou em reunião, te respondo em seguida.',
      'Saí para o almoço, retorno às 13h.',
      'Estou fora hoje; amanhã cedo vejo isso.',
    ],
  },
  {
    title: 'Agradecer',
    items: ['Muito obrigado pela ajuda!', 'Valeu, ótimo trabalho!'],
  },
];
