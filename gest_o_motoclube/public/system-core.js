function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeDbSnapshot(snapshot = {}) {
  const next = { ...snapshot };

  next.members = asArray(next.members);
  next.meetings = asArray(next.meetings);
  next.payments = asArray(next.payments);
  next.expenses = asArray(next.expenses);
  next.sales = asArray(next.sales);
  next.grifeProdutos = asArray(next.grifeProdutos);
  next.pubProducts = asArray(next.pubProducts);
  next.pubCashClosings = asArray(next.pubCashClosings);
  next.users = asArray(next.users);
  next.settings = {
    ...(next.settings || {}),
    headquarters: asArray(next.settings?.headquarters),
    logoDataUrl: next.settings?.logoDataUrl || null,
    pixKey: next.settings?.pixKey || '',
  };

  return next;
}

function validateMemberPayload(member = {}) {
  const nome = String(member.nome || '').trim();
  const cpf = String(member.cpf || '').trim();
  const status = String(member.status || 'Ativo').trim();

  if (!nome) {
    return { ok: false, error: 'Nome do membro é obrigatório.' };
  }

  if (!cpf) {
    return { ok: false, error: 'CPF do membro é obrigatório.' };
  }

  if (status && !['Ativo', 'Inativo', 'Ex-membro'].includes(status)) {
    return { ok: false, error: 'Status do membro inválido.' };
  }

  return { ok: true, data: { ...member, nome, cpf, status } };
}

function validatePaymentPayload(payment = {}) {
  const memberId = String(payment.memberId || '').trim();
  const valor = Number(payment.valor || 0);
  const status = String(payment.status || 'Pendente').trim();

  if (!memberId) {
    return { ok: false, error: 'Membro obrigatório para pagamento.' };
  }

  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, error: 'Valor do pagamento deve ser maior que zero.' };
  }

  if (!['Pendente', 'Pago', 'Vencido', 'Cancelado'].includes(status)) {
    return { ok: false, error: 'Status do pagamento inválido.' };
  }

  return { ok: true, data: { ...payment, memberId, valor, status } };
}

function normalizePatent(value) {
  return String(value || '').trim().toUpperCase();
}

const ADMIN_PATENTS = new Set([
  'PR', 'VP', 'DDE', 'SA', 'DSE', 'ADM', 'DR', 'SD', 'ADM-R', 'ADMR', 'CME', 'DME',
  'FIN', 'CRM', 'CTR',
]);

function isAdminPatent(value) {
  return ADMIN_PATENTS.has(normalizePatent(value));
}

function isStrongPassword(password) {
  const value = String(password || '');
  return value.length >= 8
    && /\p{L}/u.test(value)
    && /\p{N}/u.test(value)
    && /[^\p{L}\p{N}]/u.test(value);
}

function getAccessProfile({ currentUser = null, members = [] } = {}) {
  const user = currentUser || {};
  const role = String(user.role || '').trim().toLowerCase();
  const memberId = String(user.memberId || '').trim();
  const linkedMember = memberId ? members.find((member) => String(member?.id || '') === memberId) : null;
  const patent = normalizePatent(linkedMember?.patente);

  const isAdmin = role === 'admin';
  const isMember = role === 'user' && !!memberId;
  const canManageMembers = isAdmin || isMember;
  const canManageAgenda = isAdmin;
  const canManageFinance = isAdmin && (!user.memberId || patent === 'ADM');
  const canManageExpenses = isAdmin && (!user.memberId || patent === 'ADM');
  const canEditOwnMember = isMember;

  return {
    isAdmin,
    isMember,
    canManageMembers,
    canManageAgenda,
    canManageFinance,
    canManageExpenses,
    canEditOwnMember,
    memberId,
    patent,
  };
}

function validateMemberRegistration(member = {}, { members = [], existingId = null, isEditingOwnMember = false } = {}) {
  const data = member || {};
  const codinome = String(data.codinome || '').trim();
  const cpf = String(data.cpf || '').trim();
  const patente = String(data.patente || '').trim();

  if (!codinome || !cpf || !patente) {
    return { ok: false, error: 'Informe Apelido, CPF e Patente para salvar o membro.' };
  }

  if (isEditingOwnMember && normalizePatent(data.patente) !== normalizePatent(data.originalPatente || '')) {
    return { ok: false, error: 'Usuario comum nao pode alterar a patente.' };
  }

  if (isEditingOwnMember && codinome !== String(data.originalCodinome || '').trim()) {
    return { ok: false, error: 'Usuario comum nao pode alterar o apelido.' };
  }

  const duplicatedCpfMember = Array.isArray(members)
    ? members.find(
        (item) => String(item?.cpf || '') === cpf && String(item?.id || '') !== String(existingId || data.id || '')
      )
    : null;

  if (duplicatedCpfMember) {
    return { ok: false, error: 'Ja existe um membro cadastrado com este CPF.' };
  }

  return { ok: true, data };
}

function validatePaymentRegistration(payment = {}) {
  const memberId = String(payment.memberId || '').trim();
  const valor = Number(payment.valor || 0);
  const competencia = String(payment.competencia || '').trim();

  if (!memberId) {
    return { ok: false, error: 'Selecione um membro para registrar a cobrança.' };
  }

  if (!competencia) {
    return { ok: false, error: 'Informe a competência da cobrança.' };
  }

  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, error: 'Informe um valor maior que zero.' };
  }

  return { ok: true, data: { ...payment, memberId, valor, competencia } };
}

function hasPaidMonthlyPayment(payments = [], memberId, competencia) {
  return payments.some((payment) =>
    String(payment?.memberId || "") === String(memberId || "")
    && String(payment?.competencia || "") === String(competencia || "")
    && (payment.status || (payment.data ? "Pago" : "Pendente")) === "Pago"
  );
}

function offsetCompetencia(competencia, months = 0) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(competencia || ""));
  if (!match || !Number.isInteger(months) || months < 0) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return "";

  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function isCompetenciaPrepaid(member, competencia) {
  const pagoAte = String(member?.pagoAte || "");
  const target = String(competencia || "");
  return /^\d{4}-\d{2}$/.test(pagoAte) && /^\d{4}-\d{2}$/.test(target) && target <= pagoAte;
}

function countPrepaidMonthsRemaining(member, fromCompetencia) {
  const pagoAte = String(member?.pagoAte || "");
  const from = /^(\d{4})-(\d{2})$/.exec(String(fromCompetencia || ""));
  const until = /^(\d{4})-(\d{2})$/.exec(pagoAte);
  if (!from || !until) return 0;
  const diff = (Number(until[1]) - Number(from[1])) * 12 + (Number(until[2]) - Number(from[2])) + 1;
  return Math.max(0, diff);
}

function countOverdueMonths(payments = [], member, currentCompetencia) {
  const memberId = String(member?.id || "");
  const overdue = new Set();
  const paid = new Set();
  for (const payment of payments) {
    if (String(payment?.memberId || "") !== memberId) continue;
    const competencia = String(payment.competencia || "");
    if (!/^\d{4}-\d{2}$/.test(competencia) || competencia >= String(currentCompetencia || "")) continue;
    const status = payment.status || (payment.data ? "Pago" : "Pendente");
    if (status === "Pago") paid.add(competencia);
    else if (status === "Pendente") overdue.add(competencia);
  }
  return [...overdue].filter((competencia) => !paid.has(competencia) && !isCompetenciaPrepaid(member, competencia)).length;
}

function summarizePrepaidPayments(payments = []) {
  const groupedPayments = new Map();
  for (const payment of payments) {
    const isPrepaid = /mensalidade antecipada/i.test(String(payment?.observacao || ""));
    const status = payment?.status || (payment?.data ? "Pago" : "Pendente");
    if (!isPrepaid || status !== "Pago") continue;

    const groupKey = `${payment.memberId}|${payment.data || payment.id}`;
    if (!groupedPayments.has(groupKey)) groupedPayments.set(groupKey, []);
    groupedPayments.get(groupKey).push(payment);
  }

  return [...groupedPayments.values()].map((entries) => {
    const competencias = [...new Set(
      entries.map((payment) => payment.competencia)
        .filter((competencia) => /^\d{4}-\d{2}$/.test(competencia || ""))
    )].sort();
    const ranges = [];

    for (const competencia of competencias) {
      const lastRange = ranges[ranges.length - 1];
      if (lastRange && offsetCompetencia(lastRange.end, 1) === competencia) {
        lastRange.end = competencia;
      } else {
        ranges.push({ start: competencia, end: competencia });
      }
    }

    return {
      memberId: entries[0].memberId,
      paymentDate: entries[0].data || "",
      paymentIds: entries.map((payment) => payment.id),
      count: competencias.length,
      ranges,
    };
  }).filter((summary) => summary.count > 0);
}

const PUB_PAYMENT_METHODS = ["Dinheiro", "Pix", "Cartão", "Fiado"];

function validatePubProduct(product = {}, { products = [], existingId = null } = {}) {
  const name = String(product.name || "").trim();
  const price = Number(product.price);
  const stock = Number(product.stock);

  if (!name) return { ok: false, error: "Informe o nome do produto." };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: "O preço deve ser maior que zero." };
  if (!Number.isInteger(stock) || stock < 0) return { ok: false, error: "O estoque deve ser um número inteiro não negativo." };
  if (products.some((item) => item.id !== existingId && String(item.name || "").trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
    return { ok: false, error: "Já existe um produto com esse nome." };
  }

  return { ok: true, data: { ...product, name, price, stock, active: Boolean(product.active) } };
}

function validatePubSale(sale = {}) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  const dateValue = String(sale.data || "");
  const dateParts = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = dateParts ? new Date(Date.UTC(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))) : null;
  if (!date || date.getUTCFullYear() !== Number(dateParts[1])
    || date.getUTCMonth() !== Number(dateParts[2]) - 1
    || date.getUTCDate() !== Number(dateParts[3])) {
    return { ok: false, error: "Informe uma data válida para a venda." };
  }
  if (!PUB_PAYMENT_METHODS.includes(sale.paymentMethod)) {
    return { ok: false, error: "Selecione uma forma de pagamento válida." };
  }
  if (!items.length) return { ok: false, error: "Adicione ao menos um item à venda." };
  if (items.some((item) => !String(item.name || "").trim()
    || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0
    || !Number.isFinite(Number(item.unitPrice)) || Number(item.unitPrice) <= 0)) {
    return { ok: false, error: "Os itens precisam ter nome, quantidade inteira e preço positivo." };
  }
  return { ok: true, data: { ...sale, items, valor: calculatePubSaleTotal(items) } };
}

function calculatePubSaleTotal(items = []) {
  return items.reduce((total, item) => total + Math.round(Number(item.unitPrice || 0) * Number(item.quantity || 0) * 100) / 100, 0);
}

function calculatePubDailyExpected(sales = [], date) {
  const totals = { Dinheiro: 0, Pix: 0, "Cartão": 0, Fiado: 0, "Não informado": 0 };
  for (const sale of sales) {
    if (sale?.tipo !== "Pub" || sale.data !== date || sale.cancelledAt) continue;
    const method = PUB_PAYMENT_METHODS.includes(sale.paymentMethod) ? sale.paymentMethod : "Não informado";
    const amount = Number(sale.valor || 0);
    if (Number.isFinite(amount)) totals[method] += amount;
  }
  return totals;
}

function calculatePubCashDifference(expected = {}, counted = {}) {
  const methods = ["Dinheiro", "Pix", "Cartão"];
  const byMethod = Object.fromEntries(methods.map((method) => [
    method,
    Number(counted[method] || 0) - Number(expected[method] || 0),
  ]));
  return {
    byMethod,
    total: methods.reduce((sum, method) => sum + byMethod[method], 0),
  };
}

function calculateMonthlyDashboardReceipts(payments = [], sales = [], month) {
  const totals = { mensalidade: 0, grife: 0, pub: 0, outras: 0 };
  for (const payment of payments) {
    const status = payment.status || (payment.data ? "Pago" : "Pendente");
    const referenceDate = payment.data || payment.competencia || "";
    if (status === "Pago" && String(referenceDate).startsWith(month)) {
      totals.mensalidade += Number(payment.valor || 0);
    }
  }
  for (const sale of sales) {
    const saleDate = String(sale.data || sale.date || "");
    if (!saleDate.startsWith(month)) continue;
    const amount = Number(sale.valor ?? sale.value) || 0;
    if (sale.tipo === "Grife") {
      if (sale.status === "Aprovado" || sale.status === "Entregue") totals.grife += amount;
    } else if (sale.tipo === "Pub") {
      if (!sale.cancelledAt) totals.pub += amount;
    } else {
      totals.outras += amount;
    }
  }
  totals.total = totals.mensalidade + totals.grife + totals.pub + totals.outras;
  return totals;
}

const api = {
  normalizeDbSnapshot,
  validateMemberPayload,
  validatePaymentPayload,
  normalizePatent,
  isAdminPatent,
  isStrongPassword,
  getAccessProfile,
  validateMemberRegistration,
  validatePaymentRegistration,
  hasPaidMonthlyPayment,
  isCompetenciaPrepaid,
  countPrepaidMonthsRemaining,
  summarizePrepaidPayments,
  countOverdueMonths,
  offsetCompetencia,
  validatePubProduct,
  validatePubSale,
  calculatePubSaleTotal,
  calculatePubDailyExpected,
  calculatePubCashDifference,
  calculateMonthlyDashboardReceipts,
};

if (typeof window !== 'undefined') {
  window.SystemCore = api;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
