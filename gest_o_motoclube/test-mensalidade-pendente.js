// Teste automatizado simples para badge de Mensalidade pendente
// Este teste simula a criação de um membro com mensalidade pendente e dispara o clique na badge

function simulateMensalidadePendenteClick(options = {}) {
  const delayMs = Number.isFinite(options.delayMs) ? options.delayMs : 1000;
  const win = typeof window !== 'undefined' ? window : null;
  const doc = typeof document !== 'undefined' ? document : null;
  const notify = (message) => {
    if (typeof alert === 'function') {
      alert(message);
      return;
    }
    console.log(message);
  };

  if (!win || !doc) {
    notify('Este teste deve ser executado no navegador (não em Node.js).');
    notify('Abra a aplicação no browser e carregue este script no contexto da página.');
    return;
  }

  // Cria um membro fake
  const membro = {
    id: 'm-test',
    nome: 'Teste Automático',
    codinome: 'AutoTest',
    patente: 'SD',
    status: 'Ativo',
    cidade: 'TestCity',
    estado: 'SP',
    sangue: 'O+',
    celular: '11999999999',
    email: 'teste@auto.com',
    redes: '',
  };

  // Cria um pagamento pendente para o mês atual
  const hoje = new Date();
  const competencia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  const pagamento = {
    id: 'p-test',
    memberId: membro.id,
    competencia,
    valor: 100,
    status: 'Pendente',
    data: '',
  };

  if (!win.db) {
    notify('DB não disponível');
    return;
  }

  win.db.members.push(membro);
  win.db.payments.push(pagamento);
  win.saveDb && win.saveDb();
  win.renderMembers && win.renderMembers();

  setTimeout(() => {
    const badges = doc.querySelectorAll('.badge');
    let found = false;
    badges.forEach((badge) => {
      if (badge.textContent === 'Mensalidade pendente') {
        found = true;
        badge.click();
      }
    });
    if (!found) {
      notify('Badge "Mensalidade pendente" não encontrada para teste!');
    } else {
      notify('Clique simulado na badge "Mensalidade pendente". Verifique se a aba de pagamentos foi ativada.');
    }
  }, delayMs);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { simulateMensalidadePendenteClick };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Executa o teste ao carregar no contexto do navegador
  window.addEventListener('DOMContentLoaded', simulateMensalidadePendenteClick);
}