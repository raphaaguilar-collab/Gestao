import fs from "node:fs/promises";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";

type MemberRecord = Record<string, any>;
type PaymentRecord = Record<string, any>;

let fallbackState: Record<string, any> = {};
let fallbackStateLoaded = false;

const USE_LOCAL_DB = String(process.env.USE_LOCAL_DB || "").trim().toLowerCase() === "true";
const LOCAL_DB_FILE = process.env.LOCAL_DB_FILE
  ? path.resolve(process.cwd(), process.env.LOCAL_DB_FILE)
  : path.join(process.cwd(), "db", "local-state.json");

async function ensureFallbackStateLoaded() {
  if (fallbackStateLoaded) return;
  try {
    const raw = await fs.readFile(LOCAL_DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    fallbackState = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    fallbackState = {};
  }
  fallbackStateLoaded = true;
}

async function persistFallbackState() {
  // Persiste sempre que operamos em modo fallback (sem Supabase configurado), independente
  // da flag USE_LOCAL_DB, para nao perder dados (ex.: senha definida no primeiro acesso)
  // quando o processo do servidor reinicia.
  if (getSupabaseClient()) return;
  const dir = path.dirname(LOCAL_DB_FILE);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(LOCAL_DB_FILE, JSON.stringify(fallbackState, null, 2), "utf8");
}

async function setFallbackState(nextState: Record<string, any>) {
  fallbackState = nextState;
  fallbackStateLoaded = true;
  await persistFallbackState();
}

function normalizeMemberRecord(record: MemberRecord = {}) {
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
    possuiMoto: record.possui_moto || "nao",
    motoMarca: record.moto_marca || "",
    motoModelo: record.moto_modelo || "",
    motoAno: record.moto_ano || "",
    motoPlaca: record.moto_placa || "",
    motoCor: record.moto_cor || "",
    cnhCategoria: record.cnh_categoria || "",
    pagoAte: record.pago_ate || "",
  };
}

function serializeMemberRecord(member: MemberRecord = {}) {
  return {
    id: member.id,
    nome: member.nome || null,
    codinome: member.codinome || "",
    padrinho: member.padrinho || null,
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
    possui_moto: member.possuiMoto || "nao",
    moto_marca: member.motoMarca || null,
    moto_modelo: member.motoModelo || null,
    moto_ano: member.motoAno ? Number(member.motoAno) : null,
    moto_placa: member.motoPlaca || null,
    moto_cor: member.motoCor || null,
    cnh_categoria: member.cnhCategoria || null,
    ...(member.pagoAte ? { pago_ate: member.pagoAte } : {}),
  };
}

function stripMembersFromState(state: Record<string, any> = {}) {
  return {
    ...state,
    members: [],
  };
}

function normalizePaymentRecord(record: PaymentRecord = {}) {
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

function serializePaymentRecord(payment: PaymentRecord = {}) {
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

function getSupabaseClient() {
  if (USE_LOCAL_DB) {
    return null;
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    return null;
  }

  return createClient(url, key, { auth: { persistSession: false } });
}

async function readAppState() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    await ensureFallbackStateLoaded();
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
  const supabase = getSupabaseClient();
  if (!supabase) {
    await ensureFallbackStateLoaded();
    return Array.isArray(fallbackState.members) ? fallbackState.members : [];
  }

  const { data, error } = await supabase
    .from("members")
    .select("*")
    .order("nome", { ascending: true, nullsFirst: false });

  if (error) throw error;

  return Array.isArray(data) ? data.map(normalizeMemberRecord) : [];
}

async function writeMembers(members: MemberRecord[]) {
  const memberList = Array.isArray(members) ? members : [];
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    await setFallbackState({ ...fallbackState, members: memberList });
    return;
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("members")
    .select("id");

  if (existingError) throw existingError;

  const existingIds = new Set((existingRows || []).map((row: any) => row.id));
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

export async function readCompositeState() {
  const baseState = await readAppState();
  const members = await readMembers();
  const legacyMembers = Array.isArray(baseState?.members) ? baseState.members : [];

  return {
    ...baseState,
    members: members.length ? members : legacyMembers,
  };
}

async function writeAppState(state: Record<string, any>) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    await ensureFallbackStateLoaded();
    await setFallbackState(state);
    return;
  }

  const { error } = await supabase
    .from("app_state")
    .upsert({ id: 1, state_json: JSON.stringify(state) });

  if (error) throw error;
}

export async function writeCompositeState(state: Record<string, any>) {
  const nextState = state && typeof state === "object" ? state : {};

  if ("members" in nextState) {
    const members = Array.isArray(nextState.members) ? nextState.members : [];
    await writeMembers(members);
  }

  await writeAppState(stripMembersFromState(nextState));
}

export async function checkHealth() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { ok: true, mode: "fallback" as const };
  }

  const { error } = await supabase.from("app_state").select("id").limit(1);
  if (error) throw error;

  return { ok: true, mode: "supabase" as const };
}

export async function listMembers(q: string) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const all = Array.isArray(fallbackState.members) ? fallbackState.members : [];
    if (!q) return all;

    const lower = q.toLowerCase();
    return all.filter((m: any) =>
      (m.nome || "").toLowerCase().includes(lower) ||
      (m.codinome || "").toLowerCase().includes(lower) ||
      (m.email || "").toLowerCase().includes(lower) ||
      (m.redes || "").toLowerCase().includes(lower) ||
      (m.observacao || "").toLowerCase().includes(lower) ||
      (m.cidade || "").toLowerCase().includes(lower) ||
      (m.sede || "").toLowerCase().includes(lower) ||
      (m.cpf || "").includes(lower.replace(/\D/g, "")),
    );
  }

  let query = supabase.from("members").select("*");

  if (q) {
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

    if (cpfDigits) {
      conditions.push(`cpf.ilike.%${cpfDigits}%`);
    }

    query = query.or(conditions.join(","));
  }

  query = query.order("nome", { ascending: true, nullsFirst: false });

  const { data, error } = await query;
  if (error) throw error;

  return Array.isArray(data) ? data.map(normalizeMemberRecord) : [];
}

export async function upsertMember(id: string, member: MemberRecord) {
  const supabase = getSupabaseClient();
  member.id = id;
  const patente = typeof member?.patente === "string" ? member.patente.trim() : "";
  if (!patente) {
    throw new Error("Patente e obrigatoria");
  }

  if (!supabase) {
    await ensureFallbackStateLoaded();
    if (!Array.isArray(fallbackState.members)) fallbackState.members = [];
    const idx = fallbackState.members.findIndex((m: any) => m.id === id);

    if (idx >= 0) fallbackState.members[idx] = member;
    else fallbackState.members.push(member);

    await persistFallbackState();

    return { ok: true, mode: "fallback" as const };
  }

  const payload = serializeMemberRecord(member);
  const { error } = await supabase
    .from("members")
    .upsert(payload, { onConflict: "id" });

  if (error) throw error;

  return { ok: true };
}

export async function removeMember(id: string) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    if (Array.isArray(fallbackState.members)) {
      fallbackState.members = fallbackState.members.filter((m: any) => m.id !== id);
    }
    await persistFallbackState();
    return { ok: true, mode: "fallback" as const };
  }

  const { error } = await supabase
    .from("members")
    .delete()
    .eq("id", id);

  if (error) throw error;

  return { ok: true };
}

export async function listPayments() {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    return Array.isArray(fallbackState.payments) ? fallbackState.payments : [];
  }

  const { data, error } = await supabase
    .from("mensalidade")
    .select("*")
    .order("competencia", { ascending: false });

  if (error) throw error;

  return Array.isArray(data) ? data.map(normalizePaymentRecord) : [];
}

export async function upsertPayment(id: string, payment: PaymentRecord) {
  const supabase = getSupabaseClient();
  payment.id = id;

  if (!supabase) {
    await ensureFallbackStateLoaded();
    if (!Array.isArray(fallbackState.payments)) fallbackState.payments = [];
    const idx = fallbackState.payments.findIndex((p: any) => p.id === payment.id);

    if (idx >= 0) fallbackState.payments[idx] = payment;
    else fallbackState.payments.push(payment);

    await persistFallbackState();

    return { ok: true, mode: "fallback" as const };
  }

  const payload = serializePaymentRecord(payment);
  const { error } = await supabase
    .from("mensalidade")
    .upsert(payload, { onConflict: "id" });

  if (error) throw error;

  return { ok: true, mode: "supabase" as const };
}

export async function removePayment(id: string) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    if (Array.isArray(fallbackState.payments)) {
      fallbackState.payments = fallbackState.payments.filter((p: any) => p.id !== id);
    }
    await persistFallbackState();
    return { ok: true, mode: "fallback" as const };
  }

  const { error } = await supabase
    .from("mensalidade")
    .delete()
    .eq("id", id);

  if (error) throw error;

  return { ok: true, mode: "supabase" as const };
}

function buildMemberPasswordFromCpf(cpf: string) {
  return String(cpf || "").replace(/\D/g, "");
}

export async function resetMemberPassword(memberId: string) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
    const members = Array.isArray(fallbackState.members) ? [...fallbackState.members] : [];
    const targetIndex = users.findIndex((user: any) => user.memberId === memberId);
    const memberIndex = members.findIndex((entry: any) => entry.id === memberId);
    const member = memberIndex >= 0 ? members[memberIndex] : null;
    const password = buildMemberPasswordFromCpf(member?.cpf || "");

    if (!password) {
      throw new Error("Membro nao encontrado ou sem CPF");
    }

    const username = String(member?.codinome || "").trim().toLowerCase();
    const role = ADMIN_PATENTS_SET.has(String(member?.patente || "").trim().toUpperCase())
      ? "admin"
      : "user";

    if (targetIndex >= 0) {
      users[targetIndex] = {
        ...users[targetIndex],
        username: username || users[targetIndex].username,
        role,
        memberId,
        password,
        mustChangePassword: true,
      };
    } else {
      if (!username) {
        throw new Error("Membro sem apelido para criar usuario vinculado");
      }

      users.push({
        id: `mu-${memberId}`,
        username,
        password,
        role,
        memberId,
        grants: [],
        mustChangePassword: true,
      });
    }

    if (memberIndex >= 0) {
      members[memberIndex] = {
        ...member,
        senha: password,
      };
    }

    await setFallbackState({
      ...fallbackState,
      users,
      members,
    });

    return { ok: true, mode: "fallback" as const, message: "Senha redefinida para o CPF do membro" };
  }

  const { data: memberData, error: fetchError } = await supabase
    .from("members")
    .select("id, cpf, codinome, patente")
    .eq("id", memberId)
    .single();

  if (fetchError) throw fetchError;
  if (!memberData?.cpf) {
    throw new Error("Membro nao encontrado ou sem CPF");
  }

  const password = buildMemberPasswordFromCpf(memberData.cpf);

  if (!password) {
    throw new Error("Membro nao encontrado ou sem CPF");
  }

  await syncMemberUserInDb({
    id: memberData.id,
    codinome: memberData.codinome || "",
    patente: memberData.patente || "",
    cpf: memberData.cpf,
    senha: password,
  });

  return { ok: true, mode: "supabase" as const, message: "Senha redefinida para o CPF do membro" };
}

// ============================================================
//  Funções de usuários com senhas hasheadas (bcrypt)
// ============================================================

const BCRYPT_ROUNDS = 10;
const ADMIN_PATENTS_SET = new Set(["PR", "VP", "DDE", "DSE", "ADM", "ADM-R", "DR", "SD"]);

export function isStrongPassword(password: unknown) {
  const value = String(password || "");
  return value.length >= 8
    && /\p{L}/u.test(value)
    && /\p{N}/u.test(value)
    && /[^\p{L}\p{N}]/u.test(value);
}

async function ensureAdminUser(supabase: NonNullable<ReturnType<typeof getSupabaseClient>>) {
  // Busca o admin pelo id
  const { data } = await supabase
    .from("users")
    .select("id")
    .eq("id", "u-1")
    .maybeSingle();

  // Se não existe, cria com senha padrão "admin". Se já existe, NÃO sobrescreve nada!
  if (!data) {
    const hash = await bcrypt.hash("admin", BCRYPT_ROUNDS);
    await supabase.from("users").insert({
      id: "u-1",
      username: "admin",
      password_hash: hash,
      role: "admin",
      grants: [],
    });
  }
}

async function ensureFallbackAdminUser() {
  await ensureFallbackStateLoaded();

  if (!Array.isArray(fallbackState.users)) {
    fallbackState.users = [];
  }

  const users = fallbackState.users as any[];
  const adminIndex = users.findIndex((u) => u?.id === "u-1");

  if (adminIndex >= 0) {
    const current = users[adminIndex] || {};
    users[adminIndex] = {
      ...current,
      id: "u-1",
      username: String(current.username || "admin").trim().toLowerCase() || "admin",
      password: String(current.password || "").trim() || "admin",
      role: "admin",
    };
  } else {
    users.unshift({
      id: "u-1",
      username: "admin",
      password: "admin",
      role: "admin",
      grants: [],
    });
  }

  await persistFallbackState();
}

async function loginUserFromFallback(normalizedUsername: string, password: string) {
  await ensureFallbackAdminUser();
  const users = Array.isArray(fallbackState.users) ? fallbackState.users : [];
  const user = users.find(
    (u: any) => String(u.username || "").toLowerCase() === normalizedUsername && u.password === password,
  );

  if (!user) return null;

  const { password: _p, ...userWithoutPassword } = user as any;
  return userWithoutPassword;
}

export async function loginUser(username: string, password: string) {
  const supabase = getSupabaseClient();
  const normalizedUsername = String(username || "").trim().toLowerCase();

  if (!supabase) {
    return loginUserFromFallback(normalizedUsername, password);
  }

  try {
    await ensureAdminUser(supabase);
  } catch (error) {
    console.error("[LOGIN] Falha ao garantir admin no Supabase, usando fallback local:", error);
    return loginUserFromFallback(normalizedUsername, password);
  }

  // Busca apenas por username (pois não existe campo email)
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("username", normalizedUsername)
    .maybeSingle();

  if (error) {
    console.error("[LOGIN] Erro ao buscar usuário:", error);
    return loginUserFromFallback(normalizedUsername, password);
  }
  if (!data) {
    console.error(`[LOGIN] Usuário não encontrado: '${normalizedUsername}'`);
    return null;
  }

  console.log("[LOGIN] Usuário encontrado:", {
    id: data.id,
    username: data.username,
    email: data.email,
    role: data.role,
    password_hash: data.password_hash,
    member_id: data.member_id,
    grants: data.grants
  });

  const valid = await bcrypt.compare(password, data.password_hash);
  console.log(`[LOGIN] Senha válida?`, valid);
  if (!valid) {
    console.error(`[LOGIN] Senha inválida para usuário: '${normalizedUsername}'`);
    return null;
  }

  // Se o usuário está vinculado a um membro, verifica se ele não está bloqueado
  if (data.member_id) {
    const { data: memberData } = await supabase
      .from("members")
      .select("status")
      .eq("id", data.member_id)
      .maybeSingle();

    if (!memberData) {
      const err: any = new Error("Usuário sem membro vinculado.");
      err.statusCode = 403;
      throw err;
    }

    const memberStatus = String(memberData.status || "Ativo");
    if (memberStatus === "Inativo" || memberStatus === "Ex-membro") {
      const err: any = new Error("Acesso bloqueado para este membro (Inativo/Ex-membro).");
      err.statusCode = 403;
      throw err;
    }
  }

  return {
    id: data.id,
    username: data.username,
    role: data.role,
    memberId: data.member_id || null,
    grants: Array.isArray(data.grants) ? data.grants : [],
  };
}

export async function listUsersFromDb() {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? fallbackState.users : [];
    return users.map(({ password: _p, ...u }: any) => u);
  }

  await ensureAdminUser(supabase);

  const { data, error } = await supabase
    .from("users")
    .select("id, username, role, member_id, grants")
    .order("created_at", { ascending: true });

  if (error) throw error;

  return (data || []).map((u: any) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    memberId: u.member_id || null,
    grants: Array.isArray(u.grants) ? u.grants : [],
  }));
}

export async function createOrUpdateUser(id: string, username: string, password: string, role: string) {
  const supabase = getSupabaseClient();
  const normalizedUsername = String(username || "").trim().toLowerCase();
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
    const idx = users.findIndex((u: any) => u.id === id);
    const data = { id, username: normalizedUsername, password, role };
    if (idx >= 0) users[idx] = data;
    else users.push(data);
    await setFallbackState({ ...fallbackState, users });
    return { ok: true };
  }

  // Verifica duplicidade de username
  const { data: existing } = await supabase
    .from("users")
    .select("id")
    .eq("username", normalizedUsername)
    .neq("id", id)
    .maybeSingle();

  if (existing) {
    throw new Error("Já existe um usuário com este nome.");
  }

  const { error } = await supabase.from("users").upsert({
    id,
    username: normalizedUsername,
    password_hash: hash,
    role,
    grants: [],
  }, { onConflict: "id" });

  if (error) throw error;
  return { ok: true };
}

export async function deleteUserFromDb(id: string) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? fallbackState.users : [];
    await setFallbackState({ ...fallbackState, users: users.filter((u: any) => u.id !== id) });
    return { ok: true };
  }

  const { error } = await supabase.from("users").delete().eq("id", id);
  if (error) throw error;
  return { ok: true };
}

export async function changeUserPasswordInDb(id: string, newPassword: string) {
  if (!isStrongPassword(newPassword)) {
    throw new Error("A senha deve ter pelo menos 8 caracteres, incluindo uma letra, um número e um caractere especial.");
  }

  const supabase = getSupabaseClient();
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
    const idx = users.findIndex((u: any) => u.id === id);
    if (idx >= 0) (users[idx] as any).password = newPassword;
    await setFallbackState({ ...fallbackState, users });
    return { ok: true };
  }

  const { error } = await supabase
    .from("users")
    .update({ password_hash: hash })
    .eq("id", id);

  if (error) throw error;
  return { ok: true };
}

export async function updateUserGrantsInDb(id: string, grants: string[]) {
  const supabase = getSupabaseClient();

  if (!supabase) {
    await ensureFallbackStateLoaded();
    const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
    const idx = users.findIndex((u: any) => u.id === id);
    if (idx >= 0) (users[idx] as any).grants = grants;
    await setFallbackState({ ...fallbackState, users });
    return { ok: true };
  }

  const { error } = await supabase
    .from("users")
    .update({ grants })
    .eq("id", id);

  if (error) throw error;
  return { ok: true };
}

export async function syncMemberUserInDb(member: MemberRecord) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    await ensureFallbackStateLoaded();

    const userId = `mu-${member.id}`;
    const username = String(member.codinome || "").trim().toLowerCase();
    const cpfPassword = String(member.cpf || "").replace(/\D/g, "");
    const explicitPassword = String(member.senha || "").trim();
    const role = ADMIN_PATENTS_SET.has(member.patente) ? "admin" : "user";

    if (!username || !member.id) return;

    const users = Array.isArray(fallbackState.users) ? [...fallbackState.users] : [];
    const idx = users.findIndex((u: any) => u.id === userId);

    if (idx >= 0) {
      users[idx] = {
        ...users[idx],
        username,
        role,
        memberId: member.id,
        ...(explicitPassword ? { password: explicitPassword } : {}),
      };
    } else {
      const password = explicitPassword || cpfPassword;
      if (!password) return;
      users.push({
        id: userId,
        username,
        password,
        role,
        memberId: member.id,
        grants: [],
      });
    }

    await setFallbackState({ ...fallbackState, users });
    return;
  }

  const userId = `mu-${member.id}`;
  const username = String(member.codinome || "").trim().toLowerCase();
  const cpfPassword = String(member.cpf || "").replace(/\D/g, "");
  const explicitPassword = String(member.senha || "").trim();
  const role = ADMIN_PATENTS_SET.has(member.patente) ? "admin" : "user";

  if (!username || !member.id) return;

  const { data: existing, error: existingError } = await supabase
    .from("users")
    .select("id, password_hash")
    .eq("id", userId)
    .maybeSingle();

  if (existingError) throw existingError;

  if (existing) {
    // Atualiza campos não-senha; só atualiza hash se senha explícita foi definida
    const updateData: Record<string, any> = { username, role, member_id: member.id };
    if (explicitPassword) {
      updateData.password_hash = await bcrypt.hash(explicitPassword, BCRYPT_ROUNDS);
    }
    const { error: updateError } = await supabase
      .from("users")
      .update(updateData)
      .eq("id", userId);
    if (updateError) throw updateError;
  } else {
    const password = explicitPassword || cpfPassword;
    if (!password) return;
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const { error: upsertError } = await supabase.from("users").upsert({
      id: userId,
      username,
      password_hash: hash,
      role,
      member_id: member.id,
      grants: [],
    }, { onConflict: "id" });
    if (upsertError) throw upsertError;
  }
}

export async function removeMemberUserFromDb(memberId: string) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    await ensureFallbackStateLoaded();
    const userId = `mu-${memberId}`;
    const users = Array.isArray(fallbackState.users) ? fallbackState.users : [];
    await setFallbackState({ ...fallbackState, users: users.filter((u: any) => u.id !== userId) });
    return;
  }

  const userId = `mu-${memberId}`;
  await supabase.from("users").delete().eq("id", userId);
}