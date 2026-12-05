// Acesso pela rede local (http://192.168.x.x, sem cadeado) não é "contexto seguro": o navegador
// desliga crypto.randomUUID e qualquer tela que gera identificador quebrava com
// "crypto.randomUUID is not a function". getRandomValues continua disponível e é seguro.
// Estes identificadores servem para evitar envio duplicado; não são senha nem sessão.
const c = globalThis.crypto as Crypto | undefined;
if (c && typeof c.randomUUID !== 'function' && typeof c.getRandomValues === 'function') {
  Object.defineProperty(c, 'randomUUID', {
    configurable: true,
    writable: true,
    value: function randomUUID(): `${string}-${string}-${string}-${string}-${string}` {
      const b = c.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40; // versão 4
      b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` as `${string}-${string}-${string}-${string}-${string}`;
    },
  });
}
export {};
