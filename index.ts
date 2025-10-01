import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};
function getClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    throw new Error("Ambiente inválido: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausentes");
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false
    }
  });
}
function getClientIp(req) {
  const xff = req.headers.get("x-forwarded-for");
  if (xff && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  const ip = req.headers.get("x-real-ip");
  return ip ?? "0.0.0.0";
}
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Connection": "keep-alive"
    }
  });
}
console.info("votes function started");
Deno.serve(async (req)=>{
  try {
    if (req.method === 'OPTIONS') {
      return new Response('ok', {
        headers: corsHeaders
      });
    }
    if (req.method !== "POST") {
      return jsonResponse({
        message: "Método não permitido"
      }, 405);
    }
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/+/, "");
    const parts = path.split("/");
    if (parts.length !== 2 || parts[0] !== "votes") {
      return jsonResponse({
        message: "Rota não encontrada"
      }, 404);
    }
    const idParam = parts[1];
    const optionId = Number(idParam);
    if (!Number.isFinite(optionId) || optionId <= 0) {
      return jsonResponse({
        message: "Parâmetro id inválido"
      }, 400);
    }
    const ip = getClientIp(req);
    const supabase = getClient();
    const { data: option, error: optionErr } = await supabase.from("options").select("id, category_id").eq("id", optionId).maybeSingle();
    if (optionErr) {
      console.error("Erro ao consultar options:", optionErr);
      return jsonResponse({
        message: "Erro ao consultar opção"
      }, 500);
    }
    if (!option) {
      return jsonResponse({
        message: "Opção não encontrada"
      }, 404);
    }
    const categoryId = option.category_id;
    if (!categoryId) {
      return jsonResponse({
        message: "Opção sem categoria válida"
      }, 422);
    }
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { data: recentVotes, error: rvErr } = await supabase.from("votes").select("id, created_at").eq("ip", ip).eq("category_id", categoryId).gte("created_at", oneHourAgo).limit(1);
    if (rvErr) {
      console.error("Erro ao consultar votes:", rvErr);
      return jsonResponse({
        message: "Erro ao validar janela de votação"
      }, 500);
    }
    if (recentVotes && recentVotes.length > 0) {
      return jsonResponse({
        message: "Você já votou nesta categoria na última hora"
      }, 429);
    }
    const { data: inserted, error: insErr } = await supabase.from("votes").insert({
      option_id: optionId,
      category_id: categoryId,
      ip
    }).select("id, option_id, category_id, created_at").maybeSingle();
    if (insErr) {
      console.error("Erro ao registrar voto:", insErr);
      return jsonResponse({
        message: "Erro ao registrar voto"
      }, 500);
    }
    return jsonResponse({
      message: "Voto registrado com sucesso",
      vote: inserted ?? null
    }, 201);
  } catch (e) {
    console.error("Unhandled error:", e);
    return jsonResponse({
      message: "Erro interno do servidor"
    }, 500);
  }
});
