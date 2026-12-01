/**
 * Script de configuração do banco de dados Supabase.
 * Execute UMA vez antes de iniciar o servidor:
 *
 *   node db/setup.js
 *
 * Pré-requisito: execute db/schema.sql no Supabase SQL Editor primeiro.
 */

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function setup() {
  if (!url || !key) {
    console.error("[ERRO] Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env");
    process.exit(1);
  }

  console.log("Conectando ao Supabase...");
  console.log(`  URL: ${url}`);
  console.log("");

  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const { error: selectError } = await supabase
    .from("app_state")
    .select("id")
    .eq("id", 1);

  if (selectError) {
    console.error("");
    console.error("[ERRO] Falha ao conectar ou tabela não encontrada:");
    console.error(" ", selectError.message);
    console.error("");
    console.error("Execute o schema primeiro no Supabase SQL Editor:");
    console.error("  db/schema.sql");
    process.exit(1);
  }

  console.log("[OK] Conexão com Supabase estabelecida.");
  console.log("[OK] Tabela 'app_state' verificada.");

  const { error: upsertError } = await supabase
    .from("app_state")
    .upsert({ id: 1, state_json: "{}" });

  if (upsertError) {
    console.error("[ERRO] Falha ao criar registro inicial:", upsertError.message);
    process.exit(1);
  }

  console.log("[OK] Registro inicial garantido.");
  console.log("");
  console.log("==============================================");
  console.log(" Setup concluído com sucesso!");
  console.log(" Agora inicie o servidor com:  npm start");
  console.log("==============================================");
}

setup().catch((err) => {
  console.error("[ERRO]", err.message);
  process.exit(1);
});
