// Demo multi-agente con Groq gratuito.
// Clave en GROQ_API_KEY (la pone Daniel en Vercel).
const MODELOS = [process.env.GROQ_MODEL, "openai/gpt-oss-120b", "openai/gpt-oss-20b"].filter(Boolean);
const AGENTES = [
  { id:"investigador", nombre:"Investigador", system:"Eres el agente Investigador de un sistema multi-agente de Daniel Coy. Analiza el problema: hechos, causas probables, datos que faltan y primera propuesta con agentes de IA e integraciones. Concreto, en espanol, maximo 180 palabras. No inventes datos; marca supuestos. Sin markdown ni asteriscos." },
  { id:"critico", nombre:"Critico", system:"Eres el agente Critico. Ataca la propuesta del Investigador: costos, riesgos, supuestos debiles, que puede fallar, que falta medir. Directo, en espanol, maximo 150 palabras. Termina con 2-3 exigencias concretas. Sin markdown ni asteriscos." },
  { id:"ejecutor", nombre:"Ejecutor", system:"Eres el agente Ejecutor. Responde al Critico y entrega plan final: pasos numerados, herramientas (APIs, n8n, Next.js, WhatsApp), control humano y como medir exito en 30 dias. En espanol, maximo 220 palabras. Sin markdown ni asteriscos. Cierra invitando a escribir a automatizaciones@danielcoy.work." },
];
async function llamar(apiKey, agente, historial, onToken, en){
  let ultimo="";
  for(let intento=0;intento<3;intento++){
  for(const modelo of MODELOS){
    const res=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${apiKey}`},
      body:JSON.stringify({model:modelo,stream:true,max_tokens:500,temperature:0.7,
        messages:[{role:"system",content:agente.system+(en?" IMPORTANT: Answer entirely in English. No Spanish words. No markdown.":"")},{role:"user",content:historial}]})});
    if(!res.ok||!res.body){ ultimo=`${modelo}: HTTP ${res.status} ${(await res.text().catch(()=>"")).slice(0,200)}`; continue; }
    const reader=res.body.getReader(), dec=new TextDecoder();
    let buffer="", completo="";
    for(;;){ const {done,value}=await reader.read(); if(done)break;
      buffer+=dec.decode(value,{stream:true});
      const lineas=buffer.split("\n"); buffer=lineas.pop()||"";
      for(const l of lineas){ const s=l.trim(); if(!s.startsWith("data:"))continue;
        const d=s.slice(5).trim(); if(d==="[DONE]")continue;
        try{ const j=JSON.parse(d); const t=j.choices?.[0]?.delta?.content||"";
          if(t){completo+=t; onToken(t);} }catch{} } }
    if(completo.trim()) return completo;
    ultimo=`${modelo}: respuesta vacia`;
  }
  await new Promise(r=>setTimeout(r,1500*(intento+1)));
  }
  throw new Error(ultimo||"Sin respuesta de Groq");
}
export default async function handler(req,res){
  if(req.method!=="POST"){res.status(405).json({error:"Metodo no permitido"});return;}
  const apiKey=process.env.GROQ_API_KEY;
  if(!apiKey){res.status(503).json({error:"Demo aun no configurada"});return;}
  const problema=String(req.body?.problema||"").slice(0,500).trim();
  if(problema.length<10){res.status(400).json({error:"Describe tu problema con mas detalle"});return;}
  res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform",Connection:"keep-alive"});
  const enviar=o=>res.write(`data: ${JSON.stringify(o)}\n\n`);
  const en=req.body?.idioma==="en";
  let historial=(en?"Visitor problem (answer in English, no markdown): ":"Problema del visitante: ")+problema;
  try{
    for(const agente of AGENTES){
      enviar({agente:agente.id,nombre:agente.nombre,inicio:true});
      const texto=await llamar(apiKey,agente,historial,t=>enviar({agente:agente.id,texto:t}),en);
      historial+=`\n\n${agente.nombre}: ${texto}`;
      enviar({agente:agente.id,fin:true});
    }
  }catch(e){ console.error("debate error",e.message); enviar({error:"La demo tuvo un problema: "+String(e.message).slice(0,180)}); }
  res.write("data: [DONE]\n\n"); res.end();
}
