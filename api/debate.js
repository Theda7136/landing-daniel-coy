// Demo multi-agente: Investigador -> Critico -> Ejecutor via Agent Router.
// Clave en variable de entorno AGENT_ROUTER_API_KEY (la pone Daniel en Vercel).
const BASE = "https://agentrouter.org/v1";
const MODELOS = [process.env.AGENT_ROUTER_MODEL, "gemini-4-neon1", "gemini-4-neon", "gemini-4-carbon"].filter(Boolean);

const AGENTES = [
  {
    id: "investigador",
    nombre: "Investigador",
    system:
      "Eres el agente Investigador de un sistema multi-agente de Daniel Coy. Analiza el problema del visitante: estructura hechos, causas probables, datos que faltan y una primera propuesta de solucion con agentes de IA e integraciones. Se concreto, en espanol, maximo 180 palabras. No inventes datos del negocio; marca supuestos.",
  },
  {
    id: "critico",
    nombre: "Critico",
    system:
      "Eres el agente Critico. Ataca la propuesta del Investigador: costos, riesgos, supuestos debiles, que puede fallar, que falta medir. Se directo y util, en espanol, maximo 150 palabras. Termina con 2-3 exigencias concretas para la solucion final.",
  },
  {
    id: "ejecutor",
    nombre: "Ejecutor",
    system:
      "Eres el agente Ejecutor. Responde a las objeciones del Critico y entrega el plan final: pasos numerados, herramientas (APIs, n8n, Next.js, WhatsApp, etc.), punto de control humano y como medir exito en 30 dias. En espanol, maximo 220 palabras. Cierra invitando a escribir a automatizaciones@danielcoy.work para implementarlo.",
  },
];

async function llamarAgente(apiKey, agente, mensajes, onToken) {
  let ultimoError = "";
  for (const modelo of MODELOS) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "User-Agent": "OpenAI/Python 1.58.1",
        "X-Stainless-Lang": "python",
        "X-Stainless-Package-Version": "1.58.1",
        "X-Stainless-OS": "Linux",
        "X-Stainless-Arch": "x64",
        "X-Stainless-Runtime": "CPython",
        "X-Stainless-Runtime-Version": "3.11.0",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: modelo, stream: true, max_tokens: 700, temperature: 0.7,
        messages: [{ role: "system", content: agente.system }, ...mensajes],
      }),
    });
    if (!res.ok || !res.body) {
      ultimoError = `${modelo}: HTTP ${res.status} ${(await res.text().catch(()=>"")).slice(0,200)}`;
      continue;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "", completo = "", crudo = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      crudo += chunk; buffer += chunk;
      const lineas = buffer.split("\n"); buffer = lineas.pop() || "";
      for (const linea of lineas) {
        const limpia = linea.trim();
        if (!limpia.startsWith("data:")) continue;
        const datos = limpia.slice(5).trim();
        if (datos === "[DONE]") continue;
        try {
          const json = JSON.parse(datos);
          const token = json.choices?.[0]?.delta?.content || json.choices?.[0]?.message?.content || "";
          if (token) { completo += token; onToken(token); }
        } catch {}
      }
    }
    if (completo.trim()) return completo;
    // Respuesta no-stream o error en JSON
    try {
      const json = JSON.parse(crudo);
      const texto = json.choices?.[0]?.message?.content || "";
      if (texto) { onToken(texto); return texto; }
      ultimoError = `${modelo}: ${JSON.stringify(json).slice(0,200)}`;
    } catch { ultimoError = `${modelo}: respuesta vacia ${crudo.slice(0,200)}`; }
  }
  throw new Error(ultimoError || "Sin respuesta del proveedor");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Metodo no permitido" });
    return;
  }
  const apiKey = process.env.AGENT_ROUTER_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Demo aun no configurada" });
    return;
  }
  const problema = String(req.body?.problema || "").slice(0, 500).trim();
  if (problema.length < 10) {
    res.status(400).json({ error: "Describe tu problema con un poco mas de detalle" });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const enviar = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  const historial = [{ role: "user", content: `Problema del visitante: ${problema}` }];
  try {
    for (const agente of AGENTES) {
      enviar({ agente: agente.id, nombre: agente.nombre, inicio: true });
      const texto = await llamarAgente(apiKey, agente, historial, (token) =>
        enviar({ agente: agente.id, texto: token })
      );
      historial.push({ role: "assistant", content: `${agente.nombre}: ${texto}` });
      enviar({ agente: agente.id, fin: true });
    }
  } catch (e) {
    console.error("debate error", e.message); enviar({ error: "La demo tuvo un problema: " + String(e.message).slice(0,180) });
  }
  res.write("data: [DONE]\n\n");
  res.end();
}
