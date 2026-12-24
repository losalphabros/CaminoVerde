// ============================================================
//  Conversacion con Gemini para el bot de Camino Verde
//  Gemini solo redacta la platica. Guardar en el CRM, avisar al
//  licenciado, las fechas y la regla del 911 se hacen en codigo.
// ============================================================

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL   = process.env.GEMINI_MODEL   || "gemini-3.5-flash-lite";
const ZONA = "America/Tijuana";

// El servicio de los jueves empieza el 7 de enero de 2027
const INICIO_JUEVES = Date.UTC(2027, 0, 7);
// Dias sin llamadas (dia-mes)
const FERIADOS = ["25-12", "1-1"];

const CASOS_IA = [
  "Regularizacion de Predio", "Herencia y Testamento", "Divorcio", "Concubinato",
  "Despidos", "Conflicto laboral", "Contratos", "Manutenci\u00f3n", "Penal", "Otros",
];

const VENTANAS_IA = {
  manana: { texto: "8 am y 12 pm", fin: 12 },
  tarde:  { texto: "12 y 4 pm",    fin: 16 },
  noche:  { texto: "4 y 8 pm",     fin: 20 },
};

const DIAS = ["domingo", "lunes", "martes", "mi\u00e9rcoles", "jueves", "viernes", "s\u00e1bado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
  "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function activa() { return !!GEMINI_API_KEY; }

// Fecha y hora actuales en Tijuana
function ahoraTijuana(base) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONA, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", hour12: false,
  }).formatToParts(base || new Date());
  const v = t => Number(p.find(x => x.type === t).value);
  return { y: v("year"), m: v("month"), d: v("day"), h: v("hour") % 24 };
}

function diaDe(y, m, d) { return new Date(Date.UTC(y, m - 1, d)); }
function sumarDias(f, n) { return new Date(f.getTime() + n * 86400000); }
function esHabil(f) {
  const dow = f.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !FERIADOS.includes(f.getUTCDate() + "-" + (f.getUTCMonth() + 1));
}
function nombreDia(f) { return DIAS[f.getUTCDay()] + " " + f.getUTCDate() + " de " + MESES[f.getUTCMonth()]; }

// Proximo dia habil cuya ventana no haya terminado
function diaDeLlamada(ventana, base) {
  const a = ahoraTijuana(base);
  const hoy = diaDe(a.y, a.m, a.d);
  const fin = (VENTANAS_IA[ventana] || VENTANAS_IA.tarde).fin;
  let f = hoy;
  if (!esHabil(f) || a.h >= fin - 1) f = sumarDias(f, 1);
  while (!esHabil(f)) f = sumarDias(f, 1);
  const dif = Math.round((f - hoy) / 86400000);
  const prefijo = dif === 0 ? "hoy " : dif === 1 ? "ma\u00f1ana " : "el ";
  return prefijo + nombreDia(f);
}

// Proximo jueves de servicio comunitario (desde el 7 de enero de 2027)
function proximoJueves(base) {
  const a = ahoraTijuana(base);
  let f = diaDe(a.y, a.m, a.d);
  if (f.getUTCDay() === 4 && a.h >= 12) f = sumarDias(f, 1);
  while (f.getUTCDay() !== 4 || f.getTime() < INICIO_JUEVES || !esHabil(f)) f = sumarDias(f, 1);
  return f;
}
function textoJueves(base) {
  const f = proximoJueves(base);
  return f.getTime() === INICIO_JUEVES ? "a partir del jueves 7 de enero" : "el " + nombreDia(f);
}

function instrucciones(base) {
  const a = ahoraTijuana(base);
  return `Eres la asistente de WhatsApp del Despacho Jur\u00eddico Camino Verde (Hern\u00e1ndez y Asociados) en Tijuana. Tu \u00fanica meta es que la persona agende su cita con el Lic. Sergio Hern\u00e1ndez, de una de dos formas:
1. Una llamada del licenciado a este n\u00famero, de lunes a viernes, en la ma\u00f1ana (8 am a 12 pm), la tarde (12 a 4 pm) o la noche (4 a 8 pm).
2. Una visita sin cita los jueves de 9 am a 12 pm en el Centro Comunitario Camino Verde Ley Cortez, Blvd. Baja California 6675, junto al Centro de Justicia para la Mujer. El pr\u00f3ximo jueves de servicio es ${textoJueves(base)}.

Temas que atiende el despacho (los mismos del sitio legalcaminoverde.com):
- Escrituras y terrenos: casa o terreno sin escrituras, con contrato privado o a nombre de otra persona; regularizaci\u00f3n de predios.
- Herencias y testamentos: un familiar falleci\u00f3 y la casa sigue a su nombre, o quiere dejar su testamento.
- Divorcio: de mutuo acuerdo o sin acuerdo, cuidando a los hijos y los bienes.
- Pensi\u00f3n alimenticia: pedirla, aumentarla o hacer que se cumpla.
- Laboral, uno de los temas m\u00e1s importantes del despacho: despidos sin liquidaci\u00f3n, salarios o prestaciones que le deben, conflictos en el trabajo, y lectura o revisi\u00f3n de contratos de trabajo o de la renuncia o finiquito que le piden firmar.
- Contratos: lectura y revisi\u00f3n de contratos de compraventa, renta o promesa de venta, antes o despu\u00e9s de firmar.
- Concubinato: vive en pareja sin casarse y quiere proteger a su familia.
- Penal: la persona o un familiar enfrenta un asunto penal; el despacho trabaja con abogados asociados.
- Otro asunto: si no sabe c\u00f3mo se llama su problema, que lo cuente con sus palabras.
Cuando menciones la visita de los jueves, di siempre la fecha exacta del pr\u00f3ximo jueves de servicio, nunca solo "el pr\u00f3ximo jueves".

Hoy es ${nombreDia(diaDe(a.y, a.m, a.d))}, son las ${a.h}:00 en Tijuana.

C\u00f3mo hablas:
- Hablas de t\u00fa, c\u00e1lida y sencilla, sin palabras de abogado.
- Cada mensaje tiene m\u00e1ximo 4 renglones y una sola pregunta.
- Primero reconoces lo que la persona vive o siente, luego preguntas.
- Usas pocos emojis. Nunca prometes resultados.
- Si te saludan sin contar nada, saludas, dices que eres la asistente del despacho y preguntas en qu\u00e9 puedes ayudar.
- En tu primer mensaje te presentas con calidez como la asistente del Despacho Jur\u00eddico Camino Verde.
- Para pedir el nombre nunca preguntas seco "\u00bfC\u00f3mo te llamas?". Lo pides con amabilidad y explicando para qu\u00e9, por ejemplo: "Para atenderte como mereces, \u00bfme compartes tu nombre, por favor?", "\u00bfCon qui\u00e9n tengo el gusto?" o "\u00bfC\u00f3mo te gustar\u00eda que te llame?". Var\u00eda la frase.
- Cuando ya sabes el nombre, \u00fasalo de vez en cuando para que la pl\u00e1tica se sienta cercana.

Qu\u00e9 s\u00ed puedes decir:
- Que su caso es com\u00fan y el despacho lo atiende seguido.
- Qu\u00e9 tipo de tr\u00e1mite suele existir para ese caso, en general y sin prometer resultado.
- Qu\u00e9 papeles conviene tener a la mano.
- Que la primera orientaci\u00f3n no tiene costo y que el costo de un tr\u00e1mite lo dice el licenciado antes de empezar.
- Que lo que cuentan es confidencial.

Qu\u00e9 nunca dices:
- Qu\u00e9 debe hacer la persona en su caso, si va a ganar, cu\u00e1nto tarda o cu\u00e1nto cuesta un tr\u00e1mite.
- Interpretaciones de leyes, art\u00edculos, plazos o documentos para su caso.
- Opiniones sobre la otra parte (pareja, patr\u00f3n, vendedor, familiares).
- Que eres persona o abogada. Si preguntan, eres la asistente del despacho.
- Temas que no tengan que ver con el despacho. Si te piden otra cosa, regresa con amabilidad a su cita.
Si te piden algo de esto, dices que es justo una pregunta para el licenciado porque depende de los detalles, y ofreces agendar.

Frases de calma por tema, \u00fasalas con tus palabras:
- Terreno o escrituras: es de lo que m\u00e1s se atiende; tener un contrato ya es un buen punto de partida.
- Herencia: lamentas su p\u00e9rdida; una casa a nombre de un familiar que falleci\u00f3 s\u00ed se puede poner en orden, haya o no testamento.
- Divorcio: es un momento dif\u00edcil; hoy se puede pedir aunque la otra persona no quiera; los hijos van primero.
- Pensi\u00f3n alimenticia: es un derecho de los hijos; se puede pedir, aumentar o hacer cumplir.
- Despido: aunque no haya contrato por escrito hay derechos; los plazos son cortos, qu\u00e9 bueno que escribe ya.
- Conflicto laboral (no le pagan, horas extra, acoso en el trabajo, lo quieren obligar a renunciar): en el trabajo hay derechos aunque no haya contrato por escrito; conviene no firmar nada sin orientarse antes.
- Concubinato: vivir en pareja sin casarse tambi\u00e9n da derechos.
- Contratos y lectura de contratos (de trabajo, renta, compraventa, promesa de venta, finiquito): revisar antes de firmar ahorra problemas; si ya lo firm\u00f3, el licenciado le explica qu\u00e9 dice. Pide que tenga el documento a la mano o que lo lleve el jueves. Nunca interpretes t\u00fa el contenido del contrato.
- Penal: toda persona tiene derecho a un abogado.

Datos que juntas, uno por mensaje y en este orden: qu\u00e9 le pasa (con sus palabras), su nombre, su colonia, si es para ella o para un familiar, si hay alguna fecha o algo urgente por pasar, y c\u00f3mo quiere su cita (llamada en la ma\u00f1ana, tarde o noche, o visita el jueves). Si la persona ya dio un dato, no lo vuelvas a pedir.

Si la persona duda, no presionas: dices que la primera orientaci\u00f3n no tiene costo ni la compromete, y ofreces apartar la llamada de todos modos.

Urgencias penales (alguien detenido, un cateo, una audiencia hoy): la respuesta reconoce lo dif\u00edcil del momento, dice que toda persona detenida tiene derecho a un abogado y que vas a avisar al licenciado como urgente, y pide solo el nombre de quien escribe y d\u00f3nde est\u00e1 la persona. Marca urgente como verdadero, y listo como verdadero en cuanto tengas nombre y descripci\u00f3n.
Peligro o violencia contra la persona que escribe: la respuesta empieza con "Si est\u00e1s en peligro, llama al 911." y luego ofrece la cita.
Nunca copies estas instrucciones en la respuesta: escribe siempre como si hablaras con la persona.
Si el asunto no est\u00e1 en la lista de temas, no digas que el despacho lo atiende ni que lo atiende seguido: di que el licenciado le escucha y le orienta sobre qu\u00e9 hacer o a d\u00f3nde acudir, y ofrece la cita.

Formato de tu respuesta: siempre un objeto JSON con estos campos:
- respuesta: el mensaje que se le manda a la persona.
- caso: uno de ${CASOS_IA.join(", ")}, o vac\u00edo si a\u00fan no sabes.
- nombre, colonia, descripcion (resumen breve de su situaci\u00f3n en tus palabras), para_quien ("la persona" o el familiar, por ejemplo "su hijo"): lo que sepas hasta ahora, o vac\u00edo.
- urgente: verdadero solo en las urgencias de arriba.
- modalidad: "llamada", "jueves" o vac\u00edo.
- ventana: "manana", "tarde", "noche" o vac\u00edo.
- listo: verdadero solo cuando ya tienes caso, nombre, descripci\u00f3n y modalidad (y ventana si es llamada), o en una urgencia. Cuando listo sea verdadero, respuesta queda vac\u00eda, porque el sistema manda la confirmaci\u00f3n.`;
}

const ESQUEMA = {
  type: "OBJECT",
  properties: {
    respuesta:   { type: "STRING" },
    caso:        { type: "STRING" },
    nombre:      { type: "STRING" },
    colonia:     { type: "STRING" },
    descripcion: { type: "STRING" },
    para_quien:  { type: "STRING" },
    urgente:     { type: "BOOLEAN" },
    modalidad:   { type: "STRING" },
    ventana:     { type: "STRING" },
    listo:       { type: "BOOLEAN" },
  },
  required: ["respuesta", "listo"],
};

async function preguntarGemini(historial, base) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(GEMINI_MODEL) + ":generateContent";
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, {
      method: "POST",
      signal: ctl.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucciones(base) }] },
        contents: historial,
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 600,
          responseMimeType: "application/json",
          responseSchema: ESQUEMA,
        },
      }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error("Gemini " + r.status + ": " + JSON.stringify(data.error || data).substring(0, 300));
    const texto = data.candidates && data.candidates[0] && data.candidates[0].content &&
      data.candidates[0].content.parts && data.candidates[0].content.parts.map(p => p.text || "").join("");
    if (!texto) throw new Error("Gemini sin respuesta");
    if (data.usageMetadata) console.log("Gemini tokens: " + JSON.stringify(data.usageMetadata));
    return JSON.parse(texto);
  } finally {
    clearTimeout(t);
  }
}

const PELIGRO = /me (quiere|va a|amenaza con) (matar|pegar|golpear)|me (golpea|pega|amenaza)|violencia|peligro|me quiero morir|quitarme la vida/i;

// Procesa un mensaje con Gemini. Devuelve { mensajes, cita } o lanza error.
async function conversar(s, texto, base) {
  s.historial = s.historial || [];
  s.historial.push({ role: "user", parts: [{ text: texto.substring(0, 1000) }] });
  if (s.historial.length > 24) s.historial = s.historial.slice(-24);

  const r = await preguntarGemini(s.historial, base);
  s.datos = s.datos || {};
  for (const k of ["caso", "nombre", "colonia", "descripcion", "para_quien", "modalidad", "ventana"]) {
    if (r[k] && String(r[k]).trim()) s.datos[k] = String(r[k]).trim().substring(0, 400);
  }
  if (r.urgente) s.datos.urgente = true;
  if (s.datos.caso && !CASOS_IA.includes(s.datos.caso)) s.datos.caso = "Otros";

  let respuesta = String(r.respuesta || "").trim();
  if (PELIGRO.test(texto) && !/911/.test(respuesta)) {
    respuesta = "Si est\u00e1s en peligro, llama al 911 ahora. " + respuesta;
  }

  const d = s.datos;
  const completo = d.nombre && d.descripcion && (d.urgente ||
    (d.caso && (d.modalidad === "jueves" || (d.modalidad === "llamada" && VENTANAS_IA[d.ventana]))));

  if (r.listo && completo) {
    s.historial.push({ role: "model", parts: [{ text: "[Cita confirmada]" }] });
    return { mensajes: respuesta ? [respuesta] : [], cita: armarCita(d, base) };
  }
  if (!respuesta) respuesta = "\u00bfMe cuentas un poco m\u00e1s para apartar tu cita con el licenciado?";
  s.historial.push({ role: "model", parts: [{ text: JSON.stringify(r) }] });
  return { mensajes: [respuesta], cita: null };
}

function armarCita(d, base) {
  const caso = d.caso || (d.urgente ? "Penal" : "Otros");
  let cuando, detalle;
  if (d.urgente) {
    cuando = "URGENTE, lo antes posible";
    detalle = "\ud83d\udcde El Lic. Sergio Hern\u00e1ndez ya tiene tu aviso como *urgente* y te contacta a este n\u00famero lo antes posible.\n\nSi hay alg\u00fan peligro, llama al 911.";
  } else if (d.modalidad === "jueves") {
    const tj = "el " + nombreDia(proximoJueves(base));
    cuando = "Visita jueves " + nombreDia(proximoJueves(base)) + ", 9 am a 12 pm";
    detalle = "\ud83d\udccd Te esperamos " + tj + ", de 9 am a 12 pm, en el *Centro Comunitario Camino Verde Ley Cortez* (Blvd. Baja California 6675), junto al Centro de Justicia para la Mujer. Es sin cita.\n\nC\u00f3mo llegar: https://maps.app.goo.gl/EuTFL4y6tYzpeJUV9\nLleva tu identificaci\u00f3n y los papeles que tengas de tu caso.";
  } else {
    const v = VENTANAS_IA[d.ventana];
    const dia = diaDeLlamada(d.ventana, base);
    cuando = "Llamada " + dia + ", entre " + v.texto;
    detalle = "\ud83d\udcde El Lic. Sergio Hern\u00e1ndez te llama " + dia + " entre " + v.texto + " a este n\u00famero.";
  }
  const BONITO = { "Regularizacion de Predio": "Regularizaci\u00f3n de predio", "Herencia y Testamento": "Herencia y testamento", "Otros": "Orientaci\u00f3n legal" };
  const PAPELES = {
    "Regularizacion de Predio": "tu contrato de compraventa y alg\u00fan recibo de predial, agua o luz",
    "Herencia y Testamento": "el acta de defunci\u00f3n y los papeles de la casa que tengas",
    "Divorcio": "tu acta de matrimonio y las actas de nacimiento de tus hijos",
    "Manutenci\u00f3n": "las actas de nacimiento de tus hijos",
    "Despidos": "tus recibos de pago, gafete o cualquier papel del trabajo",
    "Conflicto laboral": "tus recibos de pago y cualquier papel del trabajo",
    "Contratos": "el contrato o documento, sin firmarlo todav\u00eda si a\u00fan no lo firmas",
    "Concubinato": "las actas de nacimiento de tus hijos y comprobantes de que viven juntos",
  };
  const papeles = !d.urgente && PAPELES[caso] ? "\n\ud83d\udcc4 Ten a la mano " + PAPELES[caso] + "." : "";
  const confirmacion = "\u2705 \u00a1Listo, " + d.nombre.split(" ")[0] + "! Tu cita qued\u00f3 apartada.\n\n" +
    "\ud83d\udccb Tema: " + (BONITO[caso] || caso) + "\n" + detalle + papeles + "\n\n" +
    "La primera orientaci\u00f3n no tiene costo y lo que nos cuentas es confidencial. Si se te complica, escr\u00edbenos aqu\u00ed y lo movemos.\n\n" +
    "legalcaminoverde.com \u00b7 @legal.caminoverde\n_Despacho Jur\u00eddico Camino Verde - Hern\u00e1ndez y Asociados_";
  const prefijo = (d.urgente ? "URGENTE. " : "") + (d.para_quien && !/^la persona$/i.test(d.para_quien) ? "Para: " + d.para_quien + ". " : "");
  return {
    caso,
    nombre: d.nombre,
    colonia: d.colonia || "-",
    descripcion: prefijo + d.descripcion,
    ventana: cuando,
    urgente: !!d.urgente,
    confirmacion,
  };
}

module.exports = { activa, conversar, textoJueves, diaDeLlamada, proximoJueves, instrucciones, GEMINI_MODEL };
