const fs = require("fs/promises");
const path = require("path");
const dotenv = require("dotenv");
const { createClient } = require("@supabase/supabase-js");

dotenv.config({ path: ".env.local" });
dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const LOCAL_DB_FILE = process.env.LOCAL_DB_FILE
  ? path.resolve(process.cwd(), process.env.LOCAL_DB_FILE)
  : path.join(process.cwd(), "db", "local-state.json");

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

function mapMember(record = {}) {
  return {
    id: record.id,
    nome: record.nome || "",
    codinome: record.codinome || "",
    padrinho: record.padrinho || "",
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
    possuiMoto: record.possui_moto || "nao",
    motoMarca: record.moto_marca || "",
    motoModelo: record.moto_modelo || "",
    motoAno: record.moto_ano || "",
    motoPlaca: record.moto_placa || "",
    motoCor: record.moto_cor || "",
    cnhCategoria: record.cnh_categoria || "",
  };
}

function mapPayment(record = {}) {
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

function mapUser(record = {}, membersById = new Map()) {
  const username = String(record.username || "").trim().toLowerCase();
  const memberId = record.member_id || null;
  const member = memberId ? membersById.get(memberId) : null;
  const fallbackPassword = member ? digitsOnly(member.cpf) : "";

  let password = "123456";
  if (username === "admin") {
    password = "admin";
  } else if (fallbackPassword) {
    password = fallbackPassword;
  }

  return {
    id: record.id,
    username,
    role: record.role || "user",
    memberId,
    grants: Array.isArray(record.grants) ? record.grants : [],
    password,
  };
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados.");
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const [{ data: appStateRow, error: appStateError }, { data: membersRows, error: membersError }, { data: paymentRows, error: paymentError }, { data: usersRows, error: usersError }] = await Promise.all([
    supabase.from("app_state").select("state_json").eq("id", 1).maybeSingle(),
    supabase.from("members").select("*"),
    supabase.from("mensalidade").select("*"),
    supabase.from("users").select("id, username, role, member_id, grants"),
  ]);

  if (appStateError) throw appStateError;
  if (membersError) throw membersError;
  if (paymentError) throw paymentError;
  if (usersError) throw usersError;

  let state = {};
  try {
    state = appStateRow?.state_json ? JSON.parse(appStateRow.state_json) : {};
  } catch {
    state = {};
  }

  const members = Array.isArray(membersRows) ? membersRows.map(mapMember) : [];
  const payments = Array.isArray(paymentRows) ? paymentRows.map(mapPayment) : [];
  const membersById = new Map(members.map((m) => [m.id, m]));
  const users = Array.isArray(usersRows) ? usersRows.map((u) => mapUser(u, membersById)) : [];

  const localState = {
    ...state,
    members,
    payments,
    users,
  };

  await fs.mkdir(path.dirname(LOCAL_DB_FILE), { recursive: true });
  await fs.writeFile(LOCAL_DB_FILE, JSON.stringify(localState, null, 2), "utf8");

  console.log("Migração concluída para banco local.");
  console.log(`Arquivo: ${LOCAL_DB_FILE}`);
  console.log(`Membros: ${members.length} | Pagamentos: ${payments.length} | Usuários: ${users.length}`);
}

main().catch((error) => {
  console.error("Falha na migração para local:", error?.message || error);
  process.exit(1);
});
