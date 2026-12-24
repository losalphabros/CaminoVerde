// ============================================================
//  Despacho Juridico Camino Verde - Bot de WhatsApp
//  Meta WhatsApp Business Cloud API + Google Sheets CRM
//  Numero del despacho: 6636991338
// ============================================================

const express = require("express");
const axios   = require("axios");
const { google } = require("googleapis");
const ia = require("./ia");

const app = express();
app.use(express.json());

// Variables de entorno
const VERIFY_TOKEN    = process.env.VERIFY_TOKEN    || "caminoverde2024";
const WHATSAPP_TOKEN  = process.env.WHATSAPP_TOKEN  || "";
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || "";
const SPREADSHEET_ID  = process.env.SPREADSHEET_ID  || "";
const GOOGLE_CREDS    = process.env.GOOGLE_CREDS    || "{}";
const PORT            = process.env.PORT            || 3000;
// Copia de prueba: no guarda en el CRM ni avisa al licenciado, y abre /prueba
const MODO_PRUEBA     = process.env.MODO_PRUEBA === "1";
const PRUEBA_CLAVE    = process.env.PRUEBA_CLAVE    || "";

// Numero personal del Lic. Sergio (se configura en Railway, no en el codigo)
const LIC_NUMERO = process.env.LAWYER_PHONE || "";
// Plantilla aprobada en WhatsApp Manager para avisar al licenciado
const PLANTILLA_AVISO = process.env.TEMPLATE_AVISO || "nuevo_prospecto";
const IDIOMA_PLANTILLA = process.env.TEMPLATE_IDIOMA || "es_MX";

// Catalogo de casos
const CASOS = {
  "1": "Regularizacion de Predio",
  "2": "Herencia y Testamento",
  "3": "Divorcio",
  "4": "Concubinato",
  "5": "Despidos",
  "6": "Contratos",
  "7": "Manutenci\u00f3n",
  "8": "Penal",
  "9": "Otros",
};

const MENU_CASOS = `\u00bfCu\u00e1l es el motivo de tu consulta?

1\ufe0f\u20e3 Regularizaci\u00f3n de Predio
2\ufe0f\u20e3 Herencia y Testamento
3\ufe0f\u20e3 Divorcio
4\ufe0f\u20e3 Concubinato
5\ufe0f\u20e3 Despidos
6\ufe0f\u20e3 Contratos
7\ufe0f\u20e3 Manutenci\u00f3n
8\ufe0f\u20e3 Penal
9\ufe0f\u20e3 Otros

Responde con el n\u00famero de tu caso.`;

const VENTANAS = {
  "1": "8:00am - 12:00pm",
  "2": "12:00pm - 4:00pm",
  "3": "4:00pm - 8:00pm",
};

// Mensaje de confirmacion final al cliente
function mensajeConfirmacion(s) {
  return `\u2705 \u00a1Listo, ${s.nombre}!\n\n\ud83d\udccb Caso: ${s.caso}\n\ud83d\udccd Colonia: ${s.colonia}\n\ud83d\udcc5 Llamada: El abogado te contactar\u00e1 en la ventana de *${s.ventana}*\n\ud83d\udcde Al n\u00famero desde el que nos escribes\n\nTambi\u00e9n puede visitarnos *sin cita* ${ia.textoJueves()}, de 9am a 12pm en el *Centro Comunitario Camino Verde Ley Cort\u00e9z*, junto al Centro de Justicia para la Mujer.\n\n*S\u00edguenos en redes:*\n\ud83d\udcd8 Facebook: facebook.com/legal.caminoverde\n\ud83d\udcf8 Instagram: instagram.com/legal.caminoverde\n\nGracias por comunicarse al Despacho Jur\u00eddico Camino Verde.\nLe recordamos que la consulta no tiene costo. Usted ha dado el primer paso a su tranquilidad. El Lic. Sergio Hern\u00e1ndez se comunicar\u00e1 en el horario deseado. Que pase buen d\u00eda. \ud83c\udf3f\n\n_Despacho Jur\u00eddico Camino Verde - Hern\u00e1ndez y Asociados_`;
}

// Mensaje de notificacion al Lic. Sergio
function mensajeParaLic(s) {
  return `\ud83d\udccb *Nuevo prospecto registrado*\n\n\ud83d\udc64 Nombre: ${s.nombre}\n\ud83d\udcde Tel\u00e9fono: ${s.telefono}\n\ud83d\udccd Colonia: ${s.colonia}\n\u2696\ufe0f Caso: ${s.caso}\n\ud83d\udcdd Descripci\u00f3n: ${s.descripcion}\n\ud83d\udd50 Horario preferido: ${s.ventana}\n\n_Despacho Jur\u00eddico Camino Verde_`;
}

// Mensaje para usuarios que siguen escribiendo
const MENSAJE_REPETIR = `Visite nuestras redes como *@Legal.CaminoVerde* o www.LegalCaminoVerde.com`;

// Sesiones en memoria
const sesiones = {};

// Mensajes ya procesados (Meta puede entregar el mismo mensaje mas de una vez)
const procesados = new Map();
function yaProcesado(id) {
  if (!id) return false;
  if (procesados.has(id)) return true;
  procesados.set(id, Date.now());
  if (procesados.size > 2000) {
    const limite = Date.now() - 24 * 60 * 60 * 1000;
    for (const [k, t] of procesados) if (t < limite || procesados.size > 1500) procesados.delete(k);
  }
  return false;
}

// Detectar caso por palabras clave
function detectarCaso(texto) {
  const t = texto.toLowerCase();
  if (/terreno|predio|escritura|regulariz/.test(t))         return "1";
  if (/herencia|testamento|heredar|falleci/.test(t))        return "2";
  if (/divorcio|separa/.test(t))                            return "3";
  if (/concubinato|uni.n libre|pareja/.test(t))             return "4";
  if (/despido|trabajo|laboral|empresa|liquidaci/.test(t))  return "5";
  if (/contrato|renta|arrendamiento|inquilino/.test(t))     return "6";
  if (/manutenci|pensi.n|alimentaria|hijo/.test(t))         return "7";
  if (/penal|robo|delito|denuncia|detenido/.test(t))        return "8";
  return null;
}

// Google Sheets: guardar prospecto
async function guardarEnSheets(datos) {
  if (MODO_PRUEBA) { console.log("[PRUEBA] CRM: " + JSON.stringify(datos)); return; }
  try {
    const creds = JSON.parse(GOOGLE_CREDS);
    const auth = new google.auth.GoogleAuth({
      credentials: creds,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const sheets = google.sheets({ version: "v4", auth });
    const fecha = new Date().toLocaleString("es-MX", {
      timeZone: "America/Tijuana",
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: "Prospectos!A:N",
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [[
          fecha, datos.nombre, datos.telefono, datos.colonia,
          datos.caso, datos.descripcion, datos.ventana,
          "Nuevo", "", "", "", "", "", "Pendiente",
        ]],
      },
    });
    console.log("Prospecto guardado: " + datos.nombre);
  } catch (err) {
    console.error("Error guardando en Sheets: " + err.message);
  }
}

// Enviar mensaje de WhatsApp
async function enviar(para, texto) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log("[TEST] -> " + para + ": " + texto.substring(0,60));
    return;
  }
  try {
    await axios.post(
      "https://graph.facebook.com/v19.0/" + PHONE_NUMBER_ID + "/messages",
      {
        messaging_product: "whatsapp",
        to: para,
        type: "text",
        text: { body: texto },
      },
      {
        headers: {
          Authorization: "Bearer " + WHATSAPP_TOKEN,
          "Content-Type": "application/json",
        },
      }
    );
    console.log("Enviado a " + para);
  } catch (err) {
    console.error("Error al enviar: " + JSON.stringify(err.response && err.response.data));
  }
}

// Limpiar texto para variables de plantilla (Meta no acepta saltos de linea ni tabs)
function limpiarParam(t) {
  const v = String(t || "").replace(/[\n\r\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return (v || "-").substring(0, 900);
}

// Avisar al Lic. Sergio con plantilla aprobada (llega aunque no haya escrito en 24 h)
async function avisarLicenciado(s) {
  if (MODO_PRUEBA) { console.log("[PRUEBA] Aviso al licenciado: " + s.nombre + " / " + s.ventana); return; }
  if (!LIC_NUMERO) {
    console.error("Falta la variable LAWYER_PHONE: no se aviso al licenciado");
    return;
  }
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log("[TEST] Aviso al licenciado: " + s.nombre);
    return;
  }
  try {
    await axios.post(
      "https://graph.facebook.com/v19.0/" + PHONE_NUMBER_ID + "/messages",
      {
        messaging_product: "whatsapp",
        to: LIC_NUMERO,
        type: "template",
        template: {
          name: PLANTILLA_AVISO,
          language: { code: IDIOMA_PLANTILLA },
          components: [{
            type: "body",
            parameters: [s.nombre, s.telefono, s.colonia, s.caso, s.descripcion, s.ventana]
              .map(v => ({ type: "text", text: limpiarParam(v) })),
          }],
        },
      },
      { headers: { Authorization: "Bearer " + WHATSAPP_TOKEN, "Content-Type": "application/json" } }
    );
    console.log("Aviso (plantilla) enviado al licenciado: " + s.nombre);
  } catch (err) {
    console.error("Error en plantilla de aviso: " + JSON.stringify(err.response && err.response.data));
    // Respaldo: mensaje normal (solo llega si el licenciado escribio en las ultimas 24 h)
    await enviar(LIC_NUMERO, mensajeParaLic(s));
  }
}

// Logica principal del bot
async function procesarMensaje(telefono, texto, salida) {
  const msg = texto.trim();
  const responder = (t) => salida ? salida.push(t) : responder(t);

  if (!sesiones[telefono]) sesiones[telefono] = { paso: "bienvenida" };
  const s = sesiones[telefono];

  // Platica con Gemini (si hay llave). Si falla, sigue el flujo de menus.
  if (ia.activa() && s.modo !== "fijo") {
    try {
      if (s.paso === "completado") {
        s.extra = (s.extra || 0) + 1;
        if (s.extra > 5) return responder(MENSAJE_REPETIR);
      }
      const r = await ia.conversar(s, msg);
      for (const m of r.mensajes) await responder(m);
      if (r.cita && s.paso !== "completado") {
        s.paso = "completado";
        const c = Object.assign({ telefono }, r.cita);
        await guardarEnSheets(c);
        await responder(c.confirmacion);
        await avisarLicenciado(c);
      }
      return;
    } catch (err) {
      console.error("Error con Gemini, uso menus: " + err.message);
      s.modo = "fijo";
      if (s.paso !== "completado") s.paso = "bienvenida";
    }
  }

  // Conversacion terminada
  if (s.paso === "completado") {
    return responder(MENSAJE_REPETIR);
  }

  // Bienvenida
  if (s.paso === "bienvenida") {
    s.paso = "esperar_caso";
    return responder(
      "\u00a1Hola! \ud83d\udc4b Bienvenido al Despacho Jur\u00eddico Camino Verde.\n\nEstoy aqu\u00ed para ayudarte a agendar una llamada con el Lic. Sergio Hern\u00e1ndez. Solo necesito unos datos r\u00e1pidos.\n\n" + MENU_CASOS
    );
  }

  // Elegir caso
  if (s.paso === "esperar_caso") {
    if (CASOS[msg]) {
      s.caso = CASOS[msg];
      s.paso = "esperar_nombre";
      return responder("Perfecto \u2705 Tu caso es: *" + s.caso + "*.\n\n\u00bfMe puedes dar tu *nombre completo*, por favor?");
    }
    const detectado = detectarCaso(msg);
    if (detectado) {
      s.casoPropuesto = detectado;
      s.paso = "confirmar_caso";
      return responder("Entiendo tu situaci\u00f3n. \u00bfTu caso es sobre *" + CASOS[detectado] + "*?\n\nResponde *S\u00ed* para confirmar, o escribe el n\u00famero correcto:\n\n" + MENU_CASOS);
    }
    return responder("No entend\u00ed bien. Por favor escribe el *n\u00famero* que corresponde a tu caso:\n\n" + MENU_CASOS);
  }

  // Confirmar caso detectado
  if (s.paso === "confirmar_caso") {
    if (/^s[ii]$/i.test(msg)) {
      s.caso = CASOS[s.casoPropuesto];
      s.paso = "esperar_nombre";
      return responder("Perfecto \u2705 Tu caso es: *" + s.caso + "*.\n\n\u00bfMe puedes dar tu *nombre completo*, por favor?");
    }
    if (CASOS[msg]) {
      s.caso = CASOS[msg];
      s.paso = "esperar_nombre";
      return responder("Entendido \u2705 Tu caso es: *" + s.caso + "*.\n\n\u00bfMe puedes dar tu *nombre completo*, por favor?");
    }
    return responder("Por favor responde *S\u00ed* para confirmar, o escribe el n\u00famero de tu caso:\n\n" + MENU_CASOS);
  }

  // Nombre
  if (s.paso === "esperar_nombre") {
    if (msg.length < 3) return responder("Por favor escribe tu nombre completo para continuar.");
    s.nombre = msg;
    s.paso   = "esperar_colonia";
    return responder("Mucho gusto, *" + s.nombre + "* \ud83d\ude0a\n\n\u00bfEn qu\u00e9 *colonia o \u00e1rea* vives o tienes el problema?");
  }

  // Colonia
  if (s.paso === "esperar_colonia") {
    if (msg.length < 2) return responder("Por favor ind\u00edcame la colonia o \u00e1rea.");
    s.colonia = msg;
    s.paso    = "esperar_descripcion";
    return responder("Gracias \u2705\n\nCu\u00e9ntame brevemente tu situaci\u00f3n (en 2 o 3 oraciones). Esto es para que el abogado llegue preparado a la llamada.");
  }

  // Descripcion
  if (s.paso === "esperar_descripcion") {
    if (msg.length < 10) return responder("Por favor dame un poco m\u00e1s de detalle para que el abogado pueda ayudarte mejor.");
    s.descripcion = msg;
    s.paso        = "esperar_ventana";
    return responder("Anotado \ud83d\udcdd\n\n\u00bfEn qu\u00e9 horario prefieres que el abogado te llame?\n\n1\ufe0f\u20e3 8:00am - 12:00pm\n2\ufe0f\u20e3 12:00pm - 4:00pm\n3\ufe0f\u20e3 4:00pm - 8:00pm\n\nResponde con 1, 2 o 3.");
  }

  // Ventana horaria
  if (s.paso === "esperar_ventana") {
    if (!VENTANAS[msg]) return responder("Por favor responde con *1*, *2* o *3* para elegir tu horario.");
    s.ventana  = VENTANAS[msg];
    s.telefono = telefono;
    s.paso     = "completado";

    await guardarEnSheets(s);
    await responder(mensajeConfirmacion(s));
    await avisarLicenciado(s);
  }
}

// Webhook: verificacion de Meta
app.get("/webhook", (req, res) => {
  const mode      = req.query["hub.mode"];
  const token     = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("Webhook verificado por Meta");
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});

// Webhook: recibir mensajes
app.post("/webhook", async (req, res) => {
  res.sendStatus(200);
  try {
    const messages = req.body && req.body.entry && req.body.entry[0] &&
                     req.body.entry[0].changes && req.body.entry[0].changes[0] &&
                     req.body.entry[0].changes[0].value &&
                     req.body.entry[0].changes[0].value.messages;
    if (!messages || messages.length === 0) return;
    const msg      = messages[0];
    if (yaProcesado(msg.id)) {
      console.log("Mensaje duplicado ignorado: " + msg.id);
      return;
    }
    const telefono = msg.from;
    const texto    = msg.type === "text" ? msg.text.body : null;
    if (!texto) return;
    await procesarMensaje(telefono, texto);
  } catch (err) {
    console.error("Error procesando webhook: " + err.message);
  }
});

// Copia de prueba: chat en el navegador
const PAGINA_PRUEBA = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Prueba bot Camino Verde</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#efeae2;display:flex;flex-direction:column;height:100vh}header{background:#1f5135;color:#fff;padding:12px 16px;font-weight:600}header small{display:block;font-weight:400;opacity:.8}#c{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:6px}.m{max-width:80%;padding:8px 10px;border-radius:8px;white-space:pre-wrap;line-height:1.35;font-size:15px;box-shadow:0 1px 1px #0002}.yo{align-self:flex-end;background:#d9fdd3}.bot{align-self:flex-start;background:#fff}form{display:flex;gap:8px;padding:8px;background:#f0f0f0}input{flex:1;padding:10px;border-radius:20px;border:1px solid #ccc;font-size:15px}button{background:#1f5135;color:#fff;border:0;border-radius:20px;padding:0 16px}</style></head>
<body><header>Despacho Jurídico Camino Verde<small>Copia de prueba del bot</small></header><div id="c"></div><form id="f"><input id="t" autocomplete="off" placeholder="Escribe un mensaje"><button>Enviar</button></form>
<script>const q=new URLSearchParams(location.search),clave=q.get("clave"),tel="prueba-"+Math.random().toString(36).slice(2,8);const c=document.getElementById("c");function pon(t,k){const d=document.createElement("div");d.className="m "+k;d.textContent=t.replace(/[*]([^*]+)[*]/g,"$1").replace(/_([^_]+)_/g,"$1");c.appendChild(d);c.scrollTop=1e9}
let n=0;async function manda(t){pon(t,"yo");const r=await fetch("/prueba/mensaje",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({clave,telefono:q.get("varios")?tel+"-"+(n++):tel,texto:t})});const j=await r.json();(j.mensajes||[j.error||"Error"]).forEach(m=>pon(m,"bot"))}
document.getElementById("f").onsubmit=e=>{e.preventDefault();const i=document.getElementById("t");if(i.value.trim()){manda(i.value.trim());i.value=""}};if(q.get("m"))q.get("m").split("|").reduce((p,t)=>p.then(()=>manda(t)),Promise.resolve())</script></body></html>`;

if (MODO_PRUEBA && PRUEBA_CLAVE) {
  app.get("/prueba", (req, res) => {
    if (req.query.clave !== PRUEBA_CLAVE) return res.sendStatus(404);
    res.send(PAGINA_PRUEBA);
  });
  app.post("/prueba/mensaje", async (req, res) => {
    const b = req.body || {};
    if (b.clave !== PRUEBA_CLAVE || !b.texto) return res.sendStatus(404);
    const salida = [];
    await procesarMensaje(String(b.telefono || "prueba").substring(0, 40), String(b.texto).substring(0, 1000), salida);
    res.json({ mensajes: salida });
  });
}

// Health check
app.get("/", (req, res) => res.send("Bot Camino Verde activo"));

const port = process.env.PORT || 3000;
app.listen(port, "0.0.0.0", () => console.log("Bot corriendo en puerto " + port));
