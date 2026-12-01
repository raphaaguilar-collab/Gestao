const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { simulateMensalidadePendenteClick } = require('../test-mensalidade-pendente.js');

function setupDom() {
  const dom = new JSDOM(`<!doctype html><html><body><button class="badge">Mensalidade pendente</button></body></html>`);
  global.window = dom.window;
  global.document = dom.window.document;

  const alerts = [];
  let saveDbCalls = 0;
  let renderMembersCalls = 0;
  let badgeClicked = false;

  window.db = { members: [], payments: [] };
  window.saveDb = () => {
    saveDbCalls += 1;
  };
  window.renderMembers = () => {
    renderMembersCalls += 1;
  };

  global.alert = (message) => {
    alerts.push(message);
  };

  document.querySelector('.badge').addEventListener('click', () => {
    badgeClicked = true;
  });

  return {
    alerts,
    getSaveDbCalls: () => saveDbCalls,
    getRenderMembersCalls: () => renderMembersCalls,
    isBadgeClicked: () => badgeClicked,
    cleanup: () => {
      delete global.alert;
      delete global.document;
      delete global.window;
    },
  };
}

test('simula clique na badge e registra pagamento pendente', async () => {
  const env = setupDom();

  simulateMensalidadePendenteClick({ delayMs: 0 });

  await new Promise((resolve) => setTimeout(resolve, 5));

  assert.equal(window.db.members.length, 1);
  assert.equal(window.db.payments.length, 1);
  assert.equal(env.getSaveDbCalls(), 1);
  assert.equal(env.getRenderMembersCalls(), 1);
  assert.equal(env.isBadgeClicked(), true);
  assert.match(env.alerts.join('\n'), /Clique simulado na badge/);

  env.cleanup();
});

test('informa quando a badge nao existe', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  global.window = dom.window;
  global.document = dom.window.document;

  const alerts = [];
  window.db = { members: [], payments: [] };
  global.alert = (message) => {
    alerts.push(message);
  };

  simulateMensalidadePendenteClick({ delayMs: 0 });

  await new Promise((resolve) => setTimeout(resolve, 5));

  assert.match(alerts.join('\n'), /nao encontrada para teste|não encontrada para teste/i);

  delete global.alert;
  delete global.document;
  delete global.window;
});
