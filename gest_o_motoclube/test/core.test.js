const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeDbSnapshot,
  isAdminPatent,
  validateMemberPayload,
  validatePaymentPayload,
  isStrongPassword,
  getAccessProfile,
  validateMemberRegistration,
  validatePaymentRegistration,
  hasPaidMonthlyPayment,
  offsetCompetencia,
  validatePubProduct,
  validatePubSale,
  calculatePubDailyExpected,
  calculatePubCashDifference,
  calculateMonthlyDashboardReceipts,
} = require('../system-core.js');
const publicSystemCore = require('../public/system-core.js');

test('exige senha com oito caracteres, letras, números e caractere especial', () => {
  assert.equal(isStrongPassword('Moto#2026'), true);
  assert.equal(isStrongPassword('ábc123!x'), true);
  assert.equal(isStrongPassword('M0!abc'), false);
  assert.equal(isStrongPassword('abcdefgh!'), false);
  assert.equal(isStrongPassword('Abcdefg1'), false);
});

test('reconhece mensalidade paga e calcula competências antecipadas', () => {
  const payments = [
    { memberId: 'm-1', competencia: '2026-10', status: 'Pago' },
    { memberId: 'm-1', competencia: '2026-11', status: 'Pendente' },
  ];

  assert.equal(hasPaidMonthlyPayment(payments, 'm-1', '2026-10'), true);
  assert.equal(hasPaidMonthlyPayment(payments, 'm-1', '2026-11'), false);
  assert.equal(hasPaidMonthlyPayment(payments, 'm-2', '2026-10'), false);
  assert.equal(offsetCompetencia('2026-11', 2), '2027-01');
  assert.equal(offsetCompetencia('2026-02', 0), '2026-02');
  assert.equal(offsetCompetencia('2026-13', 1), '');
  assert.equal(publicSystemCore.hasPaidMonthlyPayment(payments, 'm-1', '2026-10'), true);
  assert.equal(publicSystemCore.offsetCompetencia('2026-11', 2), '2027-01');
});

test('normaliza snapshot incompleto e mantém arrays consistentes', () => {
  const normalized = normalizeDbSnapshot({
    members: null,
    payments: { bad: true },
    settings: { pixKey: 'abc' }
  });

  assert.ok(Array.isArray(normalized.members));
  assert.ok(Array.isArray(normalized.payments));
  assert.ok(Array.isArray(normalized.meetings));
  assert.ok(Array.isArray(normalized.pubProducts));
  assert.ok(Array.isArray(normalized.pubCashClosings));
  assert.deepEqual(normalized.settings.pixKey, 'abc');
});

test('valida membro com dados mínimos obrigatórios', () => {
  const result = validateMemberPayload({ nome: 'José', cpf: '12345678909', status: 'Ativo' });
  assert.equal(result.ok, true);
});

test('rejeita pagamento sem membro ou valor válido', () => {
  const invalid = validatePaymentPayload({ memberId: '', valor: '0' });
  const invalid2 = validatePaymentPayload({ memberId: 'm-1', valor: '-5' });

  assert.equal(invalid.ok, false);
  assert.equal(invalid2.ok, false);
});

test('admin e membro comum têm perfis de acesso distintos', () => {
  const admin = getAccessProfile({
    currentUser: { role: 'admin', memberId: '' },
    members: [{ id: 'm-1', patente: 'ADM' }],
  });

  const member = getAccessProfile({
    currentUser: { role: 'user', memberId: 'm-2' },
    members: [{ id: 'm-2', patente: 'MCS' }],
  });

  assert.equal(admin.canManageAgenda, true);
  assert.equal(admin.canManageFinance, true);
  assert.equal(member.canManageAgenda, false);
  assert.equal(member.canManageFinance, false);
  assert.equal(member.canEditOwnMember, true);
});

test('FIN, CRM e CTR recebem o perfil padrão de administrador', () => {
  for (const patent of ['FIN', 'CRM', 'CTR']) {
    assert.equal(isAdminPatent(patent), true);
    assert.equal(isAdminPatent(` ${patent.toLowerCase()} `), true);
  }
  assert.equal(isAdminPatent('NOMAD'), false);
});

test('public system core exposes PUB product validation used by the browser app', () => {
  assert.equal(publicSystemCore.isAdminPatent('FIN'), true);
  assert.deepEqual(
    publicSystemCore.validatePubProduct({ name: 'Água', price: '3.5', stock: '4', active: true }),
    { ok: true, data: { name: 'Água', price: 3.5, stock: 4, active: true } },
  );
});

test('valida cadastro de membro e pagamento de forma centralizada', () => {
  const duplicateMemberError = validateMemberRegistration({
    id: 'm-2',
    nome: 'Maria',
    codinome: 'Maria',
    cpf: '12345678909',
    patente: 'MCS',
  }, {
    members: [{ id: 'm-1', cpf: '12345678909' }],
  });

  const validMember = validateMemberRegistration({
    id: 'm-2',
    nome: 'Maria',
    codinome: 'Maria',
    cpf: '98765432100',
    patente: 'MCS',
  }, {
    members: [{ id: 'm-1', cpf: '12345678909' }],
  });

  const invalidPayment = validatePaymentRegistration({ memberId: '', valor: 0, competencia: '2024-09' });
  const validPayment = validatePaymentRegistration({ memberId: 'm-2', valor: 120, competencia: '2024-09' });

  assert.equal(duplicateMemberError.ok, false);
  assert.equal(validMember.ok, true);
  assert.equal(invalidPayment.ok, false);
  assert.equal(validPayment.ok, true);
});

test('impede membro comum de alterar o apelido', () => {
  const result = validateMemberRegistration({
    id: 'm-1',
    nome: 'Maria',
    codinome: 'Novo apelido',
    originalCodinome: 'Apelido atual',
    cpf: '98765432100',
    patente: 'MCS',
    originalPatente: 'MCS',
  }, {
    members: [{ id: 'm-1', cpf: '98765432100' }],
    existingId: 'm-1',
    isEditingOwnMember: true,
  });

  assert.equal(result.ok, false);
  assert.equal(result.error, 'Usuario comum nao pode alterar o apelido.');
});

test('valida produto PUB e impede preço, estoque ou nome duplicado inválidos', () => {
  const products = [{ id: 'p-1', name: 'Refrigerante' }];
  assert.equal(validatePubProduct({ name: ' Água ', price: '4.5', stock: '8', active: true }, { products }).ok, true);
  assert.equal(validatePubProduct({ name: 'Refrigerante', price: '4.5', stock: '8' }, { products }).ok, false);
  assert.equal(validatePubProduct({ name: 'Água', price: '0', stock: '8' }).ok, false);
  assert.equal(validatePubProduct({ name: 'Água', price: '4.5', stock: '1.5' }).ok, false);
});

test('valida itens e calcula total de venda PUB em centavos', () => {
  const sale = {
    data: '2026-10-11',
    paymentMethod: 'Pix',
    items: [
      { name: 'Água', quantity: 2, unitPrice: 3.25 },
      { name: 'Salgado', quantity: 1, unitPrice: 5.5 },
    ],
  };
  const valid = validatePubSale(sale);
  assert.equal(valid.ok, true);
  assert.equal(valid.data.valor, 12);
  assert.equal(validatePubSale({ ...sale, data: '2026-02-30' }).ok, false);
  assert.equal(validatePubSale({ ...sale, items: [] }).ok, false);
  assert.equal(validatePubSale({ ...sale, items: [{ name: 'Água', quantity: 0, unitPrice: 3 }] }).ok, false);
});

test('fecha totais PUB excluindo canceladas e separando formas de pagamento', () => {
  const totals = calculatePubDailyExpected([
    { tipo: 'Pub', data: '2026-10-11', valor: 20, paymentMethod: 'Dinheiro' },
    { tipo: 'Pub', data: '2026-10-11', valor: 12, paymentMethod: 'Pix' },
    { tipo: 'Pub', data: '2026-10-11', valor: 7, paymentMethod: 'Fiado' },
    { tipo: 'Pub', data: '2026-10-11', valor: 50, paymentMethod: 'Dinheiro', cancelledAt: '2026-10-11T20:00:00Z' },
    { tipo: 'Pub', data: '2026-10-10', valor: 100, paymentMethod: 'Pix' },
    { tipo: 'Grife', data: '2026-10-11', valor: 99, paymentMethod: 'Pix' },
    { tipo: 'Pub', data: '2026-10-11', valor: 4 },
  ], '2026-10-11');
  assert.deepEqual(totals, {
    Dinheiro: 20,
    Pix: 12,
    'Cartão': 0,
    Fiado: 7,
    'Não informado': 4,
  });
  assert.deepEqual(calculatePubCashDifference(totals, { Dinheiro: 19, Pix: 12, 'Cartão': 1 }), {
    byMethod: { Dinheiro: -1, Pix: 0, 'Cartão': 1 },
    total: 0,
  });
});

test('resume receitas mensais do painel por mensalidade, Grife e PUB', () => {
  const totals = calculateMonthlyDashboardReceipts([
    { competencia: '2026-10', status: 'Pago', valor: 80 },
    { competencia: '2026-10', data: '2026-10-05', status: 'Pago', valor: 100 },
    { competencia: '2026-10', status: 'Pendente', valor: 50 },
    { competencia: '2026-09', data: '2026-10-07', status: 'Pago', valor: 20 },
  ], [
    { tipo: 'Grife', data: '2026-10-03', status: 'Aprovado', valor: 30 },
    { tipo: 'Grife', data: '2026-10-04', status: 'Pendente', valor: 40 },
    { tipo: 'Grife', data: '2026-09-30', status: 'Entregue', valor: 90 },
    { tipo: 'Pub', data: '2026-10-05', valor: 15 },
    { tipo: 'Pub', data: '2026-10-06', valor: 25, cancelledAt: '2026-10-06T22:00:00Z' },
    { tipo: 'Outro', data: '2026-10-07', value: 5 },
  ], '2026-10');

  assert.deepEqual(totals, {
    mensalidade: 200,
    grife: 30,
    pub: 15,
    outras: 5,
    total: 250,
  });
});
