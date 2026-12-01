// Verificação automática de localStorage
function checkLocalStorageEnabled() {
  try {
    const testKey = '__test_ls__';
    localStorage.setItem(testKey, 'ok');
    localStorage.removeItem(testKey);
    return true;
  } catch (e) {
    alert('Atenção: O armazenamento local (localStorage) está DESABILITADO ou indisponível no seu navegador!\n\nO sistema pode não funcionar corretamente.\n\nAtive cookies e armazenamento local nas configurações do navegador.');
    return false;
  }
}
checkLocalStorageEnabled();
// Simple "DB" using localStorage
const STORAGE_KEY = "motoclube-gestao-db";
const SESSION_KEY = "motoclube-session";
const API_BASE_URL = localStorage.getItem("motoclube-api-base-url") || `${window.location.origin}/api`;

const defaultDb = {
  users: [
    {
      id: "u-1",
      username: "admin",
      password: "admin",
      role: "admin",
      mustChangePassword: true,
    },
  ],
  members: [],
  meetings: [],
  payments: [],
  expenses: [],
  sales: [],
  grifeProdutos: [],
  pubProducts: [],
  pubCashClosings: [],
  settings: {
    logoDataUrl: null,
    pixKey: "",
    headquarters: [],
  },
};

let db = loadDb();
let currentUser = null;
let remoteSyncTimer = null;
let hasShownStorageWarning = false;

const LEGACY_HOME_SALES_IDS = new Set([
  "sg-mpotrnta-a9lb",
  "sg-mpotx6jz-el3c",
  "sg-mpou7bjz-l56q",
  "sg-mppwfx50-h9cy",
]);

function pruneLegacyHomeSales() {
  if (!Array.isArray(db.sales) || !db.sales.length) return;
  const filtered = db.sales.filter((sale) => !LEGACY_HOME_SALES_IDS.has(String(sale?.id || "")));
  if (filtered.length === db.sales.length) return;
  db.sales = filtered;
  saveDb();
}

// Restore session on page load
function restoreSession() {
  const savedUser = loadSession();
  if (savedUser) {
    // Verify user still exists in db
    const user = db.users.find((u) => u.id === savedUser.id);
    const member = user?.memberId ? db.members.find((m) => m.id === user.memberId) : null;
    if (user && (!user.memberId || (member && !isBlockedMemberStatus(member)))) {
      if (user.mustChangePassword) {
        clearSession();
        showFirstLoginPasswordForm(user);
        return;
      }
      currentUser = user;
      updateCurrentUserHeader(user);
      setActiveScreen("#main-screen");
      refreshAllViews();
    } else {
      clearSession();
      updateCurrentUserHeader(null);
    }
  }
}

// ---- DB helpers ----
function mergeWithDefaultDb(parsed) {
  const merged = { ...structuredClone(defaultDb), ...(parsed || {}) };
  for (const key of ['sales', 'grifeProdutos', 'pubProducts', 'pubCashClosings']) {
    merged[key] = Array.isArray(merged[key]) ? merged[key] : [];
  }
  merged.settings = {
    ...structuredClone(defaultDb).settings,
    ...((parsed && parsed.settings) || {}),
  };
  return merged;
}

function hasMeaningfulData(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return false;
  return Boolean(
    (Array.isArray(snapshot.members) && snapshot.members.length) ||
    (Array.isArray(snapshot.meetings) && snapshot.meetings.length) ||
    (Array.isArray(snapshot.payments) && snapshot.payments.length) ||
    (Array.isArray(snapshot.expenses) && snapshot.expenses.length) ||
    (Array.isArray(snapshot.sales) && snapshot.sales.length) ||
    (Array.isArray(snapshot.grifeProdutos) && snapshot.grifeProdutos.length) ||
    (Array.isArray(snapshot.pubProducts) && snapshot.pubProducts.length) ||
    (Array.isArray(snapshot.pubCashClosings) && snapshot.pubCashClosings.length) ||
    (Array.isArray(snapshot.users) && snapshot.users.length > 1) ||
    (Array.isArray(snapshot?.settings?.headquarters) && snapshot.settings.headquarters.length) ||
    snapshot?.settings?.logoDataUrl ||
    snapshot?.settings?.pixKey
  );
}

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultDb);
    const parsed = JSON.parse(raw);
    return mergeWithDefaultDb(parsed);
  } catch {
    return structuredClone(defaultDb);
  }
}

async function fetchDbFromMysqlApi() {
  try {
    const response = await fetch(`${API_BASE_URL}/state`);
    if (!response.ok) return null;
    const payload = await response.json();
    if (!payload || typeof payload !== "object") return null;
    if (!payload.state || typeof payload.state !== "object") return null;
    return mergeWithDefaultDb(payload.state);
  } catch {
    return null;
  }
}

async function pushDbToMysqlApi(snapshot) {
  try {
    // Members e payments são gerenciados diretamente via endpoints próprios — omite do payload geral
    // para evitar envio da lista completa a cada alteração.
    const { members: _m, payments: _p, ...stateWithoutRelational } = snapshot || {};
    await fetch(`${API_BASE_URL}/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: stateWithoutRelational }),
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function pushMemberToApi(member) {
  if (!member || !member.id) return;
  try {
    await fetch(`${API_BASE_URL}/members/${encodeURIComponent(member.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(member),
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function syncMemberUserToApi(member, action) {
  if (!member || !member.id) return;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/users/sync-member`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ member, action }),
    });
    if (!response.ok) {
      console.error("Nao foi possivel sincronizar o usuario do membro.");
    }
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function pushPaymentToApi(payment) {
  if (!payment || !payment.id) return;
  try {
    await fetch(`${API_BASE_URL}/payments/${encodeURIComponent(payment.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payment),
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function deletePaymentFromApi(id) {
  if (!id) return;
  try {
    await fetch(`${API_BASE_URL}/payments/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function fetchPaymentsFromApi() {
  try {
    const response = await fetch(`${API_BASE_URL}/payments`);
    if (!response.ok) return null;
    const payload = await response.json();
    return Array.isArray(payload?.payments) ? payload.payments : null;
  } catch {
    return null;
  }
}

async function fetchMembersFromApi() {
  try {
    const response = await fetch(`${API_BASE_URL}/members`);
    if (!response.ok) return null;
    const payload = await response.json();
    return Array.isArray(payload?.members) ? payload.members : null;
  } catch {
    return null;
  }
}

async function deleteMemberFromApi(id) {
  if (!id) return;
  try {
    await fetch(`${API_BASE_URL}/members/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function pushUserGrantsToApi(userId, grants) {
  if (!userId) return;
  try {
    await fetch(`${API_BASE_URL}/auth/users/${encodeURIComponent(userId)}/grants`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grants: Array.isArray(grants) ? grants : [] }),
    });
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

function scheduleRemoteDbSync() {
  if (remoteSyncTimer) {
    clearTimeout(remoteSyncTimer);
  }
  remoteSyncTimer = window.setTimeout(() => {
    pushDbToMysqlApi(db);
  }, 700);
}

// Cancela o envio adiado e persiste imediatamente, evitando perda de dados em navegações rápidas.
async function flushRemoteDbSync() {
  if (remoteSyncTimer) {
    clearTimeout(remoteSyncTimer);
    remoteSyncTimer = null;
  }
  await pushDbToMysqlApi(db);
}

function openReceiptPopup(receiptUrl) {
  if (!receiptUrl) return;

  const fileType = detectReceiptType(receiptUrl);
  if (!fileType) {
    alert("Formato de comprovante nao suportado. Use JPG, PNG ou PDF.");
    return;
  }

  const popupWidth = 900;
  const popupHeight = 700;
  const left = Math.max(0, Math.round((window.screen.width - popupWidth) / 2));
  const top = Math.max(0, Math.round((window.screen.height - popupHeight) / 2));
  const features = [
    `width=${popupWidth}`,
    `height=${popupHeight}`,
    `left=${left}`,
    `top=${top}`,
    "resizable=yes",
    "scrollbars=yes",
  ].join(",");

  const popup = window.open("", "comprovante_pix_popup", features);
  if (!popup) {
    alert("O navegador bloqueou a abertura do comprovante. Permita pop-ups.");
    return;
  }

  const content = fileType === "pdf"
    ? `<iframe src="${receiptUrl}" style="width:100%;height:100%;border:none;"></iframe>`
    : `<img src="${receiptUrl}" alt="Comprovante" style="max-width:100%;max-height:100%;object-fit:contain;" />`;

  popup.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Comprovante</title>
  <style>
    html, body { margin: 0; height: 100%; background: #0b0b0b; }
    .wrap { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
  </style>
</head>
<body>
  <div class="wrap">${content}</div>
</body>
</html>`);
  popup.document.close();
}

function detectReceiptType(receiptUrl = "") {
  const dataUrlMatch = String(receiptUrl).match(/^data:([^;]+);base64,/i);
  if (dataUrlMatch) {
    const mime = dataUrlMatch[1].toLowerCase();
    if (mime === "application/pdf") return "pdf";
    if (mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png") return "image";
    return null;
  }

  const lower = String(receiptUrl).toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")) return "image";
  return null;
}

function isSupportedReceiptFile(file) {
  const mime = String(file?.type || "").toLowerCase();
  const name = String(file?.name || "").toLowerCase();

  if (mime === "application/pdf" || mime === "image/jpeg" || mime === "image/png") return true;
  return name.endsWith(".pdf") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".png");
}

function saveDb() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    if (!hasShownStorageWarning) {
      hasShownStorageWarning = true;
      alert("Armazenamento local cheio. O sistema vai tentar salvar no servidor para nao perder os dados.");
    }
  }
  scheduleRemoteDbSync();
}

function genId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

function getTodayIsoDate() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getGrifeOrderStatusMeta(status) {
  if (status === 'Entregue') return { label: 'Entregue', color: '#1f6f4a' };
  if (status === 'Aprovado') return { label: 'Aprovado', color: '#2f5d9a' };
  return { label: 'Pendente', color: '#8a5a12' };
}

function isSaleOwnedByMember(sale, member) {
  if (!sale || !member) return false;
  if (sale.memberId && sale.memberId === member.id) return true;

  const normalize = (value) => String(value || '').trim().toLowerCase();
  const memberNames = [normalize(member.nome), normalize(member.codinome)].filter(Boolean);
  const saleNames = [normalize(sale.memberName)].filter(Boolean);

  return memberNames.some((name) => saleNames.includes(name));
}

// ---- UI helpers ----
function qs(sel) {
  return document.querySelector(sel);
}

function qsa(sel) {
  return Array.from(document.querySelectorAll(sel));
}

const MODAL_CLOSE_ANIMATION_MS = 220;

function openOverlayModal(modal) {
  if (!modal) return;
  if (modal.dataset.closeTimer) {
    window.clearTimeout(Number(modal.dataset.closeTimer));
    delete modal.dataset.closeTimer;
  }
  modal.classList.remove("closing");
  modal.classList.add("open");
}

function closeOverlayModal(modal) {
  if (!modal) return;
  if (!modal.classList.contains("open")) return;
  modal.classList.add("closing");
  const timerId = window.setTimeout(() => {
    modal.classList.remove("open", "closing");
    delete modal.dataset.closeTimer;
  }, MODAL_CLOSE_ANIMATION_MS);
  modal.dataset.closeTimer = String(timerId);
}

function ensureToastContainer() {
  if (typeof document === "undefined") return null;
  let container = document.getElementById("app-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "app-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }
  return container;
}

function showToast(message, type = "info", duration = 3200) {
  if (typeof document === "undefined" || !message) return;
  const container = ensureToastContainer();
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `app-toast app-toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("show");
  });

  window.setTimeout(() => {
    toast.classList.remove("show");
    window.setTimeout(() => toast.remove(), 220);
  }, duration);
}

function setButtonBusy(button, isBusy, label) {
  if (!button) return;
  const originalLabel = button.dataset.originalLabel || button.textContent || label || "Salvar";
  if (!button.dataset.originalLabel) button.dataset.originalLabel = originalLabel;

  button.disabled = isBusy;
  button.style.opacity = isBusy ? "0.7" : "1";
  button.style.cursor = isBusy ? "wait" : "pointer";
  button.textContent = isBusy ? (label || "Salvando...") : originalLabel;
}

function setActiveScreen(id) {
  setMobileNavigationOpen(false);
  qsa(".screen").forEach((s) => s.classList.remove("active"));
  qs(id).classList.add("active");
}

function setMobileNavigationOpen(isOpen) {
  const isMobile = window.matchMedia("(max-width: 640px)").matches;
  const open = isMobile && isOpen;
  const mainScreen = qs("#main-screen");
  const navigation = qs("#main-navigation");
  const menuToggle = qs("#mobile-menu-toggle");

  mainScreen.classList.toggle("navigation-open", open);
  document.body.classList.toggle("navigation-open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
  navigation.setAttribute("aria-hidden", String(isMobile && !open));
}

const GRIFE_MAX_OVERDUE_MONTHS = 3;

function isGrifeBlockedForCurrentUser() {
  const member = getCurrentMember();
  if (!member) return false;
  const overdue = window.SystemCore.countOverdueMonths(db.payments, member, getCurrentCompetencia());
  return overdue > GRIFE_MAX_OVERDUE_MONTHS;
}

function setActiveTab(id) {
  if (id === "#tab-vendas-grife" && isGrifeBlockedForCurrentUser()) {
    showToast("Acesso à Grife bloqueado: há mais de 3 meses de mensalidades em atraso. Regularize no Financeiro.", "error", 5000);
    id = "#tab-inicio";
  }
  qsa(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === id.substring(1));
  });
  qsa(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === id.substring(1));
  });
  setMobileNavigationOpen(false);
}

function normalizeUsername(username) {
  return String(username || "").trim().toLowerCase();
}

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

function buildInitialsAvatarDataUrl(text) {
  const source = String(text || "U").trim();
  const initials = source
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "U";
  const safe = initials.replace(/[^A-Z0-9]/g, "").slice(0, 2) || "U";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#1b1b1b"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#e5e7eb">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function updateCurrentUserHeader(user) {
  const labelEl = qs("#current-user-label");
  const photoEl = qs("#current-user-photo");
  if (!labelEl) return;

  if (!user) {
    labelEl.textContent = "";
    if (photoEl) {
      photoEl.removeAttribute("src");
      photoEl.style.display = "none";
      photoEl.onerror = null;
    }
    return;
  }

  labelEl.textContent = `Usuário: ${user.username}`;
  if (!photoEl) return;

  const linkedMember = user.memberId ? db.members.find((m) => m.id === user.memberId) : null;
  const preferredSrc = String(linkedMember?.photo || "").trim();
  const fallbackSrc = buildInitialsAvatarDataUrl(linkedMember?.codinome || user.username || "U");

  photoEl.src = preferredSrc || fallbackSrc;
  photoEl.alt = `Foto de ${linkedMember?.nome || user.username || "usuario"}`;
  photoEl.style.display = "block";
  photoEl.onerror = () => {
    photoEl.onerror = null;
    photoEl.src = fallbackSrc;
  };
}

function formatCpf(value) {
  const digits = digitsOnly(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function buildMemberPasswordFromCpf(cpf) {
  const digits = digitsOnly(cpf);
  if (!digits) return "";
  return digits;
}

function normalizePatent(value) {
  return String(value || "").trim().toUpperCase();
}

function isMemberUser() {
  return currentUser?.role === "user" && !!currentUser?.memberId;
}

function canManageAgenda() {
  return currentUser?.role === "admin";
}

function canEditMember(memberOrId) {
  const memberId = typeof memberOrId === "string" ? memberOrId : memberOrId?.id;
  if (!memberId || !currentUser) return false;
  if (currentUser.role === "admin") return true;
  return isMemberUser() && currentUser.memberId === memberId;
}

function getCurrentUserPatent() {
  if (!currentUser?.memberId) return "";
  const member = db.members.find((m) => m.id === currentUser.memberId);
  return normalizePatent(member?.patente);
}

function hasFinanceiroAdmAccess() {
  if (currentUser?.role !== "admin") return false;
  if (!currentUser?.memberId) return true;
  return getCurrentUserPatent() === "ADM";
}

function hasMensalidadeAdminAccess() {
  return hasFinanceiroAdmAccess();
}

function hasLimitedMensalidadeAccess() {
  return !!currentUser && !hasMensalidadeAdminAccess();
}

function hasExpenseAccess() {
  return hasFinanceiroAdmAccess();
}

function getCurrentMember() {
  if (!isMemberUser()) return null;
  return db.members.find((m) => m.id === currentUser.memberId) || null;
}

function setMemberFormRestrictedState(isRestricted) {
  const restrictedFieldIds = ["#member-codinome", "#member-patente", "#member-status", "#member-cpf", "#member-senha"];

  for (const selector of restrictedFieldIds) {
    const field = qs(selector);
    if (!field) continue;
    field.disabled = isRestricted;
  }
}

function isBlockedMemberStatus(member) {
  const status = String(member?.status || "Ativo").trim();
  return status === "Inativo" || status === "Ex-membro";
}

function syncMemberUsersFromMembers() {
  const memberUsersById = new Map(
    db.users.filter((u) => u.memberId).map((u) => [u.memberId, u])
  );
  const activeMemberIds = new Set();

  for (const member of db.members) {
    activeMemberIds.add(member.id);

    const username = normalizeUsername(member.codinome);
    const existing = memberUsersById.get(member.id);
    const fallbackPassword = buildMemberPasswordFromCpf(member.cpf);
    const password = String(member.senha || "").trim() || existing?.password || fallbackPassword;

    if (!username || !password) {
      db.users = db.users.filter((u) => u.memberId !== member.id);
      continue;
    }

    const data = {
      id: existing?.id || `mu-${member.id}`,
      username,
      password,
      role: window.SystemCore.isAdminPatent(member.patente) ? "admin" : "user",
      memberId: member.id,
      grants: Array.isArray(existing?.grants) ? existing.grants : [],
      mustChangePassword: existing?.mustChangePassword ?? true,
    };

    const idx = db.users.findIndex((u) => u.id === data.id);
    if (idx >= 0) db.users[idx] = data;
    else db.users.push(data);
  }

  db.users = db.users.filter((u) => !u.memberId || activeMemberIds.has(u.memberId));

  // Garante que o usuário admin padrão sempre existe
  const hasAdmin = db.users.some((u) => u.id === "u-1");
  if (!hasAdmin) {
    db.users.unshift({ id: "u-1", username: "admin", password: "admin", role: "admin", mustChangePassword: true });
  }
}

async function syncUserPasswordToApi(user) {
  if (!user || user.memberId) return;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/users/${encodeURIComponent(user.id)}/password`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: user.password }),
    });
    if (!response.ok) {
      console.error("Nao foi possivel sincronizar a senha do usuario.");
    }
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

async function syncUserToApi(user) {
  if (!user || user.memberId) return;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: user.id,
        username: user.username,
        password: user.password,
        role: user.role,
      }),
    });
    if (!response.ok) {
      console.error("Nao foi possivel criar o usuario no servidor.");
    }
  } catch {
    // Mantem funcionamento local quando API nao estiver disponivel
  }
}

function applyAccessControl() {
  const onlyMemberAndPayments = isMemberUser();
  const limitedMensalidadeAccess = hasLimitedMensalidadeAccess();
  const allowedTabs = new Set(["tab-inicio", "tab-membros", "tab-agenda", "tab-pagamentos", "tab-vendas-grife"]);

  qsa(".tab-btn").forEach((btn) => {
    const shouldShow = !onlyMemberAndPayments || allowedTabs.has(btn.dataset.tab);
    btn.style.display = shouldShow ? "" : "none";
  });

  const memberActionsPanel = qs("#member-actions-panel");
  const memberSearchInput = qs("#member-search");
  const paymentPanel = qs("#tab-pagamentos .panel");
  const paymentFilterMemberSelect = qs("#payment-filter-member");
  const paymentStatusSearchButton = qs("#payment-status-search-open");
  const paymentOpenExpensesButton = qs("#payment-open-expenses");
  const dashboardCardMembros = qs("#dashboard-card-membros");
  const dashboardCardFinanceiro = qs("#dashboard-card-financeiro");
  const dashboardCardVendas = qs("#dashboard-card-vendas");
  const dashboardCardAtalhos = qs("#dashboard-card-atalhos");
  const agendaFormPanel = agendaForm?.closest(".panel");
  const agendaOpenFormButton = qs("#agenda-open-form");
  const agendaModal = qs("#agenda-form-modal");
  const produtoGrifeOpenBtn = qs("#produto-grife-open");
  const grifeProductSectionTitle = qs("#grife-product-section-title");
  const grifeSaleSectionTitle = qs("#grife-sale-section-title");
  const saleGrifeValueInput = qs('#sale-grife-valor');
  const saleGrifeStatusField = qs('#sale-grife-status-field');
  const saleGrifeStatusSelect = qs('#sale-grife-status');
  if (memberActionsPanel) memberActionsPanel.style.display = onlyMemberAndPayments ? "none" : "flex";
  if (memberSearchInput) memberSearchInput.style.display = onlyMemberAndPayments ? "none" : "";
  if (paymentPanel) paymentPanel.style.display = limitedMensalidadeAccess ? "none" : "flex";
  if (paymentFilterMemberSelect) {
    paymentFilterMemberSelect.style.display = limitedMensalidadeAccess ? "none" : "";
  }
  if (paymentStatusSearchButton) {
    paymentStatusSearchButton.style.display = hasMensalidadeAdminAccess() ? "inline-flex" : "none";
  }
  if (paymentOpenExpensesButton) {
    paymentOpenExpensesButton.style.display = hasExpenseAccess() ? "inline-flex" : "none";
  }
  if (dashboardCardMembros) dashboardCardMembros.style.display = onlyMemberAndPayments ? "none" : "";
  if (dashboardCardFinanceiro) dashboardCardFinanceiro.style.display = onlyMemberAndPayments ? "none" : "";
  if (dashboardCardVendas) dashboardCardVendas.style.display = onlyMemberAndPayments ? "none" : "";
  if (dashboardCardAtalhos) dashboardCardAtalhos.style.display = onlyMemberAndPayments ? "none" : "";
  if (agendaFormPanel) agendaFormPanel.style.display = canManageAgenda() ? "" : "none";
  if (agendaOpenFormButton) agendaOpenFormButton.style.display = canManageAgenda() ? "inline-flex" : "none";
  if (agendaModal) agendaModal.style.display = canManageAgenda() ? "" : "none";
  if (!hasMensalidadeAdminAccess() && paymentStatusModal?.classList.contains("open")) {
    closePaymentStatusModal();
  }
  if (produtoGrifeOpenBtn) produtoGrifeOpenBtn.style.display = onlyMemberAndPayments ? "none" : "";

  // Campos do formulário de grife: para membro normal exibe só produto, qtd, pix e comprovante
  const saleGrifeDateInput  = qs('#sale-grife-data');
  const saleGrifeDateField   = saleGrifeDateInput?.closest('.field');
  const saleGrifeDescField   = qs('#sale-grife-descricao')?.closest('.field');
  const saleGrifeValueField  = saleGrifeValueInput?.closest('.field');
  const saleGrifePixKeyInput = qs('#sale-grife-pix-key');
  const saleGrifePixKeyWrap  = saleGrifePixKeyInput?.parentElement;

  if (onlyMemberAndPayments) {
    // data: visível, somente leitura, já preenchida com hoje
    if (saleGrifeDateField)  saleGrifeDateField.style.display  = '';
    if (saleGrifeDateInput)  { saleGrifeDateInput.readOnly = true; saleGrifeDateInput.style.pointerEvents = 'none'; }
    if (saleGrifeDescField)  saleGrifeDescField.style.display  = 'none';
    if (saleGrifeValueField) saleGrifeValueField.style.display = 'none';
    if (saleGrifeStatusField) saleGrifeStatusField.style.display = 'none';
    if (saleGrifePixKeyInput) {
      saleGrifePixKeyInput.style.display = '';
      saleGrifePixKeyInput.readOnly = true;
      saleGrifePixKeyInput.style.pointerEvents = 'none';
      saleGrifePixKeyInput.style.opacity = '0.7';
      saleGrifePixKeyInput.value = db.settings?.pixKey || '';
    }
    if (saleGrifePixKeyWrap)  saleGrifePixKeyWrap.style.display  = '';
    const pixLabel = qs('#sale-grife-pix-section > label');
    if (pixLabel) pixLabel.textContent = 'Pagamento via PIX';
  } else {
    if (saleGrifeDateField)  saleGrifeDateField.style.display  = '';
    if (saleGrifeDateInput)  { saleGrifeDateInput.readOnly = false; saleGrifeDateInput.style.pointerEvents = ''; }
    if (saleGrifeDescField)  saleGrifeDescField.style.display  = '';
    if (saleGrifeValueField) saleGrifeValueField.style.display = '';
    if (saleGrifeStatusField) saleGrifeStatusField.style.display = '';
    if (saleGrifePixKeyInput) {
      saleGrifePixKeyInput.style.display = '';
      saleGrifePixKeyInput.readOnly = true;
      saleGrifePixKeyInput.style.pointerEvents = 'none';
      saleGrifePixKeyInput.style.opacity = '0.7';
    }
    if (saleGrifePixKeyWrap)  saleGrifePixKeyWrap.style.display  = '';
    if (saleGrifeValueInput) {
      saleGrifeValueInput.readOnly = true;
      saleGrifeValueInput.style.pointerEvents = 'none';
      saleGrifeValueInput.style.opacity = '0.7';
    }
    if (saleGrifeStatusSelect) saleGrifeStatusSelect.disabled = false;
    const pixLabel = qs('#sale-grife-pix-section > label');
    if (pixLabel) pixLabel.textContent = 'QR Code PIX';
  }

  if (grifeProductSectionTitle) {
    grifeProductSectionTitle.textContent = onlyMemberAndPayments ? "Produtos Disponíveis" : "Cadastro de Produto";
  }
  if (grifeSaleSectionTitle) {
    grifeSaleSectionTitle.textContent = onlyMemberAndPayments ? "Fazer Pedido" : "Registrar Venda";
  }

  const activeBtn = qs(".tab-btn.active");
  if (onlyMemberAndPayments && activeBtn && activeBtn.style.display === "none") {
    setActiveTab("#tab-membros");
  }
}

// ---- Session management ----
function saveSession(user) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

// ---- Login ----
const loginForm = qs("#login-form");
const loginUserInput = qs("#login-username");
const loginPassInput = qs("#login-password");
const loginError = qs("#login-error");
const firstLoginPasswordForm = qs("#first-login-password-form");
const firstLoginNewPasswordInput = qs("#first-login-new-password");
const firstLoginConfirmPasswordInput = qs("#first-login-confirm-password");
const firstLoginPasswordError = qs("#first-login-password-error");
const firstLoginCancelButton = qs("#first-login-cancel");
let userAwaitingFirstPasswordChange = null;

function showFirstLoginPasswordForm(user) {
  userAwaitingFirstPasswordChange = user;
  loginForm.hidden = true;
  firstLoginPasswordForm.hidden = false;
  firstLoginPasswordError.textContent = "";
  firstLoginNewPasswordInput.value = "";
  firstLoginConfirmPasswordInput.value = "";
  firstLoginNewPasswordInput.focus();
}

function finishLogin(user) {
  currentUser = user;
  saveSession(user);
  loginError.textContent = "";
  loginUserInput.value = "";
  loginPassInput.value = "";
  updateCurrentUserHeader(user);
  setActiveScreen("#main-screen");
  refreshAllViews();
}

function handleLogin(username, password) {
  const normalizedUsername = normalizeUsername(username);
  let user = db.users.find(
    (u) => normalizeUsername(u.username) === normalizedUsername && u.password === password
  );

  // Recupera o acesso padrao local quando o admin foi alterado no estado salvo.
  if (!user && normalizedUsername === "admin" && password === "admin") {
    const adminIndex = db.users.findIndex((u) => u.id === "u-1");
    const repairedAdmin = {
      id: "u-1",
      username: "admin",
      password: "admin",
      role: "admin",
      mustChangePassword: true,
    };

    if (adminIndex >= 0) {
      db.users[adminIndex] = { ...db.users[adminIndex], ...repairedAdmin };
    } else {
      db.users.unshift(repairedAdmin);
    }

    saveDb();
    user = repairedAdmin;
  }

  if (!user) {
    loginError.textContent = "Usuário ou senha inválidos.";
    return;
  }
  const member = user.memberId ? db.members.find((m) => m.id === user.memberId) : null;
  if (user.memberId && !member) {
    loginError.textContent = "Usuário sem membro vinculado.";
    return;
  }
  if (member && isBlockedMemberStatus(member)) {
    loginError.textContent = "Acesso bloqueado para este membro (Inativo/Ex-membro).";
    return;
  }
  if (user.mustChangePassword) {
    showFirstLoginPasswordForm(user);
    return;
  }
  finishLogin(user);
}

loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  handleLogin(loginUserInput.value.trim(), loginPassInput.value.trim());
});

firstLoginPasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const newPassword = firstLoginNewPasswordInput.value.trim();
  const confirmation = firstLoginConfirmPasswordInput.value.trim();

  if (!window.SystemCore.isStrongPassword(newPassword)) {
    firstLoginPasswordError.textContent = "Use pelo menos 8 caracteres, incluindo uma letra, um número e um caractere especial.";
    return;
  }
  if (newPassword !== confirmation) {
    firstLoginPasswordError.textContent = "A confirmação de senha não confere.";
    return;
  }

  const user = db.users.find((entry) => entry.id === userAwaitingFirstPasswordChange?.id);
  if (!user) {
    firstLoginPasswordError.textContent = "Não foi possível localizar este usuário. Entre novamente.";
    return;
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  const member = user.memberId ? db.members.find((entry) => entry.id === user.memberId) : null;
  saveDb();

  // Aguarda a persistencia no servidor antes de liberar o acesso, evitando que a nova senha
  // seja perdida caso a pagina seja recarregada antes do envio adiado (debounce) concluir.
  if (member) {
    member.senha = newPassword;
    await Promise.all([
      pushMemberToApi(member),
      syncMemberUserToApi(member, "change-password"),
    ]);
  } else {
    await syncUserPasswordToApi(user);
  }
  await flushRemoteDbSync();

  userAwaitingFirstPasswordChange = null;
  firstLoginPasswordForm.hidden = true;
  loginForm.hidden = false;
  finishLogin(user);
});

firstLoginCancelButton.addEventListener("click", () => {
  userAwaitingFirstPasswordChange = null;
  firstLoginPasswordForm.hidden = true;
  loginForm.hidden = false;
  firstLoginPasswordError.textContent = "";
  loginError.textContent = "";
  loginPassInput.value = "";
  clearSession();
  loginUserInput.focus();
});

[loginUserInput, loginPassInput].forEach((input) => {
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleLogin(loginUserInput.value.trim(), loginPassInput.value.trim());
    }
  });
});

qs("#btn-logout").addEventListener("click", () => {
  currentUser = null;
  clearSession();
  updateCurrentUserHeader(null);
  setActiveScreen("#login-screen");
});

// ---- Tabs ----
const mobileMenuToggle = qs("#mobile-menu-toggle");
const mobileMenuClose = qs("#mobile-menu-close");
const navigationBackdrop = qs("#navigation-backdrop");

mobileMenuToggle.addEventListener("click", () => {
  setMobileNavigationOpen(!qs("#main-screen").classList.contains("navigation-open"));
});
mobileMenuClose.addEventListener("click", () => setMobileNavigationOpen(false));
navigationBackdrop.addEventListener("click", () => setMobileNavigationOpen(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setMobileNavigationOpen(false);
});
window.addEventListener("resize", () => setMobileNavigationOpen(false));
setMobileNavigationOpen(false);

qsa(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    setActiveTab(`#${tab}`);
    refreshAllViews();
  });
});


// ---- Members ----
const memberForm = qs("#member-form");
const memberList = qs("#member-list");
const memberSearch = qs("#member-search");
const memberCancel = qs("#member-cancel");
const memberFormModal = qs("#member-form-modal");
const memberFormModalTitle = qs("#member-form-modal-title");
const memberFormClose = qs("#member-form-close");
const memberPhotoInput = qs("#member-photo");
const memberPhotoPreview = qs("#member-photo-preview");
const btnNovoMembro = qs("#btn-novo-membro");
const memberViewModal = qs("#member-view-modal");
const memberViewContent = qs("#member-view-content");
const memberViewClose = qs("#member-view-close");
const memberViewEdit = qs("#member-view-edit");
const memberViewResetPassword = qs("#member-view-reset-password");
const memberSedeSelect = qs("#member-sede");
const memberObservacaoAlert = qs("#member-observacao-alert");
const userGrantsModal = qs("#user-grants-modal");
const userGrantsModalTitle = qs("#user-grants-modal-title");
const userGrantsList = qs("#user-grants-list");
const userGrantsClose = qs("#user-grants-close");
const userGrantsCancel = qs("#user-grants-cancel");
const userGrantsSave = qs("#user-grants-save");

const USER_GRANT_OPTIONS = [
  { id: "mensalidade_admin", label: "Gerenciar Mensalidade" },
  { id: "despesas_admin", label: "Gerenciar Despesas" },
  { id: "vendas_admin", label: "Gerenciar Vendas" },
  { id: "membros_admin", label: "Gerenciar Membros" },
  { id: "grife_admin", label: "Gerenciar Grife" },
  { id: "pub_admin", label: "Gerenciar Pub" },
];

function closeUserGrantsModal() {
  if (!userGrantsModal) return;
  delete userGrantsModal.dataset.userId;
  closeOverlayModal(userGrantsModal);
}

function openUserGrantsModalForMember(member) {
  if (!userGrantsModal || !userGrantsList) return;

  const linkedUser = db.users.find((u) => u.memberId === member?.id);
  if (!linkedUser) {
    alert("Membro sem usuario vinculado para configurar permissoes.");
    return;
  }

  const currentGrants = new Set(Array.isArray(linkedUser.grants) ? linkedUser.grants : []);
  userGrantsModal.dataset.userId = linkedUser.id;

  if (userGrantsModalTitle) {
    userGrantsModalTitle.textContent = `Permissoes - ${linkedUser.username || "usuario"}`;
  }

  userGrantsList.innerHTML = USER_GRANT_OPTIONS.map((option) => {
    const checked = currentGrants.has(option.id) ? "checked" : "";
    return `<label style="display:flex;align-items:center;gap:0.5rem;font-size:0.85rem;">
      <input type="checkbox" value="${option.id}" ${checked} />
      <span>${option.label}</span>
    </label>`;
  }).join("");

  openOverlayModal(userGrantsModal);
}

async function saveUserGrantsFromModal() {
  if (!userGrantsModal || !userGrantsList) return;
  const userId = userGrantsModal.dataset.userId;
  if (!userId) return;

  const selectedGrants = Array.from(userGrantsList.querySelectorAll('input[type="checkbox"]:checked'))
    .map((input) => input.value);

  const userIndex = db.users.findIndex((u) => u.id === userId);
  if (userIndex < 0) {
    alert("Usuario nao encontrado para salvar permissoes.");
    return;
  }

  db.users[userIndex] = {
    ...db.users[userIndex],
    grants: selectedGrants,
  };

  if (currentUser?.id === userId) {
    currentUser = {
      ...currentUser,
      grants: selectedGrants,
    };
    saveSession(currentUser);
  }

  saveDb();
  await pushUserGrantsToApi(userId, selectedGrants);
  closeUserGrantsModal();
}

if (userGrantsClose) userGrantsClose.addEventListener("click", closeUserGrantsModal);
if (userGrantsCancel) userGrantsCancel.addEventListener("click", closeUserGrantsModal);
if (userGrantsSave) userGrantsSave.addEventListener("click", () => {
  void saveUserGrantsFromModal();
});

if (btnNovoMembro) {
  btnNovoMembro.addEventListener("click", () => {
    clearMemberForm();
    openMemberFormModal(false);
  });
}

if (memberFormClose) {
  memberFormClose.addEventListener("click", () => {
    closeMemberFormModal();
  });
}

if (memberCancel) {
  memberCancel.addEventListener("click", (e) => {
    e.preventDefault();
    closeMemberFormModal();
  });
}

function safeMemberText(value, fallback = "-") {
  const text = typeof value === "string" ? value.trim() : value;
  return text ? text : fallback;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildMemberViewRow(label, value) {
  return `
    <div class="member-view-row">
      <span class="member-view-label">${escapeHtml(label)}</span>
      <span class="member-view-value">${escapeHtml(safeMemberText(value))}</span>
    </div>
  `;
}

function canViewMemberObservation() {
  return currentUser?.role === "admin";
}

function syncMemberObservacaoFieldVisibility() {
  const observacaoInput = qs("#member-observacao");
  const observacaoField = observacaoInput?.closest?.(".field");
  if (!observacaoField) return;

  observacaoField.style.display = canViewMemberObservation() ? "flex" : "none";
}

function hasMemberObservationText(member) {
  return String(member?.observacao || "").trim().length > 0;
}

function renderMemberObservationAlert() {
  if (!memberObservacaoAlert) return;

  if (currentUser?.role !== "admin") {
    memberObservacaoAlert.style.display = "none";
    memberObservacaoAlert.textContent = "";
    return;
  }

  const flaggedMembers = (Array.isArray(db?.members) ? db.members : []).filter(hasMemberObservationText);
  if (!flaggedMembers.length) {
    memberObservacaoAlert.style.display = "none";
    memberObservacaoAlert.textContent = "";
    return;
  }

  const preview = flaggedMembers
    .slice(0, 3)
    .map((member) => member.codinome || member.nome || member.id)
    .filter(Boolean)
    .join(", ");
  const extraCount = Math.max(0, flaggedMembers.length - 3);
  const extraText = extraCount > 0 ? ` (+${extraCount})` : "";

  memberObservacaoAlert.style.display = "block";
  memberObservacaoAlert.textContent = `Atencao: ${flaggedMembers.length} membro(s) com observacao (${preview}${extraText}).`;
}

function openMemberViewModal(member) {
  if (!memberViewModal || !memberViewContent) return;
  memberViewContent.dataset.memberId = String(member.id || "");
  if (memberViewEdit) {
    memberViewEdit.style.display = canEditMember(member) ? "inline-flex" : "none";
  }
  if (memberViewResetPassword) {
    memberViewResetPassword.style.display = currentUser?.role === "admin" ? "inline-flex" : "none";
  }

  const iconUser = `<svg class="member-view-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"></circle><path d="M4 20c1.8-4 5-6 8-6s6.2 2 8 6"></path></svg>`;
  const iconLocation = `<svg class="member-view-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"></path><circle cx="12" cy="10" r="2.4"></circle></svg>`;
  const iconHealth = `<svg class="member-view-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s-7-4.35-9.2-8.1A5.4 5.4 0 0 1 12 5.5a5.4 5.4 0 0 1 9.2 7.4C19 16.65 12 21 12 21z"></path></svg>`;

  const photoHtml = member.photo
    ? `<img class="member-view-photo" src="${member.photo}" alt="Foto de ${escapeHtml(member.nome || "membro")}" />`
    : "";

  memberViewContent.innerHTML = `
    ${photoHtml}
    <div class="member-view-section">
      <h4 class="member-view-title"><span class="member-view-icon" aria-hidden="true">${iconUser}</span>Dados Pessoais</h4>
      ${buildMemberViewRow("ID", member.id)}
      ${buildMemberViewRow("Nome", member.nome)}
      ${buildMemberViewRow("Apelido", member.codinome)}
      ${buildMemberViewRow("Padrinho", member.padrinho)}
      ${buildMemberViewRow("Patente", member.patente)}
      ${buildMemberViewRow("Status", member.status || "Ativo")}
      ${buildMemberViewRow("Nascimento", member.nascimento)}
      ${buildMemberViewRow("Entrada", member.entrada)}
      ${buildMemberViewRow("Celular", member.celular ? formatPhone(member.celular) : "-")}
      ${buildMemberViewRow("E-mail", member.email)}
      ${buildMemberViewRow("CNH", member.cnh)}
      ${buildMemberViewRow("Categoria CNH", member.cnhCategoria)}
      ${buildMemberViewRow("CPF", member.cpf ? formatCpf(member.cpf) : "-")}
      ${buildMemberViewRow("Redes", member.redes)}
      ${canViewMemberObservation() ? buildMemberViewRow("Observacao", member.observacao) : ""}
    </div>
    <div class="member-view-section">
      <h4 class="member-view-title"><span class="member-view-icon" aria-hidden="true">${iconLocation}</span>RUA/AV./TRAV</h4>
      ${buildMemberViewRow("Sede", member.sede)}
      ${buildMemberViewRow("Cidade", member.cidade)}
      ${buildMemberViewRow("RUA/AV./TRAV", member.endereco)}
      ${buildMemberViewRow("Nº", member.numero)}
      ${buildMemberViewRow("Complemento", member.complemento)}
      ${buildMemberViewRow("Bairro", member.bairro)}
      ${buildMemberViewRow("Estado", member.estado)}
      ${buildMemberViewRow("CEP", member.cep ? formatCep(member.cep) : "-")}
    </div>
    <div class="member-view-section">
      <h4 class="member-view-title"><span class="member-view-icon" aria-hidden="true">${iconHealth}</span>Dados Medicos</h4>
      ${buildMemberViewRow("Tipo Sanguíneo", member.sangue)}
      ${buildMemberViewRow("Alergias", member.alergias)}
      ${buildMemberViewRow("Medicações", member.medicacoes)}
      ${buildMemberViewRow("Condições", member.condicoes)}
      ${buildMemberViewRow("Contato Emergência", member.contatoEmergencia)}
      ${buildMemberViewRow("Telefone Emergência", member.telefoneEmergencia ? formatPhone(member.telefoneEmergencia) : "-")}
      ${buildMemberViewRow("CNS", member.cns)}
      ${buildMemberViewRow("Parentesco", member.parentesco)}
      ${buildMemberViewRow("Informações de Saúde", member.infoSaude)}
    </div>
    <div class="member-view-section">
      <h4 class="member-view-title"><span class="member-view-icon" aria-hidden="true"><svg class="member-view-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="7" cy="17" r="2.5"></circle><circle cx="17" cy="17" r="2.5"></circle><path d="M5 17h-2v-5l4-5h6l3 4h3l1 3h-2"></path><path d="M9 12h5"></path></svg></span>Moto / Triciclo</h4>
      ${buildMemberViewRow("Possui Moto ou Triciclo", member.possuiMoto === "sim" ? "Sim" : "Não")}
      ${member.possuiMoto === "sim" ? `
      ${buildMemberViewRow("Marca", member.motoMarca)}
      ${buildMemberViewRow("Modelo", member.motoModelo)}
      ${buildMemberViewRow("Ano", member.motoAno)}
      ${buildMemberViewRow("Placa", member.motoPlaca)}
      ${buildMemberViewRow("Cor", member.motoCor)}
      ` : ""}
    </div>
  `;

  openOverlayModal(memberViewModal);
}

function closeMemberViewModal() {
  if (!memberViewModal || !memberViewContent) return;
  closeOverlayModal(memberViewModal);
  delete memberViewContent.dataset.memberId;
  memberViewContent.innerHTML = "";
}

function openMemberFormModal(isEdit = false) {
  if (!memberFormModal) return;
  if (memberFormModalTitle) {
    memberFormModalTitle.textContent = isEdit ? "Editar Membro" : "Novo Membro";
  }
  syncMemberObservacaoFieldVisibility();
  openOverlayModal(memberFormModal);
}

function closeMemberFormModal() {
  if (!memberFormModal) return;
  closeOverlayModal(memberFormModal);
}

if (btnNovoMembro) {
  btnNovoMembro.addEventListener("click", () => {
    clearMemberForm();
    openMemberFormModal(false);
  });
}

if (memberFormClose) {
  memberFormClose.addEventListener("click", () => {
    closeMemberFormModal();
  });
}

if (memberViewClose) {
  memberViewClose.addEventListener("click", closeMemberViewModal);
}

if (memberViewEdit) {
  memberViewEdit.addEventListener("click", async () => {
    const memberId = memberViewContent?.dataset?.memberId;
    if (!memberId) return;
    const member = db.members.find((m) => m.id === memberId);
    if (member) {
      closeMemberViewModal();
      loadMemberToForm(member);
    }
  });
}

async function resetMemberPasswordFlow(memberId, { closeViewModal = false } = {}) {
  if (!memberId) return;
  const member = db.members.find((m) => m.id === memberId);
  const label = member?.codinome || member?.nome || "este membro";

  if (!confirm(`Deseja redefinir a senha de ${label} para o CPF?`)) return;

  {
    try {
      const response = await fetch(`${API_BASE_URL}/members/${memberId}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Erro ao redefinir a senha");
      }

      const memberPassword = payload?.senha || buildMemberPasswordFromCpf(member?.cpf || "");
      if (!member || !memberPassword) {
        throw new Error("Nao foi possivel localizar o membro ou seu CPF.");
      }

      member.senha = memberPassword;
      const memberUserIdx = db.users.findIndex((u) => u.memberId === memberId);
      if (memberUserIdx >= 0) {
        db.users[memberUserIdx] = {
          ...db.users[memberUserIdx],
          password: memberPassword,
          mustChangePassword: true,
        };
      } else {
        db.users.push({
          id: `mu-${memberId}`,
          username: normalizeUsername(member.codinome),
          password: memberPassword,
          role: window.SystemCore.isAdminPatent(member.patente) ? "admin" : "user",
          memberId,
          grants: [],
          mustChangePassword: true,
        });
      }
      saveDb();
      renderUsers();

      alert("Senha redefinida para o CPF. No próximo acesso, o membro deverá criar uma senha pessoal.");
      if (closeViewModal) closeMemberViewModal();
    } catch (error) {
      console.error("Erro:", error);
      alert("Erro ao redefinir a senha: " + (error.message || "erro desconhecido"));
    }
  }
}

if (memberViewResetPassword) {
  memberViewResetPassword.addEventListener("click", () => {
    resetMemberPasswordFlow(memberViewContent?.dataset?.memberId, { closeViewModal: true });
  });
}

function updateMemberPhotoPreview(url) {
  if (!memberPhotoPreview) return;
  if (url) {
    memberPhotoPreview.src = url;
    memberPhotoPreview.style.display = "block";
    memberPhotoPreview.dataset.currentImage = url;
  } else {
    memberPhotoPreview.src = "";
    memberPhotoPreview.style.display = "none";
    memberPhotoPreview.dataset.currentImage = "";
  }
}

function clearMemberForm() {
  memberForm.reset();
  qs("#member-id").value = "";
  syncMemberPrepaidField(null);
  populateMemberSedeOptions();
  if (memberPhotoInput) memberPhotoInput.value = "";
  updateMemberPhotoPreview("");
  setMemberFormRestrictedState(false);
  syncMemberObservacaoFieldVisibility();
}

memberPhotoInput.addEventListener("change", () => {
  const file = memberPhotoInput.files[0];
  if (!file) {
    updateMemberPhotoPreview(memberPhotoPreview.dataset.currentImage || "");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => updateMemberPhotoPreview(reader.result);
  reader.readAsDataURL(file);
});

qs("#member-cpf").addEventListener("input", (e) => {
  const input = e.target;
  const formatted = formatCpf(input.value);
  if (formatted !== input.value) {
    input.value = formatted;
  }
});

// Máscara para campo de celular
qs("#member-celular").addEventListener("input", (e) => {
  const input = e.target;
  const value = input.value;
  const cursorPosition = input.selectionStart;
  
  // Formata o valor
  const formatted = formatPhone(value);
  
  // Só atualiza se o valor mudou
  if (formatted !== value) {
    input.value = formatted;
    
    // Ajusta a posição do cursor considerando os caracteres adicionados
    const addedChars = formatted.length - value.replace(/\D/g, '').length;
    const newPosition = Math.max(0, cursorPosition + addedChars);
    input.setSelectionRange(newPosition, newPosition);
  }
});

// Máscara para campo de CEP
qs("#member-cep").addEventListener("input", (e) => {
  const input = e.target;
  const value = input.value;
  const digits = value.replace(/\D/g, '').slice(0, 8);
  let formatted = digits;
  if (digits.length > 5) {
    formatted = `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  if (formatted !== value) {
    input.value = formatted;
  }
});

// Máscara para campo de Telefone de Emergência
qs("#member-telefone-emergencia").addEventListener("input", (e) => {
  const input = e.target;
  const value = input.value;
  const cursorPosition = input.selectionStart;
  
  // Formata o valor
  const formatted = formatPhone(value);
  
  // Só atualiza se o valor mudou
  if (formatted !== value) {
    input.value = formatted;
    
    // Ajusta a posição do cursor considerando os caracteres adicionados
    const addedChars = formatted.length - value.replace(/\D/g, '').length;
    const newPosition = Math.max(0, cursorPosition + addedChars);
    input.setSelectionRange(newPosition, newPosition);
  }
});

memberCancel.addEventListener("click", () => {
  clearMemberForm();
  closeMemberFormModal();
});

function toggleMotoFields() {
  const sim = document.getElementById("member-possui-moto-sim");
  const motoFields = document.getElementById("moto-fields");
  if (!sim || !motoFields) return;
  if (sim.checked) {
    motoFields.style.display = "grid";
  } else {
    motoFields.style.display = "none";
  }
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function formatPhone(value) {
  // Remove tudo que não é dígito
  const digits = value.replace(/\D/g, '');
  
  // Limita a 11 dígitos (DDD + 9 + 8 dígitos)
  const limited = digits.slice(0, 11);
  
  // Aplica a máscara progressivamente
  let formatted = '';
  for (let i = 0; i < limited.length; i++) {
    if (i === 0) {
      formatted += '(';
    } else if (i === 2) {
      formatted += ')';
    } else if (i === 3) {
      formatted += '-';
    } else if (i === 7) {
      formatted += '-';
    }
    formatted += limited[i];
  }
  
  return formatted;
}

function formatCep(value) {
  const digits = (value || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

function formatDateBr(dateStr) {
  if (!dateStr) return "-";
  const [year, month, day] = dateStr.split("-");
  if (!year || !month || !day) return dateStr;
  return `${day}/${month}/${year}`;
}

function populateMemberSedeOptions(extraValues = []) {
  if (!memberSedeSelect) return;

  const extras = Array.isArray(extraValues) ? extraValues : [extraValues];
  const currentValue = String(memberSedeSelect.value || "").trim();

  const headquartersNames = Array.isArray(db?.settings?.headquarters)
    ? db.settings.headquarters.map((item) => String(item?.nome || "").trim()).filter(Boolean)
    : [];

  const memberSedeValues = Array.isArray(db?.members)
    ? db.members.map((item) => String(item?.sede || "").trim()).filter(Boolean)
    : [];

  const options = Array.from(new Set([
    ...headquartersNames,
    ...memberSedeValues,
    ...extras.map((value) => String(value || "").trim()).filter(Boolean),
  ])).sort((a, b) => a.localeCompare(b));

  memberSedeSelect.innerHTML = '<option value="">Selecione</option>';
  for (const sedeNome of options) {
    const option = document.createElement("option");
    option.value = sedeNome;
    option.textContent = sedeNome;
    memberSedeSelect.appendChild(option);
  }

  const preferredValue = extras.find((value) => String(value || "").trim()) || currentValue;
  if (preferredValue && options.includes(String(preferredValue).trim())) {
    memberSedeSelect.value = String(preferredValue).trim();
  }
}

function getCurrentCompetencia() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function syncMemberPrepaidField(member) {
  const input = qs("#member-meses-pagos");
  const info = qs("#member-meses-pagos-info");
  if (!input) return;
  const remaining = window.SystemCore.countPrepaidMonthsRemaining(member, getCurrentCompetencia());
  input.value = String(remaining);
  input.dataset.original = String(remaining);
  const field = qs("#member-meses-pagos-field");
  if (field) field.style.display = hasMensalidadeAdminAccess() ? "" : "none";
  if (info) {
    info.textContent = remaining > 0
      ? `Pago até ${formatCompetenciaBr(member.pagoAte)}. Cobranças só voltam depois disso.`
      : "Sem mensalidade antecipada.";
  }
}

function applyPrepaidMonthsToMember(memberId, pagoAte) {
  if (!pagoAte) return;
  let changed = false;
  db.payments.forEach((payment, idx) => {
    if (
      payment.memberId === memberId
      && payment.tipo === "cobranca"
      && (payment.status || "Pendente") === "Pendente"
      && payment.competencia
      && payment.competencia <= pagoAte
    ) {
      db.payments[idx] = {
        ...payment,
        status: "Cancelado",
        observacao: [payment.observacao, "Coberta por mensalidade antecipada"].filter(Boolean).join(" - "),
      };
      pushPaymentToApi(db.payments[idx]);
      changed = true;
    }
  });
  return changed;
}

function formatCompetenciaLong(competencia) {
  const [year, month] = String(competencia || "").split("-");
  const names = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const name = names[Number(month) - 1];
  return name ? `${name} de ${year}` : String(competencia || "-");
}

function getMemberPrepaidText(member) {
  const remaining = window.SystemCore.countPrepaidMonthsRemaining(member, getCurrentCompetencia());
  if (remaining <= 0) return "";
  return `Mensalidades antecipadas até ${formatCompetenciaLong(member.pagoAte)} (${remaining} ${remaining === 1 ? "mês" : "meses"})`;
}

function updatePaymentMemberPrepaidInfo() {
  const info = qs("#payment-member-prepaid-info");
  if (!info) return;
  const member = db.members.find((m) => m.id === paymentMemberSelect.value);
  const text = member ? getMemberPrepaidText(member) : "";
  info.textContent = text;
  info.style.display = text ? "" : "none";
}

function getMemberMensalidadeStatus(memberId, competencia = getCurrentCompetencia()) {
  const member = db.members.find((m) => m.id === memberId);
  if (window.SystemCore.isCompetenciaPrepaid(member, competencia)) {
    return { label: "Mensalidade paga", color: "#1a5c1a" };
  }

  const monthlyPayments = db.payments
    .filter((payment) => payment.memberId === memberId && payment.competencia === competencia)
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""));

  if (!monthlyPayments.length) {
    return { label: "Sem cobrança", color: "#555" };
  }

  const paidEntry = monthlyPayments.find(
    (payment) => (payment.status || (payment.data ? "Pago" : "Pendente")) === "Pago"
  );

  if (paidEntry) {
    return { label: "Mensalidade paga", color: "#1a5c1a" };
  }

  return { label: "Mensalidade pendente", color: "#7a541a" };
}

memberForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = qs("#member-id").value || genId("m");
  const existing = db.members.find((m) => m.id === id);
  const editingOwnMember = isMemberUser() && currentUser?.memberId === id;

  if (isMemberUser() && !editingOwnMember) {
    alert("Voce so pode editar o seu proprio cadastro.");
    return;
  }

  if (editingOwnMember && !existing) {
    alert("Nao foi possivel localizar o seu cadastro para edicao.");
    return;
  }

  const photoFile = memberPhotoInput.files[0];
  let photo = existing?.photo || "";
  const memberSenhaInput = qs("#member-senha");

  if (photoFile) {
    try {
      photo = await readImageFile(photoFile);
    } catch {
      photo = existing?.photo || "";
    }
  }

  const data = {
    id,
    nome: qs("#member-nome").value.trim(),
    codinome: qs("#member-codinome").value.trim(),
    padrinho: qs("#member-padrinho").value.trim(),
    originalCodinome: existing?.codinome || "",
    patente: qs("#member-patente").value,
    originalPatente: existing?.patente || "",
    nascimento: qs("#member-nascimento").value,
    entrada: qs("#member-entrada").value,
    celular: qs("#member-celular").value.replace(/\D/g, ''), // Salva apenas dígitos
    cep: qs("#member-cep").value.replace(/\D/g, ''),
    email: qs("#member-email").value.trim(),
    cnh: qs("#member-cnh").value.replace(/\D/g, ''),
    cnhCategoria: qs("#member-cnh-categoria").value.trim().toUpperCase(),
    cpf: qs("#member-cpf").value.replace(/\D/g, ''),
    senha: (memberSenhaInput?.value || "").trim(),
    redes: qs("#member-redes").value.trim(),
    observacao: canViewMemberObservation()
      ? (qs("#member-observacao")?.value || "").trim()
      : (existing?.observacao || ""),
    status: qs("#member-status").value,
    sangue: qs("#member-sangue").value,
    alergias: qs("#member-alergias").value.trim(),
    medicacoes: qs("#member-medicacoes").value.trim(),
    condicoes: qs("#member-condicoes").value.trim(),
    contatoEmergencia: qs("#member-contato-emergencia").value.trim(),
    telefoneEmergencia: qs("#member-telefone-emergencia").value.replace(/\D/g, ''),
    cns: qs("#member-cns").value.trim(),
    parentesco: qs("#member-parentesco").value.trim(),
    infoSaude: (qs("#member-info-saude")?.value || "").trim(),
    possuiMoto: document.querySelector("input[name='member-possui-moto']:checked")?.value || "nao",
    motoMarca: qs("#member-moto-marca").value.trim(),
    motoModelo: qs("#member-moto-modelo").value.trim(),
    motoAno: qs("#member-moto-ano").value.trim(),
    motoPlaca: qs("#member-moto-placa").value.trim().toUpperCase(),
    motoCor: qs("#member-moto-cor").value.trim(),
    sede: qs("#member-sede").value.trim(),
    cidade: qs("#member-cidade").value.trim(),
    numero: qs("#member-numero").value.trim(),
    complemento: qs("#member-complemento").value.trim(),
    bairro: qs("#member-bairro").value.trim(),
    estado: qs("#member-estado").value.trim(),
    endereco: qs("#member-endereco").value.trim(),
    photo,
    pagoAte: existing?.pagoAte || "",
  };

  const prepaidInput = qs("#member-meses-pagos");
  if (prepaidInput && hasMensalidadeAdminAccess() && !editingOwnMember) {
    const months = Number(prepaidInput.value || 0);
    if (!Number.isInteger(months) || months < 0 || months > 60) {
      alert("Informe uma quantidade válida de meses antecipados (0 a 60).");
      return;
    }
    if (String(months) !== (prepaidInput.dataset.original || "0")) {
      data.pagoAte = months > 0
        ? window.SystemCore.offsetCompetencia(getCurrentCompetencia(), months - 1)
        : "";
    }
  }

  if (!data.codinome || !data.cpf || !data.patente) {
    alert("Informe Apelido, CPF e Patente para salvar o membro.");
    return;
  }

  if (editingOwnMember && normalizePatent(data.patente) !== normalizePatent(existing?.patente)) {
    alert("Usuario comum nao pode alterar a patente.");
    return;
  }

  const duplicatedCpfMember = db.members.find(
    (member) => String(member?.cpf || "") === data.cpf && member.id !== id
  );
  if (duplicatedCpfMember) {
    alert("Ja existe um membro cadastrado com este CPF.");
    return;
  }

  const safeData = editingOwnMember
    ? {
        ...data,
        id: existing.id,
        codinome: existing.codinome,
        patente: existing.patente,
        cpf: existing.cpf,
        senha: existing.senha,
        status: existing.status || "Ativo",
      }
    : data;

  const submitButton = qs("#member-submit");
  setButtonBusy(submitButton, true, "Salvando...");

  try {
    const idx = db.members.findIndex((m) => m.id === id);
    if (idx >= 0) {
      db.members[idx] = safeData;
    } else {
      db.members.push(safeData);
    }
    syncMemberUsersFromMembers();
    applyPrepaidMonthsToMember(safeData.id, safeData.pagoAte);
    saveDb();
    pushMemberToApi(safeData);
    syncMemberUserToApi(safeData);
    clearMemberForm();
    closeMemberFormModal();
    renderMembers();
    populateMemberSelects();
    renderUsers();
    showToast("Membro salvo com sucesso.", "success");
  } finally {
    setButtonBusy(submitButton, false, "Salvar");
  }
});

async function searchMembersFromApi(term) {
  try {
    const url = `${API_BASE_URL}/members${term ? `?q=${encodeURIComponent(term)}` : ""}`;
    const response = await fetch(url);
    if (!response.ok) return null;
    const payload = await response.json();
    return Array.isArray(payload.members) ? payload.members : null;
  } catch {
    return null;
  }
}

function matchesMemberSearchTerm(member, term) {
  const lower = String(term || "").trim().toLowerCase();
  if (!lower) return true;
  return (
    String(member?.nome || "").toLowerCase().includes(lower) ||
    String(member?.codinome || "").toLowerCase().includes(lower) ||
    String(member?.sede || "").toLowerCase().includes(lower) ||
    String(member?.observacao || "").toLowerCase().includes(lower)
  );
}

async function renderMembers() {
  const currentMember = getCurrentMember();
  const memberViewOnly = isMemberUser();
  const term = memberSearch.value.trim();

  renderMemberObservationAlert();

  let items;
  if (term) {
    // Busca no banco via API
    memberList.innerHTML = '<div class="list-item">Buscando...</div>';
    const apiResults = await searchMembersFromApi(term);
    if (apiResults !== null) {
      // Sincroniza resultados no cache local sem substituir membros não buscados
      for (const m of apiResults) {
        const idx = db.members.findIndex((x) => x.id === m.id);
        if (idx >= 0) {
          db.members[idx] = m;
        } else {
          db.members.push(m);
        }
      }
      items = db.members.filter((m) => matchesMemberSearchTerm(m, term));
    } else {
      // Fallback: filtra localmente se API falhou
      items = db.members.filter((m) => matchesMemberSearchTerm(m, term));
    }
    // Restringe ao membro atual se for usuário comum
    if (memberViewOnly && currentMember) {
      items = items.filter((m) => m.id === currentMember.id);
    }
  } else {
    // Sem busca: usa cache local ordenado
    items = db.members
      .filter((m) => !memberViewOnly || (currentMember && m.id === currentMember.id))
      .sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
  }

  memberList.innerHTML = "";

  if (!items.length) {
    memberList.innerHTML =
      '<div class="list-item">Nenhum membro cadastrado.</div>';
    return;
  }

  for (const m of items) {
    const div = document.createElement("div");
    div.className = "list-item";
    const mensalidadeStatus = getMemberMensalidadeStatus(m.id);
    const hasObservation = hasMemberObservationText(m);

    if (m.photo) {
      const thumb = document.createElement("img");
      thumb.className = "member-photo-thumb";
      thumb.src = m.photo;
      thumb.alt = `Foto de ${m.nome}`;
      div.appendChild(thumb);
    }

    const header = document.createElement("div");
    header.className = "list-item-header";

    const title = document.createElement("div");
    title.className = "list-item-title";
    title.textContent = m.codinome || m.nome;
    title.style.cursor = "pointer";
    title.title = "Clique para consultar";
    title.addEventListener("click", () => {
      openMemberViewModal(m);
    });

    const badge = document.createElement("div");
    badge.className = "badge";
    badge.textContent = m.patente || "-";

    const statusBadge = document.createElement("div");
    statusBadge.className = "badge";
    statusBadge.textContent = m.status || "Ativo";
    statusBadge.style.background = m.status === 'Inativo' ? '#555' : m.status === 'Ex-membro' ? '#7a1a1a' : '#1a5c1a';

    const mensalidadeBadge = document.createElement("div");
    mensalidadeBadge.className = "badge";
    mensalidadeBadge.textContent = mensalidadeStatus.label;
    mensalidadeBadge.style.background = mensalidadeStatus.color;

      // Redireciona para pagamentos se clicar em "Mensalidade pendente"
      if (mensalidadeStatus.label === "Mensalidade pendente") {
        mensalidadeBadge.style.cursor = "pointer";
        mensalidadeBadge.title = "Clique para efetuar o pagamento";
        mensalidadeBadge.addEventListener("click", () => {
          console.log("[DEBUG] Clique na badge Mensalidade pendente!");
          if (typeof switchTab === "function") {
            console.log("[DEBUG] Chamando switchTab('tab-pagamentos')");
            switchTab('tab-pagamentos');
          } else {
            // fallback: tenta ativar aba manualmente
            const tabBtn = document.querySelector('[data-tab=\"tab-pagamentos\"]');
            if (tabBtn) {
              console.log("[DEBUG] Clicando no botão da aba de pagamentos");
              tabBtn.click();
            } else {
              console.log("[DEBUG] Botão da aba de pagamentos não encontrado!");
            }
          }
        });
      }

    header.appendChild(title);
    header.appendChild(badge);
    header.appendChild(statusBadge);
    header.appendChild(mensalidadeBadge);
    if (currentUser?.role === "admin" && hasObservation) {
      const observacaoBadge = document.createElement("div");
      observacaoBadge.className = "badge member-observacao-badge";
      observacaoBadge.textContent = "Observacao";
      observacaoBadge.title = "Este membro possui observacao preenchida.";
      header.appendChild(observacaoBadge);
    }

    const sub = document.createElement("div");
    sub.className = "list-item-sub";
    sub.textContent = `${m.nome || ""}`.trim() || "-";

    const secondary = document.createElement("div");
    secondary.className = "list-item-sub";
    secondary.textContent = `${m.cidade || ""} ${m.estado || ""} • ${m.sangue || "-"}`.trim();

    const extra = document.createElement("div");
    extra.className = "list-item-sub";
    const celularFormatado = m.celular ? formatPhone(m.celular) : "";
    extra.textContent = `${celularFormatado}${celularFormatado && m.email ? " • " : ""}${m.email || ""}${m.email && m.redes ? " • " : ""}${
      m.redes || ""
    }`.trim();

    const mensalidadeInfo = document.createElement("div");
    mensalidadeInfo.className = "list-item-sub";
    const prepaidText = getMemberPrepaidText(m);
    mensalidadeInfo.textContent = `Mensalidade atual: ${mensalidadeStatus.label}${prepaidText ? ` • ${prepaidText}` : ""}`;

    const observacaoInfo = document.createElement("div");
    observacaoInfo.className = "list-item-sub member-observacao-info";
    if (currentUser?.role === "admin" && hasObservation) {
      observacaoInfo.textContent = `Observacao: ${m.observacao}`;
    }

    const actions = document.createElement("div");
    actions.className = "list-item-actions";
    const showAdminActions = !isMemberUser();
    const canEdit = canEditMember(m);

    const btnView = document.createElement("button");
    btnView.className = "btn btn-secondary member-action-btn";
    btnView.textContent = "Consultar";
    btnView.style.fontSize = "0.65rem";
    btnView.addEventListener("click", () => {
      openMemberViewModal(m);
    });

    actions.appendChild(btnView);

    if (canEdit) {
      const btnEdit = document.createElement("button");
      btnEdit.className = "btn btn-secondary member-action-btn";
      btnEdit.textContent = "Editar";
      btnEdit.style.fontSize = "0.65rem";
      btnEdit.addEventListener("click", () => {
        loadMemberToForm(m);
      });

      actions.appendChild(btnEdit);
    }

    if (showAdminActions) {
      const btnPermissions = document.createElement("button");
      btnPermissions.className = "btn btn-secondary member-action-btn";
      btnPermissions.textContent = "Permissões";
      btnPermissions.style.fontSize = "0.65rem";
      btnPermissions.addEventListener("click", () => {
        openUserGrantsModalForMember(m);
      });

      const btnDel = document.createElement("button");
      btnDel.className = "btn btn-secondary member-action-btn";
      btnDel.textContent = "Excluir";
      btnDel.style.fontSize = "0.65rem";
      btnDel.addEventListener("click", () => {
        if (!confirm("Excluir este membro?")) return;
        db.members = db.members.filter((x) => x.id !== m.id);
        // Remove pagamentos associados
        const removedPaymentIds = db.payments.filter((p) => p.memberId === m.id).map((p) => p.id);
        db.payments = db.payments.filter((p) => p.memberId !== m.id);
        syncMemberUsersFromMembers();
        saveDb();
        deleteMemberFromApi(m.id);
        syncMemberUserToApi({ id: m.id }, "remove");
        removedPaymentIds.forEach((pid) => deletePaymentFromApi(pid));
        renderMembers();
        populateMemberSelects();
        renderPayments();
        renderUsers();
      });

      actions.appendChild(btnPermissions);
      actions.appendChild(btnDel);
    }

    div.appendChild(header);
    div.appendChild(sub);
    div.appendChild(secondary);
    div.appendChild(extra);
    div.appendChild(mensalidadeInfo);
    if (currentUser?.role === "admin" && hasObservation) {
      div.appendChild(observacaoInfo);
    }
    div.appendChild(actions);

    memberList.appendChild(div);
  }
}

function loadMemberToForm(m) {
  openMemberFormModal(true);
  syncMemberPrepaidField(m);
  setMemberFormRestrictedState(isMemberUser() && currentUser?.memberId === m.id);
  populateMemberSedeOptions([m?.sede]);
  qs("#member-id").value = m.id;
  qs("#member-nome").value = m.nome;
  qs("#member-codinome").value = m.codinome;
  qs("#member-padrinho").value = m.padrinho || "";
  qs("#member-patente").value = m.patente;
  qs("#member-nascimento").value = m.nascimento;
  qs("#member-entrada").value = m.entrada;
  qs("#member-celular").value = formatPhone(m.celular || "");
  qs("#member-email").value = m.email || "";
  qs("#member-cnh").value = m.cnh || "";
  qs("#member-cnh-categoria").value = m.cnhCategoria || "";
  qs("#member-cpf").value = formatCpf(m.cpf || "");
  qs("#member-redes").value = m.redes || "";
  const memberObservacaoInput = qs("#member-observacao");
  if (memberObservacaoInput) {
    memberObservacaoInput.value = canViewMemberObservation() ? (m.observacao || "") : "";
  }
  syncMemberObservacaoFieldVisibility();
  qs("#member-status").value = m.status || "Ativo";
  qs("#member-sangue").value = m.sangue || "";
  qs("#member-alergias").value = m.alergias || "";
  qs("#member-medicacoes").value = m.medicacoes || "";
  qs("#member-condicoes").value = m.condicoes || "";
  qs("#member-contato-emergencia").value = m.contatoEmergencia || "";
  qs("#member-telefone-emergencia").value = formatPhone(m.telefoneEmergencia || "");
  qs("#member-cns").value = m.cns || "";
  qs("#member-parentesco").value = m.parentesco || "";
  const memberInfoSaudeInput = qs("#member-info-saude");
  if (memberInfoSaudeInput) memberInfoSaudeInput.value = m.infoSaude || "";
  const possuiMoto = m.possuiMoto === "sim" ? "sim" : "nao";
  const motoRadio = document.querySelector(`input[name='member-possui-moto'][value='${possuiMoto}']`);
  if (motoRadio) motoRadio.checked = true;
  qs("#member-moto-marca").value = m.motoMarca || "";
  qs("#member-moto-modelo").value = m.motoModelo || "";
  qs("#member-moto-ano").value = m.motoAno || "";
  qs("#member-moto-placa").value = m.motoPlaca || "";
  qs("#member-moto-cor").value = m.motoCor || "";
  toggleMotoFields();
  qs("#member-sede").value = m.sede || "";
  qs("#member-cidade").value = m.cidade || "";
  const memberSenhaInput = qs("#member-senha");
  if (memberSenhaInput) memberSenhaInput.value = m.senha || "";
  qs("#member-redes").value = m.redes || "";
  qs("#member-estado").value = m.estado;
  qs("#member-cep").value = formatCep(m.cep || "");
  qs("#member-endereco").value = m.endereco;
  qs("#member-numero").value = m.numero || "";
  qs("#member-complemento").value = m.complemento || "";
  qs("#member-bairro").value = m.bairro || "";
  
  // Carrega a foto existente
  updateMemberPhotoPreview(m.photo || "");
}

let memberSearchTimer = null;
memberSearch.addEventListener("input", () => {
  clearTimeout(memberSearchTimer);
  memberSearchTimer = setTimeout(() => renderMembers(), 400);
});

// ---- Agenda ----
const agendaForm = qs("#agenda-form");
const agendaList = qs("#agenda-list");
const agendaSearch = qs("#agenda-search");
const agendaCancel = qs("#agenda-cancel");
const agendaOpenFormBtn = qs("#agenda-open-form");
const agendaFormModal = qs("#agenda-form-modal");
const agendaFormModalTitle = qs("#agenda-form-modal-title");
const agendaFormClose = qs("#agenda-form-close");
const agendaIdInput = qs("#agenda-id");
const agendaTituloInput = qs("#agenda-titulo");
const agendaDataInput = qs("#agenda-data");
const agendaHoraInput = qs("#agenda-hora");
const agendaLocalInput = qs("#agenda-local");
const agendaResponsavelInput = qs("#agenda-responsavel");
const agendaStatusInput = qs("#agenda-status");
const agendaParticipantesInput = qs("#agenda-participantes");
const agendaDescricaoInput = qs("#agenda-descricao");

function normalizeUpperText(value) {
  return String(value || "").toUpperCase();
}

function bindUppercaseInput(input) {
  if (!input) return;
  input.style.textTransform = "uppercase";
  input.addEventListener("input", () => {
    input.value = normalizeUpperText(input.value);
  });
}

bindUppercaseInput(agendaTituloInput);
bindUppercaseInput(agendaLocalInput);
bindUppercaseInput(agendaResponsavelInput);
bindUppercaseInput(agendaParticipantesInput);
bindUppercaseInput(agendaDescricaoInput);

function formatAgendaDateBr(dateStr) {
  if (!dateStr) return "Sem data";
  const [year, month, day] = String(dateStr).split("-");
  if (!year || !month || !day) return dateStr;
  return `${day}/${month}/${year}`;
}

function getAgendaMeetingEffectiveStatus(meeting, now = new Date()) {
  if (typeof window !== "undefined" && typeof window.getAgendaMeetingStatus === "function") {
    return window.getAgendaMeetingStatus(meeting, now);
  }

  const status = String(meeting?.status || "Agendada").trim() || "Agendada";
  if (status === "Cancelada" || status === "Realizada") return status;

  const scheduledAt = new Date(`${String(meeting?.data || "").trim()}T${String(meeting?.hora || "00:00").trim() || "00:00"}`);
  if (!Number.isFinite(scheduledAt.getTime())) return status;

  return scheduledAt <= now ? "Realizada" : status;
}

function syncAgendaMeetingsStatus(now = new Date()) {
  if (!Array.isArray(db.meetings)) db.meetings = [];
  if (typeof window !== "undefined" && typeof window.syncAgendaMeetingStatuses === "function") {
    const updatedMeetings = window.syncAgendaMeetingStatuses(db.meetings, now);
    const changed = updatedMeetings.some((meeting, index) => meeting?.status !== db.meetings[index]?.status);
    if (changed) {
      db.meetings = updatedMeetings;
      saveDb();
    }
    return db.meetings;
  }

  const updatedMeetings = db.meetings.map((meeting) => {
    const nextStatus = getAgendaMeetingEffectiveStatus(meeting, now);
    return nextStatus === meeting.status ? meeting : { ...meeting, status: nextStatus };
  });

  const changed = updatedMeetings.some((meeting, index) => meeting?.status !== db.meetings[index]?.status);
  if (changed) {
    db.meetings = updatedMeetings;
    saveDb();
  }
  return db.meetings;
}

function getAgendaStatusMeta(meeting, now = new Date()) {
  const status = getAgendaMeetingEffectiveStatus(meeting, now);
  if (status === "Realizada") return { label: "Realizada", color: "#1a5c1a" };
  if (status === "Cancelada") return { label: "Cancelada", color: "#8a1f1f" };
  return { label: "Agendada", color: "#1f4a8a" };
}

function openAgendaFormModal() {
  if (!agendaFormModal) return;
  clearAgendaForm();
  if (agendaFormModalTitle) agendaFormModalTitle.textContent = "Nova Reunião";
  openOverlayModal(agendaFormModal);
}

function closeAgendaFormModal() {
  if (!agendaFormModal) return;
  closeOverlayModal(agendaFormModal);
}

function clearAgendaForm() {
  if (!agendaForm) return;
  agendaForm.reset();
  if (agendaIdInput) agendaIdInput.value = "";
  if (agendaStatusInput) agendaStatusInput.value = "Agendada";
  if (agendaDataInput && !agendaDataInput.value) {
    agendaDataInput.value = getTodayIsoDate();
  }
}

function loadAgendaToForm(meeting) {
  if (!canManageAgenda()) {
    alert("Usuario comum nao tem permissao para editar reunioes.");
    return;
  }
  if (!meeting || !agendaForm) return;
  const effectiveMeeting = { ...meeting, status: getAgendaMeetingEffectiveStatus(meeting, new Date()) };
  if (agendaIdInput) agendaIdInput.value = effectiveMeeting.id || "";
  if (agendaTituloInput) agendaTituloInput.value = normalizeUpperText(effectiveMeeting.titulo);
  if (agendaDataInput) agendaDataInput.value = effectiveMeeting.data || "";
  if (agendaHoraInput) agendaHoraInput.value = effectiveMeeting.hora || "";
  if (agendaLocalInput) agendaLocalInput.value = normalizeUpperText(effectiveMeeting.local);
  if (agendaResponsavelInput) agendaResponsavelInput.value = normalizeUpperText(effectiveMeeting.responsavel);
  if (agendaStatusInput) agendaStatusInput.value = effectiveMeeting.status || "Agendada";
  if (agendaParticipantesInput) agendaParticipantesInput.value = normalizeUpperText(effectiveMeeting.participantes);
  if (agendaDescricaoInput) agendaDescricaoInput.value = normalizeUpperText(effectiveMeeting.descricao);
  if (agendaFormModalTitle) agendaFormModalTitle.textContent = "Editar Reunião";
  openOverlayModal(agendaFormModal);
  switchTab("tab-agenda");
}

function getAgendaSortValue(meeting) {
  const data = String(meeting?.data || "").trim();
  if (!data) return Number.MAX_SAFE_INTEGER;
  const hora = String(meeting?.hora || "00:00").trim() || "00:00";
  const dt = new Date(`${data}T${hora}`);
  const value = dt.getTime();
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function matchesAgendaSearch(meeting, term) {
  const q = String(term || "").trim().toLowerCase();
  if (!q) return true;
  return (
    String(meeting?.titulo || "").toLowerCase().includes(q) ||
    String(meeting?.local || "").toLowerCase().includes(q) ||
    String(meeting?.responsavel || "").toLowerCase().includes(q) ||
    String(meeting?.participantes || "").toLowerCase().includes(q)
  );
}

function renderAgenda() {
  if (!agendaList) return;
  if (!Array.isArray(db.meetings)) db.meetings = [];

  const now = new Date();
  syncAgendaMeetingsStatus(now);

  const term = agendaSearch?.value || "";
  const items = [...db.meetings]
    .map((meeting) => ({ ...meeting, status: getAgendaMeetingEffectiveStatus(meeting, now) }))
    .filter((meeting) => matchesAgendaSearch(meeting, term))
    .sort((a, b) => getAgendaSortValue(a) - getAgendaSortValue(b));

  agendaList.innerHTML = "";

  if (!items.length) {
    agendaList.innerHTML = '<div class="list-item">Nenhuma reunião agendada.</div>';
    return;
  }

  for (const meeting of items) {
    const card = document.createElement("div");
    card.className = "list-item";

    const originalStatus = String(meeting?.status || "Agendada").trim() || "Agendada";
    const effectiveStatus = getAgendaMeetingEffectiveStatus(meeting, now);
    const statusMeta = getAgendaStatusMeta(meeting, now);
    const dataHora = `${formatAgendaDateBr(meeting?.data)}${meeting?.hora ? ` às ${meeting.hora}` : ""}`;
    const wasAutoCompleted = originalStatus === "Agendada" && effectiveStatus === "Realizada";

    const title = document.createElement("div");
    title.style.fontWeight = "700";
    title.textContent = meeting?.titulo || "Reunião";

    const status = document.createElement("div");
    status.style.marginTop = "6px";
    status.innerHTML = `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${statusMeta.color};color:#fff;font-size:0.72rem;">${escapeHtml(statusMeta.label)}</span>`;

    const info = document.createElement("div");
    info.style.marginTop = "8px";
    info.style.fontSize = "0.86rem";
    info.style.opacity = "0.9";
    const extraMessage = wasAutoCompleted
      ? '<div style="margin-bottom:6px;color:#4caf50;font-weight:700;">Finalizada automaticamente</div>'
      : "";
    info.innerHTML = `
      ${extraMessage}
      <div><strong>Quando:</strong> ${escapeHtml(dataHora)}</div>
      <div><strong>Local:</strong> ${escapeHtml(meeting?.local || "-")}</div>
      <div><strong>Responsável:</strong> ${escapeHtml(meeting?.responsavel || "-")}</div>
      <div><strong>Participantes:</strong> ${escapeHtml(meeting?.participantes || "-")}</div>
      <div><strong>Pauta:</strong> ${escapeHtml(meeting?.descricao || "-")}</div>
    `;

    const actions = document.createElement("div");
    actions.className = "list-item-actions";
    actions.style.marginTop = "10px";

    if (canManageAgenda()) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary member-action-btn";
      editBtn.textContent = "Editar";
      editBtn.addEventListener("click", () => loadAgendaToForm(meeting));

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-secondary member-action-btn";
      deleteBtn.textContent = "Excluir";
      deleteBtn.addEventListener("click", () => {
        if (!confirm("Excluir esta reunião da agenda?")) return;
        db.meetings = db.meetings.filter((item) => item.id !== meeting.id);
        saveDb();
        renderAgenda();
      });

      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);
    }
    card.appendChild(title);
    card.appendChild(status);
    card.appendChild(info);
    if (actions.childElementCount > 0) card.appendChild(actions);
    agendaList.appendChild(card);
  }
}

if (agendaForm) {
  agendaForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!canManageAgenda()) {
      alert("Usuario comum nao tem permissao para agendar reunioes.");
      return;
    }
    const id = (agendaIdInput?.value || "").trim() || genId("ag");
    const titulo = normalizeUpperText((agendaTituloInput?.value || "").trim());
    const data = (agendaDataInput?.value || "").trim();
    const hora = (agendaHoraInput?.value || "").trim();
    const local = normalizeUpperText((agendaLocalInput?.value || "").trim());

    if (!titulo || !data || !hora || !local) {
      alert("Informe Título, Data, Hora e Local da reunião.");
      return;
    }

    const meetingData = {
      id,
      titulo,
      data,
      hora,
      local,
      responsavel: normalizeUpperText((agendaResponsavelInput?.value || "").trim()),
      status: (agendaStatusInput?.value || "Agendada").trim() || "Agendada",
      participantes: normalizeUpperText((agendaParticipantesInput?.value || "").trim()),
      descricao: normalizeUpperText((agendaDescricaoInput?.value || "").trim()),
      updatedAt: new Date().toISOString(),
    };

    const index = db.meetings.findIndex((item) => item.id === id);
    if (index >= 0) {
      db.meetings[index] = { ...db.meetings[index], ...meetingData };
    } else {
      db.meetings.push({ ...meetingData, createdAt: new Date().toISOString() });
    }

    saveDb();
    clearAgendaForm();
    closeAgendaFormModal();
    renderAgenda();
  });
}

if (agendaOpenFormBtn) {
  agendaOpenFormBtn.addEventListener("click", () => {
    openAgendaFormModal();
  });
}

if (agendaFormClose) {
  agendaFormClose.addEventListener("click", () => {
    closeAgendaFormModal();
  });
}

if (agendaCancel) {
  agendaCancel.addEventListener("click", (e) => {
    e.preventDefault();
    closeAgendaFormModal();
  });
}

let agendaSearchTimer = null;
if (agendaSearch) {
  agendaSearch.addEventListener("input", () => {
    clearTimeout(agendaSearchTimer);
    agendaSearchTimer = setTimeout(() => renderAgenda(), 250);
  });
}

clearAgendaForm();

// ---- Pagamentos ----
const paymentForm = qs("#payment-form");
const paymentList = qs("#payment-list");
const paymentCancel = qs("#payment-cancel");
const paymentMemberSelect = qs("#payment-member");
const paymentFilterMember = qs("#payment-filter-member");
const paymentFilterCompetencia = qs("#payment-filter-competencia");
const paymentMonthsInput = qs("#payment-months");
const paymentPixKeyInput = qs("#payment-pix-key");
const paymentBulkCompetencia = qs("#payment-bulk-competencia");
const paymentBulkValor = qs("#payment-bulk-valor");
const paymentSendAllBtn = qs("#payment-send-all");
const paymentReceiptInput = qs("#payment-receipt");
const paymentReceiptStatus = qs("#payment-receipt-status");
const paymentReceiptViewBtn = qs("#payment-receipt-view");
const paymentOpenBtn = qs("#payment-open-form");
const paymentModal = qs("#payment-entry-modal");
const paymentCloseBtn = qs("#payment-close");
const expenseOpenBtn = qs("#payment-open-expenses");
const expenseModal = qs("#expense-entry-modal");
const expenseCloseBtn = qs("#expense-close");
const expenseForm = qs("#expense-form");
const expenseCancel = qs("#expense-cancel");
const expenseList = qs("#expense-list");
const expenseFilterMonth = qs("#expense-filter-month");
const expenseFilterCategory = qs("#expense-filter-category");
const paymentStatusSearchOpenBtn = qs("#payment-status-search-open");
const paymentStatusModal = qs("#payment-status-modal");
const paymentStatusCloseBtn = qs("#payment-status-close");
const paymentStatusCompetencia = qs("#payment-status-competencia");
const paymentStatusSearchBtn = qs("#payment-status-search-btn");
const paymentStatusSummary = qs("#payment-status-summary");
const paymentStatusResults = qs("#payment-status-results");
const whatsappBulkModal = qs("#whatsapp-bulk-modal");
const whatsappBulkCloseBtn = qs("#whatsapp-bulk-close");
const whatsappBulkFinishBtn = qs("#whatsapp-bulk-finish");
const whatsappBulkNextBtn = qs("#whatsapp-bulk-next");
const whatsappBulkProgress = qs("#whatsapp-bulk-progress");
const whatsappBulkCurrent = qs("#whatsapp-bulk-current");

if (paymentPixKeyInput) {
  paymentPixKeyInput.readOnly = true;
  paymentPixKeyInput.style.pointerEvents = "none";
  paymentPixKeyInput.style.opacity = "0.7";
}

let whatsappBulkQueue = [];
let whatsappBulkIndex = 0;

function closeWhatsappBulkModal() {
  if (!whatsappBulkModal) return;
  closeOverlayModal(whatsappBulkModal);
}

function updateWhatsappBulkModalState() {
  if (!whatsappBulkProgress || !whatsappBulkCurrent || !whatsappBulkNextBtn) return;

  const total = whatsappBulkQueue.length;
  const currentPosition = Math.min(whatsappBulkIndex + 1, total);
  whatsappBulkProgress.textContent = `${Math.min(whatsappBulkIndex, total)}/${total} enviados`;

  if (whatsappBulkIndex >= total) {
    whatsappBulkCurrent.textContent = "Fila concluída. Todas as conversas foram abertas.";
    whatsappBulkNextBtn.disabled = true;
    return;
  }

  const currentItem = whatsappBulkQueue[whatsappBulkIndex];
  whatsappBulkCurrent.textContent = `Próximo (${currentPosition}/${total}): ${currentItem.label}`;
  whatsappBulkNextBtn.disabled = false;
}

function openWhatsappBulkModal(queueItems) {
  if (!whatsappBulkModal) return;

  whatsappBulkQueue = queueItems;
  whatsappBulkIndex = 0;
  openOverlayModal(whatsappBulkModal);
  updateWhatsappBulkModalState();
}

function openNextWhatsappFromBulkQueue() {
  if (whatsappBulkIndex >= whatsappBulkQueue.length) {
    updateWhatsappBulkModalState();
    return;
  }

  const currentItem = whatsappBulkQueue[whatsappBulkIndex];
  const popup = window.open(currentItem.url, "_blank");
  if (!popup) {
    alert("O navegador bloqueou a nova aba do WhatsApp. Permita pop-ups para continuar o envio.");
    return;
  }

  whatsappBulkIndex += 1;
  updateWhatsappBulkModalState();
}

if (whatsappBulkCloseBtn) whatsappBulkCloseBtn.addEventListener("click", closeWhatsappBulkModal);
if (whatsappBulkFinishBtn) whatsappBulkFinishBtn.addEventListener("click", closeWhatsappBulkModal);
if (whatsappBulkNextBtn) whatsappBulkNextBtn.addEventListener("click", openNextWhatsappFromBulkQueue);

function updatePaymentReceiptFormState(payment) {
  if (!paymentReceiptStatus || !paymentReceiptViewBtn) return;

  const hasReceipt = !!payment?.comprovante;
  paymentReceiptStatus.textContent = hasReceipt
    ? `Comprovante salvo: ${payment.comprovanteNome || "arquivo anexado"}`
    : "Nenhum comprovante salvo.";
  paymentReceiptViewBtn.style.display = hasReceipt ? "inline-flex" : "none";
  paymentReceiptViewBtn.onclick = hasReceipt
    ? () => openReceiptPopup(payment.comprovante)
    : null;
}

function clearPaymentForm() {
  paymentForm.reset();
  qs("#payment-id").value = "";
  if (paymentMonthsInput) paymentMonthsInput.disabled = false;
  if (paymentReceiptInput) paymentReceiptInput.value = "";
  updatePaymentReceiptFormState(null);
  updatePaymentMemberPrepaidInfo();
}

paymentMemberSelect.addEventListener("change", updatePaymentMemberPrepaidInfo);

if (!Array.isArray(db.expenses)) db.expenses = [];

function openPaymentModal() {
  if (!paymentModal) return;
  if (hasLimitedMensalidadeAccess()) {
    alert("Voce nao tem permissao para cadastrar ou editar mensalidades.");
    return;
  }
  openOverlayModal(paymentModal);
}

function closePaymentModal() {
  if (!paymentModal) return;
  closeOverlayModal(paymentModal);
}

function clearExpenseForm() {
  if (!expenseForm) return;
  expenseForm.reset();
  qs("#expense-id").value = "";
  qs("#expense-date").value = getTodayIsoDate();
  populateExpenseSedeOptions();
}

function getExpenseSedeNames(extra = []) {
  const names = Array.isArray(db?.settings?.headquarters)
    ? db.settings.headquarters.map((item) => String(item?.nome || "").trim())
    : [];
  const used = Array.isArray(db?.expenses) ? db.expenses.map((e) => String(e?.sede || "").trim()) : [];
  return [...new Set([...names, ...used, ...extra.map((v) => String(v || "").trim())].filter(Boolean))].sort(
    (a, b) => a.localeCompare(b)
  );
}

function populateExpenseSedeOptions(selected = "") {
  const formSelect = qs("#expense-sede");
  const filterSelect = qs("#expense-filter-sede");
  const names = getExpenseSedeNames([selected]);
  if (formSelect) {
    formSelect.innerHTML =
      '<option value="">Selecione</option>' +
      names.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
    formSelect.value = selected || "";
  }
  if (filterSelect) {
    const current = filterSelect.value;
    filterSelect.innerHTML =
      '<option value="">Todas as sedes</option>' +
      names.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
    filterSelect.value = names.includes(current) ? current : "";
  }
}

function renderExpenses() {
  if (!expenseList) return;

  const filterMonth = String(expenseFilterMonth?.value || "").trim();
  const filterCategory = String(expenseFilterCategory?.value || "").trim().toLowerCase();
  populateExpenseSedeOptions(qs("#expense-sede")?.value || "");
  const filterSede = String(qs("#expense-filter-sede")?.value || "");

  const items = (Array.isArray(db.expenses) ? [...db.expenses] : [])
    .filter((expense) => {
      if (filterSede && String(expense?.sede || "") !== filterSede) return false;
      if (filterMonth && !String(expense?.date || "").startsWith(filterMonth)) return false;
      if (filterCategory) {
        const category = String(expense?.category || "").toLowerCase();
        if (!category.includes(filterCategory)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  expenseList.innerHTML = "";

  if (!items.length) {
    expenseList.innerHTML = '<div class="list-item">Nenhuma despesa cadastrada.</div>';
    return;
  }

  for (const expense of items) {
    const div = document.createElement("div");
    div.className = "list-item";

    const header = document.createElement("div");
    header.className = "list-item-header";

    const title = document.createElement("div");
    title.className = "list-item-title";
    title.textContent = expense.description || "Despesa sem descrição";

    const badge = document.createElement("div");
    badge.className = "badge";
    badge.textContent = `R$ ${Number(expense.value || 0).toFixed(2)}`;

    header.appendChild(title);
    header.appendChild(badge);

    const sub = document.createElement("div");
    sub.className = "list-item-sub";
    const dateText = expense.date ? formatDateBr(expense.date) : "-";
    sub.textContent = `${expense.sede || "Sem sede"} • ${expense.category || "Sem categoria"} • ${dateText} • ${expense.note || ""}`;

    const actions = document.createElement("div");
    actions.className = "list-item-actions";

    const btnEdit = document.createElement("button");
    btnEdit.className = "btn btn-secondary";
    btnEdit.textContent = "Editar";
    btnEdit.style.fontSize = "0.65rem";
    btnEdit.addEventListener("click", () => {
      qs("#expense-id").value = expense.id;
      qs("#expense-date").value = expense.date || "";
      populateExpenseSedeOptions(expense.sede || "");
      qs("#expense-category").value = expense.category || "";
      qs("#expense-description").value = expense.description || "";
      qs("#expense-value").value = Number(expense.value || 0);
      qs("#expense-note").value = expense.note || "";
    });

    const btnDel = document.createElement("button");
    btnDel.className = "btn btn-secondary";
    btnDel.textContent = "Excluir";
    btnDel.style.fontSize = "0.65rem";
    btnDel.addEventListener("click", () => {
      if (!confirm("Excluir esta despesa?")) return;
      db.expenses = db.expenses.filter((item) => item.id !== expense.id);
      saveDb();
      renderExpenses();
    });

    actions.appendChild(btnEdit);
    actions.appendChild(btnDel);

    div.appendChild(header);
    div.appendChild(sub);
    div.appendChild(actions);
    expenseList.appendChild(div);
  }
}

function openExpenseModal() {
  if (!expenseModal) return;
  if (!hasExpenseAccess()) {
    alert("Voce nao tem permissao para cadastrar despesas.");
    return;
  }
  clearExpenseForm();
  renderExpenses();
  openOverlayModal(expenseModal);
}

function closeExpenseModal() {
  if (!expenseModal) return;
  closeOverlayModal(expenseModal);
}

function getPaymentStatusSearchMembers(competencia) {
  const visibleMembers = hasLimitedMensalidadeAccess() && currentUser?.memberId
    ? db.members.filter((member) => member.id === currentUser.memberId)
    : db.members.filter((member) => !isBlockedMemberStatus(member));

  return visibleMembers
    .sort((a, b) => (a.codinome || a.nome || "").localeCompare(b.codinome || b.nome || ""))
    .map((member) => {
      const status = getMemberMensalidadeStatus(member.id, competencia);
      return {
        member,
        statusLabel: status.label,
      };
    });
}

function buildPaymentStatusMemberLabel(member) {
  const codinome = String(member?.codinome || "").trim();
  const nome = String(member?.nome || "").trim();
  const patente = String(member?.patente || "").trim();
  const mainLabel = codinome || nome || "Membro sem nome";
  return patente ? `${patente} ${mainLabel}` : mainLabel;
}

function renderPaymentStatusSearch() {
  if (!paymentStatusSummary || !paymentStatusResults) return;

  const competencia = paymentStatusCompetencia?.value || getCurrentCompetencia();
  const membersByStatus = getPaymentStatusSearchMembers(competencia);
  const paidMembers = membersByStatus.filter((entry) => entry.statusLabel === "Mensalidade paga");
  const pendingMembers = membersByStatus.filter((entry) => entry.statusLabel !== "Mensalidade paga");

  paymentStatusSummary.innerHTML = `
    <div class="payment-status-stat paid">
      <strong>${paidMembers.length}</strong>
      <span>Efetuaram pagamento</span>
    </div>
    <div class="payment-status-stat pending">
      <strong>${pendingMembers.length}</strong>
      <span>Ainda pendentes</span>
    </div>
  `;

  const buildRows = (items, emptyMessage) => {
    if (!items.length) {
      return `<div class="payment-status-empty">${escapeHtml(emptyMessage)}</div>`;
    }

    return items
      .map(({ member, statusLabel }) => {
        const label = buildPaymentStatusMemberLabel(member);
        const city = String(member?.cidade || "").trim();
        return `
          <div class="payment-status-row">
            <div>
              <div class="payment-status-name">${escapeHtml(label)}</div>
              <div class="payment-status-meta">${escapeHtml(city || "Sem cidade cadastrada")}</div>
            </div>
            <span class="payment-status-badge ${statusLabel === "Mensalidade paga" ? "paid" : "pending"}">
              ${escapeHtml(statusLabel === "Mensalidade paga" ? "Pago" : statusLabel === "Mensalidade pendente" ? "Pendente" : "Sem cobrança")}
            </span>
          </div>
        `;
      })
      .join("");
  };

  paymentStatusResults.innerHTML = `
    <div class="payment-status-group">
      <h4>Efetuaram pagamento</h4>
      ${buildRows(paidMembers, "Nenhum pagamento confirmado nesta competência.")}
    </div>
    <div class="payment-status-group">
      <h4>Pendentes</h4>
      ${buildRows(pendingMembers, "Nenhum membro pendente nesta competência.")}
    </div>
  `;
}

function openPaymentStatusModal() {
  if (!paymentStatusModal) return;
  if (!hasMensalidadeAdminAccess()) return;
  if (paymentStatusCompetencia && !paymentStatusCompetencia.value) {
    paymentStatusCompetencia.value = paymentFilterCompetencia.value || getCurrentCompetencia();
  }
  renderPaymentStatusSearch();
  openOverlayModal(paymentStatusModal);
}

function closePaymentStatusModal() {
  if (!paymentStatusModal) return;
  closeOverlayModal(paymentStatusModal);
}

paymentCancel.addEventListener("click", () => {
  clearPaymentForm();
  closePaymentModal();
});

if (paymentOpenBtn) {
  paymentOpenBtn.addEventListener("click", () => {
    clearPaymentForm();
    openPaymentModal();
  });
}

if (paymentCloseBtn) {
  paymentCloseBtn.addEventListener("click", closePaymentModal);
}

if (expenseOpenBtn) {
  expenseOpenBtn.addEventListener("click", openExpenseModal);
}

// Fallback de clique para cenarios onde o botao e recriado dinamicamente.
document.addEventListener("click", (event) => {
  const trigger = event.target?.closest?.("#payment-open-expenses");
  if (trigger) openExpenseModal();
});

if (expenseCloseBtn) {
  expenseCloseBtn.addEventListener("click", closeExpenseModal);
}

if (expenseCancel) {
  expenseCancel.addEventListener("click", () => {
    clearExpenseForm();
    closeExpenseModal();
  });
}

if (expenseFilterMonth) {
  expenseFilterMonth.addEventListener("change", renderExpenses);
}

qs("#expense-filter-sede")?.addEventListener("change", renderExpenses);

if (expenseFilterCategory) {
  expenseFilterCategory.addEventListener("input", renderExpenses);
}

if (expenseForm) {
  expenseForm.addEventListener("submit", (e) => {
    e.preventDefault();

    if (!hasExpenseAccess()) {
      alert("Voce nao tem permissao para cadastrar despesas.");
      return;
    }

    const id = qs("#expense-id").value || genId("d");
    const data = {
      id,
      date: qs("#expense-date").value,
      sede: qs("#expense-sede").value,
      category: qs("#expense-category").value.trim(),
      description: qs("#expense-description").value.trim(),
      value: parseFloat(qs("#expense-value").value || "0"),
      note: qs("#expense-note").value.trim(),
    };

    if (!data.description) {
      alert("Informe a descrição da despesa.");
      return;
    }

    if (!data.value || data.value <= 0) {
      alert("Informe um valor de despesa maior que zero.");
      return;
    }

    const idx = db.expenses.findIndex((item) => item.id === id);
    if (idx >= 0) db.expenses[idx] = data;
    else db.expenses.push(data);

    saveDb();
    clearExpenseForm();
    renderExpenses();
  });
}

if (paymentStatusSearchOpenBtn) {
  paymentStatusSearchOpenBtn.addEventListener("click", openPaymentStatusModal);
}

if (paymentStatusCloseBtn) {
  paymentStatusCloseBtn.addEventListener("click", closePaymentStatusModal);
}

if (paymentStatusSearchBtn) {
  paymentStatusSearchBtn.addEventListener("click", renderPaymentStatusSearch);
}

paymentForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (hasLimitedMensalidadeAccess()) {
    alert("Voce nao tem permissao para cadastrar ou editar mensalidades.");
    return;
  }
  const id = qs("#payment-id").value || genId("p");
  const existing = db.payments.find((p) => p.id === id);
  const dataPagamento = qs("#payment-data").value;
  const monthsToRegister = Number(paymentMonthsInput ? paymentMonthsInput.value : 1);
  let comprovante = existing?.comprovante || "";
  let comprovanteNome = existing?.comprovanteNome || "";

  if (!Number.isInteger(monthsToRegister) || monthsToRegister < 1) {
    alert("Informe uma quantidade válida de mensalidades.");
    return;
  }
  if (existing && monthsToRegister > 1) {
    alert("Edite uma mensalidade por vez; para antecipar, inicie um novo cadastro.");
    return;
  }
  if (monthsToRegister > 1 && !dataPagamento) {
    alert("Informe a data do pagamento para registrar mensalidades antecipadas.");
    return;
  }

  if (paymentReceiptInput?.files?.[0]) {
    const receiptFile = paymentReceiptInput.files[0];
    if (!isSupportedReceiptFile(receiptFile)) {
      alert("Formato invalido. Envie comprovante em JPG, PNG ou PDF.");
      return;
    }

    try {
      comprovante = await readImageFile(receiptFile);
      comprovanteNome = receiptFile.name;
    } catch {
      alert("Falha ao salvar o comprovante selecionado.");
      return;
    }
  }

  const data = {
    id,
    memberId: paymentMemberSelect.value || null,
    competencia: qs("#payment-competencia").value,
    data: dataPagamento,
    vencimento: existing?.vencimento || "",
    valor: parseFloat(qs("#payment-valor").value || "0"),
    observacao: qs("#payment-observacao").value.trim(),
    tipo: existing?.tipo || "pagamento",
    status: dataPagamento ? "Pago" : (existing?.status || "Pendente"),
    pixKey: existing?.pixKey || db.settings.pixKey || "",
    comprovante,
    comprovanteNome,
  };

  const paymentValidation = validatePaymentRegistration(data);
  if (!paymentValidation.ok) {
    alert(paymentValidation.error);
    return;
  }

  const submitButton = qs("#payment-submit");
  setButtonBusy(submitButton, true, "Salvando...");

  try {
    let registeredCount = 0;
    let alreadyPaidCount = 0;
    const paymentsToSave = [];

    if (monthsToRegister === 1) {
      paymentsToSave.push(data);
    } else {
      for (let offset = 0; offset < monthsToRegister; offset += 1) {
        const competencia = window.SystemCore.offsetCompetencia(data.competencia, offset);
        if (!competencia) {
          alert("A competência inicial é inválida.");
          return;
        }

        const previous = db.payments.find(
          (payment) => payment.memberId === data.memberId && payment.competencia === competencia
        );
        if (window.SystemCore.hasPaidMonthlyPayment(db.payments, data.memberId, competencia)) {
          alreadyPaidCount += 1;
          continue;
        }

        paymentsToSave.push({
          ...data,
          id: previous?.id || (offset === 0 ? id : genId("p")),
          competencia,
          vencimento: previous?.vencimento || competenciaToDueDate(competencia),
          observacao: [data.observacao, "Mensalidade antecipada"].filter(Boolean).join(" - "),
          tipo: "pagamento",
          status: "Pago",
          comprovante: data.comprovante || previous?.comprovante || "",
          comprovanteNome: data.comprovanteNome || previous?.comprovanteNome || "",
        });
      }
    }

    if (!paymentsToSave.length) {
      alert("Todas as competências selecionadas já estavam pagas. Nenhuma mensalidade foi duplicada.");
      return;
    }

    for (const payment of paymentsToSave) {
      const idx = db.payments.findIndex((item) => item.id === payment.id);
      if (idx >= 0) db.payments[idx] = payment;
      else db.payments.push(payment);
      pushPaymentToApi(payment);
      registeredCount += 1;
    }
    if (monthsToRegister > 1) {
      const member = db.members.find((m) => m.id === data.memberId);
      const lastPaid = paymentsToSave.map((p) => p.competencia).sort().pop();
      const contiguousFrom = member?.pagoAte && member.pagoAte >= getCurrentCompetencia()
        ? window.SystemCore.offsetCompetencia(member.pagoAte, 1)
        : getCurrentCompetencia();
      if (member && lastPaid && data.competencia <= contiguousFrom && lastPaid > (member.pagoAte || "")) {
        member.pagoAte = lastPaid;
        pushMemberToApi(member);
      }
    }
    saveDb();
    clearPaymentForm();
    closePaymentModal();
    renderPayments();
    updateReports();
    const message = monthsToRegister > 1
      ? `${registeredCount} mensalidade(s) antecipada(s) registrada(s).${alreadyPaidCount ? ` ${alreadyPaidCount} já estavam pagas e foram ignoradas.` : ""}`
      : "Mensalidade salva com sucesso.";
    showToast(message, "success");
  } finally {
    setButtonBusy(submitButton, false, "Salvar");
  }
});

function competenciaToDueDate(competencia) {
  if (!competencia) return "";
  const [year, month] = competencia.split("-");
  if (!year || !month) return "";
  return `${year}-${month}-10`;
}

function formatCompetenciaBr(competencia) {
  const [year, month] = String(competencia || "").split("-");
  if (!year || !month) return competencia || "-";
  return `${month}/${year}`;
}

function buildChargeMemberDisplayName(member) {
  const nickname = String(member?.codinome || "").trim();
  const patente = String(member?.patente || "").trim();
  const nome = String(member?.nome || "").trim();

  if (nickname && patente) return `${patente} ${nickname}`;
  if (nickname) return nickname;
  if (nome && patente) return `${patente} ${nome}`;
  return nome || "membro";
}

function buildPixMessage(memberName, valor, competencia, dueDate, pixKey) {
  const competenciaBr = formatCompetenciaBr(competencia);
  return [
    `Olá ${memberName},`,
    `mensalidade de ${competenciaBr} no valor de R$ ${valor.toFixed(2)}.`,
    `Vencimento: ${formatDateBr(dueDate)}.`,
    `Chave Pix: ${pixKey}`,
  ].join("\n");
}

function formatPixAmount(amount) {
  return Number(amount || 0).toFixed(2);
}

function normalizePixValue(value, maxLength = 99) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .,:;@_\-\/]/g, "")
    .trim()
    .slice(0, maxLength);
}

function buildPixField(id, value) {
  const stringValue = String(value || "");
  return `${id}${String(stringValue.length).padStart(2, "0")}${stringValue}`;
}

function crc16Ccitt(payload) {
  let crc = 0xffff;

  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function buildPixPayload({ pixKey, amount, description, txid }) {
  const cleanedPixKey = String(pixKey || "").trim();
  const pixDescription = normalizePixValue(description, 72);
  const merchantName = normalizePixValue("Motoclube", 25) || "MOTOCLUBE";
  const merchantCity = normalizePixValue("Cidade", 15) || "CIDADE";
  const transactionId = normalizePixValue(txid || "***", 25) || "***";

  if (!cleanedPixKey) return "";

  const merchantAccountInfo = [
    buildPixField("00", "BR.GOV.BCB.PIX"),
    buildPixField("01", cleanedPixKey),
    ...(pixDescription ? [buildPixField("02", pixDescription)] : []),
  ].join("");

  const additionalData = buildPixField("05", transactionId);
  const payloadWithoutCrc = [
    buildPixField("00", "01"),
    buildPixField("26", merchantAccountInfo),
    buildPixField("52", "0000"),
    buildPixField("53", "986"),
    ...(amount > 0 ? [buildPixField("54", formatPixAmount(amount))] : []),
    buildPixField("58", "BR"),
    buildPixField("59", merchantName),
    buildPixField("60", merchantCity),
    buildPixField("62", additionalData),
    "6304",
  ].join("");

  return `${payloadWithoutCrc}${crc16Ccitt(payloadWithoutCrc)}`;
}

function buildPaymentPixDetails(payment, member) {
  const pixKey = payment.pixKey || db.settings.pixKey || "";
  const amount = Number(payment.valor || 0);

  if (!pixKey || amount <= 0) return null;

  const payload = buildPixPayload({
    pixKey,
    amount,
    description: `Mensalidade ${payment.competencia || ""}`.trim(),
    txid: payment.id || member?.id || "***",
  });

  if (!payload) return null;

  return {
    payload,
    qrCodeUrl: `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(payload)}`,
  };
}

async function copyTextToClipboard(text) {
  if (!text) return false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback abaixo
  }

  const tempInput = document.createElement("textarea");
  tempInput.value = text;
  tempInput.setAttribute("readonly", "readonly");
  tempInput.style.position = "fixed";
  tempInput.style.opacity = "0";
  document.body.appendChild(tempInput);
  tempInput.focus();
  tempInput.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(tempInput);
  }
}

function syncGlobalPixKeyFields() {
  const pixKey = String(db.settings?.pixKey || "").trim();
  if (paymentPixKeyInput) paymentPixKeyInput.value = pixKey;
  const configPixInput = qs("#config-pix-key");
  if (configPixInput) configPixInput.value = pixKey;
  const saleGrifePixInput = qs("#sale-grife-pix-key");
  if (saleGrifePixInput) saleGrifePixInput.value = pixKey;
  updateGrifePixQr();
}

function sendMonthlyChargeToAllMembers() {
  const pixKey = String(db.settings?.pixKey || "").trim();
  if (paymentPixKeyInput) paymentPixKeyInput.value = pixKey;
  const competencia = paymentBulkCompetencia.value;
  const valor = parseFloat(paymentBulkValor.value || "0");

  if (!pixKey) {
    alert("Informe a chave Pix para enviar a cobrança.");
    return;
  }

  if (!competencia) {
    alert("Informe a competência da cobrança.");
    return;
  }

  if (!valor || valor <= 0) {
    alert("Informe um valor de mensalidade maior que zero.");
    return;
  }

  const dueDate = competenciaToDueDate(competencia);
  const activeMembers = db.members.filter((m) => (m.status || "Ativo") === "Ativo");

  if (!activeMembers.length) {
    alert("Nenhum membro ativo encontrado para cobrança.");
    return;
  }

  const membersToCharge = activeMembers.filter(
    (member) => !window.SystemCore.hasPaidMonthlyPayment(db.payments, member.id, competencia)
      && !window.SystemCore.isCompetenciaPrepaid(member, competencia)
  );
  const alreadyPaidCount = activeMembers.length - membersToCharge.length;
  if (!membersToCharge.length) {
    alert(`Todos os ${activeMembers.length} membros ativos já pagaram a competência ${formatCompetenciaBr(competencia)}. Nenhuma cobrança foi enviada.`);
    return;
  }

  syncGlobalPixKeyFields();

  for (const member of membersToCharge) {
    const existingCharge = db.payments.find(
      (p) => p.memberId === member.id && p.competencia === competencia && p.tipo === "cobranca"
    );

    const chargeData = {
      id: existingCharge?.id || genId("c"),
      memberId: member.id,
      competencia,
      data: "",
      vencimento: dueDate,
      valor,
      observacao: "Cobrança mensal Pix enviada",
      tipo: "cobranca",
      status: "Pendente",
      pixKey,
    };

    if (existingCharge) {
      const idx = db.payments.findIndex((p) => p.id === existingCharge.id);
      db.payments[idx] = chargeData;
    } else {
      db.payments.push(chargeData);
    }
    pushPaymentToApi(chargeData);
  }

  saveDb();
  renderPayments();
  updateReports();

  const membersWithPhone = membersToCharge.filter((m) => (m.celular || "").replace(/\D/g, "").length >= 10);
  if (!membersWithPhone.length) {
    alert(`Cobrança registrada para ${membersToCharge.length} membros ativos.${alreadyPaidCount ? ` ${alreadyPaidCount} ignorados porque já pagaram esta competência.` : ""}`);
    return;
  }

  const shouldOpenWhatsapp = confirm(
    `Cobrança registrada para ${membersToCharge.length} membros.${alreadyPaidCount ? ` ${alreadyPaidCount} ignorados porque já pagaram esta competência.` : ""} Deseja iniciar a fila de envio no WhatsApp para ${membersWithPhone.length} membros com celular cadastrado?`
  );

  if (!shouldOpenWhatsapp) return;

  const queueItems = membersWithPhone.map((member) => {
    const digits = (member.celular || "").replace(/\D/g, "");
    const memberDisplayName = buildChargeMemberDisplayName(member);
    const message = buildPixMessage(memberDisplayName, valor, competencia, dueDate, pixKey);
    return {
      label: `${memberDisplayName} - ${formatPhone(member.celular || digits)}`,
      url: `https://wa.me/55${digits}?text=${encodeURIComponent(message)}`,
    };
  });

  openWhatsappBulkModal(queueItems);
}

paymentSendAllBtn.addEventListener("click", sendMonthlyChargeToAllMembers);

function resendIndividualCharge(payment, member) {
  if (!member) {
    alert("Membro não encontrado para esta cobrança.");
    return;
  }

  if (hasLimitedMensalidadeAccess()) {
    if (!payment?.comprovante) {
      alert("Anexe o comprovante para confirmar o pagamento.");
      return;
    }

    alert("Alerta por WhatsApp ao ADM removido para comprovantes.");
    return;
  }

  const digits = (member.celular || "").replace(/\D/g, "");
  if (digits.length < 10) {
    alert("Este membro não possui celular válido para envio via WhatsApp.");
    return;
  }

  const pixKey = payment.pixKey || db.settings.pixKey || paymentPixKeyInput.value.trim();
  if (!pixKey) {
    alert("Nenhuma chave Pix disponível para reenvio da cobrança.");
    return;
  }

  const valor = Number(payment.valor || 0);
  if (valor <= 0) {
    alert("Valor da cobrança inválido para reenvio.");
    return;
  }

  const competencia = payment.competencia || "mensalidade";
  const dueDate = payment.vencimento || competenciaToDueDate(payment.competencia);
  const memberDisplayName = buildChargeMemberDisplayName(member);
  const message = buildPixMessage(memberDisplayName, valor, competencia, dueDate, pixKey);
  window.open(`https://wa.me/55${digits}?text=${encodeURIComponent(message)}`, "_blank");
}

function renderPayments() {
  const forcedMemberId = hasLimitedMensalidadeAccess() && currentUser?.memberId
    ? currentUser.memberId
    : "";
  const memberId = forcedMemberId || paymentFilterMember.value || "";
  const comp = paymentFilterCompetencia.value || "";

  const items = db.payments
    .filter((p) => {
      if (memberId && p.memberId !== memberId) return false;
      if (comp && p.competencia !== comp) return false;
      return true;
    })
    .sort((a, b) => (a.data || "").localeCompare(b.data || ""));

  renderPrepaidPaymentSummary(items, memberId);
  paymentList.innerHTML = "";
  if (!items.length) {
    paymentList.innerHTML =
      '<div class="list-item">Nenhum pagamento registrado.</div>';
    return;
  }

  for (const p of items) {
    const div = document.createElement("div");
    div.className = "list-item";

    const member = db.members.find((m) => m.id === p.memberId);
    const memberName = member ? (member.codinome || member.nome) : "Membro não encontrado";

    const header = document.createElement("div");
    header.className = "list-item-header";

    const title = document.createElement("div");
    title.className = "list-item-title";
    title.textContent = memberName;

    const badge = document.createElement("div");
    badge.className = "badge";
    badge.textContent = `R$ ${(p.valor || 0).toFixed(2)}`;

    const paymentStatus = p.status || (p.data ? "Pago" : "Pendente");

    const statusBadge = document.createElement("div");
    statusBadge.className = "badge";
    statusBadge.textContent = paymentStatus;
    statusBadge.style.background = statusBadge.textContent === "Pago" ? "#1a5c1a" : "#7a541a";

    header.appendChild(title);
    header.appendChild(badge);
    header.appendChild(statusBadge);

    const sub = document.createElement("div");
    sub.className = "list-item-sub";
    const dueText = p.vencimento ? `Venc.: ${formatDateBr(p.vencimento)}` : "Venc.: -";
    const payText = p.data ? `Pag.: ${formatDateBr(p.data)}` : "Pag.: -";
    sub.textContent = `${p.competencia || "-"} • ${dueText} • ${payText} • ${p.observacao || ""}`;

    const pixDetails = buildPaymentPixDetails(p, member);
    const shouldShowPixCard = p.tipo === "cobranca" && (p.status || "Pendente") !== "Pago" && !!pixDetails;

    let pixCard = null;
    if (shouldShowPixCard) {
      pixCard = document.createElement("div");
      pixCard.className = "payment-pix-card";

      const pixTitle = document.createElement("div");
      pixTitle.className = "payment-pix-title";
      pixTitle.textContent = "Pagamento via Pix";

      const pixHint = document.createElement("div");
      pixHint.className = "payment-pix-hint";
      pixHint.textContent = "Escaneie o QR Code ou copie o código Pix para pagar esta mensalidade.";

      const pixImage = document.createElement("img");
      pixImage.className = "payment-pix-image";
      pixImage.src = pixDetails.qrCodeUrl;
      pixImage.alt = `QR Code Pix da cobrança de ${memberName}`;
      pixImage.loading = "lazy";

      const pixCode = document.createElement("textarea");
      pixCode.className = "payment-pix-code";
      pixCode.value = pixDetails.payload;
      pixCode.readOnly = true;
      pixCode.setAttribute("aria-label", "Código Pix copia e cola");

      const pixCopyButton = document.createElement("button");
      pixCopyButton.type = "button";
      pixCopyButton.className = "btn btn-secondary";
      pixCopyButton.textContent = "Copiar Pix";
      pixCopyButton.style.fontSize = "0.65rem";
      pixCopyButton.addEventListener("click", async () => {
        const copied = await copyTextToClipboard(pixDetails.payload);
        const originalLabel = pixCopyButton.textContent;
        pixCopyButton.textContent = copied ? "Pix copiado" : "Falha ao copiar";
        window.setTimeout(() => {
          pixCopyButton.textContent = originalLabel;
        }, 1800);
      });

      const receiptWrap = document.createElement("div");
      receiptWrap.className = "payment-receipt-wrap";

      const receiptInput = document.createElement("input");
      receiptInput.type = "file";
      receiptInput.className = "payment-receipt-input";
      receiptInput.accept = ".jpg,.jpeg,.png,application/pdf";

      const receiptStatus = document.createElement("div");
      receiptStatus.className = "payment-receipt-status";

      const receiptOpenBtn = document.createElement("button");
      receiptOpenBtn.type = "button";
      receiptOpenBtn.className = "btn btn-secondary payment-receipt-open";
      receiptOpenBtn.textContent = "Ver comprovante";
      receiptOpenBtn.style.fontSize = "0.65rem";

      const updateReceiptUi = () => {
        const currentPayment = db.payments.find((x) => x.id === p.id);
        const hasReceipt = !!currentPayment?.comprovante;
        const receiptName = currentPayment?.comprovanteNome || "Comprovante anexado";

        receiptStatus.textContent = hasReceipt
          ? `Comprovante: ${receiptName}`
          : "Anexe o comprovante para liberar a confirmação.";

        receiptOpenBtn.style.display = hasReceipt ? "inline-flex" : "none";
      };

      receiptInput.addEventListener("change", async () => {
        const file = receiptInput.files?.[0];
        if (!file) return;
        if (!isSupportedReceiptFile(file)) {
          receiptStatus.textContent = "Formato invalido. Use JPG, PNG ou PDF.";
          return;
        }

        const paymentIndex = db.payments.findIndex((x) => x.id === p.id);
        if (paymentIndex < 0) return;

        receiptStatus.textContent = "Anexando comprovante...";

        try {
          const receiptData = await readImageFile(file);
          const updatedPayment = {
            ...db.payments[paymentIndex],
            comprovante: receiptData,
            comprovanteNome: file.name,
          };
          db.payments[paymentIndex] = updatedPayment;
          saveDb();
          pushPaymentToApi(updatedPayment);
          updateReceiptUi();
          pixConfirmBtn.disabled = false;
        } catch {
          receiptStatus.textContent = "Falha ao anexar comprovante.";
        }
      });

      receiptOpenBtn.addEventListener("click", () => {
        const currentPayment = db.payments.find((x) => x.id === p.id);
        if (!currentPayment?.comprovante) return;
        openReceiptPopup(currentPayment.comprovante);
      });

      const pixConfirmBtn = document.createElement("button");
      pixConfirmBtn.type = "button";
      pixConfirmBtn.className = "btn btn-pix-confirm";
      pixConfirmBtn.textContent = "Já paguei — Confirmar pagamento";
      pixConfirmBtn.disabled = !p.comprovante;
      if (!p.comprovante) {
        pixConfirmBtn.title = "Anexe o comprovante para liberar a confirmação";
      }
      pixConfirmBtn.addEventListener("click", () => {
        confirmPixPayment(p.id, div);
      });

      receiptWrap.appendChild(receiptInput);
      receiptWrap.appendChild(receiptStatus);
      receiptWrap.appendChild(receiptOpenBtn);

      pixCard.appendChild(pixTitle);
      pixCard.appendChild(pixHint);
      pixCard.appendChild(pixImage);
      pixCard.appendChild(pixCode);
      pixCard.appendChild(pixCopyButton);
      pixCard.appendChild(receiptWrap);
      pixCard.appendChild(pixConfirmBtn);

      updateReceiptUi();
    }

    const actions = document.createElement("div");
    actions.className = "list-item-actions";
    const onlyView = hasLimitedMensalidadeAccess();
    const isAdminUser = hasMensalidadeAdminAccess();

    const canViewReceipt = !!p.comprovante && (isAdminUser || (onlyView && p.memberId === currentUser?.memberId));
    if (canViewReceipt) {
      const btnViewReceipt = document.createElement("button");
      btnViewReceipt.className = "btn btn-secondary";
      btnViewReceipt.textContent = "Comprovante";
      btnViewReceipt.style.fontSize = "0.65rem";
      btnViewReceipt.addEventListener("click", () => {
        openReceiptPopup(p.comprovante);
      });
      actions.appendChild(btnViewReceipt);
    }

    const btnResend = document.createElement("button");
    btnResend.className = "btn btn-secondary";
    btnResend.textContent = "Reenviar";
    btnResend.style.fontSize = "0.65rem";
    btnResend.addEventListener("click", () => {
      resendIndividualCharge(p, member);
    });

    actions.appendChild(btnResend);

    if (!onlyView) {
      const btnEdit = document.createElement("button");
      btnEdit.className = "btn btn-secondary";
      btnEdit.textContent = "Editar";
      btnEdit.style.fontSize = "0.65rem";
      btnEdit.addEventListener("click", () => {
        loadPaymentToForm(p);
      });

      const btnDel = document.createElement("button");
      btnDel.className = "btn btn-secondary";
      btnDel.textContent = "Excluir";
      btnDel.style.fontSize = "0.65rem";
      btnDel.addEventListener("click", () => {
        if (!confirm("Excluir este pagamento?")) return;
        db.payments = db.payments.filter((x) => x.id !== p.id);
        saveDb();
        deletePaymentFromApi(p.id);
        renderPayments();
        updateReports();
      });

      actions.appendChild(btnEdit);
      actions.appendChild(btnDel);
    }

    div.appendChild(header);
    div.appendChild(sub);
    if (pixCard) div.appendChild(pixCard);
    div.appendChild(actions);

    paymentList.appendChild(div);
  }
}

function renderPrepaidPaymentSummary(visiblePayments, memberId) {
  const summary = qs("#payment-prepaid-summary");
  if (!summary) return;
  summary.replaceChildren();

  const visibleIds = new Set(visiblePayments.map((payment) => payment.id));
  const summaries = window.SystemCore.summarizePrepaidPayments(db.payments)
    .filter((prepaid) => (!memberId || prepaid.memberId === memberId)
      && prepaid.paymentIds.some((id) => visibleIds.has(id)));

  for (const prepaid of summaries) {
    const member = db.members.find((item) => item.id === prepaid.memberId);
    const memberName = member?.codinome || member?.nome || "Membro não encontrado";
    const competenceText = prepaid.ranges
      .map(({ start, end }) => start === end
        ? formatCompetenciaBr(start)
        : `${formatCompetenciaBr(start)} a ${formatCompetenciaBr(end)}`)
      .join(", ");
    const entry = document.createElement("div");
    entry.className = "payment-prepaid-summary-item";
    entry.textContent = `${memberName}: ${prepaid.count} mensalidade(s) antecipada(s)`
      + `${competenceText ? ` — competências ${competenceText}` : ""}`
      + `${prepaid.paymentDate ? ` • Pagas em ${formatDateBr(prepaid.paymentDate)}` : ""}.`;
    summary.appendChild(entry);
  }
}

function showPaymentConfirmedBanner() {
  const banner = qs("#payment-confirmed-banner");
  if (!banner) return;
  banner.classList.add("visible");
  window.setTimeout(() => {
    banner.classList.remove("visible");
  }, 3500);
}

function confirmPixPayment(paymentId, listItemEl) {
  const idx = db.payments.findIndex((p) => p.id === paymentId);
  if (idx < 0) return;

  if (!db.payments[idx].comprovante) {
    alert("Anexe o comprovante antes de confirmar o pagamento.");
    return;
  }

  if (!confirm("Confirmar que o pagamento via Pix foi realizado?")) return;

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");

  db.payments[idx] = {
    ...db.payments[idx],
    status: "Pago",
    data: `${yyyy}-${mm}-${dd}`,
  };

  const confirmedPayment = db.payments[idx];

  saveDb();
  pushPaymentToApi(confirmedPayment);

  // Animação de saída antes de re-renderizar
  if (listItemEl) {
    listItemEl.classList.add("payment-confirming");
    window.setTimeout(() => {
      renderPayments();
      updateReports();
      showPaymentConfirmedBanner();
    }, 400);
  } else {
    renderPayments();
    updateReports();
    showPaymentConfirmedBanner();
  }
}

function loadPaymentToForm(p) {
  openPaymentModal();
  qs("#payment-id").value = p.id;
  if (paymentMonthsInput) {
    paymentMonthsInput.value = "1";
    paymentMonthsInput.disabled = true;
  }
  paymentMemberSelect.value = p.memberId || "";
  updatePaymentMemberPrepaidInfo();
  qs("#payment-competencia").value = p.competencia;
  qs("#payment-data").value = p.data;
  qs("#payment-valor").value = p.valor;
  qs("#payment-observacao").value = p.observacao;
  if (paymentReceiptInput) paymentReceiptInput.value = "";
  updatePaymentReceiptFormState(p);
}

// ---- Produtos Grife ----
if (!db.grifeProdutos) db.grifeProdutos = [];

const produtoGrifeForm = qs('#produto-grife-form');
const produtoGrifeList = qs('#produto-grife-list');
const produtoGrifeCancel = qs('#produto-grife-cancel');
const produtoGrifeOpen = qs('#produto-grife-open');
const produtoGrifeClose = qs('#produto-grife-close');
const produtoGrifeModal = qs('#produto-grife-modal');
const produtoGrifeSearchInput = qs('#produto-grife-search');
const produtoGrifeStockFilter = qs('#produto-grife-stock-filter');
const produtoGrifeSortSelect = qs('#produto-grife-sort');
const grifeProductSummary = qs('#grife-product-summary');
const grifeFeaturedList = qs('#grife-featured-list');
const grifeGalleryModal = qs('#grife-gallery-modal');
const grifeGalleryTitle = qs('#grife-gallery-title');
const grifeGalleryMainImage = qs('#grife-gallery-main-image');
const grifeGalleryThumbs = qs('#grife-gallery-thumbs');
const grifeGalleryPrev = qs('#grife-gallery-prev');
const grifeGalleryNext = qs('#grife-gallery-next');
const grifeGalleryClose = qs('#grife-gallery-close');
const grifeGalleryBuy = qs('#grife-gallery-buy') || null;
const grifeGalleryAddCart = qs('#grife-gallery-add-cart') || null;
const produtoGrifeScroller = produtoGrifeList?.closest('.list-body');

const GRIFE_CATALOG_PAGE_SIZE = 8;
let grifeCatalogPage = 1;
let grifeCatalogFilteredProducts = [];
let grifeGalleryImages = [];
let grifeGalleryIndex = 0;
let grifeGalleryCurrentProduct = null;

const produtoGrifeImageInput1 = qs('#produto-grife-imagem-1');
const produtoGrifeImageInput2 = qs('#produto-grife-imagem-2');
const produtoGrifeImagePreview1 = qs('#produto-grife-imagem-preview-1');
const produtoGrifeImagePreview2 = qs('#produto-grife-imagem-preview-2');
const produtoGrifeDestaqueInput = qs('#produto-grife-destaque');

function getProdutoGrifeImagens(produto) {
  if (Array.isArray(produto?.imagens) && produto.imagens.length) {
    return produto.imagens.filter(Boolean).slice(0, 2);
  }
  if (produto?.imagem) return [produto.imagem];
  return [];
}

function normalizeGrifeSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function resetGrifeCatalogPagination() {
  grifeCatalogPage = 1;
}

function renderGrifeGalleryView() {
  if (!grifeGalleryMainImage || !grifeGalleryThumbs) return;
  if (!grifeGalleryImages.length) {
    grifeGalleryMainImage.src = '';
    grifeGalleryThumbs.innerHTML = '';
    return;
  }

  grifeGalleryMainImage.src = grifeGalleryImages[grifeGalleryIndex] || '';
  grifeGalleryThumbs.innerHTML = '';

  grifeGalleryImages.forEach((imgUrl, idx) => {
    const thumb = document.createElement('img');
    thumb.src = imgUrl;
    thumb.alt = `Imagem ${idx + 1}`;
    thumb.className = `grife-gallery-thumb${idx === grifeGalleryIndex ? ' active' : ''}`;
    thumb.addEventListener('click', () => {
      grifeGalleryIndex = idx;
      renderGrifeGalleryView();
    });
    grifeGalleryThumbs.appendChild(thumb);
  });
}

function openGrifeGallery(product) {
  if (!product || !grifeGalleryModal) return;
  const images = getProdutoGrifeImagens(product).filter(Boolean);
  grifeGalleryCurrentProduct = product;
  if (!images.length) {
    selectGrifeProductForPurchase(product.id);
    return;
  }

  grifeGalleryImages = images;
  grifeGalleryIndex = 0;
  if (grifeGalleryTitle) grifeGalleryTitle.textContent = product.nome || 'Produto';
  renderGrifeGalleryView();
  openOverlayModal(grifeGalleryModal);
}

function closeGrifeGallery() {
  if (!grifeGalleryModal) return;
  closeOverlayModal(grifeGalleryModal);
}

if (grifeGalleryPrev) {
  grifeGalleryPrev.addEventListener('click', () => {
    if (!grifeGalleryImages.length) return;
    grifeGalleryIndex = (grifeGalleryIndex - 1 + grifeGalleryImages.length) % grifeGalleryImages.length;
    renderGrifeGalleryView();
  });
}

if (grifeGalleryNext) {
  grifeGalleryNext.addEventListener('click', () => {
    if (!grifeGalleryImages.length) return;
    grifeGalleryIndex = (grifeGalleryIndex + 1) % grifeGalleryImages.length;
    renderGrifeGalleryView();
  });
}

if (grifeGalleryClose) {
  grifeGalleryClose.addEventListener('click', closeGrifeGallery);
}

function getCurrentGrifeGalleryProduct() {
  return grifeGalleryCurrentProduct;
}

function prepareCurrentGrifeProductForOrder() {
  const product = getCurrentGrifeGalleryProduct();
  if (!product) return false;
  selectGrifeProductForPurchase(product.id);
  return true;
}

if (grifeGalleryBuy) {
  grifeGalleryBuy.addEventListener('click', () => {
    if (!prepareCurrentGrifeProductForOrder()) return;
    closeGrifeGallery();
  });
}

if (grifeGalleryAddCart) {
  grifeGalleryAddCart.addEventListener('click', () => {
    const product = getCurrentGrifeGalleryProduct();
    if (!product) return;
    selectGrifeProductForPurchase(product.id);
    addCurrentProductToSaleGrifeCart();
    closeGrifeGallery();
  });
}

function selectGrifeProductForPurchase(productId) {
  const saleSelect = qs('#sale-grife-produto');
  const quantityInput = qs('#sale-grife-quantidade');
  if (saleSelect) saleSelect.value = productId;
  if (quantityInput) quantityInput.value = '1';
  updateGrifeSaleValueFromSelection();
  syncGrifeQuantityLimit();
  updateGrifePixQr();
  qs('#grife-sale-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getFilteredSortedGrifeProducts() {
  const searchTerm = normalizeGrifeSearch(produtoGrifeSearchInput?.value || '');
  const stockFilter = produtoGrifeStockFilter?.value || '';
  const sortMode = produtoGrifeSortSelect?.value || 'name-asc';

  const filteredProducts = db.grifeProdutos.filter((p) => {
    const estoque = Math.max(0, parseInt(String(p?.estoque ?? 0), 10) || 0);
    if (stockFilter === 'in-stock' && estoque <= 0) return false;
    if (stockFilter === 'low-stock' && (estoque <= 0 || estoque > 3)) return false;
    if (stockFilter === 'out-of-stock' && estoque > 0) return false;

    if (!searchTerm) return true;
    const searchable = normalizeGrifeSearch(`${p?.nome || ''} ${p?.descricao || ''} ${p?.tamanho || ''}`);
    return searchable.includes(searchTerm);
  });

  filteredProducts.sort((a, b) => {
    const estoqueA = Math.max(0, parseInt(String(a?.estoque ?? 0), 10) || 0);
    const estoqueB = Math.max(0, parseInt(String(b?.estoque ?? 0), 10) || 0);
    const precoA = Number(a?.preco || 0);
    const precoB = Number(b?.preco || 0);
    const nomeA = String(a?.nome || '');
    const nomeB = String(b?.nome || '');

    if (sortMode === 'price-asc') return precoA - precoB;
    if (sortMode === 'price-desc') return precoB - precoA;
    if (sortMode === 'stock-asc') return estoqueA - estoqueB;
    if (sortMode === 'stock-desc') return estoqueB - estoqueA;
    if (sortMode === 'name-desc') return nomeB.localeCompare(nomeA, 'pt-BR', { sensitivity: 'base' });
    return nomeA.localeCompare(nomeB, 'pt-BR', { sensitivity: 'base' });
  });

  return filteredProducts;
}

function renderFeaturedGrifeProducts() {
  if (!grifeFeaturedList) return;
  grifeFeaturedList.innerHTML = '';

  if (!db.grifeProdutos.length) {
    grifeFeaturedList.innerHTML = '<div class="list-item">Nenhum destaque no momento.</div>';
    return;
  }

  const highlightedProducts = db.grifeProdutos.filter((product) => !!product?.destaque);
  if (!highlightedProducts.length) {
    grifeFeaturedList.innerHTML = '<div class="list-item">Nenhum destaque no momento.</div>';
    return;
  }

  const soldByProduct = new Map();
  for (const sale of db.sales) {
    if (sale?.tipo !== 'Grife' || !sale?.produtoId) continue;
    soldByProduct.set(sale.produtoId, (soldByProduct.get(sale.produtoId) || 0) + Number(sale.quantidade || 0));
  }

  const featured = [...highlightedProducts]
    .sort((a, b) => {
      const soldA = soldByProduct.get(a.id) || 0;
      const soldB = soldByProduct.get(b.id) || 0;
      const estoqueA = Math.max(0, Number(a.estoque || 0));
      const estoqueB = Math.max(0, Number(b.estoque || 0));
      if ((estoqueA > 0) !== (estoqueB > 0)) return estoqueB - estoqueA;
      if (soldA !== soldB) return soldB - soldA;
      return Number(b.preco || 0) - Number(a.preco || 0);
    })
    .slice(0, 4);

  for (const product of featured) {
    const card = document.createElement('div');
    card.className = 'grife-featured-card';

    const images = getProdutoGrifeImagens(product);
    if (images.length) {
      const img = document.createElement('img');
      img.src = images[0];
      img.alt = product.nome;
      img.className = 'grife-featured-image';
      img.style.cursor = 'pointer';
      img.addEventListener('click', () => openGrifeGallery(product));
      card.appendChild(img);
    }

    const name = document.createElement('div');
    name.className = 'grife-featured-name';
    name.textContent = product.nome || 'Produto';

    const meta = document.createElement('div');
    meta.className = 'grife-featured-meta';
    meta.textContent = `R$ ${Number(product.preco || 0).toFixed(2)}${product.tamanho ? ' • ' + product.tamanho : ''}`;

    const actions = document.createElement('div');
    actions.className = 'grife-featured-actions';

    const prepareProductForPurchase = () => {
      populateProdutoGrifeSelect();
      const sel = qs('#sale-grife-produto');
      if (!sel) return false;
      sel.value = product.id;

      const qty = qs('#sale-grife-quantidade');
      if (qty && (!qty.value || parseInt(qty.value || '0', 10) <= 0)) {
        qty.value = '1';
      }

      updateGrifeSaleValueFromSelection();
      syncGrifeQuantityLimit();
      return true;
    };

    const btnBuy = document.createElement('button');
    btnBuy.type = 'button';
    btnBuy.className = 'btn btn-primary';
    btnBuy.textContent = 'Comprar';
    btnBuy.style.fontSize = '0.68rem';
    btnBuy.addEventListener('click', () => {
      if (!prepareProductForPurchase()) return;
      qs('#sale-grife-produto')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    const btnAddCart = document.createElement('button');
    btnAddCart.type = 'button';
    btnAddCart.className = 'btn btn-secondary';
    btnAddCart.textContent = 'Adicionar ao carrinho';
    btnAddCart.style.fontSize = '0.68rem';
    btnAddCart.addEventListener('click', () => {
      if (!prepareProductForPurchase()) return;
      addCurrentProductToSaleGrifeCart();
    });

    actions.appendChild(btnBuy);
    actions.appendChild(btnAddCart);

    card.appendChild(name);
    card.appendChild(meta);
    card.appendChild(actions);
    grifeFeaturedList.appendChild(card);
  }
}

let grifeImageHoverPreview = null;
let grifeImageHoverPreviewImg = null;
let grifeImageHoverHideTimer = null;

function ensureGrifeImageHoverPreview() {
  if (grifeImageHoverPreview && grifeImageHoverPreviewImg) return;

  const preview = document.createElement('div');
  preview.style.cssText = 'position:fixed;left:0;top:0;padding:6px;background:#050505;border:1px solid #333;border-radius:8px;z-index:2200;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,0.5);opacity:0;visibility:hidden;transform:translateY(6px) scale(0.98);transition:opacity 0.16s ease, transform 0.16s ease;';

  const image = document.createElement('img');
  image.alt = 'Preview em tamanho real';
  image.style.cssText = 'display:block;max-width:min(80vw,960px);max-height:min(80vh,960px);width:auto;height:auto;border-radius:4px;';

  preview.appendChild(image);
  document.body.appendChild(preview);
  grifeImageHoverPreview = preview;
  grifeImageHoverPreviewImg = image;
}

function positionGrifeImageHoverPreview(event) {
  if (!grifeImageHoverPreview) return;

  const margin = 14;
  const rect = grifeImageHoverPreview.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let left = event.clientX + margin;
  let top = event.clientY + margin;

  if (left + rect.width > viewportWidth - margin) {
    left = Math.max(margin, event.clientX - rect.width - margin);
  }
  if (top + rect.height > viewportHeight - margin) {
    top = Math.max(margin, event.clientY - rect.height - margin);
  }

  grifeImageHoverPreview.style.left = `${left}px`;
  grifeImageHoverPreview.style.top = `${top}px`;
}

function showGrifeImageHoverPreview(imageUrl, event) {
  if (!imageUrl) return;
  ensureGrifeImageHoverPreview();
  if (!grifeImageHoverPreview || !grifeImageHoverPreviewImg) return;

  if (grifeImageHoverHideTimer) {
    window.clearTimeout(grifeImageHoverHideTimer);
    grifeImageHoverHideTimer = null;
  }

  grifeImageHoverPreviewImg.src = imageUrl;
  grifeImageHoverPreview.style.visibility = 'visible';
  positionGrifeImageHoverPreview(event);
  window.requestAnimationFrame(() => {
    if (!grifeImageHoverPreview) return;
    grifeImageHoverPreview.style.opacity = '1';
    grifeImageHoverPreview.style.transform = 'translateY(0) scale(1)';
  });
}

function hideGrifeImageHoverPreview() {
  if (!grifeImageHoverPreview) return;
  grifeImageHoverPreview.style.opacity = '0';
  grifeImageHoverPreview.style.transform = 'translateY(6px) scale(0.98)';
  grifeImageHoverHideTimer = window.setTimeout(() => {
    if (!grifeImageHoverPreview) return;
    grifeImageHoverPreview.style.visibility = 'hidden';
    grifeImageHoverHideTimer = null;
  }, 170);
}

function setProdutoGrifePreview(previewEl, src) {
  if (!previewEl) return;
  previewEl.src = src || '';
  previewEl.style.display = src ? 'block' : 'none';
}

function bindProdutoGrifePreview(inputEl, previewEl) {
  if (!inputEl || !previewEl) return;
  inputEl.addEventListener('change', () => {
    const file = inputEl.files?.[0];
    if (!file) {
      setProdutoGrifePreview(previewEl, '');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => setProdutoGrifePreview(previewEl, e.target.result);
    reader.readAsDataURL(file);
  });
}

function openProdutoGrifeModal() {
  openOverlayModal(produtoGrifeModal);
}

function closeProdutoGrifeModal() {
  closeOverlayModal(produtoGrifeModal);
}

produtoGrifeOpen.addEventListener('click', () => {
  clearProdutoGrifeForm();
  openProdutoGrifeModal();
});

produtoGrifeClose.addEventListener('click', () => {
  closeProdutoGrifeModal();
});

bindProdutoGrifePreview(produtoGrifeImageInput1, produtoGrifeImagePreview1);
bindProdutoGrifePreview(produtoGrifeImageInput2, produtoGrifeImagePreview2);

function clearProdutoGrifeForm() {
  produtoGrifeForm.reset();
  qs('#produto-grife-id').value = '';
  if (produtoGrifeDestaqueInput) produtoGrifeDestaqueInput.checked = false;
  setProdutoGrifePreview(produtoGrifeImagePreview1, '');
  setProdutoGrifePreview(produtoGrifeImagePreview2, '');
}

produtoGrifeCancel.addEventListener('click', () => {
  clearProdutoGrifeForm();
  closeProdutoGrifeModal();
});

produtoGrifeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = qs('#produto-grife-id').value || genId('pg');
  const existing = db.grifeProdutos.find(p => p.id === id);
  const imageFile1 = produtoGrifeImageInput1?.files?.[0];
  const imageFile2 = produtoGrifeImageInput2?.files?.[0];
  let imagens = getProdutoGrifeImagens(existing);

  if (imageFile1) {
    try { imagens[0] = await readImageFile(imageFile1); } catch { /* mantém existente */ }
  }
  if (imageFile2) {
    try { imagens[1] = await readImageFile(imageFile2); } catch { /* mantém existente */ }
  }
  imagens = imagens.filter(Boolean).slice(0, 2);

  const data = {
    id,
    nome: qs('#produto-grife-nome').value.trim(),
    preco: parseFloat(qs('#produto-grife-preco').value || '0'),
    tamanho: qs('#produto-grife-tamanho').value,
    estoque: parseInt(qs('#produto-grife-estoque').value || '0', 10),
    destaque: !!produtoGrifeDestaqueInput?.checked,
    descricao: qs('#produto-grife-descricao').value.trim(),
    imagens,
    imagem: imagens[0] || '',
  };
  if (!data.nome) return;
  const idx = db.grifeProdutos.findIndex(p => p.id === id);
  if (idx >= 0) db.grifeProdutos[idx] = data;
  else db.grifeProdutos.push(data);
  saveDb();
  clearProdutoGrifeForm();
  closeProdutoGrifeModal();
  renderProdutosGrife();
  populateProdutoGrifeSelect();
});

function renderProdutosGrife() {
  produtoGrifeList.innerHTML = '';
  if (!db.grifeProdutos.length) {
    if (grifeProductSummary) grifeProductSummary.textContent = 'Nenhum produto cadastrado.';
    produtoGrifeList.innerHTML = '<div class="list-item">Nenhum produto cadastrado.</div>';
    renderFeaturedGrifeProducts();
    return;
  }

  const onlyView = isMemberUser();
  const filteredProducts = getFilteredSortedGrifeProducts();
  grifeCatalogFilteredProducts = filteredProducts;
  const visibleCount = Math.min(filteredProducts.length, grifeCatalogPage * GRIFE_CATALOG_PAGE_SIZE);
  const visibleProducts = filteredProducts.slice(0, visibleCount);

  if (grifeProductSummary) {
    const lowStockCount = grifeCatalogFilteredProducts.filter((p) => {
      const estoque = Math.max(0, parseInt(String(p?.estoque ?? 0), 10) || 0);
      return estoque > 0 && estoque <= 3;
    }).length;
    const outOfStockCount = grifeCatalogFilteredProducts.filter((p) => Math.max(0, parseInt(String(p?.estoque ?? 0), 10) || 0) === 0).length;
    grifeProductSummary.textContent = `Mostrando ${visibleProducts.length} de ${grifeCatalogFilteredProducts.length} • Baixo estoque: ${lowStockCount} • Sem estoque: ${outOfStockCount}`;
  }

  if (!visibleProducts.length) {
    produtoGrifeList.innerHTML = '<div class="list-item">Nenhum produto encontrado para os filtros selecionados.</div>';
    renderFeaturedGrifeProducts();
    return;
  }

  for (const p of visibleProducts) {
    const div = document.createElement('div');
    div.className = 'list-item grife-product-card';
    if (onlyView) {
      div.classList.add('grife-product-card-clickable');
      div.tabIndex = 0;
      div.setAttribute('role', 'button');
      div.setAttribute('aria-label', `Ver imagens de ${p.nome}`);
      div.addEventListener('click', (event) => {
        if (event.target.closest('button')) return;
        openGrifeGallery(p);
      });
      div.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        openGrifeGallery(p);
      });
    }
    const header = document.createElement('div');
    header.className = 'list-item-header grife-product-card-header';
    const title = document.createElement('div');
    title.className = 'list-item-title grife-product-title';
    title.textContent = p.nome;
    const priceBlock = document.createElement('div');
    priceBlock.className = 'grife-product-price-block';
    const priceEl = document.createElement('div');
    priceEl.className = 'grife-product-price';
    priceEl.textContent = `R$ ${Number(p.preco || 0).toFixed(2)}`;
    priceBlock.appendChild(priceEl);
    const badge = document.createElement('div');
    badge.className = 'badge';
    badge.textContent = `${p.tamanho ? 'Tamanho ' + p.tamanho + ' • ' : ''}Est: ${p.estoque ?? 0}`;
    const estoque = Math.max(0, parseInt(String(p?.estoque ?? 0), 10) || 0);
    const stockBadge = document.createElement('div');
    stockBadge.className = 'badge';
    if (estoque <= 0) {
      stockBadge.textContent = 'Sem estoque';
      stockBadge.style.background = '#7a1a1a';
    } else if (estoque <= 3) {
      stockBadge.textContent = 'Baixo estoque';
      stockBadge.style.background = '#7a541a';
    } else {
      stockBadge.textContent = 'Disponivel';
      stockBadge.style.background = '#1f6f4a';
    }

    const imagens = getProdutoGrifeImagens(p);
    if (imagens.length) {
      const heroImage = document.createElement('img');
      heroImage.src = imagens[0];
      heroImage.alt = p.nome;
      heroImage.className = 'grife-product-hero-image';
      heroImage.addEventListener('mouseenter', (event) => showGrifeImageHoverPreview(imagens[0], event));
      heroImage.addEventListener('mousemove', positionGrifeImageHoverPreview);
      heroImage.addEventListener('mouseleave', hideGrifeImageHoverPreview);
      div.appendChild(heroImage);
    }

    header.appendChild(title);
    header.appendChild(priceBlock);
    header.appendChild(badge);
    header.appendChild(stockBadge);
    const sub = document.createElement('div');
    sub.className = 'list-item-sub grife-product-sub';
    sub.textContent = p.descricao || '';
    const actions = document.createElement('div');
    actions.className = 'list-item-actions grife-product-actions';
    if (!onlyView) {
      const btnEdit = document.createElement('button');
      btnEdit.className = 'btn btn-secondary';
      btnEdit.textContent = 'Editar';
      btnEdit.style.fontSize = '0.65rem';
      btnEdit.addEventListener('click', () => {
        openProdutoGrifeModal();
        qs('#produto-grife-id').value = p.id;
        qs('#produto-grife-nome').value = p.nome;
        qs('#produto-grife-preco').value = p.preco;
        qs('#produto-grife-tamanho').value = p.tamanho || '';
        qs('#produto-grife-estoque').value = p.estoque ?? 0;
        if (produtoGrifeDestaqueInput) produtoGrifeDestaqueInput.checked = !!p.destaque;
        qs('#produto-grife-descricao').value = p.descricao;
        const imagens = getProdutoGrifeImagens(p);
        setProdutoGrifePreview(produtoGrifeImagePreview1, imagens[0] || '');
        setProdutoGrifePreview(produtoGrifeImagePreview2, imagens[1] || '');
      });
      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-secondary';
      btnDel.textContent = 'Excluir';
      btnDel.style.fontSize = '0.65rem';
      btnDel.addEventListener('click', () => {
        if (!confirm('Excluir produto?')) return;
        db.grifeProdutos = db.grifeProdutos.filter(x => x.id !== p.id);
        saveDb();
        renderProdutosGrife();
        populateProdutoGrifeSelect();
      });
      actions.appendChild(btnEdit);
      actions.appendChild(btnDel);
    } else if (estoque > 0) {
      const btnBuyNow = document.createElement('button');
      btnBuyNow.className = 'btn btn-primary';
      btnBuyNow.textContent = 'Comprar agora';
      btnBuyNow.style.fontSize = '0.7rem';
      btnBuyNow.addEventListener('click', () => {
        selectGrifeProductForPurchase(p.id);
      });
      actions.appendChild(btnBuyNow);
    }

    div.appendChild(header);
    div.appendChild(sub);
    if (actions.children.length) div.appendChild(actions);
    produtoGrifeList.appendChild(div);
  }

  renderFeaturedGrifeProducts();
}

function populateProdutoGrifeSelect() {
  const sel = qs('#sale-grife-produto');
  if (!sel) return;
  const prev = sel.value;
  const products = isMemberUser()
    ? db.grifeProdutos.filter((p) => (p.estoque ?? 0) > 0)
    : db.grifeProdutos;
  sel.innerHTML = '<option value="">-- Selecionar produto --</option>' +
    products.map(p => `<option value="${p.id}" data-preco="${p.preco}" data-nome="${p.nome}" data-estoque="${p.estoque ?? 0}">${p.nome}${p.tamanho ? ' (' + p.tamanho + ')' : ''} — R$ ${p.preco.toFixed(2)} • Est: ${p.estoque ?? 0}</option>`).join('');
  sel.value = prev;
}

function updateGrifeSaleValueFromSelection() {
  const sel = qs('#sale-grife-produto');
  const opt = sel.selectedOptions[0];
  if (!opt || !opt.value) return;
  const qty = Math.max(0, parseInt(qs('#sale-grife-quantidade').value || '0', 10));
  const unit = parseFloat(opt.dataset.preco || '0');
  qs('#sale-grife-valor').value = (unit * qty).toFixed(2);
  updateGrifePixQr();
}

function getSelectedGrifeProductStock() {
  const selectedProductId = qs('#sale-grife-produto').value || '';
  if (!selectedProductId) return 0;
  const produto = db.grifeProdutos.find((p) => p.id === selectedProductId);
  return Math.max(0, parseInt(String(produto?.estoque ?? 0), 10) || 0);
}

function syncGrifeQuantityLimit() {
  const quantityInput = qs('#sale-grife-quantidade');
  if (!quantityInput) return;

  const estoqueAtual = getSelectedGrifeProductStock();
  quantityInput.max = String(estoqueAtual || 0);

  const quantidadeAtual = Math.max(0, parseInt(quantityInput.value || '0', 10) || 0);
  if (estoqueAtual === 0) {
    quantityInput.value = '0';
    return;
  }

  if (quantidadeAtual > estoqueAtual) {
    quantityInput.value = String(estoqueAtual);
  }
}

// ---- PIX QR Code automático para Grife ----
function updateGrifePixQr() {
  // Usa sempre a chave PIX cadastrada nas configurações (mesma da Mensalidade)
  const pixKey = (db.settings?.pixKey || '').trim() || (qs('#sale-grife-pix-key')?.value || '').trim();
  const valor = parseFloat(qs('#sale-grife-valor')?.value || '0');
  const preview = qs('#sale-grife-pix-preview');
  const qrImg   = qs('#sale-grife-pix-qr-img');
  const payloadEl = qs('#sale-grife-pix-payload');

  if (!preview || !qrImg) return;

  if (!pixKey || valor <= 0) {
    preview.style.display = 'none';
    return;
  }

  const pixStr = buildPixPayload({ pixKey, amount: valor, description: 'Grife', txid: '***' });
  if (!pixStr) { preview.style.display = 'none'; return; }

  if (payloadEl) payloadEl.textContent = pixStr;
  qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(pixStr)}`;
  preview.style.display = 'block';
}

qs('#sale-grife-pix-key')?.addEventListener('input', updateGrifePixQr);

const _grifePixCopyBtn = qs('#sale-grife-pix-copy');
if (_grifePixCopyBtn) {
  _grifePixCopyBtn.addEventListener('click', () => {
    const payload = qs('#sale-grife-pix-payload')?.textContent || '';
    if (payload) {
      navigator.clipboard.writeText(payload).catch(() => {
        const ta = document.createElement('textarea');
        ta.value = payload;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      });
      _grifePixCopyBtn.textContent = 'Copiado!';
      setTimeout(() => { _grifePixCopyBtn.textContent = 'Copiar código PIX'; }, 2000);
    }
  });
}

qs('#sale-grife-produto').addEventListener('change', (e) => {
  const opt = e.target.selectedOptions[0];
  if (!opt || !opt.value) {
    syncGrifeQuantityLimit();
    updateGrifePixQr();
    return;
  }
  // Preenche a data com hoje ao selecionar o produto
  const dataInput = qs('#sale-grife-data');
  if (dataInput) dataInput.value = getTodayIsoDate();
  syncGrifeQuantityLimit();
  updateGrifeSaleValueFromSelection();
  updateGrifePixQr();
  if (!qs('#sale-grife-descricao').value) qs('#sale-grife-descricao').value = opt.dataset.nome;
});

qs('#sale-grife-quantidade').addEventListener('input', () => {
  syncGrifeQuantityLimit();
  updateGrifeSaleValueFromSelection();
  updateGrifePixQr();
});

// ---- Vendas Grife ----
const saleGrifeForm = qs('#sale-grife-form');
const saleGrifeList = qs('#sale-grife-list');
const saleGrifeCancel = qs('#sale-grife-cancel');
const saleGrifeFilterMes = qs('#sale-grife-filter-mes');
const saleGrifeFilterStatus = qs('#sale-grife-filter-status');
const saleGrifeFilterSearch = qs('#sale-grife-filter-search');
const saleGrifeExportCsvBtn = qs('#sale-grife-export-csv');
const saleGrifeSummary = qs('#sale-grife-summary');
const saleGrifeReceiptInput = qs('#sale-grife-receipt');
const saleGrifeReceiptStatus = qs('#sale-grife-receipt-status');
const saleGrifeReceiptViewBtn = qs('#sale-grife-receipt-view');
const saleGrifeAddItemBtn = qs('#sale-grife-add-item');
const saleGrifeCartSection = qs('#sale-grife-cart-section');
const saleGrifeCart = qs('#sale-grife-cart');
const saleGrifeCartTotal = qs('#sale-grife-cart-total');

let saleGrifeCartItems = [];

function getSaleGrifeCartTotalValue() {
  return saleGrifeCartItems.reduce((sum, item) => sum + (Number(item.preco || 0) * Number(item.quantidade || 0)), 0);
}

function renderSaleGrifeCart() {
  if (!saleGrifeCartSection || !saleGrifeCart || !saleGrifeCartTotal) return;

  if (!saleGrifeCartItems.length) {
    saleGrifeCartSection.style.display = 'none';
    saleGrifeCart.innerHTML = '';
    saleGrifeCartTotal.textContent = '';
    if (qs('#sale-grife-id').value) {
      updateGrifeSaleValueFromSelection();
    } else {
      qs('#sale-grife-valor').value = '';
    }
    updateGrifePixQr();
    return;
  }

  saleGrifeCartSection.style.display = '';
  saleGrifeCart.innerHTML = saleGrifeCartItems
    .map((item, idx) => {
      const subtotal = Number(item.preco || 0) * Number(item.quantidade || 0);
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px dashed #2b2b2b;">
        <div style="min-width:0;">
          <div style="font-size:0.8rem;font-weight:600;">${escapeHtml(item.nome || 'Produto')}</div>
          <div style="font-size:0.72rem;opacity:0.85;">Qtd: ${item.quantidade} x R$ ${Number(item.preco || 0).toFixed(2)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <strong style="font-size:0.76rem;white-space:nowrap;">R$ ${subtotal.toFixed(2)}</strong>
          <button type="button" class="btn btn-secondary" data-remove-grife-cart-item="${idx}" style="font-size:0.65rem;">Remover</button>
        </div>
      </div>`;
    })
    .join('');

  const total = getSaleGrifeCartTotalValue();
  saleGrifeCartTotal.textContent = `Total do pedido: R$ ${total.toFixed(2)}`;
  qs('#sale-grife-valor').value = total.toFixed(2);
  updateGrifePixQr();
}

function addCurrentProductToSaleGrifeCart() {
  const produtoId = qs('#sale-grife-produto').value || '';
  const quantidade = parseInt(qs('#sale-grife-quantidade').value || '0', 10);

  if (!produtoId) {
    alert('Selecione um produto antes de adicionar ao carrinho.');
    return;
  }
  if (!quantidade || quantidade <= 0) {
    alert('Informe uma quantidade maior que 0 para adicionar ao carrinho.');
    return;
  }

  const produto = db.grifeProdutos.find((p) => p.id === produtoId);
  if (!produto) {
    alert('Produto selecionado nao encontrado.');
    return;
  }

  const quantidadeJaNoCarrinho = saleGrifeCartItems
    .filter((item) => item.produtoId === produtoId)
    .reduce((sum, item) => sum + Number(item.quantidade || 0), 0);
  const estoqueAtual = Math.max(0, parseInt(String(produto.estoque ?? 0), 10) || 0);
  if (quantidade + quantidadeJaNoCarrinho > estoqueAtual) {
    alert(`Estoque insuficiente para este item. Disponivel: ${estoqueAtual}.`);
    return;
  }

  const idx = saleGrifeCartItems.findIndex((item) => item.produtoId === produtoId);
  if (idx >= 0) {
    saleGrifeCartItems[idx].quantidade += quantidade;
  } else {
    saleGrifeCartItems.push({
      produtoId,
      nome: produto.nome || 'Produto',
      preco: Number(produto.preco || 0),
      quantidade,
    });
  }

  renderSaleGrifeCart();
  qs('#sale-grife-quantidade').value = '1';
  syncGrifeQuantityLimit();
}

function getMemberGrifeOrderStatus(previousStatus, receiptUrl) {
  if (previousStatus === 'Entregue') return 'Entregue';
  return receiptUrl ? 'Aprovado' : 'Pendente';
}

function updateSaleGrifeReceiptFormState(sale) {
  if (!saleGrifeReceiptStatus || !saleGrifeReceiptViewBtn) return;

  const hasReceipt = !!sale?.comprovante;
  saleGrifeReceiptStatus.textContent = hasReceipt
    ? `Comprovante salvo: ${sale.comprovanteNome || 'arquivo anexado'}`
    : 'Nenhum comprovante salvo.';
  saleGrifeReceiptViewBtn.style.display = hasReceipt ? 'inline-flex' : 'none';
  saleGrifeReceiptViewBtn.onclick = hasReceipt
    ? () => openReceiptPopup(sale.comprovante)
    : null;
}

function clearSaleGrifeForm() {
  saleGrifeForm.reset();
  qs('#sale-grife-id').value = '';
  saleGrifeCartItems = [];
  qs('#sale-grife-quantidade').value = '1';
  qs('#sale-grife-data').value = getTodayIsoDate();
  // Pré-preenche o campo de chave PIX com a chave das configurações
  const _pixKeyInput = qs('#sale-grife-pix-key');
  if (_pixKeyInput) {
    _pixKeyInput.value = db.settings?.pixKey || '';
    _pixKeyInput.readOnly = true;
    _pixKeyInput.style.pointerEvents = 'none';
    _pixKeyInput.style.opacity = '0.7';
  }
  qs('#sale-grife-valor').readOnly = true;
  qs('#sale-grife-valor').style.pointerEvents = 'none';
  qs('#sale-grife-valor').style.opacity = '0.7';
  qs('#sale-grife-status').disabled = isMemberUser();
  qs('#sale-grife-status').value = isMemberUser() ? 'Pendente' : 'Aprovado';
  if (saleGrifeReceiptInput) saleGrifeReceiptInput.value = '';
  updateSaleGrifeReceiptFormState(null);
  populateProdutoGrifeSelect();
  syncGrifeQuantityLimit();
  renderSaleGrifeCart();
  const preview = qs('#sale-grife-pix-preview');
  if (preview) preview.style.display = 'none';
}

function getFilteredGrifeSales() {
  const mes = saleGrifeFilterMes.value || '';
  const status = saleGrifeFilterStatus?.value || '';
  const searchTerm = normalizeGrifeSearch(saleGrifeFilterSearch?.value || '');
  const currentMember = getCurrentMember();
  const onlyView = isMemberUser();

  return db.sales
    .filter(s => s.tipo === 'Grife' && (!mes || (s.data && s.data.startsWith(mes))))
    .filter(s => !status || (s.status || 'Pendente') === status)
    .filter((s) => {
      if (!searchTerm) return true;
      const productName = s.produtoId
        ? (db.grifeProdutos.find((p) => p.id === s.produtoId)?.nome || '')
        : '';
      const searchText = normalizeGrifeSearch(
        `${s.descricao || ''} ${productName} ${s.memberNickname || ''} ${s.memberName || ''}`
      );
      return searchText.includes(searchTerm);
    })
    .filter(s => !onlyView || isSaleOwnedByMember(s, currentMember))
    .sort((a, b) => (a.data || '').localeCompare(b.data || ''));
}

saleGrifeCancel.addEventListener('click', () => { clearSaleGrifeForm(); });

if (saleGrifeAddItemBtn) {
  saleGrifeAddItemBtn.addEventListener('click', addCurrentProductToSaleGrifeCart);
}

if (saleGrifeCart) {
  saleGrifeCart.addEventListener('click', (event) => {
    const removeBtn = event.target?.closest?.('[data-remove-grife-cart-item]');
    if (!removeBtn) return;
    const idx = parseInt(removeBtn.getAttribute('data-remove-grife-cart-item') || '-1', 10);
    if (idx < 0 || idx >= saleGrifeCartItems.length) return;
    saleGrifeCartItems.splice(idx, 1);
    renderSaleGrifeCart();
    syncGrifeQuantityLimit();
  });
}

saleGrifeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = qs('#sale-grife-id').value || genId('sg');
  const produtoId = qs('#sale-grife-produto').value || null;
  const quantidade = parseInt(qs('#sale-grife-quantidade').value || '0', 10);
  const hasCartItems = saleGrifeCartItems.length > 0;
  const currentMember = getCurrentMember();
  const isMemberOrder = isMemberUser();

  const idx = db.sales.findIndex(s => s.id === id);

  if (hasCartItems && idx >= 0) {
    alert('Para editar uma venda existente, use apenas um item (sem carrinho).');
    return;
  }

  if (!hasCartItems && !produtoId) {
    alert('Selecione um produto para registrar o pedido.');
    return;
  }

  if (!hasCartItems && (!quantidade || quantidade <= 0)) {
    alert('Informe uma quantidade maior que 0 para registrar a venda.');
    return;
  }
  const previous = idx >= 0 ? db.sales[idx] : null;
  let comprovante = previous?.comprovante || '';
  let comprovanteNome = previous?.comprovanteNome || '';

  // DEBUG: mostrar valor do campo data
  const dataInputValue = qs('#sale-grife-data').value;
  console.log('[DEBUG] Data salva no pedido:', dataInputValue);

  if (saleGrifeReceiptInput?.files?.[0]) {
    const receiptFile = saleGrifeReceiptInput.files[0];
    if (!isSupportedReceiptFile(receiptFile)) {
      alert('Formato invalido. Envie comprovante em JPG, PNG ou PDF.');
      return;
    }

    try {
      comprovante = await readImageFile(receiptFile);
      comprovanteNome = receiptFile.name;
    } catch {
      alert('Falha ao salvar o comprovante selecionado.');
      return;
    }
  }

  if (hasCartItems) {
    const invalidItem = saleGrifeCartItems.find((item) => {
      const produto = db.grifeProdutos.find((p) => p.id === item.produtoId);
      const estoqueAtual = Math.max(0, parseInt(String(produto?.estoque ?? 0), 10) || 0);
      return !produto || item.quantidade <= 0 || item.quantidade > estoqueAtual;
    });

    if (invalidItem) {
      alert('Um ou mais itens do carrinho estao invalidos ou sem estoque suficiente.');
      return;
    }

    for (const item of saleGrifeCartItems) {
      const produto = db.grifeProdutos.find((p) => p.id === item.produtoId);
      if (!produto) continue;
      produto.estoque = Math.max(0, (produto.estoque ?? 0) - item.quantidade);

      const valorItem = Number(item.preco || 0) * Number(item.quantidade || 0);
      db.sales.push({
        id: genId('sg'),
        tipo: 'Grife',
        produtoId: item.produtoId,
        quantidade: item.quantidade,
        data: qs('#sale-grife-data').value,
        valor: valorItem,
        descricao: qs('#sale-grife-descricao').value.trim() || `Pedido: ${item.nome}`,
        status: isMemberOrder
          ? getMemberGrifeOrderStatus(null, comprovante)
          : (qs('#sale-grife-status').value || 'Aprovado'),
        memberId: currentMember?.id || null,
        memberNickname: currentMember?.codinome || '',
        memberName: currentMember?.nome || '',
        origem: isMemberOrder ? 'pedido-membro' : 'venda-admin',
        comprovante,
        comprovanteNome,
      });
    }

    saveDb();
    clearSaleGrifeForm();
    renderProdutosGrife();
    populateProdutoGrifeSelect();
    renderGrifeSales();
    updateReports();
    return;
  }

  // Em edição, devolve o estoque da venda anterior antes de recalcular.
  if (previous && previous.tipo === 'Grife' && previous.produtoId) {
    const prevProduct = db.grifeProdutos.find(p => p.id === previous.produtoId);
    if (prevProduct) {
      prevProduct.estoque = (prevProduct.estoque ?? 0) + (previous.quantidade || 1);
    }
  }

  const produto = db.grifeProdutos.find(p => p.id === produtoId);
  if (!produto) {
    alert('Produto selecionado nao encontrado.');
    return;
  }

  const valorCalculado = Number(produto.preco || 0) * quantidade;

  const estoqueAtual = produto.estoque ?? 0;
  if (isMemberOrder && quantidade > estoqueAtual) {
    alert(`Voce pode pedir no maximo ${estoqueAtual} unidade(s) deste produto.`);
    syncGrifeQuantityLimit();
    updateGrifeSaleValueFromSelection();
    return;
  }

  if (estoqueAtual < quantidade) {
    alert(`Estoque insuficiente. Disponivel: ${estoqueAtual}.`);
    // Reaplica a baixa anterior em caso de edicao para manter consistencia.
    if (previous && previous.tipo === 'Grife' && previous.produtoId) {
      const prevProduct = db.grifeProdutos.find(p => p.id === previous.produtoId);
      if (prevProduct) {
        prevProduct.estoque = Math.max(0, (prevProduct.estoque ?? 0) - (previous.quantidade || 1));
      }
    }
    return;
  }

  produto.estoque = estoqueAtual - quantidade;

  const data = {
    id,
    tipo: 'Grife',
    produtoId,
    quantidade,
    data: qs('#sale-grife-data').value,
    valor: isMemberOrder ? valorCalculado : parseFloat(qs('#sale-grife-valor').value || '0'),
    descricao: qs('#sale-grife-descricao').value.trim(),
    status: isMemberOrder
      ? getMemberGrifeOrderStatus(previous?.status, comprovante)
      : (qs('#sale-grife-status').value || previous?.status || 'Aprovado'),
    memberId: currentMember?.id || null,
    memberNickname: currentMember?.codinome || '',
    memberName: currentMember?.nome || '',
    origem: isMemberOrder ? 'pedido-membro' : 'venda-admin',
    comprovante,
    comprovanteNome,
  };

  if (idx >= 0) db.sales[idx] = data;
  else db.sales.push(data);
  saveDb();
  clearSaleGrifeForm();
  renderProdutosGrife();
  populateProdutoGrifeSelect();
  renderGrifeSales();
  updateReports();
});

function renderGrifeSales() {
  const items = getFilteredGrifeSales();
  const onlyView = isMemberUser();

  if (saleGrifeSummary) {
    const totalValue = items.reduce((sum, sale) => sum + Number(sale.valor || 0), 0);
    const totalQty = items.reduce((sum, sale) => sum + Number(sale.quantidade || 0), 0);
    const pendingCount = items.filter((sale) => (sale.status || 'Pendente') === 'Pendente').length;
    saleGrifeSummary.textContent = `Pedidos: ${items.length} • Itens: ${totalQty} • Pendente: ${pendingCount} • Total: R$ ${totalValue.toFixed(2)}`;
  }

  saleGrifeList.innerHTML = '';
  if (!items.length) {
    saleGrifeList.innerHTML = `<div class="list-item">${onlyView ? 'Nenhum pedido registrado.' : 'Nenhuma venda registrada.'}</div>`;
    return;
  }
  for (const s of items) {
    const div = document.createElement('div');
    div.className = 'list-item';
    const awaitingReceipt = s.origem === 'pedido-membro' && !s.comprovante;
    const isApproved = (s.status || 'Pendente') === 'Aprovado';
    const isDelivered = (s.status || 'Pendente') === 'Entregue';
    if (awaitingReceipt) {
      div.classList.add('grife-pending-proof');
    } else if (isDelivered) {
      div.classList.add('grife-delivered-item');
    } else if (isApproved) {
      div.classList.add('grife-approved-item');
    }
    const header = document.createElement('div');
    header.className = 'list-item-header';
    // Formatar data para DD/MM/AAAA
    let dataVenda = s.data || s.date || '';
    let dataFormatada = '-';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataVenda)) {
      const [yyyy, mm, dd] = dataVenda.split('-');
      dataFormatada = `${dd}/${mm}/${yyyy}`;
    } else if (dataVenda) {
      const dataObj = new Date(dataVenda);
      if (!isNaN(dataObj.getTime())) {
        const dia = String(dataObj.getDate()).padStart(2, '0');
        const mes = String(dataObj.getMonth() + 1).padStart(2, '0');
        const ano = dataObj.getFullYear();
        dataFormatada = `${dia}/${mes}/${ano}`;
      }
    }
    const title = document.createElement('div');
    title.className = 'list-item-title';
    // Data no início, depois nome do produto
    title.textContent = `${dataFormatada} — ${s.descricao || 'Venda Grife'}`;
    const badge = document.createElement('div');
    badge.className = 'badge';
    badge.textContent = `R$ ${(s.valor || 0).toFixed(2)}`;
    const statusMeta = getGrifeOrderStatusMeta(s.status);
    const statusBadge = document.createElement('div');
    statusBadge.className = 'badge';
    statusBadge.textContent = statusMeta.label;
    statusBadge.style.background = statusMeta.color;
    header.appendChild(title);
    header.appendChild(badge);
    header.appendChild(statusBadge);
    if (awaitingReceipt) {
      const pendingProofBadge = document.createElement('div');
      pendingProofBadge.className = 'badge grife-pending-proof-badge';
      pendingProofBadge.textContent = 'Aguardando comprovante';
      header.appendChild(pendingProofBadge);
    }
    const sub = document.createElement('div');
    sub.className = 'list-item-sub';
    const saleMember = s.memberId ? db.members.find((m) => m.id === s.memberId) : null;
    const requesterNickname = s.memberNickname || saleMember?.codinome || '';
    const requesterName = s.memberName || saleMember?.nome || '';
    const requesterLabel = requesterNickname || requesterName;
    const showRequester = (!onlyView || isApproved || isDelivered) && requesterLabel;
    sub.textContent = `Qtd: ${s.quantidade || 1}${showRequester ? ' • ' + requesterLabel : ''}`;
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';
    if (!onlyView) {
      const btnEdit = document.createElement('button');
      btnEdit.className = 'btn btn-secondary';
      btnEdit.textContent = 'Editar';
      btnEdit.style.fontSize = '0.65rem';
      btnEdit.addEventListener('click', () => {
        qs('#sale-grife-id').value = s.id;
        qs('#sale-grife-produto').value = s.produtoId || '';
        qs('#sale-grife-data').value = s.data;
        qs('#sale-grife-valor').value = s.valor;
        qs('#sale-grife-quantidade').value = s.quantidade || 1;
        qs('#sale-grife-descricao').value = s.descricao;
        qs('#sale-grife-status').value = s.status || 'Pendente';
        if (saleGrifeReceiptInput) saleGrifeReceiptInput.value = '';
        updateSaleGrifeReceiptFormState(s);
      });
      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-secondary';
      btnDel.textContent = 'Excluir';
      btnDel.style.fontSize = '0.65rem';
      btnDel.addEventListener('click', () => {
        if (!confirm('Excluir esta venda?')) return;
        if (s.produtoId) {
          const produto = db.grifeProdutos.find(p => p.id === s.produtoId);
          if (produto) {
            produto.estoque = (produto.estoque ?? 0) + (s.quantidade || 1);
          }
        }
        db.sales = db.sales.filter(x => x.id !== s.id);
        saveDb();
        renderProdutosGrife();
        populateProdutoGrifeSelect();
        renderGrifeSales();
        updateReports();
      });
      actions.appendChild(btnEdit);
      actions.appendChild(btnDel);
    }
    div.appendChild(header);
    div.appendChild(sub);
    if (s.comprovante) {
      const receiptBtn = document.createElement('button');
      receiptBtn.type = 'button';
      receiptBtn.className = 'btn btn-secondary payment-receipt-open';
      receiptBtn.textContent = 'Ver comprovante';
      receiptBtn.style.fontSize = '0.65rem';
      receiptBtn.addEventListener('click', () => {
        openReceiptPopup(s.comprovante);
      });
      actions.appendChild(receiptBtn);
    }
    if (onlyView && awaitingReceipt) {
      const lateReceiptInput = document.createElement('input');
      lateReceiptInput.type = 'file';
      lateReceiptInput.accept = '.jpg,.jpeg,.png,application/pdf';
      lateReceiptInput.style.display = 'none';

      const attachReceiptBtn = document.createElement('button');
      attachReceiptBtn.type = 'button';
      attachReceiptBtn.className = 'btn btn-primary payment-receipt-open';
      attachReceiptBtn.textContent = 'Anexar comprovante';
      attachReceiptBtn.style.fontSize = '0.65rem';
      attachReceiptBtn.addEventListener('click', () => {
        lateReceiptInput.click();
      });

      lateReceiptInput.addEventListener('change', async () => {
        const file = lateReceiptInput.files?.[0];
        if (!file) return;
        if (!isSupportedReceiptFile(file)) {
          alert('Formato invalido. Envie comprovante em JPG, PNG ou PDF.');
          lateReceiptInput.value = '';
          return;
        }

        attachReceiptBtn.disabled = true;
        const originalLabel = attachReceiptBtn.textContent;
        attachReceiptBtn.textContent = 'Enviando...';

        try {
          const comprovante = await readImageFile(file);
          const saleIdx = db.sales.findIndex((x) => x.id === s.id);
          if (saleIdx < 0) {
            alert('Pedido nao encontrado. Atualize a lista e tente novamente.');
            return;
          }

          const currentSale = db.sales[saleIdx];
          db.sales[saleIdx] = {
            ...currentSale,
            comprovante,
            comprovanteNome: file.name,
            status: getMemberGrifeOrderStatus(currentSale.status, comprovante),
          };

          saveDb();
          renderGrifeSales();
          updateReports();
          alert('Comprovante enviado com sucesso. Pedido atualizado para aprovado.');
        } catch {
          alert('Falha ao salvar o comprovante selecionado.');
        } finally {
          attachReceiptBtn.disabled = false;
          attachReceiptBtn.textContent = originalLabel;
          lateReceiptInput.value = '';
        }
      });

      actions.appendChild(attachReceiptBtn);
      actions.appendChild(lateReceiptInput);
    }
    if (!onlyView) div.appendChild(actions);
    else if (actions.children.length) div.appendChild(actions);
    saleGrifeList.appendChild(div);
  }
}

function exportGrifeSalesCsv() {
  const items = getFilteredGrifeSales();
  if (!items.length) {
    alert('Nao ha vendas da Grife para exportar com os filtros atuais.');
    return;
  }

  const escapeCsv = (value) => {
    const text = String(value ?? '');
    return `"${text.replace(/"/g, '""')}"`;
  };

  const header = [
    'Data',
    'Status',
    'Produto',
    'Descricao',
    'Quantidade',
    'Valor',
    'Solicitante',
    'Origem',
    'Comprovante',
  ];

  const lines = [header.map(escapeCsv).join(';')];
  for (const sale of items) {
    const produto = sale.produtoId
      ? (db.grifeProdutos.find((p) => p.id === sale.produtoId)?.nome || '')
      : '';
    const solicitante = sale.memberNickname || sale.memberName || '';
    const row = [
      sale.data || '',
      sale.status || 'Pendente',
      produto,
      sale.descricao || '',
      Number(sale.quantidade || 0),
      Number(sale.valor || 0).toFixed(2),
      solicitante,
      sale.origem || '',
      sale.comprovante ? (sale.comprovanteNome || 'Arquivo anexado') : 'Nao',
    ];
    lines.push(row.map(escapeCsv).join(';'));
  }

  const csvContent = `\uFEFF${lines.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const month = saleGrifeFilterMes?.value || getTodayIsoDate().slice(0, 7);
  const link = document.createElement('a');
  link.href = url;
  link.download = `grife-vendas-${month}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// ---- Vendas Pub ----
const salePubForm = qs('#sale-pub-form');
const salePubList = qs('#sale-pub-list');
const salePubCancel = qs('#sale-pub-cancel');
const salePubFilterMes = qs('#sale-pub-filter-mes');
const salePubFilterFrom = qs('#sale-pub-filter-from');
const salePubFilterTo = qs('#sale-pub-filter-to');
const salePubFilterSearch = qs('#sale-pub-filter-search');
const salePubProductSelect = qs('#sale-pub-product');
const salePubCartElement = qs('#sale-pub-cart');
const salePubTotalElement = qs('#sale-pub-total');
const pubProductForm = qs('#pub-product-form');
const pubProductList = qs('#pub-product-list');
const pubCloseDate = qs('#pub-close-date');
const pubCloseSummary = qs('#pub-close-summary');
const pubCloseHistory = qs('#pub-close-history');
const salePubCartItems = [];
const pubPaymentMethods = ['Dinheiro', 'Pix', 'Cartão', 'Fiado'];

function pubMoney(value) {
  return `R$ ${Number(value || 0).toFixed(2).replace('.', ',')}`;
}

function getPubSaleItems(sale) {
  if (Array.isArray(sale?.items) && sale.items.length) return sale.items;
  if (sale?.tipo === 'Pub' && !sale?.cancelledAt) {
    return [{ name: sale.descricao || 'Venda antiga', quantity: 1, unitPrice: Number(sale.valor || 0), total: Number(sale.valor || 0) }];
  }
  return [];
}

function getPubSaleItemTotal(items) {
  if (window.SystemCore?.calculatePubSaleTotal) return window.SystemCore.calculatePubSaleTotal(items);
  return items.reduce((total, item) => total + Math.round(Number(item.unitPrice || 0) * Number(item.quantity || 0) * 100) / 100, 0);
}

function clearSalePubForm() {
  salePubForm.reset();
  qs('#sale-pub-id').value = '';
  qs('#sale-pub-data').value = getTodayIsoDate();
  qs('#sale-pub-quantity').value = '1';
  salePubCartItems.splice(0, salePubCartItems.length);
  renderSalePubCart();
}

function getPubProductSoldQuantity(sale, productId) {
  if (sale?.tipo !== 'Pub' || sale?.cancelledAt) return 0;
  return getPubSaleItems(sale)
    .filter((item) => item.productId === productId)
    .reduce((quantity, item) => quantity + Number(item.quantity || 0), 0);
}

function getPubAvailableStock(productId) {
  const product = db.pubProducts.find((item) => item.id === productId);
  if (!product) return 0;
  const editedSale = db.sales.find((sale) => sale.id === qs('#sale-pub-id').value);
  return Number(product.stock || 0) + getPubProductSoldQuantity(editedSale, productId);
}

function renderPubProductSelect() {
  const current = salePubProductSelect.value;
  const editSale = db.sales.find((sale) => sale.id === qs('#sale-pub-id').value);
  const products = db.pubProducts.filter((product) => product.active || getPubProductSoldQuantity(editSale, product.id) > 0);
  salePubProductSelect.innerHTML = '<option value="">Selecione um produto cadastrado</option>';
  for (const product of products) {
    const option = document.createElement('option');
    option.value = product.id;
    option.textContent = `${product.name} — ${pubMoney(product.price)} (estoque: ${getPubAvailableStock(product.id)})${product.active ? '' : ' [inativo]'}`;
    salePubProductSelect.appendChild(option);
  }
  if (products.some((product) => product.id === current)) salePubProductSelect.value = current;
}

function renderSalePubCart() {
  salePubCartElement.replaceChildren();
  if (!salePubCartItems.length) {
    salePubCartElement.textContent = 'Adicione um ou mais itens para registrar a venda.';
  } else {
    salePubCartItems.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'list-item';
      const label = document.createElement('span');
      label.textContent = `${item.name} × ${item.quantity} — ${pubMoney(item.total)}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-secondary';
      remove.textContent = 'Remover';
      remove.addEventListener('click', () => {
        salePubCartItems.splice(index, 1);
        renderSalePubCart();
      });
      row.append(label, remove);
      salePubCartElement.appendChild(row);
    });
  }
  salePubTotalElement.textContent = `Total: ${pubMoney(getPubSaleItemTotal(salePubCartItems))}`;
}

qs('#sale-pub-add-product').addEventListener('click', () => {
  const productId = salePubProductSelect.value;
  const product = db.pubProducts.find((item) => item.id === productId);
  const quantity = Number(qs('#sale-pub-quantity').value);
  if (!product || !product.active || !Number.isInteger(quantity) || quantity <= 0) {
    showToast('Selecione um produto disponível e informe uma quantidade válida.', 'error');
    return;
  }
  const inCart = salePubCartItems.filter((item) => item.productId === product.id)
    .reduce((sum, item) => sum + item.quantity, 0);
  if (inCart + quantity > getPubAvailableStock(product.id)) {
    showToast(`Estoque insuficiente. Disponível: ${Math.max(0, getPubAvailableStock(product.id) - inCart)}.`, 'error');
    return;
  }
  const existing = salePubCartItems.find((item) => item.productId === product.id);
  if (existing) {
    existing.quantity += quantity;
    existing.total = Math.round(existing.quantity * existing.unitPrice * 100) / 100;
  } else {
    salePubCartItems.push({
      productId: product.id,
      name: product.name,
      quantity,
      unitPrice: Number(product.price),
      total: Math.round(quantity * Number(product.price) * 100) / 100,
    });
  }
  renderSalePubCart();
});

function clearPubProductForm() {
  pubProductForm.reset();
  qs('#pub-product-id').value = '';
  qs('#pub-product-stock').value = '0';
  qs('#pub-product-active').checked = true;
}

pubProductForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const id = qs('#pub-product-id').value || genId('pp');
  const current = db.pubProducts.find((product) => product.id === id);
  const validation = window.SystemCore.validatePubProduct({
    id,
    name: qs('#pub-product-name').value,
    price: qs('#pub-product-price').value,
    stock: qs('#pub-product-stock').value,
    active: qs('#pub-product-active').checked,
  }, { products: db.pubProducts, existingId: current?.id || null });
  if (!validation.ok) {
    showToast(validation.error, 'error');
    return;
  }
  const product = validation.data;
  if (current) Object.assign(current, product);
  else db.pubProducts.push(product);
  saveDb();
  clearPubProductForm();
  renderPubProducts();
  renderPubProductSelect();
  showToast('Produto salvo.', 'success');
});

qs('#pub-product-cancel').addEventListener('click', clearPubProductForm);

function renderPubProducts() {
  pubProductList.replaceChildren();
  const products = [...db.pubProducts].sort((a, b) => a.name.localeCompare(b.name));
  if (!products.length) {
    pubProductList.textContent = 'Cadastre os produtos e o estoque inicial para começar a vender.';
    return;
  }
  for (const product of products) {
    const row = document.createElement('div');
    row.className = 'list-item';
    const title = document.createElement('span');
    title.textContent = `${product.name} — ${pubMoney(product.price)} — estoque: ${product.stock}${product.active ? '' : ' — inativo'}`;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn btn-secondary';
    edit.textContent = 'Editar';
    edit.addEventListener('click', () => {
      qs('#pub-product-id').value = product.id;
      qs('#pub-product-name').value = product.name;
      qs('#pub-product-price').value = product.price;
      qs('#pub-product-stock').value = product.stock;
      qs('#pub-product-active').checked = Boolean(product.active);
    });
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn btn-secondary';
    toggle.textContent = product.active ? 'Desativar' : 'Ativar';
    toggle.addEventListener('click', () => {
      product.active = !product.active;
      saveDb();
      renderPubProducts();
      renderPubProductSelect();
    });
    row.append(title, edit, toggle);
    pubProductList.appendChild(row);
  }
}

function getPubDailySales(date) {
  return db.sales.filter((sale) => sale.tipo === 'Pub' && sale.data === date && !sale.cancelledAt);
}

function getPubDailyExpected(date) {
  if (window.SystemCore?.calculatePubDailyExpected) return window.SystemCore.calculatePubDailyExpected(db.sales, date);
  const totals = { Dinheiro: 0, Pix: 0, 'Cartão': 0, Fiado: 0, 'Não informado': 0 };
  for (const sale of getPubDailySales(date)) {
    const method = pubPaymentMethods.includes(sale.paymentMethod) ? sale.paymentMethod : 'Não informado';
    totals[method] += Number(sale.valor || 0);
  }
  return totals;
}

function renderPubCloseout() {
  const date = pubCloseDate.value;
  const expected = getPubDailyExpected(date);
  pubCloseSummary.textContent = `Vendido: dinheiro ${pubMoney(expected.Dinheiro)} • Pix ${pubMoney(expected.Pix)} • cartão ${pubMoney(expected['Cartão'])} • fiado a receber ${pubMoney(expected.Fiado)} • vendas antigas sem forma informada ${pubMoney(expected['Não informado'])}.`;
  const recorded = db.pubCashClosings.filter((closing) => closing.date === date).sort((a, b) => a.closedAt.localeCompare(b.closedAt)).at(-1);
  if (recorded && !pubCloseSummary.dataset.loadedDate || (recorded && pubCloseSummary.dataset.loadedDate !== date)) {
    qs('#pub-close-cash').value = recorded.counted.Dinheiro;
    qs('#pub-close-pix').value = recorded.counted.Pix;
    qs('#pub-close-card').value = recorded.counted['Cartão'];
  } else if (!recorded && pubCloseSummary.dataset.loadedDate !== date) {
    qs('#pub-close-cash').value = expected.Dinheiro.toFixed(2);
    qs('#pub-close-pix').value = expected.Pix.toFixed(2);
    qs('#pub-close-card').value = expected['Cartão'].toFixed(2);
  }
  pubCloseSummary.dataset.loadedDate = date;
  const history = db.pubCashClosings.filter((closing) => closing.date === date).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const latest = history[0];
  const expectedMethods = ['Dinheiro', 'Pix', 'Cartão', 'Fiado', 'Não informado'];
  const stale = latest && expectedMethods.some((method) => Math.round(Number(latest.expected[method] || 0) * 100) !== Math.round(Number(expected[method] || 0) * 100));
  pubCloseHistory.textContent = history.length
    ? `${stale ? 'ATENÇÃO: as vendas mudaram após o último fechamento; confira e registre novamente. ' : ''}Fechamento(s) salvo(s): ${history.map((entry) => `${new Date(entry.closedAt).toLocaleString('pt-BR')} por ${entry.closedBy || 'usuário'}; dinheiro ${pubMoney(entry.counted.Dinheiro)} contado / ${pubMoney(entry.expected.Dinheiro)} esperado (${pubMoney(entry.differenceByMethod.Dinheiro)}); Pix ${pubMoney(entry.counted.Pix)} / ${pubMoney(entry.expected.Pix)} (${pubMoney(entry.differenceByMethod.Pix)}); cartão ${pubMoney(entry.counted['Cartão'])} / ${pubMoney(entry.expected['Cartão'])} (${pubMoney(entry.differenceByMethod['Cartão'])})`).join(' • ')}`
    : 'Nenhum fechamento registrado para esta data.';
}

qs('#pub-close-save').addEventListener('click', () => {
  const date = pubCloseDate.value;
  if (!date) {
    showToast('Informe a data do fechamento.', 'error');
    return;
  }
  const countInputs = [qs('#pub-close-cash'), qs('#pub-close-pix'), qs('#pub-close-card')];
  if (countInputs.some((input) => input.value.trim() === '')) {
    showToast('Informe os valores conferidos de dinheiro, Pix e cartão.', 'error');
    return;
  }
  const counted = {
    Dinheiro: Number(qs('#pub-close-cash').value),
    Pix: Number(qs('#pub-close-pix').value),
    'Cartão': Number(qs('#pub-close-card').value),
  };
  if (Object.values(counted).some((value) => !Number.isFinite(value) || value < 0)) {
    showToast('Informe valores contados válidos e não negativos.', 'error');
    return;
  }
  const expected = getPubDailyExpected(date);
  const reconciliation = window.SystemCore.calculatePubCashDifference(expected, counted);
  const differenceByMethod = reconciliation.byMethod;
  const difference = reconciliation.total;
  const previous = db.pubCashClosings.some((closing) => closing.date === date);
  if (previous && !confirm('Já existe um fechamento nesta data. Registrar outro fechamento mantendo o histórico?')) return;
  db.pubCashClosings.push({
    id: genId('pc'),
    date,
    expected,
    counted,
    differenceByMethod,
    difference,
    closedAt: new Date().toISOString(),
    closedBy: currentUser?.username || currentUser?.nome || 'usuário',
  });
  saveDb();
  renderPubCloseout();
  showToast('Fechamento registrado com histórico de conferência.', 'success');
});

function clearSalePubCart() {
  salePubCartItems.splice(0, salePubCartItems.length);
}

function updatePubInventory(previousSale, nextItems) {
  const changes = new Map();
  for (const item of getPubSaleItems(previousSale)) {
    if (item.productId) changes.set(item.productId, (changes.get(item.productId) || 0) + Number(item.quantity || 0));
  }
  for (const item of nextItems) {
    if (item.productId) changes.set(item.productId, (changes.get(item.productId) || 0) - Number(item.quantity || 0));
  }
  for (const [productId, delta] of changes) {
    const product = db.pubProducts.find((entry) => entry.id === productId);
    if (!product) return 'Um produto desta venda não está mais cadastrado.';
    if (Number(product.stock || 0) + delta < 0) return `Estoque insuficiente para ${product.name}.`;
  }
  for (const [productId, delta] of changes) {
    const product = db.pubProducts.find((entry) => entry.id === productId);
    product.stock = Number(product.stock || 0) + delta;
  }
  return '';
}

salePubCancel.addEventListener('click', () => {
  clearSalePubForm();
  renderPubProductSelect();
});

salePubForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const id = qs('#sale-pub-id').value || genId('sp');
  const idx = db.sales.findIndex((sale) => sale.id === id);
  const previous = idx >= 0 ? db.sales[idx] : null;
  const items = salePubCartItems.map((item) => ({ ...item }));
  const validation = window.SystemCore.validatePubSale({
    data: qs('#sale-pub-data').value,
    paymentMethod: qs('#sale-pub-payment').value,
    items,
  });
  if (!validation.ok) {
    showToast(validation.error, 'error');
    return;
  }
  if (previous?.cancelledAt) {
    showToast('Uma venda cancelada não pode ser editada.', 'error');
    return;
  }
  const inventoryError = updatePubInventory(previous, items);
  if (inventoryError) {
    showToast(inventoryError, 'error');
    return;
  }
  const now = new Date().toISOString();
  const sale = {
    ...(previous || {}),
    id,
    tipo: 'Pub',
    data: qs('#sale-pub-data').value,
    items,
    valor: validation.data.valor,
    descricao: qs('#sale-pub-description').value.trim() || items.map((item) => `${item.quantity}× ${item.name}`).join(', '),
    paymentMethod: qs('#sale-pub-payment').value,
    createdAt: previous?.createdAt || now,
    createdBy: previous?.createdBy || currentUser?.username || currentUser?.nome || 'usuário',
    updatedAt: now,
    updatedBy: currentUser?.username || currentUser?.nome || 'usuário',
  };
  if (idx >= 0) db.sales[idx] = sale;
  else db.sales.push(sale);
  saveDb();
  clearSalePubForm();
  renderPubProducts();
  renderPubProductSelect();
  renderPubSales();
  renderPubCloseout();
  updateReports();
  showToast('Venda registrada.', 'success');
});

function renderPubSales() {
  const month = salePubFilterMes.value || '';
  const from = salePubFilterFrom.value || '';
  const to = salePubFilterTo.value || '';
  const search = salePubFilterSearch.value.trim().toLocaleLowerCase();
  const items = db.sales
    .filter((sale) => sale.tipo === 'Pub')
    .filter((sale) => !month || String(sale.data || '').startsWith(month))
    .filter((sale) => !from || sale.data >= from)
    .filter((sale) => !to || sale.data <= to)
    .filter((sale) => !search || `${sale.descricao || ''} ${getPubSaleItems(sale).map((item) => item.name).join(' ')}`.toLocaleLowerCase().includes(search))
    .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const active = items.filter((sale) => !sale.cancelledAt);
  salePubList.replaceChildren();
  qs('#sale-pub-summary').textContent = `Vendas: ${active.length} • Itens: ${active.reduce((sum, sale) => sum + getPubSaleItems(sale).reduce((count, item) => count + Number(item.quantity || 0), 0), 0)} • Total ativo: ${pubMoney(active.reduce((sum, sale) => sum + Number(sale.valor || 0), 0))} • Canceladas: ${items.filter((sale) => sale.cancelledAt).length}`;
  if (!items.length) {
    salePubList.textContent = 'Nenhuma venda encontrada para os filtros selecionados.';
    return;
  }
  for (const sale of items) {
    const row = document.createElement('div');
    row.className = 'list-item';
    if (sale.cancelledAt) row.classList.add('pub-sale-cancelled');
    const heading = document.createElement('div');
    heading.className = 'list-item-header';
    const title = document.createElement('div');
    title.className = 'list-item-title';
    title.textContent = `${sale.descricao || 'Venda Pub'}${sale.cancelledAt ? ' — CANCELADA' : ''}`;
    const value = document.createElement('div');
    value.className = 'badge';
    value.textContent = pubMoney(sale.valor);
    heading.append(title, value);
    const detail = document.createElement('div');
    detail.className = 'list-item-sub';
    const method = sale.paymentMethod || 'Não informado (venda antiga)';
    const itemSummary = Array.isArray(sale.items) ? sale.items.map((item) => `${item.quantity}× ${item.name}`).join(', ') : '';
    detail.textContent = `${sale.data ? formatDateBr(sale.data) : 'Data não informada'}${itemSummary ? ` • ${itemSummary}` : ''} • ${method}${sale.createdBy ? ` • por ${sale.createdBy}` : ''}${sale.cancelledAt ? ` • motivo: ${sale.cancellationReason || 'não informado'} • cancelada por ${sale.cancelledBy || 'usuário'}` : ''}`;
    row.append(heading, detail);
    const actions = document.createElement('div');
    actions.className = 'list-item-actions';
    if (!sale.cancelledAt) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-secondary';
      edit.textContent = 'Editar';
      edit.addEventListener('click', () => {
        qs('#sale-pub-id').value = sale.id;
        qs('#sale-pub-data').value = sale.data || '';
        qs('#sale-pub-payment').value = sale.paymentMethod || '';
        qs('#sale-pub-description').value = sale.descricao || '';
        clearPubProductForm();
        salePubCartItems.splice(0, salePubCartItems.length, ...getPubSaleItems(sale).map((item) => ({ ...item })));
        renderPubProductSelect();
        renderSalePubCart();
      });
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-secondary';
      cancel.textContent = 'Cancelar venda';
      cancel.addEventListener('click', () => {
        const reason = prompt('Informe o motivo do cancelamento. A venda permanecerá no histórico:');
        if (reason === null || !reason.trim()) {
          showToast('O motivo do cancelamento é obrigatório.', 'error');
          return;
        }
        if (!confirm('Confirmar cancelamento? O estoque dos produtos será reposto.')) return;
        const inventoryError = updatePubInventory(sale, []);
        if (inventoryError) {
          showToast(inventoryError, 'error');
          return;
        }
        sale.cancelledAt = new Date().toISOString();
        sale.cancelledBy = currentUser?.username || currentUser?.nome || 'usuário';
        sale.cancellationReason = reason.trim();
        saveDb();
        renderPubProducts();
        renderPubProductSelect();
        renderPubSales();
        renderPubCloseout();
        updateReports();
        showToast('Venda cancelada; estoque reposto e ação registrada.', 'success');
      });
      actions.append(edit, cancel);
    }
    row.appendChild(actions);
    salePubList.appendChild(row);
  }
}

function loadSaleToForm(s) {
  // legacy stub
  void s;
}

// ---- Usuários ----
const configOpenUsersBtn = qs("#config-open-users");
const configOpenHqBtn = qs("#config-open-hq");
const configOpenPixBtn = qs("#config-open-pix");
const configPixKeyInput = qs("#config-pix-key");
const configSavePixBtn = qs("#config-save-pix");
const configPixModal = qs("#config-pix-modal");
const configPixCloseBtn = qs("#config-pix-close");
const configPixCancelBtn = qs("#config-pix-cancel");
const userManagementModal = qs("#user-management-modal");
const userManagementCloseBtn = qs("#user-management-close");
const hqModal = qs("#hq-modal");
const hqModalCloseBtn = qs("#hq-modal-close");
const userForm = qs("#user-form");
const userList = qs("#user-list");
const userCancel = qs("#user-cancel");

function openUserManagementModal() {
  if (!userManagementModal) return;
  clearUserForm();
  renderUsers();
  openOverlayModal(userManagementModal);
}

function closeUserManagementModal() {
  if (!userManagementModal) return;
  closeOverlayModal(userManagementModal);
}

function openHeadquartersModal() {
  if (!hqModal) return;
  clearHeadquartersForm();
  renderHeadquarters();
  openOverlayModal(hqModal);
}

function closeHeadquartersModal() {
  if (!hqModal) return;
  closeOverlayModal(hqModal);
}

function openConfigPixModal() {
  if (!configPixModal) return;
  if (configPixKeyInput) configPixKeyInput.value = String(db.settings?.pixKey || "").trim();
  openOverlayModal(configPixModal);
}

function closeConfigPixModal() {
  if (!configPixModal) return;
  closeOverlayModal(configPixModal);
}

function clearUserForm() {
  userForm.reset();
  qs("#user-id").value = "";
  qs("#user-password-confirm").value = "";
}

if (configOpenUsersBtn) {
  configOpenUsersBtn.addEventListener("click", openUserManagementModal);
}

if (configOpenHqBtn) {
  configOpenHqBtn.addEventListener("click", openHeadquartersModal);
}

if (configOpenPixBtn) {
  configOpenPixBtn.addEventListener("click", openConfigPixModal);
}

if (userManagementCloseBtn) {
  userManagementCloseBtn.addEventListener("click", closeUserManagementModal);
}

if (hqModalCloseBtn) {
  hqModalCloseBtn.addEventListener("click", closeHeadquartersModal);
}

if (configPixCloseBtn) {
  configPixCloseBtn.addEventListener("click", closeConfigPixModal);
}

if (configPixCancelBtn) {
  configPixCancelBtn.addEventListener("click", closeConfigPixModal);
}

if (userCancel) {
  userCancel.addEventListener("click", () => {
    clearUserForm();
    closeUserManagementModal();
  });
}

userForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const id = qs("#user-id").value || genId("u");
  const username = normalizeUsername(qs("#user-username").value);
  const password = qs("#user-password").value.trim();
  const passwordConfirm = qs("#user-password-confirm").value.trim();

  if (!username || !password) return;
  if (password !== passwordConfirm) {
    alert("A confirmação de senha não confere.");
    return;
  }

  const existing = db.users.find(
    (u) => normalizeUsername(u.username) === username && u.id !== id
  );
  if (existing) {
    alert("Já existe um usuário com este nome.");
    return;
  }

  const data = {
    id,
    username,
    password,
    role: "admin",
    mustChangePassword: db.users.find((user) => user.id === id)?.mustChangePassword ?? true,
  };

  const idx = db.users.findIndex((u) => u.id === id);
  if (idx >= 0) {
    db.users[idx] = data;
  } else {
    db.users.push(data);
    syncUserToApi(data);
  }
  saveDb();
  clearUserForm();
  renderUsers();
});

function renderUsers() {
  userList.innerHTML = "";
  if (!db.users.length) {
    userList.innerHTML =
      '<div class="list-item">Nenhum usuário cadastrado.</div>';
    return;
  }

  for (const u of db.users) {
    const div = document.createElement("div");
    div.className = "list-item";

    const header = document.createElement("div");
    header.className = "list-item-header";

    const title = document.createElement("div");
    title.className = "list-item-title";
    title.textContent = u.username;

    const badge = document.createElement("div");
    badge.className = "badge";
    badge.textContent = u.role === "admin" ? "Administrador" : u.role;

    header.appendChild(title);
    header.appendChild(badge);

    const sub = document.createElement("div");
    sub.className = "list-item-sub";
    sub.textContent = u.memberId ? "Usuário padrão do membro" : "Acesso ao sistema";

    const actions = document.createElement("div");
    actions.className = "list-item-actions";

    if (!u.memberId) {
      const btnEdit = document.createElement("button");
      btnEdit.className = "btn btn-secondary";
      btnEdit.textContent = "Editar";
      btnEdit.style.fontSize = "0.65rem";
      btnEdit.addEventListener("click", () => {
        loadUserToForm(u);
      });

      const btnDel = document.createElement("button");
      btnDel.className = "btn btn-secondary";
      btnDel.textContent = "Excluir";
      btnDel.style.fontSize = "0.65rem";
      btnDel.addEventListener("click", () => {
        if (!confirm("Excluir este usuário?")) return;
        if (db.users.filter((x) => !x.memberId).length === 1) {
          alert("Não é possível excluir o último usuário administrador.");
          return;
        }
        db.users = db.users.filter((x) => x.id !== u.id);
        saveDb();
        renderUsers();
      });

      actions.appendChild(btnEdit);
      actions.appendChild(btnDel);
    } else if (hasFinanceiroAdmAccess()) {
      const btnReset = document.createElement("button");
      btnReset.className = "btn btn-secondary";
      btnReset.textContent = "Redefinir senha";
      btnReset.style.fontSize = "0.65rem";
      btnReset.addEventListener("click", () => resetMemberPasswordFlow(u.memberId));
      actions.appendChild(btnReset);
    }

    div.appendChild(header);
    div.appendChild(sub);
    div.appendChild(actions);

    userList.appendChild(div);
  }
}

function loadUserToForm(u) {
  qs("#user-id").value = u.id;
  qs("#user-username").value = u.username;
  qs("#user-password").value = u.password;
  qs("#user-password-confirm").value = u.password;
}

// ---- Logo / Brasão ----
const logoInput = qs("#club-logo-input");
var logoPreview = qs("#logo-preview");
var loginLogo = qs("#login-logo");
var mainLogo = qs("#main-logo");
let hqForm = null;
let hqList = null;
let hqCancel = null;
let hqIdInput = null;
let hqNomeInput = null;
let hqResponsavelInput = null;
let hqEnderecoInput = null;
let hqCidadeInput = null;
let hqEstadoInput = null;
let hqCepInput = null;
let hqContatoInput = null;

hqForm = qs("#hq-form");
hqList = qs("#hq-list");
hqCancel = qs("#hq-cancel");
hqIdInput = qs("#hq-id");
hqNomeInput = qs("#hq-nome");
hqResponsavelInput = qs("#hq-responsavel");
hqEnderecoInput = qs("#hq-endereco");
hqCidadeInput = qs("#hq-cidade");
hqEstadoInput = qs("#hq-estado");
hqCepInput = qs("#hq-cep");
hqContatoInput = qs("#hq-contato");

function applyLogo() {
  const url = db.settings.logoDataUrl;
  if (url) {
    if (logoPreview) logoPreview.style.backgroundImage = `url(${url})`;
    if (loginLogo) loginLogo.style.backgroundImage = `url(${url})`;
    if (mainLogo) mainLogo.style.backgroundImage = `url(${url})`;
  } else {
    if (logoPreview) logoPreview.style.backgroundImage = "none";
    if (loginLogo) loginLogo.style.backgroundImage = "none";
    if (mainLogo) mainLogo.style.backgroundImage = "none";
  }
}

if (logoInput) {
  logoInput.addEventListener("change", () => {
    const file = logoInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      db.settings.logoDataUrl = e.target.result;
      saveDb();
      applyLogo();
    };
    reader.readAsDataURL(file);
  });
}

if (configPixKeyInput) {
  configPixKeyInput.value = String(db.settings?.pixKey || "").trim();
}

if (configSavePixBtn) {
  configSavePixBtn.addEventListener("click", () => {
    const pixKey = String(configPixKeyInput?.value || "").trim();
    if (!pixKey) {
      alert("Informe a chave PIX para salvar.");
      return;
    }
    db.settings.pixKey = pixKey;
    saveDb();
    syncGlobalPixKeyFields();
    closeConfigPixModal();
    alert("Chave PIX salva e sincronizada com Mensalidade e Grife.");
  });
}

function ensureHeadquartersState() {
  if (!db.settings || typeof db.settings !== "object") db.settings = {};
  if (!Array.isArray(db.settings.headquarters)) db.settings.headquarters = [];
}

function clearHeadquartersForm() {
  if (!hqForm) return;
  hqForm.reset();
  if (hqIdInput) hqIdInput.value = "";
}

function loadHeadquartersToForm(item) {
  if (!item) return;
  if (hqIdInput) hqIdInput.value = item.id || "";
  if (hqNomeInput) hqNomeInput.value = item.nome || "";
  if (hqResponsavelInput) hqResponsavelInput.value = item.responsavel || "";
  if (hqEnderecoInput) hqEnderecoInput.value = item.endereco || "";
  if (hqCidadeInput) hqCidadeInput.value = item.cidade || "";
  if (hqEstadoInput) hqEstadoInput.value = item.estado || "";
  if (hqCepInput) hqCepInput.value = formatCep(item.cep || "");
  if (hqContatoInput) hqContatoInput.value = item.contato || "";
}

function renderHeadquarters() {
  if (!hqList) return;
  ensureHeadquartersState();

  const items = [...db.settings.headquarters].sort((a, b) =>
    String(a?.nome || "").localeCompare(String(b?.nome || ""))
  );

  hqList.innerHTML = "";
  if (!items.length) {
    hqList.innerHTML = '<div class="list-item">Nenhuma sede cadastrada.</div>';
    populateMemberSedeOptions();
    return;
  }

  for (const sede of items) {
    const card = document.createElement("div");
    card.className = "list-item";

    const header = document.createElement("div");
    header.className = "list-item-header";

    const title = document.createElement("div");
    title.className = "list-item-title";
    title.textContent = sede.nome || "Sede";

    const badge = document.createElement("div");
    badge.className = "badge";
    badge.textContent = [sede.cidade, sede.estado].filter(Boolean).join("/") || "Sem local";

    header.appendChild(title);
    header.appendChild(badge);

    const details = document.createElement("div");
    details.className = "list-item-sub";
    details.innerHTML = `
      ${escapeHtml(sede.endereco || "Endereço não informado")}<br/>
      Responsável: ${escapeHtml(sede.responsavel || "-")} • Contato: ${escapeHtml(sede.contato || "-")} • CEP: ${escapeHtml(formatCep(sede.cep || "") || "-")}
    `;

    const actions = document.createElement("div");
    actions.className = "list-item-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary";
    editBtn.style.fontSize = "0.65rem";
    editBtn.textContent = "Editar";
    editBtn.addEventListener("click", () => {
      loadHeadquartersToForm(sede);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-secondary";
    delBtn.style.fontSize = "0.65rem";
    delBtn.textContent = "Excluir";
    delBtn.addEventListener("click", () => {
      if (!confirm("Excluir esta sede?")) return;
      db.settings.headquarters = db.settings.headquarters.filter((item) => item.id !== sede.id);
      saveDb();
      renderHeadquarters();
      clearHeadquartersForm();
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    card.appendChild(header);
    card.appendChild(details);
    card.appendChild(actions);
    hqList.appendChild(card);
  }

  populateMemberSedeOptions();
}

if (hqCepInput) {
  hqCepInput.addEventListener("input", () => {
    hqCepInput.value = formatCep(hqCepInput.value || "");
  });
}

if (hqForm) {
  hqForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ensureHeadquartersState();

    const id = (hqIdInput?.value || "").trim() || genId("hq");
    const nome = (hqNomeInput?.value || "").trim();
    if (!nome) {
      alert("Informe o nome da sede.");
      return;
    }

    const payload = {
      id,
      nome,
      responsavel: (hqResponsavelInput?.value || "").trim(),
      endereco: (hqEnderecoInput?.value || "").trim(),
      cidade: (hqCidadeInput?.value || "").trim(),
      estado: (hqEstadoInput?.value || "").trim().toUpperCase(),
      cep: digitsOnly(hqCepInput?.value || "").slice(0, 8),
      contato: (hqContatoInput?.value || "").trim(),
      updatedAt: new Date().toISOString(),
    };

    const idx = db.settings.headquarters.findIndex((item) => item.id === id);
    if (idx >= 0) {
      db.settings.headquarters[idx] = {
        ...db.settings.headquarters[idx],
        ...payload,
      };
    } else {
      db.settings.headquarters.push({
        ...payload,
        createdAt: new Date().toISOString(),
      });
    }

    saveDb();
    clearHeadquartersForm();
    renderHeadquarters();
  });
}

if (hqCancel) {
  hqCancel.addEventListener("click", () => {
    clearHeadquartersForm();
    closeHeadquartersModal();
  });
}

// ---- Reports ----
const reportMensalidadeMes = qs("#report-mensalidade-mes");
const reportMensalidadeBody = qs("#report-mensalidade-body");
const reportVendasMes = qs("#report-vendas-mes");
const reportVendasBody = qs("#report-vendas-body");
const reportDespesasMes = qs("#report-despesas-mes");
const reportDespesasBody = qs("#report-despesas-body");

function updateMensalidadeReport() {
  const mes = reportMensalidadeMes.value || "";
  let filtered = db.payments.filter((p) => {
    if (!mes) return true;
    return p.competencia === mes;
  });

  if (hasLimitedMensalidadeAccess()) {
    filtered = filtered.filter((p) => p.memberId === currentUser?.memberId);
  }

  const paidOnly = filtered.filter((p) => p.data || p.status === "Pago");
  const pendingOnly = filtered.filter((p) => !p.data && p.status !== "Pago");

  const total = paidOnly.reduce((sum, p) => sum + (p.valor || 0), 0);
  const totalPendente = pendingOnly.reduce((sum, p) => sum + (p.valor || 0), 0);

  const porMembro = new Map();
  for (const p of paidOnly) {
    const member = db.members.find((m) => m.id === p.memberId);
    const nome = member ? (member.codinome || member.nome) : "Membro não encontrado";
    porMembro.set(nome, (porMembro.get(nome) || 0) + (p.valor || 0));
  }

  let html = "";
  html += `Total recebido: <strong>R$ ${total.toFixed(2)}</strong><br/>`;
  html += `Total pendente: <strong>R$ ${totalPendente.toFixed(2)}</strong><br/>`;
  if (!filtered.length) {
    html += "Nenhum pagamento encontrado.";
  } else {
    html += "<br/><strong>Por membro:</strong><br/>";
    for (const [nome, val] of porMembro.entries()) {
      html += `${nome}: R$ ${val.toFixed(2)}<br/>`;
    }
  }

  reportMensalidadeBody.innerHTML = html;
}

function updateVendasReport() {
  const mes = reportVendasMes.value || "";
  const filtered = db.sales.filter((s) => {
    if (!mes) return true;
    return s.data && s.data.startsWith(mes);
  });

  // Filtrar apenas grife aprovada ou entregue + todas as vendas de pub
  const filteredForReport = filtered.filter((s) => {
    if (s.tipo === "Pub" && s.cancelledAt) return false;
    if (s.tipo === "Grife") {
      return s.status === "Aprovado" || s.status === "Entregue";
    }
    return true; // incluir todas as vendas de pub
  });

  const total = filteredForReport.reduce((sum, s) => sum + (s.valor || 0), 0);

  const porTipo = new Map();
  for (const s of filteredForReport) {
    porTipo.set(s.tipo, (porTipo.get(s.tipo) || 0) + (s.valor || 0));
  }

  let html = "";
  html += `Total vendas: <strong>R$ ${total.toFixed(2)}</strong><br/>`;
  if (!filteredForReport.length) {
    html += "Nenhuma venda encontrada.";
  } else {
    html += "<br/><strong>Por tipo:</strong><br/>";
    for (const [tipo, val] of porTipo.entries()) {
      html += `${tipo}: R$ ${val.toFixed(2)}<br/>`;
    }
  }

  reportVendasBody.innerHTML = html;
}

function updateDespesasReport() {
  const mes = reportDespesasMes.value || "";
  const filtered = (Array.isArray(db.expenses) ? db.expenses : []).filter((expense) => {
    if (!mes) return true;
    return String(expense?.date || "").startsWith(mes);
  });

  const total = filtered.reduce((sum, expense) => sum + (Number(expense?.value) || 0), 0);
  const porCategoria = new Map();

  for (const expense of filtered) {
    const categoria = String(expense?.category || "Sem categoria").trim() || "Sem categoria";
    porCategoria.set(categoria, (porCategoria.get(categoria) || 0) + (Number(expense?.value) || 0));
  }

  let html = "";
  html += `Total despesas: <strong>R$ ${total.toFixed(2)}</strong><br/>`;

  if (!filtered.length) {
    html += "Nenhuma despesa encontrada.";
  } else {
    html += `<br/>Quantidade: <strong>${filtered.length}</strong><br/>`;
    html += "<br/><strong>Por categoria:</strong><br/>";
    for (const [categoria, valor] of porCategoria.entries()) {
      html += `${escapeHtml(categoria)}: R$ ${valor.toFixed(2)}<br/>`;
    }
    const porSede = new Map();
    for (const expense of filtered) {
      const sede = String(expense?.sede || "").trim() || "Sem sede";
      porSede.set(sede, (porSede.get(sede) || 0) + (Number(expense?.value) || 0));
    }
    html += "<br/><strong>Por sede:</strong><br/>";
    for (const [sede, valor] of porSede.entries()) {
      html += `${escapeHtml(sede)}: R$ ${valor.toFixed(2)}<br/>`;
    }
  }

  reportDespesasBody.innerHTML = html;
}

// ---- Relatório completo (mensal/anual) ----
const reportFullType = qs("#report-full-type");
const reportFullMes = qs("#report-full-mes");
const reportFullAno = qs("#report-full-ano");
const reportFullBody = qs("#report-full-body");

function formatBrl(value) {
  return `R$ ${(Number(value) || 0).toFixed(2).replace(".", ",")}`;
}

function getFullReportPeriod() {
  const isYear = reportFullType?.value === "ano";
  const ano = String(reportFullAno?.value || "").trim();
  const mes = String(reportFullMes?.value || "").trim();
  const prefix = isYear ? ano : mes;
  if (!prefix || (isYear && !/^\d{4}$/.test(ano))) return null;
  let label = ano;
  if (!isYear) {
    const [y, m] = mes.split("-");
    label = `${m}/${y}`;
  }
  return { isYear, prefix, label: isYear ? `Ano ${label}` : `Mês ${label}`, fileKey: prefix };
}

function sumByKey(items, keyFn, valueFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    map.set(key, (map.get(key) || 0) + (Number(valueFn(item)) || 0));
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function buildFullReportData(period) {
  let payments = (db.payments || []).filter((p) => String(p.competencia || "").startsWith(period.prefix));
  if (hasLimitedMensalidadeAccess()) {
    payments = payments.filter((p) => p.memberId === currentUser?.memberId);
  }
  const paid = payments.filter((p) => p.data || p.status === "Pago");
  const pending = payments.filter((p) => !p.data && p.status !== "Pago");

  const sales = (db.sales || []).filter((s) => {
    if (!String(s.data || "").startsWith(period.prefix)) return false;
    if (s.tipo === "Pub" && s.cancelledAt) return false;
    if (s.tipo === "Grife") return s.status === "Aprovado" || s.status === "Entregue";
    return true;
  });

  const expenses = (Array.isArray(db.expenses) ? db.expenses : []).filter((e) =>
    String(e?.date || "").startsWith(period.prefix)
  );

  const totalPaid = paid.reduce((s, p) => s + (Number(p.valor) || 0), 0);
  const totalPending = pending.reduce((s, p) => s + (Number(p.valor) || 0), 0);
  const totalSales = sales.reduce((s, v) => s + (Number(v.valor) || 0), 0);
  const totalExpenses = expenses.reduce((s, e) => s + (Number(e.value) || 0), 0);

  return {
    paid, pending, sales, expenses,
    totalPaid, totalPending, totalSales, totalExpenses,
    saldo: totalPaid + totalSales - totalExpenses,
    byMonthPaid: sumByKey(paid, (p) => p.competencia || "-", (p) => p.valor),
    bySaleType: sumByKey(sales, (s) => s.tipo || "-", (s) => s.valor),
    byCategory: sumByKey(expenses, (e) => String(e.category || "").trim() || "Sem categoria", (e) => e.value),
    bySede: sumByKey(expenses, (e) => String(e.sede || "").trim() || "Sem sede", (e) => e.value),
    byMonthExpenses: sumByKey(expenses, (e) => String(e.date || "").slice(0, 7), (e) => e.value),
    byMember: sumByKey(
      paid,
      (p) => db.members.find((m) => m.id === p.memberId)?.nome || "Membro não encontrado",
      (p) => p.valor
    ),
  };
}

function buildFullReportHtml(period, data) {
  const table = (title, rows, headers = ["Item", "Valor"]) => {
    if (!rows.length) return `<h3>${escapeHtml(title)}</h3><p class="empty">Sem registros.</p>`;
    return `<h3>${escapeHtml(title)}</h3><table><thead><tr>${headers
      .map((h) => `<th>${escapeHtml(h)}</th>`)
      .join("")}</tr></thead><tbody>${rows
      .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td class="num">${formatBrl(v)}</td></tr>`)
      .join("")}</tbody></table>`;
  };

  const showMonthly = period.isYear;
  const clubName = String(db?.settings?.clubName || db?.settings?.nomeClube || "Abutres MC");
  const generatedAt = new Date().toLocaleString("pt-BR");

  return `<div class="rf">
<h1>${escapeHtml(clubName)} — Relatório Financeiro</h1>
<p class="sub">Período: <strong>${escapeHtml(period.label)}</strong> • Gerado em ${escapeHtml(generatedAt)}</p>
<div class="cards">
  <div class="card"><span>Mensalidades recebidas</span><strong>${formatBrl(data.totalPaid)}</strong></div>
  <div class="card"><span>Mensalidades pendentes</span><strong>${formatBrl(data.totalPending)}</strong></div>
  <div class="card"><span>Vendas (Grife &amp; Pub)</span><strong>${formatBrl(data.totalSales)}</strong></div>
  <div class="card"><span>Despesas</span><strong>${formatBrl(data.totalExpenses)}</strong></div>
  <div class="card ${data.saldo < 0 ? "neg" : "pos"}"><span>Saldo (recebido + vendas − despesas)</span><strong>${formatBrl(data.saldo)}</strong></div>
</div>
${showMonthly ? table("Mensalidades recebidas por mês", data.byMonthPaid, ["Competência", "Valor"]) : ""}
${table("Mensalidades recebidas por membro", data.byMember, ["Membro", "Valor"])}
${table("Vendas por tipo", data.bySaleType, ["Tipo", "Valor"])}
${showMonthly ? table("Despesas por mês", data.byMonthExpenses, ["Mês", "Valor"]) : ""}
${table("Despesas por categoria", data.byCategory, ["Categoria", "Valor"])}
${table("Despesas por sede", data.bySede, ["Sede", "Valor"])}
</div>`;
}

const FULL_REPORT_CSS = `
body{font-family:Arial,Helvetica,sans-serif;color:#111;background:#fff;margin:24px;position:relative;}
.watermark{position:absolute;top:12px;right:12px;width:150px;opacity:.28;pointer-events:none;z-index:0;}
.rf{position:relative;z-index:1;}
.rf h1{font-size:1.4rem;margin:0 0 4px;} .rf .sub{color:#555;margin:0 0 16px;}
.rf h3{margin:20px 0 6px;font-size:1rem;border-bottom:2px solid #333;padding-bottom:3px;}
.cards{display:flex;flex-wrap:wrap;gap:10px;} .card{border:1px solid #bbb;border-radius:6px;padding:8px 12px;min-width:170px;}
.card span{display:block;font-size:.75rem;color:#555;} .card strong{font-size:1.1rem;}
.card.pos strong{color:#1b7a1b;} .card.neg strong{color:#b32121;}
table{border-collapse:collapse;width:100%;} th,td{border:1px solid #ccc;padding:5px 8px;text-align:left;font-size:.9rem;}
th{background:#eee;} td.num{text-align:right;white-space:nowrap;} .empty{color:#777;}
@media print{body{margin:10mm;}}`;

function generateFullReport() {
  const period = getFullReportPeriod();
  if (!period) {
    alert(reportFullType?.value === "ano" ? "Informe um ano válido (ex.: 2026)." : "Selecione o mês do relatório.");
    return null;
  }
  const html = buildFullReportHtml(period, buildFullReportData(period));
  reportFullBody.innerHTML = `<style>${FULL_REPORT_CSS.replace(/body\{[^}]*\}/, "")}
.rf{background:#fff;color:#111;padding:12px;border-radius:6px;}</style>${html}`;
  return { period, html };
}

let reportWatermarkDataUri = null;

// Embute a imagem no HTML para o arquivo baixado funcionar fora do sistema.
async function getReportWatermarkDataUri() {
  if (reportWatermarkDataUri !== null) return reportWatermarkDataUri;
  try {
    const response = await fetch("relatorio-marca.png");
    const blob = await response.blob();
    reportWatermarkDataUri = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (_) {
    reportWatermarkDataUri = "";
  }
  return reportWatermarkDataUri;
}

function buildStandaloneReportDocument(period, html, watermark = "") {
  const mark = watermark ? `<img class="watermark" src="${watermark}" alt="" />` : "";
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Relatório ${escapeHtml(period.label)}</title><style>${FULL_REPORT_CSS}</style></head><body>${mark}${html}</body></html>`;
}

function syncFullReportInputs() {
  const isYear = reportFullType.value === "ano";
  reportFullMes.style.display = isYear ? "none" : "";
  reportFullAno.style.display = isYear ? "" : "none";
}

if (reportFullType) {
  reportFullType.addEventListener("change", syncFullReportInputs);
  qs("#report-full-generate").addEventListener("click", async () => {
    const result = generateFullReport();
    if (!result) return;
    const mark = await getReportWatermarkDataUri();
    if (mark) reportFullBody.querySelector(".rf")?.insertAdjacentHTML("afterbegin", `<img class="watermark" src="${mark}" alt="" />`);
  });

  qs("#report-full-download").addEventListener("click", async () => {
    const result = generateFullReport();
    if (!result) return;
    const doc = buildStandaloneReportDocument(result.period, result.html, await getReportWatermarkDataUri());
    const blob = new Blob([doc], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `relatorio-${result.period.isYear ? "anual" : "mensal"}-${result.period.fileKey}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  qs("#report-full-print").addEventListener("click", async () => {
    const result = generateFullReport();
    if (!result) return;
    const w = window.open("", "_blank");
    if (!w) {
      alert("Permita pop-ups para imprimir ou salvar em PDF.");
      return;
    }
    w.document.open();
    w.document.write(buildStandaloneReportDocument(result.period, result.html, await getReportWatermarkDataUri()));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
  });
}

// ---- Dashboard ----
function switchTab(tabId) {
  setActiveTab("#" + tabId);
}

function updateDashboard() {
  // Estatísticas de Membros
  const totalMembros = db.members.length;
  const membrosAtivos = db.members.filter(m => !m.bloqueado).length;
  const membrosInativos = totalMembros - membrosAtivos;

  qs("#stat-membros-total").textContent = totalMembros;
  qs("#stat-membros-ativos").textContent = membrosAtivos;
  qs("#stat-membros-inativos").textContent = membrosInativos;

  // Estatísticas Financeiras (mês atual)
  const today = new Date();
  const ymAtual = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;

  const monthlyReceipts = window.SystemCore.calculateMonthlyDashboardReceipts(db.payments, db.sales, ymAtual);
  const receitas = monthlyReceipts.total;

  const despesas = (Array.isArray(db.expenses) ? db.expenses : []).filter(e => String(e?.date || "").startsWith(ymAtual));
  const totalDespesas = despesas.reduce((sum, despesa) => sum + (Number(despesa?.value) || 0), 0);

  const saldo = receitas - totalDespesas;

  qs("#stat-receitas").textContent = `R$ ${receitas.toFixed(2)}`;
  qs("#stat-receitas").style.color = receitas > 0 ? "#4CAF50" : "#999";
  qs("#stat-receitas-mensalidade").textContent = `R$ ${monthlyReceipts.mensalidade.toFixed(2)}`;
  qs("#stat-receitas-grife").textContent = `R$ ${monthlyReceipts.grife.toFixed(2)}`;
  qs("#stat-receitas-pub").textContent = `R$ ${monthlyReceipts.pub.toFixed(2)}`;
  
  qs("#stat-despesas").textContent = `R$ ${totalDespesas.toFixed(2)}`;
  qs("#stat-despesas").style.color = totalDespesas > 0 ? "#f44336" : "#999";
  
  qs("#stat-saldo").textContent = `R$ ${saldo.toFixed(2)}`;
  qs("#stat-saldo").style.color = saldo > 0 ? "#4CAF50" : saldo < 0 ? "#f44336" : "#999";

  // Aniversariantes do mês
  const mesAtual = String(today.getMonth() + 1).padStart(2, "0");
  const getNascimentoParts = (member) => {
    const raw = String(member?.nascimento || member?.dataNascimento || "").trim();
    if (!raw) return null;

    const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return { mes: isoMatch[2], dia: isoMatch[3] };
    }

    const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (brMatch) {
      return { mes: brMatch[2], dia: brMatch[1] };
    }

    const brDashMatch = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (brDashMatch) {
      return { mes: brDashMatch[2], dia: brDashMatch[1] };
    }

    return null;
  };

  const membrosComDataNasc = db.members
    .map((m) => ({ member: m, nasc: getNascimentoParts(m) }))
    .filter((item) => item.nasc);

  const aniversariantes = membrosComDataNasc
    .filter((item) => item.nasc.mes === mesAtual)
    .sort((a, b) => Number(a.nasc.dia) - Number(b.nasc.dia));

  const diaAtual = String(today.getDate()).padStart(2, "0");
  const aniversariantesContainer = qs("#dashboard-aniversariantes");
  if (membrosComDataNasc.length === 0) {
    aniversariantesContainer.innerHTML = '<div style="opacity: 0.7; text-align: center; padding: 12px; font-size: 0.85rem;">Não há aniversariantes neste mês.</div>';
  } else if (aniversariantes.length === 0) {
    aniversariantesContainer.innerHTML = '<div style="opacity: 0.7; text-align: center; padding: 12px;">Nenhum aniversariante este mês</div>';
  } else {
    const aniversariantesHoje = aniversariantes.filter((item) => item.nasc.dia === diaAtual).length;
    const resumo = `<div style="font-size: 0.8rem; opacity: 0.75; margin-bottom: 8px;">${aniversariantes.length} no mês • ${aniversariantesHoje} hoje</div>`;

    aniversariantesContainer.innerHTML = resumo + aniversariantes.map((item) => {
      const dia = item.nasc.dia;
      const patente = String(item.member.patente || "Sem patente").trim();
      const apelido = String(item.member.codinome || item.member.apelido || item.member.nome || "Sem apelido").trim();
      const exibicao = `${patente} - ${apelido}`;
      const photo = String(item.member.photo || "").trim();
      const nomeParaIniciais = String(item.member.codinome || item.member.nome || "Membro").trim();
      const initials = nomeParaIniciais
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((parte) => parte.charAt(0).toUpperCase())
        .join("") || "M";
      const isHoje = dia === diaAtual;
      const styleCard = isHoje
        ? "padding: 12px; background: linear-gradient(90deg, rgba(255,193,7,0.28), rgba(255,193,7,0.15)); border-left: 4px solid #FFC107; border-radius: 6px;"
        : "padding: 10px; background: rgba(255,193,7,0.1); border-radius: 4px;";
      const badgeHoje = isHoje
        ? '<span style="margin-left: 8px; font-size: 0.72rem; padding: 2px 6px; border-radius: 999px; background: #FFC107; color: #222; font-weight: 700;">HOJE</span>'
        : "";
      const photoHtml = photo
        ? `<img src="${photo}" alt="Foto de ${apelido}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;border:1px solid rgba(255,255,255,0.2);" />`
        : `<div style="width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);font-size:0.82rem;font-weight:700;opacity:0.85;">${initials}</div>`;

      return `<div style="${styleCard}">
        <div style="display:flex;align-items:center;gap:14px;">
          ${photoHtml}
          <div style="line-height:1.25;">
            <strong style="font-size:0.92rem;">${exibicao}</strong>${badgeHoje}
            <div style="opacity: 0.85; margin-top: 4px; font-size:0.82rem;">${dia}/${mesAtual}</div>
          </div>
        </div>
      </div>`;
    }).join("");
  }

  // Reunioes proximas
  const reunioesContainer = qs("#dashboard-reunioes");
  if (reunioesContainer) {
    const inicioHoje = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const meetingsAtualizados = syncAgendaMeetingsStatus(today);
    const reunioes = (Array.isArray(meetingsAtualizados) ? meetingsAtualizados : [])
      .map((meeting) => {
        const data = String(meeting?.data || "").trim();
        const hora = String(meeting?.hora || "00:00").trim() || "00:00";
        if (!data) return null;
        const dt = new Date(`${data}T${hora}`);
        if (!Number.isFinite(dt.getTime())) return null;
        return { meeting, dt };
      })
      .filter(Boolean)
      .filter((item) => item.dt >= inicioHoje)
      .sort((a, b) => a.dt.getTime() - b.dt.getTime())
      .slice(0, 5);

    if (!reunioes.length) {
      reunioesContainer.innerHTML = '<div style="opacity: 0.7; text-align: center; padding: 12px;">Não há reuniões agendadas.</div>';
    } else {
      reunioesContainer.innerHTML = reunioes.map(({ meeting, dt }) => {
        const yyyy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, "0");
        const dd = String(dt.getDate()).padStart(2, "0");
        const dataBr = `${dd}/${mm}/${yyyy}`;
        const hora = String(meeting?.hora || "").trim();
        const isHoje = dt.getFullYear() === today.getFullYear() && dt.getMonth() === today.getMonth() && dt.getDate() === today.getDate();
        const status = getAgendaMeetingEffectiveStatus(meeting, today);
        const statusColor = status === "Realizada" ? "#1a5c1a" : (status === "Cancelada" ? "#8a1f1f" : "#1f4a8a");
        const cardStyle = isHoje
          ? "padding: 10px; border-left: 4px solid #FFC107; border-radius: 6px; background: linear-gradient(90deg, rgba(255,193,7,0.22), rgba(255,193,7,0.08)); margin-bottom: 2px;"
          : "padding: 8px; border-bottom: 1px solid rgba(0,0,0,0.1);";
        const hojeBadge = isHoje
          ? '<span style="display:inline-block;margin-left:6px;padding:2px 6px;border-radius:999px;background:#FFC107;color:#222;font-size:0.68rem;font-weight:700;">HOJE</span>'
          : "";
        return `<div style="${cardStyle}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong>${escapeHtml(meeting?.titulo || "Reunião")}${hojeBadge}</strong>
            <span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${statusColor};color:#fff;font-size:0.72rem;">${escapeHtml(status)}</span>
          </div>
          <div style="opacity: 0.75; font-size: 0.8rem; margin-top: 4px;">${dataBr}${hora ? ` às ${escapeHtml(hora)}` : ""}</div>
          <div style="opacity: 0.75; font-size: 0.8rem;">Local: ${escapeHtml(meeting?.local || "-")}</div>
        </div>`;
      }).join("");
    }
  }

  // Últimas vendas
  const todasAsVendas = (Array.isArray(db.sales) ? db.sales : []);
  const vendasOrdenadas = [...todasAsVendas]
    .sort((a, b) => {
      const dataA = (a.data || a.date || '').substring(0, 10);
      const dataB = (b.data || b.date || '').substring(0, 10);
      // Ordena decrescente (mais recente primeiro)
      if (dataA < dataB) return 1;
      if (dataA > dataB) return -1;
      return 0;
    })
    .slice(0, 5);

  const vendasContainer = qs("#dashboard-vendas");
  if (vendasOrdenadas.length === 0) {
    vendasContainer.innerHTML = '<div style="opacity: 0.7; text-align: center; padding: 12px;">Nenhuma venda registrada</div>';
  } else {
    vendasContainer.innerHTML = vendasOrdenadas.map(v => {
      // Formatar data para DD/MM/AAAA sem criar objeto Date
      let dataVenda = v.data || v.date || '';
      let dataFormatada = '-';
      if (/^\d{4}-\d{2}-\d{2}$/.test(dataVenda)) {
        const [yyyy, mm, dd] = dataVenda.split('-');
        dataFormatada = `${dd}/${mm}/${yyyy}`;
      } else if (dataVenda.length >= 10) {
        // Tenta extrair a data local dos 10 primeiros caracteres
        const [yyyy, mm, dd] = dataVenda.substring(0, 10).split('-');
        if (yyyy && mm && dd) dataFormatada = `${dd}/${mm}/${yyyy}`;
      }
      const nomeProduto = (() => {
        if (v.produtoId) {
          const prod = (db.grifeProdutos || []).find(p => p.id === v.produtoId);
          if (prod) return prod.nome || prod.descricao || "Grife";
        }
        return v.descricao || "Venda";
      })();
      return `<div style="padding: 8px; border-bottom: 1px solid rgba(0,0,0,0.1);">
        <div><strong>${nomeProduto}</strong> - ${v.tipo || "Grife"}</div>
        <div style="opacity: 0.7; font-size: 0.8rem;">R$ ${Number(v.valor || 0).toFixed(2)} - ${dataFormatada}</div>
      </div>`;
    }).join("");
  }
}

function updateReports() {
  updateMensalidadeReport();
  updateVendasReport();
  updateDespesasReport();
  updateDashboard();
}

reportMensalidadeMes.addEventListener("change", updateMensalidadeReport);
reportVendasMes.addEventListener("change", updateVendasReport);
reportDespesasMes.addEventListener("change", updateDespesasReport);

// ---- Member selects for payments ----
function populateMemberSelects() {
  const membersSorted = [...db.members].sort((a, b) =>
    a.nome.localeCompare(b.nome)
  );

  const paymentMembers = hasLimitedMensalidadeAccess()
    ? membersSorted.filter((m) => m.id === currentUser?.memberId)
    : membersSorted;

  const options = [
    '<option value="">Selecione</option>',
    ...paymentMembers.map(
      (m) => `<option value="${m.id}">${m.codinome || m.nome}</option>`
    ),
  ].join("");

  paymentMemberSelect.innerHTML = options;
  updatePaymentMemberPrepaidInfo();
  const filterMembers = hasLimitedMensalidadeAccess()
    ? membersSorted.filter((m) => m.id === currentUser?.memberId)
    : membersSorted;

  const filterOptions = [
    '<option value="">Todos</option>',
    ...filterMembers.map(
      (m) =>
        `<option value="${m.id}">${m.codinome || m.nome}</option>`
    ),
  ].join("");

  paymentFilterMember.innerHTML = filterOptions;
}

// ---- Initialization ----
function setDefaultMonths() {
  const today = new Date();
  const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
    2,
    "0"
  )}`;
  qs("#payment-competencia").value = ym;
  paymentBulkCompetencia.value = ym;
  syncGlobalPixKeyFields();
  paymentFilterCompetencia.value = ym;
  if (paymentStatusCompetencia) paymentStatusCompetencia.value = ym;
  qs('#sale-grife-filter-mes').value = ym;
  qs('#sale-pub-filter-mes').value = ym;
  qs('#sale-pub-data').value = getTodayIsoDate();
  pubCloseDate.value = getTodayIsoDate();
  reportMensalidadeMes.value = ym;
  reportVendasMes.value = ym;
  reportDespesasMes.value = ym;
  if (reportFullMes) reportFullMes.value = ym;
  if (reportFullAno) reportFullAno.value = ym.slice(0, 4);
}

paymentFilterMember.addEventListener("change", renderPayments);
paymentFilterCompetencia.addEventListener("change", renderPayments);
saleGrifeFilterMes.addEventListener('change', renderGrifeSales);
if (saleGrifeFilterStatus) saleGrifeFilterStatus.addEventListener('change', renderGrifeSales);
if (saleGrifeFilterSearch) saleGrifeFilterSearch.addEventListener('input', renderGrifeSales);
if (produtoGrifeSearchInput) {
  produtoGrifeSearchInput.addEventListener('input', () => {
    resetGrifeCatalogPagination();
    renderProdutosGrife();
  });
}
if (produtoGrifeStockFilter) {
  produtoGrifeStockFilter.addEventListener('change', () => {
    resetGrifeCatalogPagination();
    renderProdutosGrife();
  });
}
if (produtoGrifeSortSelect) {
  produtoGrifeSortSelect.addEventListener('change', () => {
    resetGrifeCatalogPagination();
    renderProdutosGrife();
  });
}
if (saleGrifeExportCsvBtn) saleGrifeExportCsvBtn.addEventListener('click', exportGrifeSalesCsv);
salePubFilterMes.addEventListener('change', renderPubSales);
salePubFilterFrom.addEventListener('change', renderPubSales);
salePubFilterTo.addEventListener('change', renderPubSales);
salePubFilterSearch.addEventListener('input', renderPubSales);
pubCloseDate.addEventListener('change', renderPubCloseout);

if (produtoGrifeScroller) {
  produtoGrifeScroller.addEventListener('scroll', () => {
    if (!grifeCatalogFilteredProducts.length) return;
    const visibleCount = Math.min(grifeCatalogFilteredProducts.length, grifeCatalogPage * GRIFE_CATALOG_PAGE_SIZE);
    if (visibleCount >= grifeCatalogFilteredProducts.length) return;

    const distanceToBottom = produtoGrifeScroller.scrollHeight - (produtoGrifeScroller.scrollTop + produtoGrifeScroller.clientHeight);
    if (distanceToBottom > 120) return;

    grifeCatalogPage += 1;
    renderProdutosGrife();
  });
}

function refreshAllViews() {
  applyAccessControl();
  applyLogo();
  renderHeadquarters();
  populateMemberSelects();
  renderMembers();
  renderAgenda();
  renderPayments();
  renderExpenses();
  renderProdutosGrife();
  populateProdutoGrifeSelect();
  renderGrifeSales();
  renderPubProducts();
  renderPubProductSelect();
  renderPubSales();
  renderPubCloseout();
  renderUsers();
  updateReports();
}

function startAgendaStatusAutoSync() {
  if (typeof window === "undefined") return;
  if (window.__agendaStatusAutoSyncStarted) return;

  window.__agendaStatusAutoSyncStarted = true;

  const runSync = () => {
    if (!Array.isArray(db.meetings) || !db.meetings.length) return;
    const now = new Date();
    const updatedMeetings = syncAgendaMeetingsStatus(now);
    if (Array.isArray(updatedMeetings) && updatedMeetings.length) {
      const changed = updatedMeetings.some((meeting, idx) => meeting?.status !== db.meetings[idx]?.status);
      if (changed) {
        db.meetings = updatedMeetings;
        renderAgenda();
      }
    }
  };

  runSync();
  window.setInterval(runSync, 30000);
}

async function migrateLocalDataToApi(localDb) {
  // Envia membros locais para o Supabase
  for (const member of (localDb.members || [])) {
    if (member?.id) {
      await pushMemberToApi(member);
      await syncMemberUserToApi(member);
    }
  }
  // Envia pagamentos locais para o Supabase
  for (const payment of (localDb.payments || [])) {
    if (payment?.id) await pushPaymentToApi(payment);
  }
  // Envia o restante do estado (vendas, configurações, etc.)
  await pushDbToMysqlApi(localDb);
}

async function initializeApp() {
  const localDbSnapshot = loadDb();
  const dbFromMysql = await fetchDbFromMysqlApi();

  // Carrega membros e pagamentos diretamente das tabelas do banco
  const [membersFromApi, paymentsFromApi] = await Promise.all([
    fetchMembersFromApi(),
    fetchPaymentsFromApi(),
  ]);

  const apiHasMembers = Array.isArray(membersFromApi) && membersFromApi.length > 0;
  const apiHasPayments = Array.isArray(paymentsFromApi) && paymentsFromApi.length > 0;
  const apiHasState = dbFromMysql && hasMeaningfulData(dbFromMysql);
  const localHasData = hasMeaningfulData(localDbSnapshot);
  const localMembers = Array.isArray(localDbSnapshot?.members) ? localDbSnapshot.members : [];
  const localPayments = Array.isArray(localDbSnapshot?.payments) ? localDbSnapshot.payments : [];

  if (apiHasState || apiHasMembers || apiHasPayments) {
    // Usa o estado remoto apenas quando houver conteúdo real. Caso o backend volte vazio,
    // preserva o snapshot local, que é a fonte mais confiável neste fluxo.
    db = dbFromMysql && hasMeaningfulData(dbFromMysql) ? dbFromMysql : localDbSnapshot;

    if (apiHasMembers) {
      db.members = membersFromApi;
    } else if (localMembers.length > 0) {
      db.members = localMembers;
    }

    if (apiHasPayments) {
      db.payments = paymentsFromApi;
    } else if (localPayments.length > 0) {
      db.payments = localPayments;
    }

    if (!apiHasMembers && localMembers.length > 0) {
      for (const member of localMembers) {
        if (member?.id) await pushMemberToApi(member);
      }
    }

    if (!apiHasPayments && localPayments.length > 0) {
      for (const payment of localPayments) {
        if (payment?.id) await pushPaymentToApi(payment);
      }
    }
  } else if (localHasData) {
    // Banco vazio mas tem dados locais — migra dados locais para o banco
    db = localDbSnapshot;
    await migrateLocalDataToApi(localDbSnapshot);
  } else {
    db = localDbSnapshot;
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  pruneLegacyHomeSales();
  syncMemberUsersFromMembers();
  saveDb();
  setDefaultMonths();
  applyLogo();
  renderUsers();
  restoreSession();
  startAgendaStatusAutoSync();
}

initializeApp();

// ---- Expose functions to global scope for HTML onclick handlers ----
window.switchTab = switchTab;
window.db = db;