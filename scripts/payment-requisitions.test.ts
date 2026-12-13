import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthenticationCode,
  canProcessPaymentRequisitions,
  canSeePaymentRequisition,
  canViewAllPaymentRequisitions,
  parseValueToCents,
} from '../src/server/routes/paymentRequisitionRoutes';
import { buildLocationMapUrl } from '../src/lib/locationMap';
import { QUICK_REPLY_GROUPS } from '../src/lib/chatQuickReplies';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Requisições: Financeiro e Administrador operam; Diretoria só acompanha; demais veem as próprias', () => {
  const fin = u({ id: 'f', accessProfile: 'FINANCEIRO', department: 'Financeiro', roleTitle: 'Analista', permissoesPaginas: ['financeiro'] });
  const dir = u({ id: 'd', accessLevel: 'DIRETORIA', accessProfile: 'DIRETORIA', department: 'Diretoria' });
  const adm = u({ id: 'a', accessLevel: 'ADMINISTRADOR', department: 'Administrativo' });
  const ope = u({ id: 'o', accessProfile: 'MONITORAMENTO', department: 'Operacional' });
  assert.equal(canProcessPaymentRequisitions(fin), true);
  assert.equal(canProcessPaymentRequisitions(dir), false);
  assert.equal(canProcessPaymentRequisitions(adm), true); // regra 12/12: Administrador e Financeiro pagam
  assert.equal(canProcessPaymentRequisitions(ope), false);
  assert.equal(canViewAllPaymentRequisitions(dir), true);
  assert.equal(canViewAllPaymentRequisitions(adm), true);
  assert.equal(canViewAllPaymentRequisitions(ope), false);
  assert.equal(canSeePaymentRequisition(ope, { solicitante: { id: 'o', name: 'o' } }), true, 'vê a própria');
  assert.equal(canSeePaymentRequisition(ope, { solicitante: { id: 'z', name: 'z' } }), false, 'não vê a dos outros');
  assert.equal(canViewAllPaymentRequisitions(u({ accessLevel: 'DIRETORIA', active: false })), false, 'conta inativa');
});

test('Requisições: valores em centavos aceitam formatos brasileiros', () => {
  assert.equal(parseValueToCents(15000), 15000);
  assert.equal(parseValueToCents('1.234,56'), 123456);
  assert.equal(parseValueToCents('R$ 10.000,00'), 1000000);
  assert.equal(parseValueToCents('250'), 25000);
  assert.equal(parseValueToCents('99.90'), 9990);
  assert.equal(parseValueToCents(''), 0);
});

test('Requisições: código de autenticação é estável e muda com o valor', () => {
  const a = buildAuthenticationCode('preq-1', '2026-11-29T12:00:00.000Z', 10000);
  assert.match(a, /^[0-9A-F]{4}(-[0-9A-F]{4}){4}$/);
  assert.equal(a, buildAuthenticationCode('preq-1', '2026-11-29T12:00:00.000Z', 10000));
  assert.notEqual(a, buildAuthenticationCode('preq-1', '2026-11-29T12:00:00.000Z', 10001));
});

test('Abrir no mapa: usa o link colado ou pesquisa o texto', () => {
  assert.equal(buildLocationMapUrl(''), null);
  assert.equal(buildLocationMapUrl(undefined), null);
  assert.equal(buildLocationMapUrl('Veja https://maps.app.goo.gl/abc123 agora'), 'https://maps.app.goo.gl/abc123');
  assert.equal(buildLocationMapUrl('javascript:alert(1)')?.startsWith('https://www.google.com/maps/search/'), true);
  assert.equal(
    buildLocationMapUrl('Feira de Santana - BA'),
    'https://www.google.com/maps/search/?api=1&query=Feira%20de%20Santana%20-%20BA'
  );
});

test('Chat: respostas rápidas são para colegas (sem foco só em frete)', () => {
  const all = QUICK_REPLY_GROUPS.flatMap((g) => g.items);
  assert.ok(QUICK_REPLY_GROUPS.length >= 4);
  assert.ok(all.some((t) => /reunião/i.test(t)));
  assert.ok(!all.some((t) => /motorista a caminho/i.test(t)));
});

test('Requisições: Comercial e Expedição não registram; a empresa precisa ser do grupo', async () => {
  const { canCreatePaymentRequisition } = await import('../src/lib/permissions');
  const { carrierGroupCanonical } = await import('../src/server/routes/carrierGroupsRoutes');
  assert.equal(canCreatePaymentRequisition(u({ accessProfile: 'COMERCIAL', department: 'Comercial' }) as any), false);
  assert.equal(canCreatePaymentRequisition(u({ accessProfile: 'EXPEDICAO', department: 'Expedição' }) as any), false);
  assert.equal(canCreatePaymentRequisition(u({ accessProfile: 'MONITORAMENTO', department: 'Monitoramento' }) as any), true);
  assert.equal(canCreatePaymentRequisition(u({ accessProfile: 'FINANCEIRO', department: 'Financeiro' }) as any), true);
  assert.equal(canCreatePaymentRequisition(u({ accessLevel: 'ADMINISTRADOR' }) as any), true);
  assert.equal(carrierGroupCanonical('rck flux log ltda'), 'RCK FLUX LOG LTDA');
  assert.equal(carrierGroupCanonical('VL TRANSPORTES'), 'VL TRANSPORTES');
  assert.equal(carrierGroupCanonical('Empresa Inventada'), null);
});
