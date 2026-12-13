// Figurinhas e emojis de transporte da RODOVAR para o chat.
// A figurinha viaja como texto curto "[[fig:id]]" e cada navegador desenha a animação (leve, sem GIF externo).
export type StickerDef = { id: string; label: string; emoji: string };

export const RODOVAR_STICKERS: StickerDef[] = [
  { id: 'caminho', label: 'Carga a caminho!', emoji: '🚚' },
  { id: 'coletado', label: 'Coletado!', emoji: '📦' },
  { id: 'entregue', label: 'Entregue!', emoji: '✅' },
  { id: 'canhoto', label: 'Canhoto OK', emoji: '🧾' },
  { id: 'pago', label: 'Pagamento feito', emoji: '💰' },
  { id: 'atraso', label: 'Vai atrasar…', emoji: '⏰' },
  { id: 'abastecendo', label: 'Abastecendo', emoji: '⛽' },
  { id: 'chuva', label: 'Chuva na estrada', emoji: '🌧️' },
  { id: 'sem-sinal', label: 'Sem sinal…', emoji: '📵' },
  { id: 'fiscalizacao', label: 'Parado na fiscalização', emoji: '🛑' },
  { id: 'bom-dia', label: 'Bom dia, estrada!', emoji: '🌅' },
  { id: 'rodovinho-joia', label: 'Tamo junto!', emoji: '🛞' },
  { id: 'rodovinho-valeu', label: 'Valeu, equipe!', emoji: '🛞' },
  { id: 'rodovinho-bora', label: 'Bora rodar!', emoji: '🛞' },
];

const BY_ID = new Map(RODOVAR_STICKERS.map((s) => [s.id, s]));
const STICKER_RE = /^\[\[fig:([a-z0-9-]{2,30})\]\]$/;

export const stickerToken = (id: string) => `[[fig:${id}]]`;

/** Figurinha da mensagem (só quando a mensagem é exatamente uma figurinha conhecida). */
export function stickerOf(text: string | undefined | null): StickerDef | null {
  const m = STICKER_RE.exec(String(text || '').trim());
  return (m && BY_ID.get(m[1])) || null;
}

/** Texto para avisos e prévias: "🚚 Figurinha: Carga a caminho!" no lugar do código. */
export function stickerPreview(text: string): string {
  const s = stickerOf(text);
  return s ? `${s.emoji} Figurinha: ${s.label}` : text;
}

export const TRANSPORT_EMOJIS: { title: string; items: string[] }[] = [
  { title: 'Estrada', items: ['🚚', '🚛', '🛻', '🚐', '🏍️', '🛣️', '🛞', '⛽', '🚦', '🚧', '🛑', '🗺️', '📍', '🧭', '🏁', '🌉'] },
  { title: 'Carga e documentos', items: ['📦', '🏗️', '🏭', '🏬', '🧾', '📄', '🖊️', '📸', '🔐', '⚖️', '📋', '✅', '❌', '⚠️', '🔁', '🕒'] },
  { title: 'Equipe', items: ['👍', '🤝', '👏', '🙏', '💪', '🙌', '😄', '😅', '😎', '🤔', '😬', '🔥', '⭐', '🎯', '💰', '☕'] },
  { title: 'Tempo', items: ['☀️', '🌅', '🌧️', '⛈️', '🌫️', '🌙', '❄️', '🌡️'] },
];
