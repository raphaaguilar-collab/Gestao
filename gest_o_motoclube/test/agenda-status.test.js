const test = require('node:test');
const assert = require('node:assert/strict');

const { getAgendaMeetingStatus, syncAgendaMeetingStatuses } = require('../public/agenda-status.js');

test('marca reunião como realizada quando já passou da data e hora', () => {
  const meeting = {
    id: 'ag-1',
    titulo: 'Reunião de diretoria',
    data: '2024-01-01',
    hora: '10:00',
    local: 'Sede',
    status: 'Agendada',
  };

  const now = new Date('2024-01-01T10:30:00');

  assert.equal(getAgendaMeetingStatus(meeting, now), 'Realizada');
});

test('mantém reunião cancelada como cancelada mesmo se estiver no passado', () => {
  const meetings = [{
    id: 'ag-2',
    titulo: 'Reunião cancelada',
    data: '2024-01-01',
    hora: '10:00',
    local: 'Sede',
    status: 'Cancelada',
  }];

  const now = new Date('2024-01-01T10:30:00');
  const updated = syncAgendaMeetingStatuses(meetings, now);

  assert.equal(updated[0].status, 'Cancelada');
});
