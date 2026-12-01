const path = require("path");
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { createClient } = require("@supabase/supabase-js");
const { normalizeDbSnapshot, validateMemberPayload, validatePaymentPayload } = require("./system-core");

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3000);

let supabase = null;
let supabaseEnabled = false;
let fallbackState = {};

function normalizeMemberRecord(record = {}) {
  return {
    id: record.id,
    nome: record.nome || "",
    codinome: record.codinome || "",
    patente: record.patente || "",
    nascimento: record.nascimento || "",
    entrada: record.entrada || "",
    celular: record.celular || "",
    sede: record.sede || "",
    cidade: record.cidade || "",
    estado: record.estado || "",
    cep: record.cep || "",
    endereco: record.endereco || "",
    numero: record.numero || "",
    complemento: record.complemento || "",
    bairro: record.bairro || "",
    email: record.email || "",
    cnh: record.cnh || "",
    cpf: record.cpf || "",
    senha: record.senha || "",
    redes: record.redes || "",
    observacao: record.observacao || "",
    photo: record.photo || "",
    status: record.status || "Ativo",
    sangue: record.sangue || "",
    alergias: record.alergias || "",
    medicacoes: record.medicacoes || "",
    condicoes: record.condicoes || "",
    contatoEmergencia: record.contato_emergencia || "",
    telefoneEmergencia: record.telefone_emergencia || "",
    cns: record.cns || "",
    parentesco: record.parentesco || "",
    infoSaude: record.info_saude || "",
    pagoAte: record.pago_ate || "",
  };
}

function serializeMemberRecord(member = {}) {
  return {
    id: member.id,
    nome: member.nome || null,
    codinome: member.codinome || "",
    patente: member.patente || null,
    nascimento: member.nascimento || null,
    entrada: member.entrada || null,
    celular: member.celular || null,
    sede: member.sede || null,
    cidade: member.cidade || null,
    estado: member.estado || null,
    cep: member.cep || null,
    endereco: member.endereco || null,
    numero: member.numero || null,
    complemento: member.complemento || null,
    bairro: member.bairro || null,
    email: member.email || null,
    cnh: member.cnh || null,
    cpf: member.cpf || "",
    senha: member.senha || null,
    redes: member.redes || null,
    observacao: member.observacao || null,
    photo: member.photo || null,
    status: member.status || "Ativo",
    sangue: member.sangue || null,
    alergias: member.alergias || null,
    medicacoes: member.medicacoes || null,
    condicoes: member.condicoes || null,
    contato_emergencia: member.contatoEmergencia || null,
    telefone_emergencia: member.telefoneEmergencia || null,
    cns: member.cns || null,
    parentesco: member.parentesco || null,
    info_saude: member.infoSaude || null,
    ...(member.pagoAte ? { pago_ate: member.pagoAte } : {}),
  };
}

function stripMembersFromState(state = {}) {
  return {
    ...state,
    members: [],
  };
}

function buildMemberPasswordFromCpf(cpf) {
  return String(cpf || "").replace(/\D/g, "");
}

function createSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function withTimeout(promise, timeoutMs, message) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timeoutId);
  });
}

async function readAppState() {
  if (!supabaseEnabled || !supabase) {
    return fallbackState;
  }

  const { data, error } = await supabase
    .from("app_state")
    .select("state_json")
    .eq("id", 1)
    .single();

  if (error) throw error;

  try {
    return JSON.parse(data?.state_json || "{}");
  } catch {
    return {};
  }
}

async function readMembers() {
  if (!supabaseEnabled || !supabase) {
    return Array.isArray(fallbackState.members) ? fallbackState.members : [];
  }

  const { data, error } = await supabase
    .from("members")
    .select("*")
    .order("nome", { ascending: true, nullsFirst: false });

  if (error) throw error;

  return Array.isArray(data) ? data.map(normalizeMemberRecord) : [];
}

async function writeMembers(members) {
  const memberList = Array.isArray(members) ? members : [];

  if (!supabaseEnabled || !supabase) {
    fallbackState = { ...fallbackState, members: memberList };
    return;
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("members")
    .select("id");

  if (existingError) throw existingError;

  const existingIds = new Set((existingRows || []).map((row) => row.id));
  const incomingIds = new Set(memberList.map((member) => member.id).filter(Boolean));
  const idsToDelete = [...existingIds].filter((id) => !incomingIds.has(id));

  if (memberList.length) {
    const payload = memberList.map(serializeMemberRecord);
    const { error: upsertError } = await supabase
      .from("members")
      .upsert(payload, { onConflict: "id" });

    if (upsertError) throw upsertError;
  }

  if (idsToDelete.length) {
    const { error: deleteError } = await supabase
      .from("members")
      .delete()
      .in("id", idsToDelete);

    if (deleteError) throw deleteError;
  }
}

async function readCompositeState() {
  const baseState = await readAppState();
  const members = await readMembers();
  const legacyMembers = Array.isArray(baseState?.members) ? baseState.members : [];

  return {
    ...baseState,
    members: members.length ? members : legacyMembers,
  };
}

async function writeAppState(state) {
  if (!supabaseEnabled || !supabase) {
    fallbackState = state;
    return;
  }

  const { error } = await supabase
    .from("app_state")
    .upsert({ id: 1, state_json: JSON.stringify(state) });

  if (error) throw error;
}

async function writeCompositeState(state) {
  const nextState = normalizeDbSnapshot(state && typeof state === "object" ? state : {});

  // Só sincroniza members quando a chave estiver explicitamente presente no payload.
  // Quando o frontend omite 'members' (sync parcial), preserva a tabela intacta.
  if ("members" in state) {
    const members = Array.isArray(nextState.members) ? nextState.members : [];
    await writeMembers(members);
  }

  await writeAppState(stripMembersFromState(nextState));
}

// ---- Helpers de mensalidade ----

function normalizePaymentRecord(record = {}) {
  return {
    id: record.id,
    memberId: record.member_id || "",
    competencia: record.competencia || "",
    data: record.data || "",
    vencimento: record.vencimento || "",
    valor: Number(record.valor || 0),
    observacao: record.observacao || "",
    tipo: record.tipo || "pagamento",
    status: record.status || "Pendente",
    pixKey: record.pix_key || "",
    comprovante: record.comprovante || "",
    comprovanteNome: record.comprovante_nome || "",
  };
}

function serializePaymentRecord(payment = {}) {
  return {
    id: payment.id,
    member_id: payment.memberId || null,
    competencia: payment.competencia || null,
    data: payment.data || null,
    vencimento: payment.vencimento || null,
    valor: Number(payment.valor || 0),
    observacao: payment.observacao || null,
    tipo: payment.tipo || "pagamento",
    status: payment.status || "Pendente",
    pix_key: payment.pixKey || null,
    comprovante: payment.comprovante || null,
    comprovante_nome: payment.comprovanteNome || null,
  };
}

async function readPayments() {
  if (!supabaseEnabled || !supabase) {
    return Array.isArray(fallbackState.payments) ? fallbackState.payments : [];
  }

  const { data, error } = await supabase
    .from("mensalidade")
    .select("*")
    .order("competencia", { ascending: false });

  if (error) throw error;

  return Array.isArray(data) ? data.map(normalizePaymentRecord) : [];
}

async function writePayment(payment) {
  if (!supabaseEnabled || !supabase) {
    if (!Array.isArray(fallbackState.payments)) fallbackState.payments = [];
    const idx = fallbackState.payments.findIndex((p) => p.id === payment.id);
    if (idx >= 0) {
      fallbackState.payments[idx] = payment;
    } else {
      fallbackState.payments.push(payment);
    }
    return;
  }

  const payload = serializePaymentRecord(payment);
  const { error } = await supabase
    .from("mensalidade")
    .upsert(payload, { onConflict: "id" });

  if (error) throw error;
}

async function deletePayment(id) {
  if (!supabaseEnabled || !supabase) {
    if (Array.isArray(fallbackState.payments)) {
      fallbackState.payments = fallbackState.payments.filter((p) => p.id !== id);
    }
    return;
  }

  const { error } = await supabase
    .from("mensalidade")
    .delete()
    .eq("id", id);

  if (error) throw error;
}

app.use(cors());
app.use(express.json({ limit: "25mb" }));
app.use(express.static(path.resolve(__dirname)));

app.get("/api/health", async (req, res) => {
  try {
    if (!supabaseEnabled || !supabase) {
      return res.json({ ok: true, mode: "fallback" });
    }
    const { error } = await supabase.from("app_state").select("id").limit(1);
    if (error) throw error;
    res.json({ ok: true, mode: "supabase" });
  } catch (error) {
    res.status(500).json({ ok: false, error: "Falha na conexao com Supabase." });
  }
});

app.get("/api/state", async (req, res) => {
  try {
    const state = await readCompositeState();
    res.json({ state });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel ler o estado do sistema." });
  }
});

app.post("/api/state", async (req, res) => {
  try {
    const { state } = req.body || {};
    if (!state || typeof state !== "object") {
      return res.status(400).json({ error: "Payload invalido. Envie { state: {...} }." });
    }

    await writeCompositeState(state);

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel salvar o estado no Supabase." });
  }
});

// ---- Endpoints específicos de membros ----

// GET /api/members — lista membros, com busca opcional via ?q=termo
app.get("/api/members", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    if (!supabaseEnabled || !supabase) {
      const all = Array.isArray(fallbackState.members) ? fallbackState.members : [];
      if (!q) return res.json({ members: all });
      const lower = q.toLowerCase();
      const filtered = all.filter((m) =>
        (m.nome || "").toLowerCase().includes(lower) ||
        (m.codinome || "").toLowerCase().includes(lower) ||
        (m.email || "").toLowerCase().includes(lower) ||
        (m.redes || "").toLowerCase().includes(lower) ||
        (m.observacao || "").toLowerCase().includes(lower) ||
        (m.cidade || "").toLowerCase().includes(lower) ||
        (m.sede || "").toLowerCase().includes(lower) ||
        (m.cpf || "").includes(lower.replace(/\D/g, ""))
      );
      return res.json({ members: filtered });
    }

    let query = supabase.from("members").select("*");

    if (q) {
      // Usa or com ilike para busca insensível a maiúsculas
      const cpfDigits = q.replace(/\D/g, "");
      const conditions = [
        `nome.ilike.%${q}%`,
        `codinome.ilike.%${q}%`,
        `email.ilike.%${q}%`,
        `redes.ilike.%${q}%`,
        `observacao.ilike.%${q}%`,
        `cidade.ilike.%${q}%`,
        `sede.ilike.%${q}%`,
      ];
      if (cpfDigits) conditions.push(`cpf.ilike.%${cpfDigits}%`);
      query = query.or(conditions.join(","));
    }

    query = query.order("nome", { ascending: true, nullsFirst: false });

    const { data, error } = await query;
    if (error) throw error;

    const members = Array.isArray(data) ? data.map(normalizeMemberRecord) : [];
    res.json({ members });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel ler os membros." });
  }
});

// PUT /api/members/:id — cria ou atualiza um membro
app.put("/api/members/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const member = req.body;
    if (!member || typeof member !== "object" || !id) {
      return res.status(400).json({ error: "Payload invalido." });
    }
    if (member.id && member.id !== id) {
      return res.status(400).json({ error: "ID no corpo nao corresponde ao parametro." });
    }

    const validation = validateMemberPayload(member);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const patente = typeof validation.data.patente === "string" ? validation.data.patente.trim() : "";
    if (!patente) {
      return res.status(400).json({ error: "Patente e obrigatoria." });
    }

    const nextMember = { ...validation.data, id };
    if (!supabaseEnabled || !supabase) {
      if (!Array.isArray(fallbackState.members)) fallbackState.members = [];
      const idx = fallbackState.members.findIndex((m) => m.id === id);
      if (idx >= 0) {
        fallbackState.members[idx] = nextMember;
      } else {
        fallbackState.members.push(nextMember);
      }
      return res.json({ ok: true, mode: "fallback" });
    }
    const payload = serializeMemberRecord(nextMember);
    const { error } = await supabase
      .from("members")
      .upsert(payload, { onConflict: "id" });
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel salvar o membro." });
  }
});

// DELETE /api/members/:id — exclui um membro
app.delete("/api/members/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: "ID invalido." });
    if (!supabaseEnabled || !supabase) {
      if (Array.isArray(fallbackState.members)) {
        fallbackState.members = fallbackState.members.filter((m) => m.id !== id);
      }
      return res.json({ ok: true, mode: "fallback" });
    }
    const { error } = await supabase
      .from("members")
      .delete()
      .eq("id", id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel excluir o membro." });
  }
});

// POST /api/members/:id/reset-password — redefine senha do membro para o CPF
app.post("/api/members/:id/reset-password", async (req, res) => {
  try {
    const { id: memberId } = req.params;
    if (!memberId) {
      return res.status(400).json({ error: "ID do membro e obrigatorio." });
    }

    if (!supabaseEnabled || !supabase) {
      const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
      const members = Array.isArray(fallbackState.members) ? [...fallbackState.members] : [];
      const targetUserIndex = users.findIndex((user) => user.memberId === memberId);
      const memberIndex = members.findIndex((entry) => entry.id === memberId);
      const member = memberIndex >= 0 ? members[memberIndex] : null;
      const password = buildMemberPasswordFromCpf(member?.cpf || "");

      if (targetUserIndex < 0) {
        return res.status(404).json({ error: "Usuario do membro nao encontrado." });
      }

      if (!password) {
        return res.status(404).json({ error: "Membro nao encontrado ou sem CPF." });
      }

      users[targetUserIndex] = {
        ...users[targetUserIndex],
        password,
      };

      if (memberIndex >= 0) {
        members[memberIndex] = {
          ...member,
          senha: password,
        };
      }

      fallbackState = {
        ...fallbackState,
        users,
        members,
      };

      return res.json({ ok: true, mode: "fallback", message: "Senha redefinida para o CPF do membro" });
    }

    const { data: memberData, error: memberError } = await supabase
      .from("members")
      .select("id, cpf")
      .eq("id", memberId)
      .single();

    if (memberError) throw memberError;

    const password = buildMemberPasswordFromCpf(memberData?.cpf || "");
    if (!password) {
      return res.status(404).json({ error: "Membro nao encontrado ou sem CPF." });
    }

    const state = await readAppState();
    const users = Array.isArray(state?.users) ? [...state.users] : [];
    const targetUserIndex = users.findIndex((user) => user.memberId === memberId);

    if (targetUserIndex < 0) {
      return res.status(404).json({ error: "Usuario do membro nao encontrado." });
    }

    users[targetUserIndex] = {
      ...users[targetUserIndex],
      password,
    };

    const { error: updateMemberError } = await supabase
      .from("members")
      .update({ senha: password })
      .eq("id", memberId);

    if (updateMemberError) throw updateMemberError;

    await writeAppState({
      ...state,
      users,
    });

    return res.json({ ok: true, mode: "supabase", message: "Senha redefinida para o CPF do membro" });
  } catch (error) {
    return res.status(500).json({ error: "Nao foi possivel redefinir a senha do membro." });
  }
});

// ---- Endpoints específicos de pagamentos ----

// GET /api/payments — lista pagamentos da tabela mensalidade
app.get("/api/payments", async (req, res) => {
  try {
    const payments = await readPayments();
    res.json({ payments });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel ler os pagamentos." });
  }
});

// PUT /api/payments/:id — cria ou atualiza um pagamento na tabela mensalidade
app.put("/api/payments/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payment = req.body;
    if (!payment || typeof payment !== "object" || !id) {
      return res.status(400).json({ error: "Payload invalido." });
    }
    if (payment.id && payment.id !== id) {
      return res.status(400).json({ error: "ID no corpo nao corresponde ao parametro." });
    }

    const validation = validatePaymentPayload(payment);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const nextPayment = { ...validation.data, id };
    await writePayment(nextPayment);
    res.json({ ok: true, mode: supabaseEnabled ? "supabase" : "fallback" });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel salvar o pagamento." });
  }
});

// DELETE /api/payments/:id — exclui um pagamento da tabela mensalidade
app.delete("/api/payments/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: "ID invalido." });

    await deletePayment(id);
    res.json({ ok: true, mode: supabaseEnabled ? "supabase" : "fallback" });
  } catch (error) {
    res.status(500).json({ error: "Nao foi possivel excluir o pagamento." });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.resolve(__dirname, "index.html"));
});

async function bootstrap() {
  try {
    try {
      supabase = createSupabaseClient();
      if (!supabase) throw new Error("SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY nao definidos no .env");
      const { error } = await withTimeout(
        supabase.from("app_state").select("id").eq("id", 1),
        5000,
        "Timeout ao conectar no Supabase"
      );
      if (error) throw error;
      supabaseEnabled = true;
    } catch (error) {
      supabaseEnabled = false;
      supabase = null;
      console.warn("Supabase indisponivel. Servidor iniciado em modo fallback (sem persistencia).");
      console.warn(error?.message || error);
    }

    app.listen(port, () => {
      console.log(`Servidor iniciado em http://localhost:${port}`);
      console.log(`API pronta em /api/state (modo: ${supabaseEnabled ? "supabase" : "fallback"})`);
    });
  } catch (error) {
    console.error("Falha ao iniciar servidor:", error);
    process.exit(1);
  }
}

bootstrap();
