import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CODE128_PATTERNS, code128Values, code128Modules, code128Svg } from '../src/lib/code128';
import { buildThermalLabelHtml, labelCount, destinoFontPt } from '../src/lib/thermalLabel';
import { parseYouTubeId, sanitizeAbertura, sanitizeVideo, shouldShowOpening, aberturaDias } from '../src/lib/muralOpening';
import { AuditTrail, summarize, hintFor, moduleOf } from '../src/server/auditTrail';
import { buildStorageReport } from '../src/server/storageUsage';
import { videoKind } from '../src/server/muralVideos';

test('Code 128: tabela correta e dígito verificador', () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  CODE128_PATTERNS.slice(0, 106).forEach((p, i) => assert.equal([...p].reduce((n, c) => n + Number(c), 0), 11, `símbolo ${i}`));
  assert.equal([...CODE128_PATTERNS[106]].reduce((n, c) => n + Number(c), 0), 13);
  // "PJJ123C": 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879 → 879 mod 103 = 55
  const v = code128Values('PJJ123C');
  assert.equal(v[0], 104);
  assert.equal(v[v.length - 2], 55);
  assert.equal(v[v.length - 1], 106);
  const mods = code128Modules('SSA-1');
  assert.equal(mods.length, 20 + 11 * (1 + 5 + 1) + 13);
  assert.ok(code128Svg('SSA-261204-0002').startsWith('<svg'));
});

test('Etiqueta térmica 100×150 mm: tamanho da página, cópias e texto escapado', () => {
  const v = { codigo: 'SSA-261204-0002', cliente: '<b>Petro</b>', destino: 'Maceió - AL', origem: 'Simões Filho - BA', quantidade: 22, pesoKg: 18400, endereco: 'TRF-01', unidadeNome: 'Unidade Salvador - BA' };
  const html = buildThermalLabelHtml(v, { copias: 'uma' });
  assert.ok(html.includes('@page{size:100mm 150mm;margin:0}'));
  assert.ok(html.includes('&lt;b&gt;Petro&lt;/b&gt;'));
  assert.equal((html.match(/<section class="lbl">/g) || []).length, 1);
  assert.equal(labelCount(v, { copias: 'todas' }), 22);
  const all = buildThermalLabelHtml(v, { copias: 'todas' });
  assert.equal((all.match(/<section class="lbl">/g) || []).length, 22);
  assert.ok(all.includes('22/22'));
  assert.ok(destinoFontPt('MACEIÓ - AL') > destinoFontPt('SÃO JOSÉ DOS CAMPOS - SP'));
});

test('Comunicado de abertura: links do YouTube, período e frequência', () => {
  assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://evil.com/watch?v=dQw4w9WgXcQ'), null);
  assert.deepEqual(sanitizeVideo({ tipo: 'YOUTUBE', url: 'https://youtu.be/dQw4w9WgXcQ' }), { tipo: 'YOUTUBE', youtubeId: 'dQw4w9WgXcQ' });
  assert.equal(sanitizeVideo({ tipo: 'MP4', videoId: '../../etc' }), undefined);
  const now = new Date('2026-12-06T12:00:00Z');
  const ab = sanitizeAbertura({ ativo: true, modo: 'DIARIO', inicioIso: '2026-12-06T10:00:00Z', fimIso: '2026-12-09T10:00:00Z' }, now)!;
  assert.equal(aberturaDias(ab), 3);
  assert.equal(shouldShowOpening(ab, undefined, now), true);
  assert.equal(shouldShowOpening(ab, '2026-12-06T11:00:00Z', now), false); // já viu hoje
  assert.equal(shouldShowOpening(ab, '2026-12-05T11:00:00Z', now), true); // viu ontem
  assert.equal(shouldShowOpening(ab, undefined, new Date('2026-12-10T00:00:00Z')), false); // fora do período
  const once = sanitizeAbertura({ ativo: true, modo: 'UMA_VEZ', inicioIso: '2026-12-06T10:00:00Z' }, now)!;
  assert.equal(aberturaDias(once), 7);
  assert.equal(shouldShowOpening(once, '2026-12-01T00:00:00Z', now), false);
  assert.equal(sanitizeAbertura({ ativo: false }), undefined);
});

test('Auditoria: resumo, dica e alerta automático de erro repetido', () => {
  const alerts: any[] = [];
  const t = new AuditTrail(false, (a) => alerts.push(a));
  t.record({ origem: 'SERVIDOR', metodo: 'POST', rota: '/fretes', modulo: 'Fretes', acao: 'Registrou', status: 201, ok: true, ms: 30, usuarioId: 'u1', usuarioNome: 'Ana' });
  for (let i = 0; i < 3; i++) t.record({ origem: 'SERVIDOR', metodo: 'POST', rota: '/centro-logistico/saida', modulo: 'Centro Logístico', acao: 'Registrou', status: 500, ok: false, ms: 12, usuarioId: 'u2', usuarioNome: 'Bia', erro: 'Falha interna' });
  const s = summarize(t.events);
  assert.equal(s.total, 4);
  assert.equal(s.erros, 3);
  assert.equal(s.taxaAcerto, 25);
  assert.equal(s.pessoas, 2);
  assert.equal(s.problemas[0].contagem, 3);
  assert.equal(alerts.length, 1, 'um alerta, sem repetir');
  t.record({ origem: 'SERVIDOR', metodo: 'POST', rota: '/centro-logistico/saida', modulo: 'Centro Logístico', acao: 'Registrou', status: 500, ok: false, ms: 12, erro: 'Falha interna' });
  assert.equal(alerts.length, 1);
  assert.equal(t.alerts[0].contagem, 4);
  assert.ok(t.resolve(t.alerts[0].id, 'Admin'));
  assert.match(hintFor(403), /permiss/i);
  assert.equal(moduleOf('/centro-logistico/saida'), 'Centro Logístico');
});

test('Armazenamento: soma por área e maiores arquivos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdv-storage-'));
  const data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'freights-store'), { recursive: true });
  fs.mkdirSync(path.join(data, 'mural-videos'), { recursive: true });
  fs.writeFileSync(path.join(data, 'rodovar-server-db.json'), 'x'.repeat(1000));
  fs.writeFileSync(path.join(data, 'freights-store', 'a.json'), 'x'.repeat(300));
  fs.writeFileSync(path.join(data, 'mural-videos', 'v.mp4'), 'x'.repeat(5000));
  const r = buildStorageReport({ data, uploads: path.join(dir, 'up'), backups: path.join(dir, 'bk') });
  assert.equal(r.totalBytes, 6300);
  assert.equal(r.categorias[0].id, 'mural');
  assert.equal(r.categorias.find((c) => c.id === 'banco')?.bytes, 1000);
  assert.equal(r.maiores[0].bytes, 5000);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Vídeo do Mural: reconhece MP4 e WebM pela assinatura', () => {
  assert.equal(videoKind(Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])), 'mp4');
  assert.equal(videoKind(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])), 'webm');
  assert.equal(videoKind(Buffer.from('%PDF-1.7 xxxxxx')), null);
});
