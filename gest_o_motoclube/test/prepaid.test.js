const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isCompetenciaPrepaid,
  countPrepaidMonthsRemaining,
  summarizePrepaidPayments,
  countOverdueMonths,
} = require('../system-core.js');

test('conta meses em atraso ignorando pagos, cancelados, antecipados e o mes atual', () => {
  const member = { id: 'm-1', pagoAte: '2026-06' };
  const pending = (competencia) => ({ memberId: 'm-1', competencia, status: 'Pendente', tipo: 'cobranca' });
  const payments = [
    pending('2026-05'), pending('2026-06'), pending('2026-07'), pending('2026-08'),
    pending('2026-09'), { ...pending('2026-04'), status: 'Cancelado' },
    pending('2026-10'), { memberId: 'm-2', competencia: '2026-03', status: 'Pendente' },
    { ...pending('2026-08'), id: 'x', status: 'Pago' },
  ];
  assert.equal(countOverdueMonths(payments, member, '2026-10'), 2);
  assert.equal(countOverdueMonths(payments, { id: 'm-1' }, '2026-10'), 4);
});

test('competencia coberta ate pagoAte nao e cobrada', () => {
  const member = { pagoAte: '2026-12' };
  assert.equal(isCompetenciaPrepaid(member, '2026-10'), true);
  assert.equal(isCompetenciaPrepaid(member, '2026-12'), true);
  assert.equal(isCompetenciaPrepaid(member, '2027-01'), false);
  assert.equal(isCompetenciaPrepaid({}, '2026-10'), false);
});

test('conta meses antecipados restantes a partir da competencia atual', () => {
  assert.equal(countPrepaidMonthsRemaining({ pagoAte: '2026-12' }, '2026-10'), 3);
  assert.equal(countPrepaidMonthsRemaining({ pagoAte: '2026-09' }, '2026-10'), 0);
  assert.equal(countPrepaidMonthsRemaining({}, '2026-10'), 0);
});

test('resume mensalidades antecipadas sem juntar competencias nao consecutivas', () => {
  const summaries = summarizePrepaidPayments([
    { id: 'p-1', memberId: 'm-1', competencia: '2026-10', data: '2026-09-20', status: 'Pago', observacao: 'Mensalidade antecipada' },
    { id: 'p-2', memberId: 'm-1', competencia: '2026-11', data: '2026-09-20', status: 'Pago', observacao: 'Mensalidade antecipada' },
    { id: 'p-3', memberId: 'm-1', competencia: '2027-01', data: '2026-09-20', status: 'Pago', observacao: 'Mensalidade antecipada' },
    { id: 'p-4', memberId: 'm-1', competencia: '2026-12', data: '2026-09-20', status: 'Cancelado', observacao: 'Mensalidade antecipada' },
    { id: 'p-5', memberId: 'm-1', competencia: '2026-12', data: '2026-09-20', status: 'Pago', observacao: 'Mensalidade regular' },
  ]);

  assert.deepEqual(summaries, [{
    memberId: 'm-1',
    paymentDate: '2026-09-20',
    paymentIds: ['p-1', 'p-2', 'p-3'],
    count: 3,
    ranges: [
      { start: '2026-10', end: '2026-11' },
      { start: '2027-01', end: '2027-01' },
    ],
  }]);
});
