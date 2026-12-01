const http = require("http");
const fs = require("fs");
const path = require("path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const STATE_FILE = path.join(ROOT_DIR, "db", "local-state.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function normalizeState(state) {
  const baseState = {
    users: [{ id: "u-1", username: "admin", password: "admin", role: "admin" }],
    members: [],
    payments: [],
    expenses: [],
    sales: [],
    meetings: [],
    grifeProdutos: [],
    settings: { logoDataUrl: null, pixKey: "", adminWhatsapp: "" },
  };

  if (!state || typeof state !== "object") {
    return baseState;
  }

  const normalized = {
    ...baseState,
    ...state,
    users: Array.isArray(state.users) && state.users.length ? state.users : baseState.users,
    members: Array.isArray(state.members) ? state.members : [],
    payments: Array.isArray(state.payments) ? state.payments : [],
    expenses: Array.isArray(state.expenses) ? state.expenses : [],
    sales: Array.isArray(state.sales) ? state.sales : [],
    meetings: Array.isArray(state.meetings) ? state.meetings : [],
    grifeProdutos: Array.isArray(state.grifeProdutos) ? state.grifeProdutos : [],
    settings: state.settings && typeof state.settings === "object"
      ? { ...baseState.settings, ...state.settings }
      : baseState.settings,
  };

  return normalized;
}

function readStateFromDisk() {
  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return normalizeState(parsed);
  } catch {
    return normalizeState(null);
  }
}

function writeStateToDisk(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(normalizeState(state), null, 2));
  } catch {
    // Ignora falhas de persistencia para manter o fluxo local.
  }
}

function mergeState(target, incoming) {
  if (!incoming || typeof incoming !== "object") {
    return normalizeState(target);
  }

  const nextState = normalizeState(target);
  for (const [key, value] of Object.entries(incoming)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      nextState[key] = {
        ...(nextState[key] && typeof nextState[key] === "object" && !Array.isArray(nextState[key]) ? nextState[key] : {}),
        ...value,
      };
    } else {
      nextState[key] = value;
    }
  }

  return normalizeState(nextState);
}

let fallbackState = readStateFromDisk();

function sendJson(res, payload, statusCode = 200) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        body = "";
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

function tryServeStatic(urlPath, res) {
  const normalized = urlPath === "/" ? "/index.html" : urlPath;
  const candidates = [path.join(ROOT_DIR, normalized), path.join(PUBLIC_DIR, normalized)];
  const filePath = candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });

  if (!filePath) return false;

  const extension = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME_TYPES[extension] || "application/octet-stream");
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function parseUrl(req) {
  try {
    return new URL(req.url || "/", `http://${HOST}:${PORT}`);
  } catch {
    return new URL(`http://${HOST}:${PORT}/`);
  }
}

function getPathId(pathname, basePath) {
  if (!pathname.startsWith(basePath + "/")) return null;
  const raw = pathname.slice(basePath.length + 1);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function upsertById(list, item) {
  const idx = list.findIndex((entry) => String(entry?.id) === String(item?.id));
  if (idx >= 0) list[idx] = item;
  else list.push(item);
}

const server = http.createServer(async (req, res) => {
  const reqUrl = parseUrl(req);
  const urlPath = reqUrl.pathname;

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.end();
    return;
  }

  if (urlPath === "/favicon.ico") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (urlPath === "/api/health") {
    sendJson(res, { ok: true, mode: "local-fallback" });
    return;
  }

  if (urlPath === "/api/state") {
    if (req.method === "GET") {
      sendJson(res, { state: fallbackState });
      return;
    }

    if (req.method === "POST") {
      const body = await parseBody(req);
      if (body && typeof body.state === "object" && body.state) {
        fallbackState = mergeState(fallbackState, body.state);
        writeStateToDisk(fallbackState);
      }
      sendJson(res, { ok: true, mode: "local-fallback" });
      return;
    }
  }

  if (urlPath === "/api/members" && req.method === "GET") {
    const members = Array.isArray(fallbackState.members) ? fallbackState.members : [];
    const term = String(reqUrl.searchParams.get("q") || "").trim().toLowerCase();
    if (!term) {
      sendJson(res, { members });
      return;
    }

    const filtered = members.filter((member) => {
      return (
        String(member?.nome || "").toLowerCase().includes(term) ||
        String(member?.codinome || "").toLowerCase().includes(term) ||
        String(member?.sede || "").toLowerCase().includes(term)
      );
    });

    sendJson(res, { members: filtered });
    return;
  }

  const memberId = getPathId(urlPath, "/api/members");
  if (memberId && req.method === "PUT") {
    const body = await parseBody(req);
    if (!body || typeof body !== "object") {
      sendJson(res, { error: "Payload invalido." }, 400);
      return;
    }

    const nextMember = { ...body, id: memberId };
    if (!Array.isArray(fallbackState.members)) fallbackState.members = [];
    upsertById(fallbackState.members, nextMember);
    writeStateToDisk(fallbackState);
    sendJson(res, { ok: true, member: nextMember, mode: "local-fallback" });
    return;
  }

  if (memberId && req.method === "DELETE") {
    if (!Array.isArray(fallbackState.members)) fallbackState.members = [];
    fallbackState.members = fallbackState.members.filter((member) => String(member?.id) !== String(memberId));
    writeStateToDisk(fallbackState);
    sendJson(res, { ok: true, mode: "local-fallback" });
    return;
  }

  if (memberId && req.method === "POST" && urlPath.endsWith("/reset-password")) {
    const idOnly = memberId.replace(/\/reset-password$/, "");
    if (!Array.isArray(fallbackState.members)) fallbackState.members = [];
    const idx = fallbackState.members.findIndex((member) => String(member?.id) === String(idOnly));
    if (idx < 0) {
      sendJson(res, { error: "Membro nao encontrado." }, 404);
      return;
    }
    const member = fallbackState.members[idx];
    const senha = String(member?.cpf || "").replace(/\D/g, "");
    if (!senha) {
      sendJson(res, { error: "Membro sem CPF valido para redefinir a senha." }, 400);
      return;
    }
    fallbackState.members[idx] = { ...member, senha };
    if (!Array.isArray(fallbackState.users)) fallbackState.users = [];
    const userId = `mu-${idOnly}`;
    const userIdx = fallbackState.users.findIndex((user) => user.id === userId || user.memberId === idOnly);
    const adminPatents = ["PR", "VP", "DDE", "SA", "DSE", "ADM", "DR", "SD", "ADM-R", "ADMR", "CME", "DME"];
    const role = adminPatents.includes(String(member?.patente || "").trim().toUpperCase()) ? "admin" : "user";
    const resetUser = {
      id: userId,
      username: String(member?.codinome || "").trim().toLowerCase(),
      password: senha,
      role,
      memberId: idOnly,
      mustChangePassword: true,
    };
    if (userIdx >= 0) {
      fallbackState.users[userIdx] = { ...fallbackState.users[userIdx], ...resetUser };
    } else {
      fallbackState.users.push({ ...resetUser, grants: [] });
    }
    writeStateToDisk(fallbackState);
    sendJson(res, { ok: true, senha, mode: "local-fallback" });
    return;
  }

  if (urlPath === "/api/payments" && req.method === "GET") {
    sendJson(res, { payments: Array.isArray(fallbackState.payments) ? fallbackState.payments : [] });
    return;
  }

  const paymentId = getPathId(urlPath, "/api/payments");
  if (paymentId && req.method === "PUT") {
    const body = await parseBody(req);
    if (!body || typeof body !== "object") {
      sendJson(res, { error: "Payload invalido." }, 400);
      return;
    }

    const nextPayment = { ...body, id: paymentId };
    if (!Array.isArray(fallbackState.payments)) fallbackState.payments = [];
    upsertById(fallbackState.payments, nextPayment);
    writeStateToDisk(fallbackState);
    sendJson(res, { ok: true, payment: nextPayment, mode: "local-fallback" });
    return;
  }

  if (paymentId && req.method === "DELETE") {
    if (!Array.isArray(fallbackState.payments)) fallbackState.payments = [];
    fallbackState.payments = fallbackState.payments.filter((payment) => String(payment?.id) !== String(paymentId));
    writeStateToDisk(fallbackState);
    sendJson(res, { ok: true, mode: "local-fallback" });
    return;
  }

  if (tryServeStatic(urlPath, res)) return;

  res.statusCode = 404;
  res.end("Not found");
});

server.listen(PORT, HOST, () => {
  console.log(`Local dev server running at http://${HOST}:${PORT}`);
});
