"use strict";
/* Pócima — PWA instalable (GitHub Pages + Firebase, presupuesto cero).
   Sin datos precargados: todo entra tras iniciar sesión importando un
   respaldo o sincronizando Firestore privado, o creando cuentas a mano.
   Local primero: registrar/editar/borrar sin internet y sincronizar al
   volver la conexión, sin duplicar (clientRef + updatedAt por registro). */

/* ---------- Utilidades ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (cents, currency = "DOP") =>
  `${cents < 0 ? "−" : ""}${currency === "USD" ? "US$" : "RD$"}${(Math.abs(cents) / 100).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Acepta 1,000.50 y también 1.000,50 / 1000,50 sin descuadrar.
const toCents = (v) => {
  let t = String(v ?? "").trim().replace(/[^0-9.,-]/g, "");
  if (t.includes(",") && t.includes(".")) {
    t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  }
  return Math.round((parseFloat(t) || 0) * 100);
};
const toInput = (cents) => (cents / 100).toFixed(2);
const moneyValue = (cents) => (cents ? toInput(cents) : "");
const numValue = (n) => (n ? String(n) : "");
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
function conceptSimilar(a, b) {
  const ta = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const tb = new Set(norm(b).split(" ").filter((w) => w.length > 2));
  if (!ta.size || !tb.size) return false;
  let hit = 0;
  for (const w of ta) if (tb.has(w)) hit++;
  return hit / Math.min(ta.size, tb.size) >= 0.34;
}
function todayDO() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => parts.find((x) => x.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
const addDays = (date, days) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const isValidDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !Number.isNaN(new Date(`${d}T12:00:00Z`).getTime());
function shiftMonth(month, delta) {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 15);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const capFirst = (t) => t ? t[0].toUpperCase() + t.slice(1) : t;
const monthLabel = (m) => capFirst(new Date(`${m}-15T12:00:00`).toLocaleDateString("es-DO", { month: "long", year: "numeric" }));
const monthNameOnly = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("es-DO", { month: "long" });
const dateLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("es-DO", { day: "numeric", month: "short" });
const shortAccountName = (name) => String(name || "").replace(/ corriente$/i, "");
const TYPE_LABEL = {
  income: "Ingreso", expense: "Gasto", transfer: "Transferencia", card_payment: "Pago de tarjeta",
  loan_received: "Préstamo recibido", loan_payment: "Pago de préstamo", interest: "Interés",
  fee: "Comisión/cargo", cashback: "Cashback aplicado", cashback_pending: "Cashback pendiente",
  refund: "Devolución", reversal: "Reverso",
};
/* Devolución general (no solo Qik): el lector la reconoce en cualquier
   banco/tarjeta/cuenta por estas palabras, en PDF, imagen, captura o foto.
   Reverso es OTRO tipo: deshace un movimiento original concreto. */
const REFUND_RE = /(purchase returns?|payment return\s+prepaid|refund|devolucion|reembolso|credito (?:del )?comercio|merchant credit|return credit)/;
const isRefundConcept = (concept) => REFUND_RE.test(norm(concept));
const REVERSAL_RE = /(reverso|reversion|reversal|anulacion|cancelacion (?:de )?(?:cargo|transferencia|pago|compra)|(?:cargo|transferencia|pago|compra) anulad[oa]|anulado|anulada)/;
const isReversalConcept = (concept) => REVERSAL_RE.test(norm(concept));
const MOVEMENT_TYPES = Object.freeze(["income","expense","transfer","card_payment","loan_received","loan_payment","interest","fee","cashback","cashback_pending","refund","reversal"]);
const TYPE_ALIAS = { reembolso:"refund", refund_payment:"refund", ajuste:"fee", adjustment:"fee", prestamo:"loan_received", loan:"loan_received" };
const normalizeType = (t) => MOVEMENT_TYPES.includes(t) ? t : (TYPE_ALIAS[norm(t).replace(/ /g,"_")] || "expense");
const categoryKindForType = (t) => ["income","interest","cashback","cashback_pending","loan_received","refund"].includes(t) ? "income" : ["expense","fee","loan_payment"].includes(t) ? "expense" : null;
const KIND_LABEL = {
  cash: "Efectivo", savings: "Ahorro", checking: "Corriente", credit: "Tarjeta de crédito",
  investment: "Inversión", blocked: "Bloqueado",
};

/* Iconos exactos del espacio Muse (pocima-icons.js, 59 iconos).
   La PWA externa usa los mismos trazos y paleta, no iconos de línea. */
const ICON_ALIAS = {
  cauldron: "caldero", chest: "cofres", book: "libro", map: "mapa", treasure: "tesoro",
  sparkle: "destello", wand: "hechizo-lector", income: "ingreso", expense: "gasto",
  swap: "mover", potion: "pocion", dragon: "dragon", clock: "lo-que-viene",
  check: "confirmado", x: "cerrar", pencil: "editar", trash: "eliminar", plus: "anadir",
  chevL: "anterior", chevR: "siguiente", search: "buscar", filter: "filtrar", tag: "categoria",
  recurrent: "recurrente", card: "tarjeta", loan: "prestamo", target: "meta",
  shield: "garantia", download: "exportar", upload: "importar", undo: "deshacer",
  install: "instalar", alert: "aviso", pdf: "pdf", wallet: "efectivo", percent: "interes",
};
const icon = (name, size = 22) =>
  `<span class="icon icon-${name}" aria-hidden="true">${window.PocimaIcons.icon(ICON_ALIAS[name] || name, size)}</span>`;
function accountIcon(a) {
  return window.PocimaIcons.accountIconName(a.kind, a.name, a.currency);
}
function categoryIcon(c) {
  if (c?.iconManual && c?.icon && window.PocimaIcons.inner[c.icon]) return c.icon;
  return window.PocimaIcons.categoryIconName(c?.name, c?.kind);
}
const CATEGORY_COLORS = ["#8fe3bb","#f6c6d8","#f7c948","#a8dadc","#cdb4f6","#95d5b2","#ffd6a5","#e2e2e2"];
function categoryAutoColor(name,kind){const n=norm(name);if(/internet/.test(n)&&!/cel/.test(n))return"#a8dadc";if(/celular|cel\b|telefono/.test(n))return"#f6c6d8";if(/comision/.test(n))return"#ffe5a3";if(/mascota/.test(n))return"#ffd6a5";if(/bono/.test(n))return"#8fe3bb";if(/gasolina/.test(n))return"#f7c948";return kind==="income"?"#8fe3bb":"#95d5b2";}
function goalIcon(g) {
  return "meta";
}
function movementIcon(type) {
  if (type === "refund" || type === "reversal") return "swap";
  return window.PocimaIcons.movementIconName(type);
}

/* ---------- Datos locales ---------- */
const TABLES = ["accounts", "categories", "debts", "goals", "movements", "recurrents"];
const STATE_KEY = "pocima-estado-v1";
const QUEUE_KEY = "pocima-cola-v1";
const emptyTables = () => ({ accounts: [], categories: [], debts: [], goals: [], movements: [], recurrents: [] });

let tables = emptyTables();
let queue = []; // [{table, id, clientRef, queuedAt}] pendientes de subir a Firestore
let notice = "";
let noticeKind = "ok";
let noticeTimer = null;
let noticeQueue = [];
let noticeActive = null;
let syncNoticeWaiters = [];
let noticeSeq = 0;
let undoSnapshot = null;
let tab = "inicio";
let month = todayDO().slice(0, 7);
let sheetHtml = "";
let sheetFresh = false;
let libFilter = { query: "", type: "all", account: "all" };
let deferredInstall = null;
const foldState = (() => { try { return JSON.parse(localStorage.getItem("pocima-pliegues-v1") || "{}"); } catch { return {}; } })();
const foldOpen = (key, def = true) => foldState[key] ?? def;
const foldAttrs = (key, def = true) => `class="fold" data-fold="${key}" ${foldOpen(key, def) ? "open" : ""}`;

function loadLocal() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        for (const t of TABLES) tables[t] = Array.isArray(parsed[t]) ? parsed[t] : [];
      }
    }
  } catch { /* almacenamiento no disponible: se sigue en memoria */ }
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    queue = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(queue)) queue = [];
  } catch { queue = []; }
  for (const m of tables.movements) { m.type = normalizeType(m.type); }
  cleanupOrphanMovements();
  migrateRefunds();
  dedupeCategories();
}
function cleanupOrphanMovements() {
  const live = new Set(tables.accounts.filter((a) => !a._del).map((a) => a.id));
  let changed = 0;
  for (const m of tables.movements) {
    if (m._del) continue;
    const badSrc = m.accountId != null && !live.has(m.accountId);
    const badDst = m.toAccountId != null && !live.has(m.toAccountId);
    if (badSrc || badDst) { m._del = 1; m.deletedAt = new Date().toISOString(); markChanged("movements", m); changed++; }
  }
  for (const r of tables.recurrents) {
    if (!r._del && ((r.accountId != null && !live.has(r.accountId)) || (r.toAccountId != null && !live.has(r.toAccountId)))) {
      r._del = 1; r.deletedAt = new Date().toISOString(); markChanged("recurrents", r); changed++;
    }
  }
  const liveCats=new Set(tables.categories.filter(x=>!x._del).map(x=>x.id));
  const liveDebts=new Set(tables.debts.filter(x=>!x._del).map(x=>x.id));
  const liveGoals=new Set(tables.goals.filter(x=>!x._del).map(x=>x.id));
  for(const table of ["movements","recurrents"]) for(const r of tables[table]){ if(r._del)continue; let dirty=false;
    if(r.categoryId!=null&&!liveCats.has(r.categoryId)){r.categoryId=null;dirty=true;}
    if(r.debtId!=null&&!liveDebts.has(r.debtId)){r.debtId=null;dirty=true;}
    if(r.goalId!=null&&!liveGoals.has(r.goalId)){r.goalId=null;dirty=true;}
    if(dirty){markChanged(table,r);changed++;}
  }
  for(const g of tables.goals) if(!g._del&&g.accountId!=null&&!live.has(g.accountId)){g.accountId=null;markChanged("goals",g);changed++;}
  return changed;
}
/* Migra devoluciones/reversos viejos mal clasificados (ej. "Purchase
   Returns" como Pago de tarjeta) a su tipo, sin cambiar monto, fecha ni
   affectsBalance: si era historial, ningún saldo de hoy se mueve; si
   afectaba, el efecto en la tarjeta es el mismo (-deuda). Un reverso de
   compra/cargo que estaba como Devolución pasa a Reverso con el mismo
   efecto (vuelve a la cuenta/tarjeta); sin original enlazado conocido.
   Idempotente. */
/* Original probable de una devolución: mismo cuenta, gasto/cargo cercano
   en fecha/monto y concepto/código parecido. Solo enlaza con señal clara;
   sirve para heredar histórico sin inventar. */
function findRefundOriginal(refund, pool = tables.movements) {
  const linkedId = refund.linkedMovementId ?? refund.originalMovementId ?? null;
  if (linkedId != null) {
    return pool.find((m) => !m._del && m.id === Number(linkedId) && m.id !== refund.id) || null;
  }
  const accId = refund.accountId ?? refund.toAccountId ?? null;
  const tokens = new Set(norm(refund.concept).split(" ").filter((w) =>
    w.length > 2 && !["purchase","return","returns","refund","devolucion","reembolso","credito","comercio","merchant"].includes(w)));
  let best = null, bestScore = 0;
  for (const m of pool) {
    if (m._del || m.id === refund.id || !["expense","fee"].includes(m.type)) continue;
    if (accId != null && m.accountId !== accId && m.toAccountId !== accId) continue;
    if ((m.currency || "DOP") !== (refund.currency || "DOP")) continue;
    const dayDiff = daysBetween(m.date, refund.date);
    if (dayDiff < -7 || dayDiff > 365) continue;
    const amountDiff = Math.abs((m.amountCents || 0) - (refund.amountCents || 0));
    if (amountDiff > Math.max(5000, (refund.amountCents || 0) * 0.5)) continue;
    const mTokens = new Set(norm(m.concept).split(" ").filter((w) => w.length > 2));
    let hits = 0;
    for (const w of tokens) if (mTokens.has(w)) hits++;
    const codeHit = [...tokens].some((w) => /\d/.test(w) && mTokens.has(w));
    if (!codeHit && hits < 1) continue;
    const score = hits * 100 + (codeHit ? 100 : 0) - Math.min(90, amountDiff / 100) - Math.min(50, Math.abs(dayDiff) / 7);
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return bestScore >= 80 ? best : null;
}
function inheritHistoricalFromOriginal(m, original) {
  if (!original || original.affectsBalance || !m.affectsBalance) return false;
  m.affectsBalance = 0;
  return true;
}
function migrateRefunds() {
  let changed = 0;
  // Ya clasificados: si el original es histórico, devolución/reverso
  // también. Así Entró/Salió (solo no históricos) no queda negativo y
  // ningún saldo de hoy se mueve por un hecho ya reflejado en apertura.
  for (const m of tables.movements) {
    if (m._del || !["refund", "reversal"].includes(m.type)) continue;
    const original = m.type === "refund" ? findRefundOriginal(m)
      : tables.movements.find((x) => !x._del && x.id === Number(m.linkedMovementId ?? m.originalMovementId));
    if (original && m.type === "refund" && (m.linkedMovementId ?? m.originalMovementId) == null) {
      m.linkedMovementId = original.id;
      m.originalMovementId = original.id;
      m.originalType = original.type;
      markChanged("movements", m);
      changed++;
    }
    if (inheritHistoricalFromOriginal(m, original)) {
      markChanged("movements", m);
      changed++;
    }
  }
  for (const m of tables.movements) {
    if (m._del || m.type === "reversal") continue;
    const reversalConcept = isReversalConcept(m.concept);
    if (reversalConcept && m.type === "refund") {
      m.type = "reversal";
      m.linkedMovementId = m.linkedMovementId ?? null;
      m.originalMovementId = m.originalMovementId ?? m.linkedMovementId;
      m.originalType = m.originalType || "";
      m.commissionReversedCents = m.commissionReversedCents || 0;
      m.commissionCents = 0;
      markChanged("movements", m);
      changed++;
      continue;
    }
    if (m.type === "refund") continue;
    if (!["card_payment", "income", "cashback"].includes(m.type)) continue;
    // Reverso de pago/transferencia como pago NO se migra a ciegas: su
    // efecto es el contrario y necesita el original (lector/manual).
    if (reversalConcept && !/(compra|cargo)/.test(norm(m.concept))) continue;
    if (!reversalConcept && !isRefundConcept(m.concept)) continue;
    const dest = tables.accounts.find((a) => a.id === m.toAccountId && !a._del);
    const src = tables.accounts.find((a) => a.id === m.accountId && !a._del);
    // La devolución entra a la tarjeta/cuenta destino si venía como pago,
    // o a su propia cuenta si venía como ingreso.
    const target = (m.type === "card_payment" && dest) ? dest : (src || dest);
    if (!target) continue;
    m.type = reversalConcept ? "reversal" : "refund";
    m.accountId = target.id;
    m.toAccountId = null;
    m.commissionCents = 0;
    if (reversalConcept) {
      m.linkedMovementId = m.linkedMovementId ?? null;
      m.originalMovementId = m.originalMovementId ?? m.linkedMovementId;
      m.originalType = m.originalType || "";
      m.commissionReversedCents = m.commissionReversedCents || 0;
      // Categoría del original o Sin categoría: sin original, no se inventa.
      const cat0 = tables.categories.find((c) => c.id === m.categoryId && !c._del);
      if (!cat0) m.categoryId = null;
    } else {
      const wanted = suggestCategoryName(m.concept, "refund", "credit");
      const found = wanted ? tables.categories.find((c) => !c._del && norm(c.name) === norm(wanted)) : null;
      if (found) m.categoryId = found.id;
      else if (m.type === "refund") m.categoryId = null;
    }
    markChanged("movements", m);
    changed++;
  }
  return changed;
}
function saveLocal() {
  let ok = true;
  try { localStorage.setItem(STATE_KEY, JSON.stringify(tables)); } catch { ok = false; }
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { ok = false; }
  if (!ok && typeof setNotice === "function") setNotice("No cupo guardar en el teléfono. Exporta un respaldo.", "err");
  void idbSave();
  return ok;
}
/* Cola offline persistente en IndexedDB: si la app se cierra a mitad,
   al volver reanuda la cola. localStorage es la copia síncrona para
   abrir en frío sin esperar; IndexedDB manda al fusionar al arrancar. */
let idbPromise = null;
function idbOpen() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("pocima-db", 1);
      req.onupgradeneeded = () => { req.result.createObjectStore("kv"); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return idbPromise;
}
async function idbSave() {
  const db = await idbOpen();
  if (!db) return;
  try {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(JSON.stringify(queue), "queue");
    tx.objectStore("kv").put(JSON.stringify(tables), "state");
  } catch { /* sin IndexedDB: queda localStorage */ }
}
async function idbLoadQueue() {
  const db = await idbOpen();
  if (!db) return;
  try {
    const raw = await new Promise((resolve) => {
      const req = db.transaction("kv", "readonly").objectStore("kv").get("queue");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (!raw) return;
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored)) return;
    // Fusiona: por registro gana la operación de mayor versión.
    const byKey = new Map(queue.map((q) => [`${q.table}:${q.id}`, q]));
    const uid = (typeof FB !== "undefined" && FB.user?.uid) || localOwner() || "";
    for (const op of stored) {
      if (op.ownerUid && uid && op.ownerUid !== uid) continue; // cola de otra cuenta nunca se mezcla
      const key = `${op.table}:${op.id}`;
      const current = byKey.get(key);
      if (!current || (op.version || 0) > (current.version || 0)) byKey.set(key, op);
    }
    queue = [...byKey.values()];
    saveLocal();
    renderSyncStatus();
    scheduleSync();
  } catch { /* cola ilegible: se sigue con la de localStorage */ }
}
const nowMs = () => Date.now();
/* Versión incremental + updatedAt por registro: en conflicto gana el
   cambio más reciente; una sesión vieja nunca sobrescribe uno nuevo. */
function touch(row) {
  row._v = (row._v || 0) + 1;
  row._u = nowMs();
  if (row._del) { if (!row.deletedAt) row.deletedAt = new Date().toISOString(); }
  else row.deletedAt = null;
  return row;
}
const isNewerRecord = (a, b) =>
  (a?._u || 0) > (b?._u || 0) ||
  ((a?._u || 0) === (b?._u || 0) && (a?._v || 0) > (b?._v || 0));
function enqueue(table, id, clientRef, extra = {}) {
  const row = table === "meta" ? null : tables[table]?.find((r) => r.id === id);
  const version = extra.version ?? row?._v ?? 0;
  // Una sola operación pendiente por registro: la de mayor versión.
  queue = queue.filter((q) => !(q.table === table && q.id === id));
  queue.push({
    opId: `${table}:${id}:${version}`, table, id, version,
    updatedAt: row?._u ?? nowMs(), clientRef: clientRef || "",
    queuedAt: new Date().toISOString(), attempts: 0, state: "pending", lastError: "",
    ownerUid: (typeof FB !== "undefined" && FB.user?.uid) || (typeof localOwner === "function" ? localOwner() : "") || "", ...extra,
  });
}
function markChanged(table, row) {
  touch(row);
  enqueue(table, row.id, row.bankRef && row.bankRef.startsWith("client:") ? row.bankRef.slice(7) : "");
  saveLocal();
  scheduleSync();
}
const visible = (table) => tables[table].filter((r) => !r._del);
function sortedVisible() {
  const by = (arr, fn) => [...arr].sort(fn);
  return {
    accounts: by(visible("accounts"), (a, b) => (a.sort - b.sort) || (a.id - b.id)),
    categories: by(visible("categories"), (a, b) => (a.sort - b.sort) || (a.id - b.id)),
    debts: by(visible("debts"), (a, b) => (a.sort - b.sort) || (a.id - b.id)),
    goals: by(visible("goals"), (a, b) => (a.sort - b.sort) || (a.id - b.id)),
    movements: by(visible("movements"), (a, b) => b.date.localeCompare(a.date) || (b.id - a.id)),
    recurrents: by(visible("recurrents"), (a, b) => a.nextDate.localeCompare(b.nextDate) || (a.sort - b.sort)),
  };
}
let lastGeneratedId = 0;
function nextId(table) {
  const maxExisting = tables[table].reduce((max, r) => Math.max(max, r.id || 0), 0);
  // Único entre equipos offline: marca de tiempo + azar, nunca max+1 a secas.
  const candidate = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  lastGeneratedId = Math.max(candidate, maxExisting + 1, lastGeneratedId + 1);
  return lastGeneratedId;
}
/* Categorías duplicadas (plantilla + creadas/importadas/sincronizadas):
   una sola por nombre+tipo. Fusiona sin perder movimientos ni límite:
   conserva el mayor límite y remapea movimientos/recurrentes. */
function dedupeCategories({ enqueueChanges = true } = {}) {
  const groups = new Map();
  for (const c of tables.categories.filter((x) => !x._del)) {
    const alias = norm(c.name).startsWith("cashback") ? "cashback recompensas"
      : ["comision", "comisiones"].includes(norm(c.name)) ? "comisiones"
      : ["ocio viajes", "ocio y viajes"].includes(norm(c.name)) ? "ocio viajes" : norm(c.name);
    const key = `${alias}|${c.kind || ""}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.sort ?? 99) - (b.sort ?? 99) || a.id - b.id);
    const keep = list[0];
    const bestBudget = Math.max(...list.map((c) => c.budgetCents || 0));
    if ((keep.budgetCents || 0) !== bestBudget) {
      keep.budgetCents = bestBudget;
      if (enqueueChanges) markChanged("categories", keep); else touch(keep);
    }
    for (const dup of list.slice(1)) {
      for (const table of ["movements", "recurrents"]) {
        for (const row of tables[table]) {
          if (!row._del && row.categoryId === dup.id) {
            row.categoryId = keep.id;
            if (enqueueChanges) markChanged(table, row); else touch(row);
          }
        }
      }
      dup._del = 1;
      dup.deletedAt = new Date().toISOString();
      if (enqueueChanges) markChanged("categories", dup); else touch(dup);
      merged++;
    }
  }
  if (merged) saveLocal();
  return merged;
}
function snapshotForUndo() {
  undoSnapshot = JSON.stringify(tables);
}
function doUndo(snapshot = undoSnapshot) {
  if (!snapshot) return;
  const snapshotData = JSON.parse(snapshot);
  undoSnapshot = null;
  // Deshacer seguro: restaura SOLO los registros que cambiaron, con el
  // mismo id y versión+1 (tombstone limpio), sin duplicar ni resubir todo.
  const strip = (r) => {
    if (!r) return "";
    const { _u, _v, _serverAt, ...rest } = r;
    return JSON.stringify(rest);
  };
  for (const table of TABLES) {
    const snapById = new Map((snapshotData[table] || []).map((r) => [r.id, r]));
    for (const snapRow of snapshotData[table] || []) {
      const current = tables[table].find((r) => r.id === snapRow.id);
      if (!current) {
        const restored = { ...snapRow, _v: (snapRow._v || 0) + 1, _u: nowMs(),
          deletedAt: snapRow._del ? (snapRow.deletedAt || new Date().toISOString()) : null };
        tables[table].push(restored);
        enqueue(table, restored.id);
      } else if (strip(current) !== strip(snapRow)) {
        const version = Math.max(current._v || 0, snapRow._v || 0) + 1;
        for (const k of Object.keys(current)) if (!(k in snapRow)) delete current[k];
        Object.assign(current, snapRow, { _v: version, _u: nowMs(),
          deletedAt: snapRow._del ? (snapRow.deletedAt || new Date().toISOString()) : null });
        enqueue(table, current.id);
      }
    }
    for (const current of tables[table]) {
      if (!snapById.has(current.id) && !current._del) {
        current._del = 1;
        current.deletedAt = new Date().toISOString();
        touch(current);
        enqueue(table, current.id);
      }
    }
  }
  saveLocal();
  announceChange({ count: Math.max(1, queue.length), unit: "cambio", done: "Restaurado.", doneKey: "restaurado" });
  render();
}
/* Avisos: UNA sola cola, arriba fija en la pantalla (viewport), ancho
   según el texto y 3 segundos cada uno. Nunca dos a la vez ni uno
   detrás de otro: el de sincronización y el de registro van en orden
   por esta misma cola. El aviso vive fuera de #app para verse también
   escribiendo en un formulario, sin re-renderizar ni tapar controles
   (pointer-events solo en sus botones). */
const NOTICE_MS = 3000;
const NOTICE_ACTION_MS = 10000; // Deshacer/Reintentar: tiempo real para tocar
function renderNotice() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return;
  let el = document.querySelector("#pocima-notice");
  if (!noticeActive) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "pocima-notice";
    document.body.appendChild(el);
  }
  el.setAttribute("role", "status");
  el.className = `banner pocima-notice ${noticeActive.kind}`;
  const iconName = noticeActive.kind === "ok" ? "check" : noticeActive.kind === "warn" ? "clock" : "alert";
  el.innerHTML = `<span>${icon(iconName, 18)} ${esc(noticeActive.msg)}</span>
    <span class="actions">${noticeActive.undoSnapshot ? `<button type="button" data-action="undo">${icon("undo", 16)} Deshacer</button>` : ""}
    ${noticeActive.retry ? `<button type="button" data-action="sync-now">Reintentar</button>` : ""}
    <button type="button" aria-label="Quitar aviso" data-action="dismiss-notice">${icon("x", 16)}</button></span>`;
}
function pumpNotices() {
  if (noticeActive || !noticeQueue.length) { renderNotice(); return; }
  noticeActive = noticeQueue.shift();
  notice = noticeActive.msg;
  noticeKind = noticeActive.kind;
  renderNotice();
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => finishNotice(), noticeActive.duration || NOTICE_MS);
}
function finishNotice({ keepUndo = false } = {}) {
  if (!noticeActive) return;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
  if (!keepUndo && noticeActive.undoSnapshot && undoSnapshot === noticeActive.undoSnapshot) undoSnapshot = null;
  noticeActive = null;
  notice = "";
  pumpNotices();
}
function clearFundsNotice() {
  noticeQueue = noticeQueue.filter((n) => !/no alcanza:/.test(n.msg));
  if (noticeActive && /no alcanza:/.test(noticeActive.msg)) finishNotice();
  else renderNotice();
}
function setNotice(msg, kind = "ok", opts = {}) {
  if (!msg) return null;
  // Sin duplicados: mismo texto ya visible o en cola no se repite.
  if (!opts.key && (noticeActive?.msg === msg || noticeQueue.some((n) => n.msg === msg))) return null;
  if (opts.key) {
    const queued = noticeQueue.find((n) => n.key === opts.key);
    if (queued) { queued.msg = msg; queued.kind = kind; return queued; }
    if (noticeActive?.key === opts.key) {
      noticeActive.msg = msg; noticeActive.kind = kind; notice = msg; noticeKind = kind;
      if (opts.undo || opts.undoSnapshot) noticeActive.undoSnapshot = opts.undoSnapshot ?? undoSnapshot;
      if (opts.retry) noticeActive.retry = true;
      if (noticeActive.undoSnapshot || noticeActive.retry) noticeActive.duration = NOTICE_ACTION_MS;
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => finishNotice(), noticeActive.duration || NOTICE_MS);
      renderNotice();
      return noticeActive;
    }
  }
  const item = { id: ++noticeSeq, msg, kind, key: opts.key || "",
    undoSnapshot: opts.undoSnapshot ?? (opts.undo ? undoSnapshot : null),
    retry: Boolean(opts.retry),
    duration: opts.duration || (opts.undo || opts.undoSnapshot || opts.retry ? NOTICE_ACTION_MS : NOTICE_MS) };
  noticeQueue.push(item);
  pumpNotices();
  return item;
}
const pluralUnit = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"}`;
/* Cambio ya guardado en el teléfono: primero "Sincronizando X …" y,
   solo cuando la sincronización termina bien, el aviso de registro.
   Varios registros del mismo tipo se agrupan (PDF de 16 = 2 avisos). */
function announceChange({ count = 1, unit = "cambio", done, doneKey = "", kind = "ok", undo = false } = {}) {
  const doneMsg = typeof done === "function" ? done : () => done || "Registrado.";
  const key = doneKey || `${unit}:${doneMsg(count)}`;
  let waiter = syncNoticeWaiters.find((w) => w.key === key && w.doneMsg(w.count) === doneMsg(count));
  if (waiter) {
    waiter.count += count;
    for (const op of queue) waiter.opIds.add(op.opId);
    if (undo) waiter.undoSnapshot = undoSnapshot;
  } else {
    waiter = { id: ++noticeSeq, key, count, unit, doneMsg, kind,
      undoSnapshot: undo ? undoSnapshot : null,
      opIds: new Set(queue.map((q) => q.opId)), syncNoticeShown: false, pendingShown: false };
    syncNoticeWaiters.push(waiter);
  }
  if (!FB.adapter) {
    syncNoticeWaiters = syncNoticeWaiters.filter((w) => w !== waiter);
    setNotice(doneMsg(waiter.count), kind, { undoSnapshot: waiter.undoSnapshot });
    return waiter;
  }
  if (!navigator.onLine && !FB.adapter.allowOfflineTest) {
    if (!waiter.pendingShown) {
      waiter.pendingShown = true;
      setNotice(`${pluralUnit(waiter.count, unit)} guardado${waiter.count === 1 ? "" : "s"} · pendiente de sincronizar.`, "warn",
        { key: "pending:all", undoSnapshot: waiter.undoSnapshot });
    } else {
      setNotice(`${pluralUnit(waiter.count, unit)} guardado${waiter.count === 1 ? "" : "s"} · pendiente de sincronizar.`, "warn",
        { key: "pending:all", undoSnapshot: waiter.undoSnapshot });
    }
    return waiter;
  }
  waiter.syncNoticeShown = true;
  setNotice(`Sincronizando ${pluralUnit(Math.max(queue.length, waiter.count), "cambio")}…`, "warn", { key: "sync:all", undoSnapshot: waiter.undoSnapshot });
  scheduleSync();
  return waiter;
}
function clearWaiterNotices(waiters) {
  const keys = new Set(["sync:all", "pending:all", ...waiters.flatMap((w) => [`sync:${w.id}`, `pending:${w.id}`])]);
  noticeQueue = noticeQueue.filter((n) => !keys.has(n.key));
  if (noticeActive && keys.has(noticeActive.key)) finishNotice({ keepUndo: true });
}
function settleSyncWaiters(status) {
  if (!syncNoticeWaiters.length) return;
  if (status === "error") {
    const waiters = syncNoticeWaiters;
    syncNoticeWaiters = [];
    clearWaiterNotices(waiters);
    const byUnit = new Map();
    for (const w of waiters) byUnit.set(w.unit, (byUnit.get(w.unit) || 0) + w.count);
    const detail = [...byUnit].map(([unit, count]) => pluralUnit(count, unit)).join(", ");
    const total = waiters.reduce((sum, w) => sum + w.count, 0);
    const undoSnap = [...waiters].reverse().find((w) => w.undoSnapshot)?.undoSnapshot || null;
    if (undoSnap) undoSnapshot = undoSnap;
    setNotice(`No se pudo sincronizar · ${detail} guardado${total === 1 ? "" : "s"} en el teléfono.`, "err", { retry: true, undoSnapshot: undoSnap });
    return;
  }
  if (status === "offline") {
    for (const w of syncNoticeWaiters) {
      if (!w.pendingShown) {
        w.pendingShown = true;
        setNotice(`${pluralUnit(w.count, w.unit)} guardado${w.count === 1 ? "" : "s"} · pendiente de sincronizar.`, "warn",
          { key: "pending:all", undoSnapshot: w.undoSnapshot });
      }
    }
    return;
  }
  const queuedIds = new Set(queue.map((q) => q.opId));
  const ready = syncNoticeWaiters.filter((w) => !w.opIds.size || [...w.opIds].every((id) => !queuedIds.has(id)));
  syncNoticeWaiters = syncNoticeWaiters.filter((w) => !ready.includes(w));
  clearWaiterNotices(ready);
  for (const w of ready) {
    if (w.undoSnapshot) undoSnapshot = w.undoSnapshot;
    setNotice(w.doneMsg(w.count), w.kind, { undoSnapshot: w.undoSnapshot });
  }
}

/* ---------- Cálculos (mismas reglas que la app de Muse) ---------- */
/* Reverso: amountCents = total que vuelve (o que sale si revierte un
   ingreso); commissionReversedCents = porción de ese total que es
   comisión devuelta, SOLO si el documento/manual lo dice. Principal =
   total − comisión devuelta. Comisión sola: total = comisión devuelta,
   principal 0. Nunca se inventa comisión en tercero. */
function reversalPrincipalCents(m) {
  return Math.max(0, (m.amountCents || 0) - (m.commissionReversedCents || 0));
}
function isReversalCreditBack(m) {
  // Revierte gasto/cargo/transferencia/pago (o desconocido): vuelve.
  // Revierte ingreso/interés/préstamo recibido/cashback/devolución: sale.
  return !["income", "interest", "loan_received", "cashback", "refund"].includes(m.originalType || "");
}
function reversalIsThirdParty(m) {
  return (m.originalType || "") === "transfer" && !m.toAccountId && !m.goalId;
}
/* Cuánto compensa en Salió (positivo = resta de Salió). Pago de tarjeta,
   pago de préstamo y mover entre cuentas no eran Salió: solo su comisión. */
function reversalExpenseCompensationCents(m) {
  const t = m.originalType || "";
  if (t === "refund") return -(m.amountCents || 0); // deshace la compensación
  if (["income", "interest", "loan_received", "cashback"].includes(t)) return 0;
  if (t === "card_payment" || t === "loan_payment") return m.commissionReversedCents || 0;
  if (t === "transfer") return reversalIsThirdParty(m) ? (m.amountCents || 0) : (m.commissionReversedCents || 0);
  return m.amountCents || 0; // gasto, comisión/cargo o desconocido
}
function reversalIncomeCompensationCents(m) {
  return ["income", "interest"].includes(m.originalType || "") ? (m.amountCents || 0) : 0;
}
/* Neto del día en el Libro: el contrario del aporte del original. */
function reversalDailyNetCents(m) {
  const t = m.originalType || "";
  if (["income", "interest", "loan_received", "cashback", "refund"].includes(t)) return -(m.amountCents || 0);
  if (t === "card_payment") return m.commissionReversedCents || 0;
  if (t === "transfer" && !reversalIsThirdParty(m)) return m.commissionReversedCents || 0;
  return m.amountCents || 0;
}
function reversalDirectionForAccount(m, accId) {
  const t = m.originalType || "";
  if (["transfer", "card_payment", "loan_payment"].includes(t)) {
    if (m.accountId === accId) return "credit"; // vuelve al origen
    if (m.toAccountId === accId) return "debit"; // sale del destino / sube deuda
    return null;
  }
  if (m.accountId !== accId) return null;
  return isReversalCreditBack(m) ? "credit" : "debit";
}
/* Tope: un original no se revierte por encima de principal + comisión.
   Lanza si se pasa; el llamador decide si es Revisar o error duro. */
function reversalCapError(original, amountCents, commissionReversedCents, excludeId) {
  if (!original) return "";
  const commRev = commissionReversedCents || 0;
  const principal = Math.max(0, (amountCents || 0) - commRev);
  let usedPrincipal = 0, usedComm = 0;
  for (const m of visible("movements")) {
    if (m.type !== "reversal" || m.id === excludeId) continue;
    if ((m.linkedMovementId ?? m.originalMovementId) !== original.id) continue;
    usedPrincipal += reversalPrincipalCents(m);
    usedComm += m.commissionReversedCents || 0;
  }
  if (original.type === "fee") {
    // El original ES la comisión: todo el reverso es comisión devuelta.
    if (usedComm + usedPrincipal + amountCents > original.amountCents) {
      return "Ese cargo ya se revirtió por completo.";
    }
    return "";
  }
  if (usedPrincipal + principal > original.amountCents) {
    return "Ese original ya se revirtió por su monto.";
  }
  if (usedComm + commRev > (original.commissionCents || 0)) {
    return "Esa comisión ya se revirtió o el original no tenía comisión.";
  }
  return "";
}
function movementEffect(acc, m) {
  if (!m.affectsBalance || m.type === "cashback_pending" || m.currency !== acc.currency) return 0;
  const isSrc = m.accountId === acc.id;
  const isDst = m.toAccountId === acc.id;
  if (!isSrc && !isDst) return 0;
  const credit = acc.kind === "credit";
  switch (m.type) {
    case "income": case "interest": case "loan_received":
      return isSrc ? (credit ? -m.amountCents : m.amountCents) : 0;
    case "expense": case "fee": case "loan_payment":
      return isSrc ? (credit ? m.amountCents + m.commissionCents : -(m.amountCents + m.commissionCents)) : 0;
    case "transfer": case "card_payment": {
      let delta = 0;
      if (isSrc) delta += credit ? m.amountCents + m.commissionCents : -(m.amountCents + m.commissionCents);
      if (isDst) delta += credit ? -m.amountCents : m.amountCents;
      return delta;
    }
    case "cashback": case "refund":
      // Devolución: en tarjeta baja deuda (y sube disponible); en cuenta
      // o efectivo entra a esa cuenta. Nunca es ingreso ordinario.
      return isSrc ? (credit ? -m.amountCents : m.amountCents) : 0;
    case "reversal": {
      // Deshace SOLO lo revertido, sin incoherencia:
      // - compra/gasto tarjeta: baja deuda; gasto cuenta: entra.
      // - transferencia tercero: principal (+comisión solo si se
      //   devolvió) vuelve al origen; sin comisión inventada.
      // - pago tarjeta/préstamo o mover: vuelve al origen y el destino
      //   pierde solo el principal (la comisión nunca entró ahí).
      // - comisión sola: principal 0, entra/baja deuda solo la comisión.
      const total = m.amountCents || 0;
      const principal = reversalPrincipalCents(m);
      const t = m.originalType || "";
      if (["transfer", "card_payment", "loan_payment"].includes(t)) {
        let delta = 0;
        if (isSrc) delta += credit ? -total : total;
        if (isDst) delta += credit ? principal : -principal;
        return delta;
      }
      if (!isSrc) return 0;
      const back = isReversalCreditBack(m);
      return credit ? (back ? -total : total) : (back ? total : -total);
    }
    default: return 0;
  }
}
const accountBalance = (acc, movs, asOf = todayDO()) => acc.openingCents + movs.filter((m) => !m.date || m.date <= asOf).reduce((s, m) => s + movementEffect(acc, m), 0);

/* Comisión solo donde el banco la cobra; DGII solo interés bancario no-AFI. */
function commissionApplies(type) {
  return ["transfer", "card_payment", "loan_payment"].includes(type);
}
function isAfiAccount(a) {
  return Boolean(a && /afi/i.test(`${a.name || ""} ${a.bank || ""}`));
}
function isBankInterestAccount(a) {
  return Boolean(a && ["savings", "checking", "investment"].includes(a.kind) && !isAfiAccount(a));
}
function accountTaxBps(a) {
  if (!isBankInterestAccount(a)) return 0;
  return a.taxBps == null ? 1000 : a.taxBps;
}
function interestBreakdown(grossCents, taxBps) {
  const taxCents = Math.round(grossCents * ((taxBps || 0) / 10000));
  return { grossCents, taxCents, netCents: grossCents - taxCents };
}
function isThirdPartyTransfer(x) {
  return Boolean(x && x.type === "transfer" && !x.toAccountId && !x.goalId);
}
/* Recurrente: si la comisión guardada era la automática del monto base,
   escala con la ocurrencia; si era manual (distinta), se respeta fija. */
function recurrentCommissionCents(r, amountCents = r.amountCents, src, dst) {
  if (!commissionApplies(r.type)) return 0;
  let sAcc = src, dAcc = dst;
  if (src instanceof Map) { sAcc = src.get(r.accountId); dAcc = src.get(r.toAccountId); }
  if (!sAcc) return r.commissionCents || 0;
  if ((r.commissionCents || 0) !== suggestedCommission(r.type, r.amountCents, sAcc, dAcc)) {
    return r.commissionCents || 0;
  }
  return suggestedCommission(r.type, amountCents, sAcc, dAcc);
}
function recurrentTotalCents(r, amountCents = r.amountCents, src, dst) {
  return amountCents + recurrentCommissionCents(r, amountCents, src, dst);
}

/* Mover entre cuentas propias no resta líquido; solo su comisión. */
function recurrentLiquidImpactCents(r, accountsById, amountCents = r.amountCents) {
  if (!r.active || r.type === "income") return 0;
  const src = r.accountId != null ? accountsById.get(r.accountId) : undefined;
  const dst = r.toAccountId != null ? accountsById.get(r.toAccountId) : undefined;
  if ((src && src.currency !== "DOP") || (dst && dst.currency !== "DOP")) return 0;
  const isLiquid = (a) => a != null && (a.kind === "cash" || a.kind === "savings" || a.kind === "checking");
  let delta = 0;
  if (isLiquid(src)) delta -= amountCents + recurrentCommissionCents(r, amountCents, src, dst);
  if ((r.type === "transfer" || r.type === "card_payment") && isLiquid(dst)) delta += amountCents;
  return Math.max(0, -delta);
}
/* Primera ocurrencia dentro del mes visto, desde la próxima fecha.
   Mensual/cada 2 meses/anual por calendario con día ancla (Claro no se desplaza). */
function recurrentOccurrenceInMonth(r, monthStr) {
  if (!r.active) return null;
  const monthStart = `${monthStr}-01`;
  const monthEnd = `${monthStr}-31`;
  if (r.nextDate > monthEnd) return null;
  const monthsStep = r.everyDays >= 28 && r.everyDays <= 31 ? 1
    : r.everyDays >= 59 && r.everyDays <= 62 ? 2
    : r.everyDays >= 360 && r.everyDays <= 366 ? 12 : 0;
  const [ny = 2026, nm = 1, nd = 1] = r.nextDate.split("-").map(Number);
  for (let k = 0; k < 600; k++) {
    let date;
    if (monthsStep) {
      const total = ny * 12 + (nm - 1) + k * monthsStep;
      const yy = Math.floor(total / 12);
      const mm = (total % 12) + 1;
      const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      date = `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(nd, last)).padStart(2, "0")}`;
    } else {
      date = addDays(r.nextDate, k * Math.max(1, r.everyDays));
    }
    if (date > monthEnd) return null;
    if (date >= monthStart) return { date, amountCents: r.amountCents + (r.stepCents || 0) * k };
  }
  return null;
}
function recurrentOccurrencesUntil(r, endDate) {
  if (!r.active || r.nextDate > endDate) return [];
  const monthsStep = r.everyDays >= 28 && r.everyDays <= 31 ? 1
    : r.everyDays >= 59 && r.everyDays <= 62 ? 2
    : r.everyDays >= 360 && r.everyDays <= 366 ? 12 : 0;
  const [ny = 2026, nm = 1, nd = 1] = r.nextDate.split("-").map(Number);
  const out = [];
  for (let k = 0; k < 600; k++) {
    let date;
    if (monthsStep) {
      const total = ny * 12 + (nm - 1) + k * monthsStep;
      const yy = Math.floor(total / 12), mm = (total % 12) + 1;
      const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      date = `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(nd, last)).padStart(2, "0")}`;
    } else date = addDays(r.nextDate, k * Math.max(1, r.everyDays));
    if (date > endDate) break;
    out.push({ date, amountCents: r.amountCents + (r.stepCents || 0) * k });
  }
  return out;
}
function recurrentKind(r, data) {
  if (r.type === "income") return "entra";
  if (r.type === "transfer") {
    if (isThirdPartyTransfer(r)) return "gasto";
    const dst = data.accounts.find((a) => a.id === r.toAccountId);
    if (r.goalId != null || dst?.kind === "investment") return "ahorro";
    if (dst?.kind === "credit") return "gasto";
    return "mover";
  }
  return "gasto";
}
const RECURRENT_KIND_LABEL = { gasto: "Gasto", ahorro: "Ahorro", mover: "Mover", entra: "Entra" };

/* Mes actual/futuro: saldos de hoy. Mes pasado: cierre de ese mes
   (movimientos no históricos hasta su último día), para que un ingreso
   de enero no infle diciembre. El líquido de cierre pasa al mes siguiente
   porque los saldos actuales parten de él. Entró/Salió: flujo no histórico
   del mes visto. Te queda actual = líquido − compromisos de este mes. */
function deriveState(monthStr) {
  migrateRefunds();
  const data = sortedVisible();
  const today = todayDO();
  const [estY = 2026, estM = 1] = monthStr.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(estY, estM, 0)).getUTCDate();
  const balances = new Map(data.accounts.map((a) => [a.id, accountBalance(a, data.movements)]));
  const accounts = data.accounts.map((a) => {
    const bal = balances.get(a.id) ?? 0;
    const gross = isBankInterestAccount(a) && a.rateBps > 0 && bal > 0
      ? Math.round(bal * (a.rateBps / 10000) * (daysInMonth / 365)) : 0;
    const tax = Math.round(gross * (accountTaxBps(a) / 10000));
    const ceiling = a.adjustedLimitCents > 0 ? a.adjustedLimitCents : a.creditLimitCents;
    const cashbackAppliedCents = data.movements
      .filter((m) => m.accountId === a.id && m.type === "cashback" && m.affectsBalance)
      .reduce((s, m) => s + m.amountCents, 0);
    return {
      ...a, balanceCents: bal,
      availableCents: a.kind === "credit" ? ceiling - Math.max(0, bal) : 0,
      cashbackAppliedCents,
      cashbackAppliedMonthCents: data.movements
        .filter((m) => m.accountId === a.id && m.type === "cashback" && m.affectsBalance && m.date.startsWith(monthStr))
        .reduce((s, m) => s + m.amountCents, 0),
      cashbackPendingCents: data.movements
        .filter((m) => m.accountId === a.id && m.type === "cashback_pending")
        .reduce((s, m) => s + m.amountCents, 0),
      grossDebtCents: a.kind === "credit" ? Math.max(0, bal) + cashbackAppliedCents : 0,
      interestGrossEstimateCents: gross,
      interestTaxEstimateCents: tax,
      interestNetEstimateCents: gross - tax,
      interestEstimateCents: gross - tax,
    };
  });
  let incomeCents = 0, expenseCents = 0;
  for (const m of data.movements) {
    if (!m.date.startsWith(monthStr) || m.date > today || !m.affectsBalance || m.currency !== "DOP") continue;
    if (m.type === "income" || m.type === "interest") incomeCents += m.amountCents;
    if (m.type === "expense" || m.type === "fee" || isThirdPartyTransfer(m)) expenseCents += m.amountCents;
    if (m.type === "refund") expenseCents -= m.amountCents; // compensa el gasto, no es Entró
    if (m.type === "reversal") {
      // Como la devolución: compensa, nunca es ingreso/gasto ordinario.
      incomeCents -= reversalIncomeCompensationCents(m);
      expenseCents -= reversalExpenseCompensationCents(m);
    }
    expenseCents += commissionApplies(m.type) ? m.commissionCents : 0;
  }
  // Devolución/reverso compensan, pero nunca dejan Entró/Salió negativo
  // (ej. gasto de otro mes o histórico y devolución no histórica).
  incomeCents = Math.max(0, incomeCents);
  expenseCents = Math.max(0, expenseCents);
  let historyIncomeCents = 0, historyExpenseCents = 0;
  for (const m of data.movements) {
    if (!m.date.startsWith(monthStr) || m.affectsBalance || m.currency !== "DOP") continue;
    if (m.type === "income" || m.type === "interest") historyIncomeCents += m.amountCents;
    if (m.type === "expense" || m.type === "fee" || isThirdPartyTransfer(m)) historyExpenseCents += m.amountCents;
    if (m.type === "refund") historyExpenseCents -= m.amountCents;
    if (m.type === "reversal") {
      historyIncomeCents -= reversalIncomeCompensationCents(m);
      historyExpenseCents -= reversalExpenseCompensationCents(m);
    }
    historyExpenseCents += commissionApplies(m.type) ? m.commissionCents : 0;
  }
  historyIncomeCents = Math.max(0, historyIncomeCents);
  historyExpenseCents = Math.max(0, historyExpenseCents);
  const currentMonth = today.slice(0, 7);
  const accountsById = new Map(data.accounts.map((a) => [a.id, a]));
  const pending = data.recurrents.flatMap((r) => r.type === "income" ? [] :
    recurrentOccurrencesUntil(r, `${currentMonth}-31`)
      .map((occ) => ({ r, occ, impact: recurrentLiquidImpactCents(r, accountsById, occ.amountCents) }))
      .filter((x) => x.impact > 0));
  const pendingCents = pending.reduce((s, x) => s + x.impact, 0);
  const expectedIncomeCurrent = data.recurrents.flatMap((r) => r.type !== "income" ? [] :
    recurrentOccurrencesUntil(r, `${currentMonth}-31`).map((o) => ({ ...o, r })));
  const expectedIncomeCurrentCents = expectedIncomeCurrent.reduce((s, o) => s + o.amountCents, 0);
  const futureMonths = [];
  if (monthStr > currentMonth) {
    for (let m = shiftMonth(currentMonth, 1); m <= monthStr; m = shiftMonth(m, 1)) futureMonths.push(m);
  }
  const projected = futureMonths.flatMap((fm) => data.recurrents.flatMap((r) => {
    if (r.type === "income") return [];
    return recurrentOccurrencesUntil(r, `${fm}-31`).filter((o) => o.date.startsWith(fm))
      .map((occ) => ({ r, impact: recurrentLiquidImpactCents(r, accountsById, occ.amountCents) }))
      .filter((x) => x.impact > 0);
  }));
  const projectedIncome = futureMonths.flatMap((fm) => data.recurrents.flatMap((r) => {
    if (r.type !== "income") return [];
    return recurrentOccurrencesUntil(r, `${fm}-31`).filter((o) => o.date.startsWith(fm));
  }));
  const debts = data.debts.map((d) => {
    let bal = d.openingCents || 0;
    let receivedCents = 0;
    let historicalPaymentsCents = 0;
    for (const m of data.movements) {
      if (m.debtId !== d.id || m.date > today) continue;
      const historical = !m.affectsBalance && m.type !== "cashback_pending";
      if (m.type === "loan_received" && (m.affectsBalance || historical)) {
        bal += m.amountCents;
        receivedCents += m.amountCents;
      }
      if (m.type === "loan_payment") {
        bal -= m.amountCents;
        if (historical) historicalPaymentsCents += m.amountCents;
      }
      if (m.type === "reversal" && m.originalType === "loan_payment") {
        bal += reversalPrincipalCents(m); // vuelve a deberse lo revertido
        if (historical) historicalPaymentsCents -= reversalPrincipalCents(m);
      }
      if (m.type === "reversal" && m.originalType === "loan_received") {
        bal -= reversalPrincipalCents(m);
      }
    }
    // El monto actual (openingCents) manda en activos: un balanceCents
    // ausente/cero de registros viejos nunca convierte un activo en saldado.
    const basisCents = Math.max(d.originalCents || 0, d.openingCents || 0, receivedCents);
    const settled = bal <= 0 && basisCents > 0;
    return { ...d, status: settled ? "settled" : "active", historicalPaymentsCents,
      balanceCents: settled ? 0 : Math.max(0, bal) };
  });
  const goals = data.goals.map((g) => {
    let current = g.currentCents;
    const linkedBalanceCents = g.accountId != null ? (balances.get(g.accountId) ?? null) : null;
    // baseCents ausente (metas viejas/importadas): el saldo que ya tiene la
    // cuenta ES el progreso. Antes se restaba el propio saldo y daba RD$0.
    const baseCents = g.accountId != null ? (g.baseCents ?? 0) : (g.baseCents ?? null);
    if (g.accountId != null) current = Math.max(0, (linkedBalanceCents ?? g.currentCents ?? 0) - baseCents);
    else {
      for (const m of data.movements) {
        if (m.affectsBalance && m.date <= today && m.goalId === g.id && (m.type === "transfer" || m.type === "income")) current += m.amountCents;
        if (m.affectsBalance && m.goalId === g.id && m.type === "reversal" &&
            ["transfer", "income"].includes(m.originalType || "")) current -= reversalPrincipalCents(m);
      }
    }
    return { ...g, baseCents, linkedBalanceCents,
      currentCents: g.accountId != null ? current : g.currentCents, currentComputedCents: current };
  });
  const liquidDopCents = accounts.filter((a) => a.currency === "DOP" && ["cash", "savings", "checking"].includes(a.kind))
    .reduce((s, a) => s + a.balanceCents, 0);
  const investedDopCents = accounts.filter((a) => a.currency === "DOP" && a.kind === "investment")
    .reduce((s, a) => s + a.balanceCents, 0);
  const creditDebtDopCents = accounts.filter((a) => a.currency === "DOP" && a.kind === "credit")
    .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  const creditAvailableDopCents = accounts.filter((a) => a.currency === "DOP" && a.kind === "credit")
    .reduce((s, a) => s + Math.max(0, a.availableCents), 0);
  const isPastMonth = monthStr < currentMonth;
  const monthEnd = `${monthStr}-31`;
  const closingAccounts = isPastMonth ? accounts.map((a) => {
    const closingBalanceCents = a.openingCents + data.movements
      .filter((m) => m.date <= monthEnd)
      .reduce((sum, m) => sum + movementEffect(a, m), 0);
    const ceiling = a.adjustedLimitCents > 0 ? a.adjustedLimitCents : a.creditLimitCents;
    return { ...a, balanceCents: closingBalanceCents,
      availableCents: a.kind === "credit" ? ceiling - Math.max(0, closingBalanceCents) : 0 };
  }) : accounts;
  const closingLiquidDopCents = closingAccounts.filter((a) => a.currency === "DOP" && ["cash", "savings", "checking"].includes(a.kind))
    .reduce((s, a) => s + a.balanceCents, 0);
  const closingInvestedDopCents = closingAccounts.filter((a) => a.currency === "DOP" && a.kind === "investment")
    .reduce((s, a) => s + a.balanceCents, 0);
  const closingCreditDebtDopCents = closingAccounts.filter((a) => a.currency === "DOP" && a.kind === "credit")
    .reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  const closingCreditAvailableDopCents = closingAccounts.filter((a) => a.currency === "DOP" && a.kind === "credit")
    .reduce((s, a) => s + Math.max(0, a.availableCents), 0);
  return {
    today, month: monthStr, accounts, closingAccounts, categories: data.categories, movements: data.movements,
    recurrents: data.recurrents, debts, goals,
    summary: {
      incomeCents, expenseCents, historyIncomeCents, historyExpenseCents,
      pendingCents, pendingCount: pending.length,
      expectedIncomeCurrentCents, expectedIncomeCurrentCount: expectedIncomeCurrent.length,
      projectedPendingCents: projected.reduce((s, p) => s + p.impact, 0),
      projectedPendingCount: projected.length,
      projectedIncomeCents: projectedIncome.reduce((s, p) => s + p.amountCents, 0),
      projectedIncomeCount: projectedIncome.length,
      activeDebtCents: debts.filter((d) => d.status !== "settled").reduce((s, d) => s + Math.max(0, d.balanceCents), 0),
      leftCents: isPastMonth ? closingLiquidDopCents
        : monthStr > currentMonth
          ? liquidDopCents - pendingCents -
            projected.reduce((s, p) => s + p.impact, 0)
          : liquidDopCents - pendingCents,
      liquidDopCents: isPastMonth ? closingLiquidDopCents : liquidDopCents,
      investedDopCents: isPastMonth ? closingInvestedDopCents : investedDopCents,
      creditDebtDopCents: isPastMonth ? closingCreditDebtDopCents : creditDebtDopCents,
      creditAvailableDopCents: isPastMonth ? closingCreditAvailableDopCents : creditAvailableDopCents,
      blockedDopCents: accounts.filter((a) => a.currency === "DOP" && a.kind === "blocked").reduce((sum, a) => sum + a.balanceCents, 0),
    },
  };
}

/* Comisión automática editable: tercero 0.20%, pago al instante
   Banfondesa→BDI RD$70 fijo, mismo banco RD$0. Pagar la tarjeta = tercero.
   Nunca sale del efectivo si el origen es un banco. */
function suggestedCommission(type, amountCents, src, dst) {
  if (!commissionApplies(type) || !src || src.kind === "cash" || amountCents <= 0) return 0;
  if (type === "card_payment") return Math.round(amountCents * 0.002);
  if (type !== "transfer" && type !== "loan_payment") return 0;
  const srcBank = detectBankName(`${src.bank} ${src.name}`) || norm(src.bank);
  const dstBank = dst ? (detectBankName(`${dst.bank} ${dst.name}`) || norm(dst.bank)) : "";
  if (dst && srcBank === "Banfondesa" && dstBank === "BDI") return 7000;
  if (!dst) return Math.round(amountCents * 0.002);
  if (dst.kind === "cash") return 0;
  return srcBank !== "" && srcBank === dstBank ? 0 : Math.round(amountCents * 0.002);
}
const isFundAccount = (a) => a && (a.unitsMicro > 0 || /afi/i.test(`${a.name} ${a.bank}`));
function adjustFundUnits(accId, effectCents, movementType) {
  if (movementType && movementType !== "transfer") return;
  const acc = tables.accounts.find((a) => a.id === accId && !a._del);
  if (!acc || !isFundAccount(acc) || acc.quotaValueMicro <= 0 || effectCents === 0) return;
  const delta = Math.round((effectCents / 100) / (acc.quotaValueMicro / 1e6) * 1e6);
  if (delta !== 0) {
    acc.unitsMicro = Math.max(0, acc.unitsMicro + delta);
    markChanged("accounts", acc);
  }
}
function cashbackRateBps(acc, concept, categoryName) {
  let rate = (acc.cashbackRateBps || 0) + (acc.cashbackPromoRateBps || 0);
  if (acc.qikUpActive && /(servicio|farmacia|lavanderia|cine|claro|internet|agua|luz|electricidad)/.test(norm(`${concept} ${categoryName}`))) {
    rate = Math.max(rate, acc.qikUpRateBps || 0);
  }
  return rate;
}
function syncCashbackPending(purchase) {
  const link = `cashback-for:${purchase.id}`;
  const existing = tables.movements.find((m) => !m._del && m.bankRef === link && m.type === "cashback_pending");
  const applied = tables.movements.find((m) => !m._del && m.bankRef === link && m.type === "cashback");
  const acc = tables.accounts.find((a) => a.id === purchase.accountId && !a._del);
  const isCardPurchase = purchase.type === "expense" && acc?.kind === "credit" && purchase.affectsBalance && purchase.date <= todayDO();
  if (!isCardPurchase || !acc) {
    if (existing) { existing._del = 1; existing.deletedAt = new Date().toISOString(); markChanged("movements", existing); }
    return;
  }
  const cat = tables.categories.find((c) => c.id === purchase.categoryId && !c._del);
  const rate = cashbackRateBps(acc, purchase.concept, cat?.name || "");
  const reversedPrincipal = visible("movements")
    .filter((m) => m.type === "reversal" && (m.linkedMovementId ?? m.originalMovementId) === purchase.id)
    .reduce((sum, m) => sum + reversalPrincipalCents(m), 0);
  const estimate = Math.round((Math.max(0, purchase.amountCents - reversedPrincipal) * rate) / 10000);
  if (estimate <= 0) {
    if (existing) { existing._del = 1; existing.deletedAt = new Date().toISOString(); markChanged("movements", existing); }
    return;
  }
  const cashbackCat = tables.categories.find((c) => !c._del && norm(c.name).startsWith("cashback"));
  const values = {
    date: purchase.date, type: "cashback_pending", amountCents: estimate, commissionCents: 0,
    accountId: acc.id, toAccountId: null, categoryId: cashbackCat?.id ?? null, debtId: null, goalId: null,
    concept: `Cashback estimado ${rate / 100}%${purchase.concept ? ` · ${purchase.concept}` : ""}`.slice(0, 160),
    note: "Pendiente de acreditación semanal; no suma al disponible todavía",
    currency: acc.currency, source: "manual", confirmedBank: 0, bankRef: link, affectsBalance: 0,
  };
  if (applied) {
    if (existing) { existing._del = 1; existing.deletedAt = new Date().toISOString(); markChanged("movements", existing); }
    return;
  }
  if (existing) {
    Object.assign(existing, values);
    markChanged("movements", existing);
  } else {
    const row = { id: nextId("movements"), ...values, createdAt: new Date().toISOString(), _del: 0 };
    tables.movements.push(row);
    markChanged("movements", row);
  }
}

/* ---------- Operaciones ---------- */
function assertOriginCovers(type, amountCents, commissionCents, src, replacing) {
  if (!src || src.kind === "credit") return;
  if (replacing && !replacing.affectsBalance) return;
  if (!["transfer", "card_payment", "loan_payment"].includes(type)) return;
  const movs = visible("movements");
  let available = accountBalance(src, movs);
  if (replacing && replacing.accountId === src.id) available -= movementEffect(src, replacing);
  const total = amountCents + commissionCents;
  if (available < total) {
    throw new Error(`${shortAccountName(src.name)} no alcanza: tiene ${fmt(available, src.currency)} y salen ${fmt(total, src.currency)}.`);
  }
}

function saveMovementInner(args) {
  const values = { ...args };
  values.type = normalizeType(values.type);
  if (!isValidDate(values.date)) throw new Error("Pon una fecha válida.");
  values.scheduled = values.date > todayDO() ? 1 : 0;
  if (values.amountCents <= 0) throw new Error("Pon un monto mayor que cero.");
  const historicalLoan = Boolean(values.historical) && ["loan_received", "loan_payment"].includes(values.type);
  if (historicalLoan) {
    values.accountId = null; values.toAccountId = null; values.commissionCents = 0;
    values.currency = values.currency || "DOP";
  }
  let reversalOriginal = null;
  if (values.type === "reversal") {
    values.commissionReversedCents = values.commissionReversedCents || 0;
    if (values.commissionReversedCents < 0 || values.commissionReversedCents > values.amountCents) {
      throw new Error("La comisión revertida va incluida en el monto: no puede pasarlo.");
    }
    const linkedId = values.linkedMovementId ?? values.originalMovementId ?? null;
    if (linkedId != null) {
      reversalOriginal = visible("movements").find((m) => m.id === Number(linkedId));
      if (!reversalOriginal || ["reversal", "cashback_pending"].includes(reversalOriginal.type) ||
          reversalOriginal.id === values.id) {
        throw new Error("Elige el movimiento original del reverso.");
      }
      if (reversalOriginal.type === "fee") values.commissionReversedCents = values.amountCents;
      const capError = reversalCapError(reversalOriginal, values.amountCents,
        values.commissionReversedCents, values.id);
      if (capError) throw new Error(capError);
      values.linkedMovementId = reversalOriginal.id;
      values.originalMovementId = reversalOriginal.id;
      values.originalType = reversalOriginal.type;
      values.accountId = reversalOriginal.accountId ?? null;
      values.toAccountId = ["transfer", "card_payment", "loan_payment"].includes(reversalOriginal.type)
        ? (reversalOriginal.toAccountId ?? null) : null;
      values.debtId = reversalOriginal.debtId ?? values.debtId ?? null;
      values.goalId = reversalOriginal.goalId ?? values.goalId ?? null;
      if (values.categoryId == null) values.categoryId = reversalOriginal.categoryId ?? null;
      values.currency = reversalOriginal.currency;
    } else {
      values.linkedMovementId = null;
      values.originalMovementId = null;
      values.originalType = values.originalType || "";
      if (!["transfer", "card_payment", "loan_payment"].includes(values.originalType)) {
        values.toAccountId = null;
      }
      values.debtId = values.debtId ?? null;
      values.goalId = values.goalId ?? null;
    }
    values.commissionCents = 0;
    values.thirdParty = 0;
  } else if (values.type === "refund") {
    values.commissionReversedCents = 0;
    const original = findRefundOriginal(values, visible("movements"));
    values.linkedMovementId = original?.id ?? null;
    values.originalMovementId = original?.id ?? null;
    values.originalType = original?.type || "";
    if (original && !original.affectsBalance) values.historical = true;
  } else {
    values.commissionReversedCents = 0;
    values.linkedMovementId = null;
    values.originalMovementId = null;
    values.originalType = "";
  }
  if (values.type === "reversal" && reversalOriginal && !reversalOriginal.affectsBalance) {
    values.historical = true;
  }
  if (!historicalLoan && !values.accountId && !values.toAccountId) throw new Error("Elige la cuenta.");
  if (["transfer", "card_payment"].includes(values.type) && values.accountId && values.accountId === values.toAccountId) {
    throw new Error("Origen y destino son la misma cuenta.");
  }
  if (values.type === "card_payment" && !values.toAccountId) throw new Error("Elige la tarjeta que pagas.");
  values.thirdParty = values.type === "transfer" && !values.toAccountId && !values.goalId && values.thirdParty ? 1 : 0;
  if (values.type === "transfer" && !values.toAccountId && !values.goalId && !values.thirdParty) {
    throw new Error("Elige la cuenta destino o Tercero.");
  }
  if (values.type === "loan_received" && values.newDebtName) {
    const nd = { id: nextId("debts"), name: values.newDebtName, creditor: values.newDebtName, status: "active",
      originalCents: 0, openingCents: 0, totalPaidCents: 0, closedDate: "", paymentForm: "", note: "", sort: 99, _del: 0 };
    tables.debts.push(nd); markChanged("debts", nd); values.debtId = nd.id;
  }
  delete values.newDebtName;
  if (["loan_received", "loan_payment"].includes(values.type) && !values.debtId) throw new Error("Elige el préstamo o crea uno nuevo.");
  const accRows = visible("accounts");
  const srcAcc = accRows.find((a) => a.id === values.accountId);
  const dstAcc = accRows.find((a) => a.id === values.toAccountId);
  if (srcAcc && dstAcc && srcAcc.currency !== dstAcc.currency) throw new Error("Cuentas en monedas distintas.");
  if (srcAcc) values.currency = srcAcc.currency;
  else if (dstAcc) values.currency = dstAcc.currency;
  if (!commissionApplies(values.type) || historicalLoan) values.commissionCents = 0;
  else if (values.commissionCents == null || values.commissionCents < 0) {
    values.commissionCents = suggestedCommission(values.type, values.amountCents, srcAcc, dstAcc);
  }
  if (values.type === "interest" && isBankInterestAccount(srcAcc) && values.interestGrossCents != null) {
    // El neto acreditado manda: si bruto y retención no cuadran con él
    // (ej. bruto guardado igual al neto), el bruto es neto + DGII.
    if (values.interestTaxCents > 0 &&
        values.interestGrossCents - values.amountCents !== values.interestTaxCents) {
      values.interestGrossCents = values.amountCents + values.interestTaxCents;
    } else {
      values.interestGrossCents = Math.max(values.amountCents, values.interestGrossCents);
    }
    values.interestTaxCents = values.interestGrossCents - values.amountCents;
    values.interestTaxBps = values.interestTaxBps ?? accountTaxBps(srcAcc);
  } else if (values.type === "interest" || values.type === "cashback" || values.type === "cashback_pending") {
    values.interestGrossCents = values.type === "interest" ? values.amountCents : 0;
    values.interestTaxCents = 0;
    values.interestTaxBps = 0;
  }
  // Reintento/sincronización: mismo clientRef, no se duplica.
  if (!values.id && values.clientRef) {
    const dup = visible("movements").find((m) => m.bankRef === `client:${values.clientRef}`);
    if (dup) return dup.id;
  }
  const existing = values.id ? tables.movements.find((m) => m.id === values.id && !m._del) : null;
  if (values.id && !existing) throw new Error("Ese movimiento ya no existe.");
  if (!historicalLoan) assertOriginCovers(values.type, values.amountCents, values.commissionCents, srcAcc, existing || undefined);
  const { id, clientRef, historical: _historical, ...rest } = values;
  snapshotForUndo();
  if (existing) {
    const affects = historicalLoan || values.type === "cashback_pending" || values.historical ? 0
      : existing.type === "cashback_pending" && values.type === "cashback" ? 1
      : existing.affectsBalance; // editar un histórico no lo vuelve saldo de hoy
    const oldEffects = accRows
      .filter((a) => a.id === existing.accountId || a.id === existing.toAccountId)
      .map((acc) => [acc.id, -movementEffect(acc, existing)]);
    const prevLinkedId = existing.linkedMovementId ?? existing.originalMovementId ?? null;
    Object.assign(existing, rest, { affectsBalance: affects });
    markChanged("movements", existing);
    const fundType = existing.type === "reversal" && existing.originalType === "transfer"
      ? "transfer" : existing.type;
    for (const [accId, eff] of oldEffects) adjustFundUnits(accId, eff, fundType);
    for (const acc of [srcAcc, dstAcc].filter(Boolean)) {
      adjustFundUnits(acc.id, movementEffect(acc, existing), fundType);
    }
    syncCashbackPending({ id: existing.id, ...existing });
    if (reversalOriginal) syncCashbackPending(reversalOriginal);
    if (prevLinkedId && prevLinkedId !== reversalOriginal?.id) {
      const prev = visible("movements").find((m) => m.id === prevLinkedId);
      if (prev) syncCashbackPending(prev);
    }
    return existing.id;
  }
  const row = {
    id: nextId("movements"), ...rest, source: "manual", confirmedBank: 0,
    bankRef: clientRef ? `client:${clientRef}` : "",
    affectsBalance: historicalLoan || values.type === "cashback_pending" || values.historical ? 0 : 1,
    createdAt: new Date().toISOString(), _del: 0,
  };
  tables.movements.push(row);
  markChanged("movements", row);
  const fundType = row.type === "reversal" && row.originalType === "transfer" ? "transfer" : row.type;
  for (const acc of [srcAcc, dstAcc].filter(Boolean)) {
    adjustFundUnits(acc.id, movementEffect(acc, row), fundType);
  }
  syncCashbackPending({ id: row.id, ...row });
  if (reversalOriginal) syncCashbackPending(reversalOriginal);
  return row.id;
}

function saveMovement(args){
  const before=args.categoryId?visible("movements").filter(m=>m.categoryId===args.categoryId&&m.affectsBalance&&m.date.startsWith(todayDO().slice(0,7))).reduce((sum,m)=>sum+(m.type==="refund"?-m.amountCents:m.amountCents+(m.commissionCents||0)),0):0;
  const id=saveMovementInner(args);
  const cat=args.categoryId?visible("categories").find(c=>c.id===args.categoryId):null;
  if(cat?.budgetCents>0 && ["expense","fee"].includes(normalizeType(args.type))){
    const after=visible("movements").filter(m=>m.categoryId===cat.id&&m.affectsBalance&&m.date.startsWith(todayDO().slice(0,7))).reduce((sum,m)=>sum+(m.type==="refund"?-m.amountCents:m.amountCents+(m.commissionCents||0)),0);
    if(before<=cat.budgetCents&&after>cat.budgetCents) setTimeout(()=>setNotice(`Te pasaste en ${cat.name} por ${fmt(after-cat.budgetCents)}.`,"warn"),3500);
  }
  return id;
}
function deleteRow(table, id) {
  const row = tables[table].find((r) => r.id === id && !r._del);
  if (!row) throw new Error("Eso ya no existe.");
  snapshotForUndo();
  const accRows = visible("accounts");
  if (table === "movements") {
    const pending = tables.movements.find((m) => !m._del && m.bankRef === `cashback-for:${id}` && m.type === "cashback_pending");
    if (pending) { pending._del = 1; pending.deletedAt = new Date().toISOString(); markChanged("movements", pending); }
    const linkedOriginalId = row.type === "reversal"
      ? (row.linkedMovementId ?? row.originalMovementId ?? null) : null;
    row._del = 1;
    row.deletedAt = new Date().toISOString();
    markChanged("movements", row);
    const fundType = row.type === "reversal" && row.originalType === "transfer" ? "transfer" : row.type;
    for (const acc of accRows.filter((a) => a.id === row.accountId || a.id === row.toAccountId)) {
      adjustFundUnits(acc.id, -movementEffect(acc, row), fundType);
    }
    // Reversos de este original: quedan con su efecto (originalType y
    // cuentas guardados), solo se suelta el enlace.
    for (const m of tables.movements) {
      if (!m._del && m.type === "reversal" &&
          (m.linkedMovementId ?? m.originalMovementId) === id) {
        m.linkedMovementId = null;
        m.originalMovementId = null;
        markChanged("movements", m);
      }
    }
    if (linkedOriginalId) {
      const original = visible("movements").find((m) => m.id === linkedOriginalId);
      if (original) syncCashbackPending(original);
    }
  } else if (table === "accounts") {
    // Borrar cuenta borra sus movimientos y recurrentes (ambos lados de
    // transferencias/pagos): nunca queda un huérfano contando en Salió.
    for (const m of tables.movements) {
      if (!m._del && (m.accountId === id || m.toAccountId === id)) {
        m._del = 1; m.deletedAt = new Date().toISOString(); markChanged("movements", m);
      }
    }
    for (const r of tables.recurrents) {
      if (!r._del && (r.accountId === id || r.toAccountId === id)) {
        r._del = 1; r.deletedAt = new Date().toISOString(); markChanged("recurrents", r);
      }
    }
    for (const g of tables.goals) if (!g._del && g.accountId === id) { g.accountId = null; markChanged("goals", g); }
    row._del = 1; row.deletedAt = new Date().toISOString(); markChanged(table, row);
  } else {
    // Desenlazar lo que apuntaba a esta fila, sin borrar movimientos.
    const linkFields = {
      accounts: [["movements", "accountId"], ["movements", "toAccountId"], ["recurrents", "accountId"], ["recurrents", "toAccountId"], ["goals", "accountId"]],
      categories: [["movements", "categoryId"], ["recurrents", "categoryId"]],
      debts: [["movements", "debtId"], ["recurrents", "debtId"]],
      goals: [["movements", "goalId"], ["recurrents", "goalId"]],
      recurrents: [],
    }[table] || [];
    for (const [t, field] of linkFields) {
      for (const r of tables[t]) {
        if (!r._del && r[field] === id) { r[field] = null; markChanged(t, r); }
      }
    }
    row._del = 1;
    row.deletedAt = new Date().toISOString();
    markChanged(table, row);
  }
  saveLocal();
}

function applyCashback(ids) {
  const targets = ids.map((id) => tables.movements.find((m) => m.id === id && !m._del && m.type === "cashback_pending")).filter(Boolean);
  if (!targets.length) throw new Error("Ese cashback pendiente ya no existe o ya fue acreditado.");
  snapshotForUndo();
  for (const m of targets) {
    m.type = "cashback";
    m.date = todayDO();
    m.affectsBalance = 1;
    m.confirmedBank = 1;
    m.concept = m.concept.replace("estimado", "aplicado");
    m.note = "Cashback acreditado como crédito en la tarjeta; sin DGII ni ingreso ordinario";
    markChanged("movements", m);
  }
  return targets.reduce((s, m) => s + m.amountCents, 0);
}

function saveAccount(args) {
  snapshotForUndo();
  const { id, debtCents, cashbackCents, availableCents, currentBalanceCents, ...values } = args;
  const existing = id ? tables.accounts.find((a) => a.id === id && !a._del) : null;
  if (id && !existing) throw new Error("Esa cuenta ya no existe.");
  if (!isBankInterestAccount(values)) values.taxBps = 0;
  else if (values.taxBps == null) values.taxBps = 1000;
  if (values.kind === "cash" || values.kind === "blocked") values.rateBps = 0;
  if (values.kind === "credit") {
    if (values.creditLimitCents > 0 && values.adjustedLimitCents > values.creditLimitCents) {
      throw new Error("Tu límite ajustado no puede pasar el límite real del banco.");
    }
    const ceiling = values.adjustedLimitCents > 0 ? values.adjustedLimitCents : values.creditLimitCents;
    const netDebt = debtCents != null ? debtCents - (cashbackCents ?? 0) : null;
    if (netDebt != null && availableCents != null && ceiling > 0 && netDebt <= ceiling && netDebt + availableCents !== ceiling) {
      throw new Error("No cuadra con tu techo.");
    }
    let cashbackDelta = 0;
    if (existing && cashbackCents != null) {
      const applied = visible("movements")
        .filter((m) => m.accountId === id && m.type === "cashback" && m.affectsBalance)
        .reduce((s, m) => s + m.amountCents, 0);
      cashbackDelta = cashbackCents - applied;
      if (cashbackDelta !== 0) {
        const cat = visible("categories").find((c) => norm(c.name).startsWith("cashback"));
        const row = {
          id: nextId("movements"), date: todayDO(), type: "cashback", amountCents: cashbackDelta,
          commissionCents: 0, accountId: id, toAccountId: null, categoryId: cat?.id ?? null,
          debtId: null, goalId: null, concept: "Ajuste de cashback aplicado", note: "",
          currency: values.currency, source: "manual", confirmedBank: 0, bankRef: "",
          affectsBalance: 1, createdAt: new Date().toISOString(), _del: 0,
        };
        tables.movements.push(row);
        markChanged("movements", row);
      }
    }
    if (debtCents != null) {
      let movementDelta = 0;
      if (existing) movementDelta = accountBalance(existing, visible("movements")) - existing.openingCents;
      values.openingCents = existing
        ? debtCents - (cashbackCents ?? 0) - movementDelta + cashbackDelta
        : debtCents;
    }
  }
  if (values.kind !== "credit" && existing && currentBalanceCents != null) {
    const movementDelta = accountBalance(existing, visible("movements")) - existing.openingCents;
    values.openingCents = currentBalanceCents - movementDelta;
    if (isFundAccount({ ...existing, ...values }) && values.quotaValueMicro > 0 && values.unitsMicro === existing.unitsMicro) {
      values.unitsMicro = Math.max(0, Math.round((currentBalanceCents / 100) / (values.quotaValueMicro / 1e6) * 1e6));
    }
  }
  if (existing) {
    Object.assign(existing, values);
    markChanged("accounts", existing);
    return existing.id;
  }
  const row = { id: nextId("accounts"), ...values, sort: 99, archived: 0, _del: 0 };
  tables.accounts.push(row);
  markChanged("accounts", row);
  if (values.kind === "credit" && (cashbackCents ?? 0) > 0) {
    const cat = visible("categories").find((c) => norm(c.name).startsWith("cashback"));
    const mov = {
      id: nextId("movements"), date: todayDO(), type: "cashback", amountCents: cashbackCents,
      commissionCents: 0, accountId: row.id, toAccountId: null, categoryId: cat?.id ?? null,
      debtId: null, goalId: null, concept: "Cashback aplicado", note: "",
      currency: values.currency, source: "manual", confirmedBank: 0, bankRef: "",
      affectsBalance: 1, createdAt: new Date().toISOString(), _del: 0,
    };
    tables.movements.push(mov);
    markChanged("movements", mov);
  }
  return row.id;
}

function saveCategory(args) {
  const { id, confirmTypeChange, ...rest } = args;
  const values = { ...rest, budgetCents: rest.kind === "income" ? 0 : rest.budgetCents };
  if (!values.iconManual) { values.icon = window.PocimaIcons.categoryIconName(values.name, values.kind); if (!values.colorManual) values.color = categoryAutoColor(values.name, values.kind); }
  const same = visible("categories").find((c) => c.id !== id && norm(c.name) === norm(values.name) && c.kind === values.kind);
  if (same) { const e=new Error(`Ya existe “${same.name}” (${values.kind==="income"?"Ingreso":"Gasto"}). Ábrela para editarla.`); e.existingCategoryId=same.id; throw e; }
  if (id) {
    const row = tables.categories.find((c) => c.id === id && !c._del);
    if (!row) throw new Error("Esa categoría ya no existe.");
    const linked = visible("movements").filter(m=>m.categoryId===id).length + visible("recurrents").filter(r=>r.categoryId===id).length;
    if (row.kind !== values.kind && linked && !confirmTypeChange) throw new Error(`Cambiar el tipo afecta ${linked} movimiento(s)/recurrente(s) asociados. Confirma para migrarlos con la categoría o cancela.`);
    snapshotForUndo(); Object.assign(row, values); markChanged("categories", row); dedupeCategories(); return id;
  }
  snapshotForUndo();
  const row = { id: nextId("categories"), ...values, sort: 99, _del: 0 };
  tables.categories.push(row); markChanged("categories", row); dedupeCategories(); return row.id;
}
function splitInternetCelCategory(id){
  const src=tables.categories.find(c=>c.id===id&&!c._del); if(!src) throw new Error("Esa categoría ya no existe.");
  snapshotForUndo();
  const mk=(name)=>{let c=visible("categories").find(x=>norm(x.name)===norm(name)&&x.kind===src.kind); if(!c){c={id:nextId("categories"),name,kind:src.kind,budgetCents:0,color:categoryAutoColor(name,src.kind),icon:window.PocimaIcons.categoryIconName(name,src.kind),iconManual:0,colorManual:0,sort:99,_del:0};tables.categories.push(c);markChanged("categories",c);} return c;};
  const internet=mk("Internet"), celular=mk("Celular"); let moved=0;
  for(const table of ["movements","recurrents"]) for(const r of tables[table]){ if(r._del||r.categoryId!==id)continue; const text=norm(`${r.concept||r.name||""} ${r.note||""}`); r.categoryId=/celular|telefono|movil|recarga|claro|altice/.test(text)&&!/internet|wifi|fibra/.test(text)?celular.id:internet.id; markChanged(table,r); moved++; }
  src._del=1;src.deletedAt=new Date().toISOString();markChanged("categories",src); return {internetId:internet.id,celularId:celular.id,moved};
}

const cashAccountOf = (rows) => rows.find((a) => a.kind === "cash" && /efectivo/i.test(a.name || "")) ||
  rows.find((a) => a.kind === "cash") ||
  rows.find((a) => /efectivo/i.test(a.name || "") && a.kind !== "credit" && a.kind !== "blocked");
function saveRecurrent(args) {
  snapshotForUndo();
  const { id, ...rest } = args;
  const values = { ...rest };
  if (!isValidDate(values.nextDate)) throw new Error("Pon la próxima fecha del recurrente.");
  values.everyDays = Math.max(1, Number(values.everyDays) || 30);
  const accRows0 = visible("accounts");
  if (values.type === "income") {
    // Ingreso no tiene origen: accountId es la cuenta DESTINO donde entra.
    // Sin elegir, entra a Efectivo (así cobra su salario); no bloquea.
    if (!values.accountId) values.accountId = cashAccountOf(accRows0)?.id ?? null;
    if (!values.accountId) throw new Error("Elige la cuenta destino donde entra.");
    values.toAccountId = null; values.thirdParty = 0;
  } else {
    if (!values.accountId) throw new Error("Elige la cuenta origen.");
    if (!["transfer", "card_payment"].includes(values.type)) values.toAccountId = null;
  }
  if (values.accountId && !accRows0.some((a) => a.id === values.accountId)) {
    throw new Error(values.type === "income" ? "Elige la cuenta destino donde entra." : "Elige la cuenta origen.");
  }
  if (values.accountId && values.accountId === values.toAccountId) throw new Error("Origen y destino son la misma cuenta. Elige otra destino.");
  if (values.type === "card_payment" && !values.toAccountId) throw new Error("Elige la tarjeta que pagas.");
  values.thirdParty = values.type === "transfer" && !values.toAccountId && !values.goalId && values.thirdParty ? 1 : 0;
  if (values.type === "transfer" && !values.toAccountId && !values.goalId && !values.thirdParty) {
    throw new Error("Elige la cuenta destino o Tercero.");
  }
  if (!commissionApplies(values.type)) values.commissionCents = 0;
  else if (values.commissionCents == null || values.commissionCents < 0) {
    const accRows = visible("accounts");
    values.commissionCents = suggestedCommission(values.type, values.amountCents,
      accRows.find((a) => a.id === values.accountId), accRows.find((a) => a.id === values.toAccountId));
  }
  if (id) {
    const row = tables.recurrents.find((r) => r.id === id && !r._del);
    if (!row) throw new Error("Ese recurrente ya no existe.");
    Object.assign(row, values);
    markChanged("recurrents", row);
    return id;
  }
  const row = { id: nextId("recurrents"), ...values, sort: 99, _del: 0 };
  tables.recurrents.push(row);
  markChanged("recurrents", row);
  dedupeCategories(); return row.id;
}

function registerRecurrent(id, date = todayDO(), opts = {}) {
  const r = tables.recurrents.find((x) => x.id === id && !x._del);
  if (!r) throw new Error("Ese recurrente ya no existe.");
  if (!r.active) throw new Error("Ese recurrente está pausado. Actívalo en el Mapa para registrarlo.");
  if (r.amountCents <= 0) throw new Error("Ese recurrente está en RD$0.00. Ponle un monto antes de registrarlo.");
  if (!isValidDate(r.nextDate)) throw new Error("Ese recurrente no tiene fecha válida.");
  if (r.nextDate > date && !opts.early) throw new Error(`Toca el ${dateLabel(r.nextDate)}. Confirma registrar antes si quieres adelantarlo.`);
  snapshotForUndo();
  const ref = `rec:${r.id}:${r.nextDate}`;
  const dup = visible("movements").find((m) => m.bankRef === ref);
  if (dup) return dup.id;
  const accRows = visible("accounts");
  if (r.type === "income" && !accRows.some((a) => a.id === r.accountId)) {
    r.accountId = cashAccountOf(accRows)?.id ?? null; // recurrente viejo sin destino: entra a Efectivo
    if (!r.accountId) throw new Error("Elige la cuenta destino donde entra.");
  }
  const srcAcc = accRows.find((a) => a.id === r.accountId);
  const dstAcc = accRows.find((a) => a.id === r.toAccountId);
  const effectiveCommission = recurrentCommissionCents(r, r.amountCents, srcAcc, dstAcc);
  const commissionWasAuto = commissionApplies(r.type) && Boolean(srcAcc) &&
    (r.commissionCents || 0) === suggestedCommission(r.type, r.amountCents, srcAcc, dstAcc);
  assertOriginCovers(r.type, r.amountCents, effectiveCommission, srcAcc, undefined);
  const monthsStep = r.everyDays >= 28 && r.everyDays <= 31 ? 1
    : r.everyDays >= 59 && r.everyDays <= 62 ? 2
    : r.everyDays >= 360 && r.everyDays <= 366 ? 12 : 0;
  const [ay = 2026, am = 1, ad = 1] = r.nextDate.split("-").map(Number);
  let next = r.nextDate;
  for (let k = 1; k < 2; k++) {
    if (monthsStep) {
      const total = ay * 12 + (am - 1) + k * monthsStep;
      const yy = Math.floor(total / 12);
      const mm = (total % 12) + 1;
      const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      next = `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(ad, last)).padStart(2, "0")}`;
    } else {
      next = addDays(r.nextDate, k * Math.max(1, r.everyDays));
    }
  }
  const row = {
    id: nextId("movements"), date: r.nextDate <= date ? r.nextDate : date, type: r.type, amountCents: r.amountCents,
    commissionCents: effectiveCommission, accountId: r.accountId, toAccountId: r.toAccountId,
    thirdParty: r.thirdParty ? 1 : 0,
    categoryId: r.categoryId, debtId: r.debtId, goalId: r.goalId, concept: r.name, note: "",
    currency: srcAcc?.currency ?? dstAcc?.currency ?? "DOP", source: "recurrent",
    confirmedBank: 0, bankRef: ref, affectsBalance: 1,
    createdAt: new Date().toISOString(), _del: 0,
  };
  tables.movements.push(row);
  markChanged("movements", row);
  for (const acc of [srcAcc, dstAcc].filter(Boolean)) adjustFundUnits(acc.id, movementEffect(acc, row), row.type);
  r.nextDate = next;
  r.amountCents = r.amountCents + r.stepCents;
  if (!commissionApplies(r.type)) r.commissionCents = 0;
  else if (commissionWasAuto) {
    r.commissionCents = suggestedCommission(r.type, r.amountCents, srcAcc, dstAcc);
  }
  markChanged("recurrents", r);
  syncCashbackPending({ id: row.id, ...row });
  return row.id;
}

function saveDebt(args) {
  snapshotForUndo();
  const { id, ...values } = args;
  if (id) {
    const row = tables.debts.find((d) => d.id === id && !d._del);
    if (!row) throw new Error("Esa deuda ya no existe.");
    let delta = 0;
    for (const m of visible("movements")) {
      if (m.debtId !== id) continue;
      if (m.type === "loan_received") delta += m.amountCents;
      if (m.type === "loan_payment") delta -= m.amountCents;
      if (m.type === "reversal" && m.originalType === "loan_payment") delta += reversalPrincipalCents(m);
      if (m.type === "reversal" && m.originalType === "loan_received") delta -= reversalPrincipalCents(m);
    }
    values.openingCents = values.status === "settled" ? 0 : values.openingCents - delta;
    Object.assign(row, values);
    markChanged("debts", row);
    return id;
  }
  const row = { id: nextId("debts"), ...values, sort: 99, _del: 0 };
  tables.debts.push(row);
  markChanged("debts", row);
  return row.id;
}

function saveGoal(args) {
  snapshotForUndo();
  const { id, countExisting, ...values } = args;
  const old = id ? tables.goals.find((g) => g.id === id && !g._del) : null;
  if (values.accountId != null) {
    const acc = visible("accounts").find((a) => a.id === values.accountId);
    const balance = acc ? accountBalance(acc, visible("movements")) : 0;
    if (countExisting === true) values.baseCents = 0; // el saldo actual cuenta
    else if (countExisting === false) {
      // Solo contar desde hoy: conserva la base si ya contaba desde antes.
      values.baseCents = (old && old.accountId === values.accountId && (old.baseCents ?? 0) > 0)
        ? old.baseCents : balance;
    } else if (values.baseCents == null) {
      values.baseCents = (old && old.accountId === values.accountId) ? (old.baseCents ?? 0) : 0;
    }
    values.currentCents = Math.max(0, balance - values.baseCents);
  } else if (old && old.accountId != null) {
    // Desvincular conserva lo acumulado como punto de partida de aportes.
    const acc = visible("accounts").find((a) => a.id === old.accountId);
    const balance = acc ? accountBalance(acc, visible("movements")) : (old.currentCents ?? 0);
    if (values.currentCents == null) values.currentCents = Math.max(0, balance - (old.baseCents ?? 0));
    values.baseCents = null;
  }
  if (id) {
    const row = tables.goals.find((g) => g.id === id && !g._del);
    if (!row) throw new Error("Esa meta ya no existe.");
    Object.assign(row, values);
    markChanged("goals", row);
    return id;
  }
  const row = { id: nextId("goals"), ...values, sort: 99, _del: 0 };
  tables.goals.push(row);
  markChanged("goals", row);
  return row.id;
}

/* ---------- Respaldo (compatible con el de Muse) ---------- */
function exportBackupText() {
  const data = sortedVisible();
  const strip = (rows) => rows.map(({ _u, _del, _v, _serverAt, deletedAt, ...rest }) => rest);
  return JSON.stringify({
    app: "mis-finanzas", version: 1, exportedAt: new Date().toISOString(),
    tables: {
      accounts: strip(data.accounts), categories: strip(data.categories), debts: strip(data.debts),
      goals: strip(data.goals), movements: strip(data.movements), recurrents: strip(data.recurrents),
    },
  }, null, 2);
}
function importBackupText(text, mode = "replace") {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error("Ese archivo no es un respaldo válido."); }
  if (!parsed || parsed.app !== "mis-finanzas" || parsed.version !== 1 || !parsed.tables) {
    throw new Error("Ese archivo no es un respaldo de esta app.");
  }
  const t = parsed.tables;
  for (const name of TABLES) {
    if (!Array.isArray(t[name])) throw new Error("Ese archivo no es un respaldo de esta app.");
    const ids = new Set(t[name].map((r) => r.id));
    if (ids.size !== t[name].length) throw new Error("Respaldo dañado: ids repetidos.");
  }
  for (const name of TABLES) for (const r of t[name]) {
    if (!r || !Number.isInteger(r.id) || r.id <= 0) throw new Error("Respaldo dañado: registro sin id válido.");
    if (name === "movements") { r.type = normalizeType(r.type); if (!isValidDate(r.date) || !Number.isFinite(r.amountCents)) throw new Error("Respaldo dañado: movimiento inválido."); }
  }
  if (typeof pendingClaimUid !== "undefined" && pendingClaimUid) throw new Error("Primero decide si los datos de este teléfono son tuyos.");
  // Prevalidación completa ANTES de tocar nada (transaccional): referencias
  // dentro del respaldo o, en fusionar, también en lo actual.
  const known = {};
  for (const name of TABLES) known[name] = new Set([...t[name].map((r) => r.id),
    ...(mode === "merge" ? tables[name].filter((r) => !r._del).map((r) => r.id) : [])]);
  for (const m of t.movements) {
    if (m.accountId != null && !known.accounts.has(m.accountId)) throw new Error("Respaldo dañado: movimiento sin cuenta.");
    if (m.toAccountId != null && !known.accounts.has(m.toAccountId)) throw new Error("Respaldo dañado: destino sin cuenta.");
    if (m.categoryId != null && !known.categories.has(m.categoryId)) throw new Error("Respaldo dañado: categoría inexistente.");
  }
  snapshotForUndo();
  if (FB.user?.uid) setLocalOwner(FB.user.uid);
  // Importación = lote inicial permitido, marcado como importación en
  // meta/settings. Solo se escriben registros que cambian de verdad:
  // importar el mismo respaldo dos veces no duplica ni reescribe nada.
  const stamp = nowMs();
  const stripSync = (r) => {
    const { _u, _del, _v, _serverAt, deletedAt, ...rest } = r || {};
    return JSON.stringify(rest);
  };
  let changed = 0;
  for (const name of TABLES) {
    const incoming = new Map(t[name].map((r) => [r.id, r]));
    for (const old of tables[name]) {
      if (mode !== "merge" && !incoming.has(old.id) && !old._del) {
        old._del = 1;
        old.deletedAt = new Date().toISOString();
        old._v = (old._v || 0) + 1;
        old._u = stamp;
        enqueue(name, old.id, "", { importBatch: true });
        changed++;
      }
    }
    for (const row of t[name]) {
      const idx = tables[name].findIndex((r) => r.id === row.id);
      const existing = idx >= 0 ? tables[name][idx] : null;
      if (existing && !existing._del && stripSync(existing) === stripSync(row)) continue;
      const clean = { ...row, _del: 0, deletedAt: null, _u: stamp, _v: (existing?._v || 0) + 1 };
      if (idx >= 0) tables[name][idx] = clean;
      else tables[name].push(clean);
      enqueue(name, row.id, "", { importBatch: true });
      changed++;
    }
  }
  if (changed > 0) {
    enqueue("meta", "settings", "", {
      importBatch: true, version: stamp,
      meta: { app: "pocima", version: 1, lastImportAt: new Date().toISOString(), importId: `import-${stamp}` },
    });
  }
  dedupeCategories();
  saveLocal();
  scheduleSync();
  migrateRefunds();
  render();
  return { accounts: t.accounts.length, movements: t.movements.length, changed,
    exportedAt: parsed.exportedAt || "", counts: Object.fromEntries(TABLES.map((n) => [n, t[n].length])) };
}
function startBlank() {
  const cats = [
    ["Salario", "income", "#8bc34a"], ["Regalos", "income", "#f6c6d8"],
    ["Intereses", "income", "#a8dadc"], ["Cashback/recompensas", "income", "#ffe5a3"],
    ["Comida", "expense", "#95d5b2"], ["Internet y cel", "expense", "#a8dadc"],
    ["Salud", "expense", "#52e07a"], ["Comisiones", "expense", "#e2e2e2"],
    ["Ocio/viajes", "expense", "#b7e4c7"], ["Transporte", "expense", "#ffd6a5"],
    ["Cargos extras", "expense", "#e2e2e2"], ["Devoluciones", "income", "#ffe5a3"], ["Familia", "expense", "#f6c6d8"],
  ];
  cats.forEach(([name, kind, color], i) => {
    if (visible("categories").some((c) => norm(c.name) === norm(name))) return;
    const row = { id: nextId("categories"), name, kind, budgetCents: 0, color, sort: i + 1, _del: 0 };
    tables.categories.push(row);
    markChanged("categories", row);
  });
  const cash = { id: nextId("accounts"), name: "Efectivo", bank: "", kind: "cash", currency: "DOP",
    openingCents: 0, last4: "", rateBps: 0, taxBps: 0, productNote: "", creditLimitCents: 0,
    adjustedLimitCents: 0, safeUseBps: 3000, guaranteeCents: 0, cutDay: 0, dueDay: 0,
    cashbackRateBps: 0, cashbackPromoRateBps: 0, cashbackPromoNote: "", qikUpActive: 0,
    qikUpRateBps: 200, qikUpNote: "", color: "#b7e4c7", sort: 1, archived: 0,
    unitsMicro: 0, quotaValueMicro: 0, quotaDate: "", _del: 0 };
  tables.accounts.push(cash);
  markChanged("accounts", cash);
}

function resetBlankTotal(typed="") {
  if (String(typed).trim().toUpperCase() !== "BORRAR") throw new Error("Escribe BORRAR para confirmar.");
  // El reset borra datos, NUNCA la sesión: dueño y sesión quedan intactos.
  const keepUid = FB.user?.uid || savedSession?.uid || localOwner() || "";
  const keepEmail = FB.user?.email || savedSession?.email || "";
  if (keepUid) { setLocalOwner(keepUid); rememberSession({ uid: keepUid, email: keepEmail }); pendingClaimUid = ""; }
  snapshotForUndo(); const stamp=nowMs(); let changed=0;
  for(const name of TABLES) for(const row of tables[name]){ if(!row._del){row._del=1;row.deletedAt=new Date().toISOString();row._v=(row._v||0)+1;row._u=stamp;enqueue(name,row.id,"",{resetBatch:true});changed++;} }
  enqueue("meta","settings","",{resetBatch:true,version:stamp,meta:{app:"pocima",version:2,blankAt:new Date().toISOString(),blankGeneration:stamp}});
  libFilter={query:"",type:"all",account:"all"}; sheetHtml=""; hechizo=null;
  try{for(const k of Object.keys(localStorage)) if(/pocima-borrador|pocima-pliegues/.test(k)) localStorage.removeItem(k);}catch{}
  saveLocal(); scheduleSync(); return {changed,generation:stamp};
}
function purgeConfirmedTombstones(){
  // Solo tras cola vacía: los tombstones ya confirmados no deben resucitar ni bloquear ids/nombres nuevos.
  if(queue.length) return 0; let n=0;
  for(const name of TABLES){const before=tables[name].length;tables[name]=tables[name].filter(r=>!r._del);n+=before-tables[name].length;}
  if(n) saveLocal(); return n;
}
/* ---------- AFI Universal: valor cuota oficial ---------- */
async function refreshAfi() {
  const acc = visible("accounts").find((a) => a.unitsMicro > 0 && /afi/i.test(`${a.name} ${a.bank}`));
  if (!acc) return { updated: false };
  const current = accountBalance(acc, visible("movements"));
  try {
    const res = await fetch("https://www.afiuniversal.com.do/funds/QuotaValues/LIQUID", {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { updated: false, balanceCents: current };
    const rows = await res.json();
    let best = null;
    for (const r of rows) {
      const valor = parseFloat(String(r.valor ?? ""));
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(r.dia ?? ""));
      if (!m || !(valor > 0)) continue;
      const date = `${m[3]}-${String(m[1]).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}`;
      if (!best || date > best.date) best = { valor, date };
    }
    if (!best || best.date <= acc.quotaDate) return { updated: false, balanceCents: current };
    snapshotForUndo();
    const newBalance = Math.round((acc.unitsMicro / 1e6) * best.valor * 100);
    const delta = newBalance - current;
    acc.quotaValueMicro = Math.round(best.valor * 1e6);
    acc.quotaDate = best.date;
    markChanged("accounts", acc);
    const ref = `afi-quota:${best.date}`;
    if (delta !== 0 && !visible("movements").some((m) => m.bankRef === ref)) {
      const cat = visible("categories").find((c) => norm(c.name) === "intereses");
      const row = {
        id: nextId("movements"), date: best.date, type: delta > 0 ? "interest" : "fee",
        amountCents: Math.abs(delta), commissionCents: 0, accountId: acc.id, toAccountId: null,
        categoryId: cat?.id ?? null, debtId: null, goalId: null, concept: "Rendimiento AFI",
        note: "Valor cuota oficial AFI Universal", currency: acc.currency, source: "manual",
        confirmedBank: 1, bankRef: ref, affectsBalance: 1,
        createdAt: new Date().toISOString(), _del: 0,
      };
      tables.movements.push(row);
      markChanged("movements", row);
    }
    return { updated: true, balanceCents: newBalance };
  } catch {
    // Sin conexión o CORS: conserva el último confirmado, sin inventar.
    return { updated: false, balanceCents: current };
  }
}

/* ---------- Firebase Auth + Firestore por registro ----------
   Modelo: users/{uid}/accounts/{id}, movements/{id}, categories/{id},
   recurrents/{id}, goals/{id}, debts/{id}, meta/settings.
   Incremental SOLO del cambio: editar un registro escribe UN documento
   (más su cashback ligado si aplica); nunca se resube todo el estado.
   Importar respaldo es el único lote, marcado como importación.
   Conflicto: gana updatedAt + version por registro; el servidor confirma
   con serverTimestamp (_serverAt) y la bajada es por cursor, no completa. */
const FB = {
  configured: false, user: null, auth: null, db: null, mods: null,
  syncing: false, lastSync: "", error: "", adapter: null, metaKnown: false, pendingMergeUid: "",
  authKnown: false,
};
/* Seguridad: sin sesión la app se ve en blanco (solo Entrar/Crear cuenta);
   los datos locales se preservan pero NO se renderizan. La sesión ya
   iniciada se recuerda en el teléfono para entrar sin internet; cerrar
   sesión borra ese recuerdo y bloquea de inmediato. */
const SESSION_KEY = "pocima-sesion-v1";
const savedSession = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; } })();
const isLocked = () => (!FB.user && !savedSession?.uid) || Boolean(localOwner() && savedSession?.uid && !FB.user && localOwner() !== savedSession.uid);
/* Aislamiento por cuenta: los datos locales tienen dueño (uid). Otra
   cuenta nunca ve ni mezcla datos ajenos: al cambiar, lo del dueño
   anterior se guarda aparte y esta cuenta abre en blanco o con lo suyo.
   Datos sin dueño NO se asignan solos a una cuenta nueva: reclamo
   explícito confirmado o empezar en blanco (quedan guardados aparte). */
const OWNER_KEY = "pocima-dueno-v1";
let pendingClaimUid = "";
const localOwner = () => { try { return localStorage.getItem(OWNER_KEY) || ""; } catch { return ""; } };
const setLocalOwner = (uid) => { try { localStorage.setItem(OWNER_KEY, uid || ""); } catch { /* idem */ } };
const hasLocalData = () => queue.length > 0 || TABLES.some((t) => tables[t].length > 0);
function stashLocal(key) {
  try {
    localStorage.setItem(`${STATE_KEY}:${key}`, JSON.stringify(tables));
    localStorage.setItem(`${QUEUE_KEY}:${key}`, JSON.stringify(queue));
  } catch { /* lleno */ }
}
function loadStash(key) {
  tables = emptyTables(); queue = [];
  try {
    const raw = localStorage.getItem(`${STATE_KEY}:${key}`);
    if (raw) { const p = JSON.parse(raw); for (const t of TABLES) tables[t] = Array.isArray(p[t]) ? p[t] : []; }
    const q = JSON.parse(localStorage.getItem(`${QUEUE_KEY}:${key}`) || "[]");
    if (Array.isArray(q)) queue = q;
  } catch { /* en blanco */ }
  migrateRefunds();
  dedupeCategories();
}
function clearTransientState() {
  undoSnapshot = null; noticeQueue = []; syncNoticeWaiters = []; sheetHtml = "";
  if (typeof hechizo !== "undefined") hechizo = null;
  FB.syncGen = (FB.syncGen || 0) + 1;
}
function activateUser(user) {
  if (!user?.uid) return;
  if (FB.lastUid && FB.lastUid !== user.uid) clearTransientState();
  FB.lastUid = user.uid;
  const owner = localOwner();
  if (owner === user.uid) { pendingClaimUid = ""; prepareMergeForUser(user); return; }
  if (!owner && hasLocalData()) { pendingClaimUid = user.uid; return; } // reclamo explícito
  if (owner && owner !== user.uid) stashLocal(owner);
  loadStash(user.uid);
  setLocalOwner(user.uid);
  pendingClaimUid = "";
  saveLocal();
  prepareMergeForUser(user);
}
function rememberSession(user) {
  try {
    if (user?.uid) localStorage.setItem(SESSION_KEY, JSON.stringify({ uid: user.uid, email: user.email || "" }));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* sin almacenamiento */ }
  if (savedSession) { savedSession.uid = user?.uid || ""; savedSession.email = user?.email || ""; }
}
const SYNC_CURSOR_KEY = "pocima-sync-cursor-v1";
const MERGED_UIDS_KEY = "pocima-merged-uids-v1";
let syncCursorMs = 0;
let syncCursorUid = "";
function loadSyncCursor(uid) {
  syncCursorUid = uid || "";
  syncCursorMs = uid ? (Number(localStorage.getItem(`${SYNC_CURSOR_KEY}:${uid}`) || 0) || 0) : 0;
}
function saveSyncCursor() {
  if (!syncCursorUid) return;
  try { localStorage.setItem(`${SYNC_CURSOR_KEY}:${syncCursorUid}`, String(syncCursorMs)); } catch { /* idem */ }
}
function mergedUids() {
  try { const v = JSON.parse(localStorage.getItem(MERGED_UIDS_KEY) || "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
/* Importar primero y crear la cuenta después: al entrar, TODO lo local
   (importado o no) se encola una vez por cuenta y se mezcla por registro
   contra Firestore. Mismo id + mismo contenido = 0 escrituras; si el
   servidor tiene algo más nuevo, gana ese y no se borra nada local.
   Idempotente: repetir login/sync no duplica. */
function prepareMergeForUser(user) {
  if (!user?.uid || localOwner() !== user.uid) return; // nunca datos ajenos/sin reclamar
  loadSyncCursor(user.uid);
  FB.pendingMergeUid = mergedUids().includes(user.uid) ? "" : user.uid;
  if (!FB.pendingMergeUid) return;
  syncCursorMs = 0; // primera mezcla: bajar todo lo de esta cuenta
  for (const name of TABLES) for (const row of tables[name]) enqueue(name, row.id);
  saveLocal();
}
function firebaseConfigured() {
  const c = window.POCIMA_FIREBASE_CONFIG || {};
  return Boolean(c.apiKey && c.projectId && !String(c.apiKey).startsWith("PEGAR") && !String(c.projectId).startsWith("PEGAR"));
}
let syncTimer = null;
let syncAgain = false;
let syncRetryDelay = 0;
function scheduleSync(delay = 600) {
  if (!FB.adapter) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { void syncNow(); }, delay);
}
async function loadFirebase() {
  if (FB.mods) return FB.mods;
  const v = "10.12.2";
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(window.POCIMA_FIREBASE_CONFIG);
  FB.auth = authMod.getAuth(app);
  FB.db = fsMod.getFirestore(app);
  try {
    await fsMod.enableIndexedDbPersistence(FB.db);
  } catch { /* varias pestañas: Firestore sigue con su caché en memoria */ }
  FB.mods = { ...authMod, ...fsMod };
  return FB.mods;
}
/* Adaptador Firestore real: un documento por registro. */
function firestoreAdapter(uid, mods) {
  const ref = (table, id) => mods.doc(FB.db, "users", uid, table, String(id));
  return {
    serverTimestamp: () => mods.serverTimestamp(),
    async get(table, id) {
      const snap = await mods.getDoc(ref(table, id));
      return snap.exists() ? snap.data() : null;
    },
    async put(table, id, data) {
      const { _serverAt, ...rest } = data;
      const clean = JSON.parse(JSON.stringify(rest, (k, v) => v === undefined ? null : v));
      await mods.setDoc(ref(table, id), { ...clean, _serverAt: mods.serverTimestamp() });
    },
    async putMeta(data) {
      await mods.setDoc(ref("meta", "settings"), data, { merge: true });
    },
    async getMeta() {
      const snap = await mods.getDoc(ref("meta", "settings"));
      return snap.exists() ? snap.data() : null;
    },
    async changedSince(cursorMs) {
      const out = [];
      for (const table of TABLES) {
        const col = mods.collection(FB.db, "users", uid, table);
        const q = cursorMs > 0
          ? mods.query(col, mods.where("_serverAt", ">=", mods.Timestamp.fromMillis(cursorMs)))
          : col;
        const snap = await mods.getDocs(q);
        snap.forEach((d) => out.push({ table, id: d.id, data: d.data() }));
      }
      return out;
    },
  };
}
async function initFirebase() {
  FB.configured = firebaseConfigured();
  if (!FB.configured) { FB.authKnown = true; render(); return; }
  try {
    const mods = await loadFirebase();
    mods.onAuthStateChanged(FB.auth, async (user) => {
      FB.authKnown = true;
      FB.user = user;
      rememberSession(user);
      FB.error = "";
      FB.adapter = user ? firestoreAdapter(user.uid, mods) : null;
      FB.metaKnown = false;
      if (user) activateUser(user); else { FB.pendingMergeUid = ""; pendingClaimUid = ""; loadSyncCursor(""); }
      render();
      if (user && !pendingClaimUid) await syncNow();
    });
  } catch (e) {
    FB.error = "Error de sincronización";
    render();
  }
}
async function firebaseLogin(email, password, create) {
  if (!FB.configured) throw new Error("Falta conectar Firebase: completa firebase-config.js.");
  const mods = await loadFirebase();
  if (create) await mods.createUserWithEmailAndPassword(FB.auth, email, password);
  else await mods.signInWithEmailAndPassword(FB.auth, email, password);
}
async function firebaseLogout() {
  clearTransientState();
  if (FB.auth) { try { const mods = await loadFirebase(); await mods.signOut(FB.auth); } catch { /* bloqueo local igual */ } }
  FB.user = null;
  FB.adapter = null;
  rememberSession(null);
  sheetHtml = "";
  undoSnapshot = null;
  noticeQueue = []; syncNoticeWaiters = []; finishNotice();
  tab = "inicio";
  setNotice("Sesión cerrada.");
  render();
}
const sameRecordContent = (a, b) => {
  const strip = (r) => {
    const { _serverAt, ...rest } = r || {};
    return JSON.stringify(rest);
  };
  return strip(a) === strip(b);
};
/* Sube SOLO la cola (documentos cambiados) y baja SOLO lo cambiado desde
   el cursor. Reintentar la misma operación no duplica: el documento es
   el mismo id+versión y si el servidor ya lo tiene, no se reescribe. */
const SYNC_TIMEOUT_MS = 12000;
const SYNC_DEADLINE_MS = 30000;
let syncDeadlineAt = 0;
function syncCall(promise) {
  // Firestore puede dejar una promesa esperando red/servidor sin resolver:
  // sin límite, el aviso quedaba en Sincronizando para siempre. Al vencer,
  // se muestra Error/Pendiente y la cola se conserva para reintentar
  // (mismo id de documento: reintentar no duplica).
  let timer;
  const remaining = syncDeadlineAt ? Math.max(1000, syncDeadlineAt - Date.now()) : SYNC_TIMEOUT_MS;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("sync-timeout")), Math.min(SYNC_TIMEOUT_MS, remaining)); }),
  ]).finally(() => clearTimeout(timer));
}
async function syncNow() {
  if (!FB.adapter) return { writes: 0 };
  if (pendingClaimUid) return { writes: 0, pendingClaim: true };
  if (FB.user?.uid && localOwner() && localOwner() !== FB.user.uid) return { writes: 0, wrongOwner: true };
  if (FB.user?.uid) queue = queue.filter((q) => !q.ownerUid || q.ownerUid === FB.user.uid);
  if (FB.syncing) { syncAgain = true; return { writes: 0, queued: true }; }
  if (!navigator.onLine && !FB.adapter.allowOfflineTest) {
    FB.error = "";
    settleSyncWaiters("offline");
    renderSyncStatus();
    return { writes: 0 };
  }
  // Cambios que esperaban conexión: ahora sí va primero Sincronizando.
  for (const w of syncNoticeWaiters) {
    if (!w.syncNoticeShown) {
      w.syncNoticeShown = true;
      setNotice(`Sincronizando ${pluralUnit(w.count, w.unit)}…`, "warn", { key: `sync:${w.id}`, undoSnapshot: w.undoSnapshot });
    }
  }
  for(const op of queue) if(op.state!=="error") op.state="uploading";
  FB.syncing = true;
  const syncGen = FB.syncGen || 0;
  const adapter = FB.adapter;
  syncDeadlineAt = Date.now() + SYNC_DEADLINE_MS;
  FB.error = "";
  renderSyncStatus();
  let writes = 0;
  try {
    // Bajar lo cambiado y fusionar por registro (gana el más reciente).
    const remoteDocs = await syncCall(adapter.changedSince(syncCursorMs));
    if ((FB.syncGen || 0) !== syncGen || FB.adapter !== adapter) throw new Error("sync-user-changed");
    let changedLocal = false;
    let maxServerMs = syncCursorMs;
    for (const { table, data } of remoteDocs) {
      if (!TABLES.includes(table) || !data || data.id == null) continue;
      const serverMs = data._serverAt?.toMillis ? data._serverAt.toMillis()
        : (typeof data._serverAt === "number" ? data._serverAt : 0);
      if (serverMs > maxServerMs) maxServerMs = serverMs;
      const local = tables[table].find((r) => r.id === data.id);
      if (!local) {
        tables[table].push(data);
        changedLocal = true;
      } else if (isNewerRecord(data, local)) {
        tables[table][tables[table].indexOf(local)] = { ...data, type: table === "movements" ? normalizeType(data.type) : data.type };
        changedLocal = true;
        queue = queue.filter((q) => !(q.table === table && q.id === local.id && (q.version || 0) <= (data._v || 0)));
      } else if (isNewerRecord(local, data)) {
        enqueue(table, local.id);
      }
    }
    if (maxServerMs > syncCursorMs) {
      // Guardar primero los datos fusionados; solo después avanzar el cursor.
      saveLocal();
      syncCursorMs = maxServerMs;
      saveSyncCursor();
    }
    dedupeCategories();
    // Meta una sola vez por sesión si no existe (no en cada sincronización).
    // Si la cola ya trae meta (importación), esa escritura es la de meta.
    if (queue.some((q) => q.table === "meta")) FB.metaKnown = true;
    if (!FB.metaKnown) {
      const meta = await syncCall(adapter.getMeta());
      if (!meta) {
        await syncCall(adapter.putMeta({ app: "pocima", version: 1, createdAt: new Date().toISOString() }));
        writes++;
      }
      FB.metaKnown = true;
    }
    // Subir la cola: un documento por registro cambiado.
    let opErrors = 0;
    for (const op of [...queue]) {
      if ((FB.syncGen || 0) !== syncGen) throw new Error("sync-user-changed");
      try {
      if (op.table === "meta") {
        await syncCall(adapter.putMeta(op.meta || { app: "pocima", version: 1 }));
        writes++;
        queue = queue.filter((q) => q.opId !== op.opId);
        continue;
      }
      const row = tables[op.table]?.find((r) => r.id === op.id);
      if (!row) {
        queue = queue.filter((q) => q.opId !== op.opId);
        continue;
      }
      const remote = await syncCall(adapter.get(op.table, op.id));
      if ((FB.syncGen || 0) !== syncGen || FB.adapter !== adapter) throw new Error("sync-user-changed");
      if (remote && isNewerRecord(remote, row)) {
        // Sesión vieja: no sobrescribe. Adopta el registro más nuevo.
        tables[op.table][tables[op.table].indexOf(row)] = { ...remote };
        changedLocal = true;
        queue = queue.filter((q) => q.opId !== op.opId);
        continue;
      }
      if (remote && sameRecordContent(remote, row)) {
        // Ya estaba en el servidor (reintento tras cierre): 0 escrituras.
        queue = queue.filter((q) => q.opId !== op.opId);
        continue;
      }
      await syncCall(adapter.put(op.table, op.id, { ...row, _serverAt: adapter.serverTimestamp() }));
      writes++;
      queue = queue.filter((q) => q.opId !== op.opId);
      } catch (opErr) {
        opErrors++;
        const queued = queue.find((q) => q.opId === op.opId);
        if (queued) { queued.attempts=(queued.attempts||0)+1; queued.state="error"; queued.lastError=String(opErr?.message||opErr||"error"); }
        if (Date.now() > syncDeadlineAt) break;
      }
    }
    if (opErrors && queue.length) throw new Error("sync-partial");
    FB.lastSync = new Date().toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
    try { localStorage.setItem(`pocima-last-sync:${FB.user?.uid || ""}`, FB.lastSync); } catch { /* idem */ }
    FB.error = "";
    syncRetryDelay = 0;
    if (FB.pendingMergeUid) {
      const uids = mergedUids();
      if (!uids.includes(FB.pendingMergeUid)) {
        uids.push(FB.pendingMergeUid);
        try { localStorage.setItem(MERGED_UIDS_KEY, JSON.stringify(uids)); } catch { /* idem */ }
      }
      FB.pendingMergeUid = "";
      saveSyncCursor();
    }
    purgeConfirmedTombstones();
    saveLocal();
    settleSyncWaiters("ok");
    render(); // totales siempre recalculados tras sync/import/undo/wipe
    return { writes };
  } catch (e) {
    FB.error = "Error de sincronización";
    settleSyncWaiters("error");
    saveLocal();
    renderSyncStatus();
    return { writes, error: e };
  } finally {
    FB.syncing = false;
    syncDeadlineAt = 0;
    // Siempre refrescar al terminar: Sincronizado solo si cola vacía y
    // sin error; si no, Pendiente/Error. Nunca quedarse en Sincronizando.
    renderSyncStatus();
    if (syncAgain) { syncAgain = false; scheduleSync(100); }
    else if (queue.length && navigator.onLine) {
      // Error accionable y reintento automático con espera creciente:
      // nunca queda colgado en Sincronizando ni pierde la cola.
      syncRetryDelay = FB.error ? Math.min(30000, syncRetryDelay ? syncRetryDelay * 2 : 5000) : 600;
      scheduleSync(syncRetryDelay);
    }
  }
}
function syncStateLabel() {
  if (!FB.configured && !FB.adapter) return "Falta conectar Firebase · modo local sin internet.";
  if (!FB.user && !FB.adapter) return "Datos en este teléfono · crea tu cuenta para sincronizar";
  if (FB.error) return "Error de sincronización";
  if (FB.syncing) return "Sincronizando…";
  if (queue.length) return "Pendiente";
  const last = FB.lastSync || (() => { try { return localStorage.getItem(`pocima-last-sync:${FB.user?.uid || ""}`) || ""; } catch { return ""; } })();
  return last ? `Sincronizado ${last}` : "Sincronizado";
}
function renderSyncStatus() {
  const el = $("#sync-status");
  if (el) el.innerHTML = syncStatusHtml();
}
function syncStatusHtml() {
  const label = syncStateLabel();
  if (label.startsWith("Falta") || label.startsWith("Datos en este")) return label;
  const email = esc(FB.user?.email || "");
  const detail = label === "Error de sincronización"
    ? `${email ? `${email} · ` : ""}tus cambios están guardados en el teléfono.`
    : label === "Sincronizando…"
      ? `${email}`
      : label === "Pendiente"
      ? `${email ? `${email} · ` : ""}${queue.length} cambio${queue.length === 1 ? "" : "s"} por subir${navigator.onLine ? "" : " · sin conexión"}.`
      : `${email}`;
  const retry = !label.startsWith("Sincronizado") && label !== "Sincronizando…"
    ? ` <button type="button" class="btn-soft" style="padding:.3rem .8rem;min-height:2.25rem" data-action="sync-now">Reintentar</button>`
    : "";
  return `<b>${label}</b>${detail ? ` · ${detail}` : ""}${retry}`;
}
function offlineBannerHtml() { return ""; }
/* Gancho mínimo de integración/pruebas: permite conectar un adaptador
   (Firestore real o simulado local) sin tocar la lógica de sincronización. */
window.PocimaSync = (location.hostname === "localhost" || location.hostname === "127.0.0.1" || location.protocol === "file:") ? {
  setAdapter(adapter, user) {
    FB.adapter = adapter;
    FB.configured = true;
    FB.user = user || { email: "prueba@pocima.test", uid: "test-uid" };
    FB.authKnown = true; rememberSession(FB.user);
    FB.metaKnown = false;
    prepareMergeForUser(FB.user);
    FB.error = "";
    render();
  },
  syncNow,
  announceChange,
  notices: () => ({ active: noticeActive?.msg || "", queued: noticeQueue.map((n) => n.msg) }),
  label: () => syncStateLabel(),
  queue: () => [...queue],
  cursor: () => syncCursorMs,
  resetCursor() {
    syncCursorMs = 0;
    try { localStorage.removeItem(SYNC_CURSOR_KEY); if (syncCursorUid) localStorage.removeItem(`${SYNC_CURSOR_KEY}:${syncCursorUid}`); } catch { /* idem */ }
  },
} : undefined;

/* ---------- Hechizo lector (PDF.js + OCR en el cliente) ----------
   El PDF o la imagen se leen en el teléfono y NO se guardan. La vista
   previa es editable y nada se guarda hasta confirmar. Si la lectura
   necesita red la primera vez (librerías CDN), luego quedan en caché. */
/* Limpia ruido del lector sin perder la referencia: fecha/moneda fuera,
   referencia larga a nota, OCR común corregido. */
function cleanImportConcept(rawConcept) {
  let concept = String(rawConcept || "").replace(/\s+/g, " ").trim();
  const refs = [];
  concept = concept
    .replace(/^\d{4}[\/-]\d{1,2}[\/-]\d{1,2}\s+/, "")
    .replace(/^\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\s+/, "")
    .replace(/^\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?:\s+\d{4})?\s+/i, "")
    .replace(/^\d{1,2}(?:ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\s+/i, "")
    .replace(/^(?:RD\$|US\$|DOP|USD|\$)\s*/i, "")
    .replace(/\s+(?:RD\$|US\$|DOP|USD|\$)\s*$/i, "")
    .replace(/\s+(?:RD\$|US\$)\s*-?[\d.,]+\s*$/i, "");
  concept = concept.replace(/\b(?:ref(?:erencia)?\.?|aut(?:orizacion)?\.?|confirmacion)\s*:?\s*#?\s*([A-Za-z0-9-]{4,40})\b/gi,
    (_, ref) => { refs.push(ref); return " "; });
  concept = concept.replace(/\b(\d{7,})\b/g, (_, ref) => { refs.push(ref); return " "; });
  concept = concept.replace(/\s*\bwww\.[^\s]+.*$/i, "")
    .replace(/\s+\b(?:santo domingododom|mountain viewcausa|causa|santo domingo|dominican republic|republica dominicana)\s*$/i, "")
    .replace(/\b([A-Za-z]{2,})0([A-Za-z]{2,})\b/g, "$1o$2")
    .replace(/\b0([A-Za-z]{3,})\b/g, "O$1")
    .replace(/\b(supermercad0|colmado|farmaci a)\b/gi, (m) => m.replace(/0/g, "o").replace(/\s/g, ""))
    .replace(/\b(?:pos|compra|pago)\s*\*\s*/gi, " ")
    .replace(/\*+/g, " ")
    .replace(/\b(?:do|rd|dom|rep\.?)\s*$/i, "")
    .replace(/[|•_]+/g, " ")
    .replace(/\s*[-–—:]\s*$/, "")
    .replace(/\s+/g, " ").trim();
  // Palabra repetida por solape OCR.
  concept = concept.replace(/\b(\w{3,})\s+\1\b/gi, "$1");
  if (concept.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g,"").replace(/[^A-ZÁÉÍÓÚÑ]/g,"").length >= concept.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g,"").length * 0.8 && /[A-ZÁÉÍÓÚÑ]/.test(concept)) {
    concept = concept.toLowerCase().replace(/(^|\s)([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase());
  }
  return { concept: concept.slice(0, 160), reference: refs[0] || "",
    note: refs.length ? `Ref. ${[...new Set(refs)].join(", ")}` : "" };
}
function isReturnedPaymentConcept(concept) {
  const c = norm(concept);
  return /(payment return|devolucion de pago|pago devuelto|returned payment|payment returned)/.test(c) &&
    !/(prepaid|recompensa|cashback)/.test(c);
}
function classifyRow(concept, direction, statementKind, modelType) {
  const c = norm(concept);
  if (/(cargo mensual|uso de td|manejo de cuenta|comision|cargo por|mantenimiento|anualidad|impuesto|itbis|dgii|interes.*financiamiento|mora)/.test(c) && direction === "debit") return "fee";
  // Pago devuelto que sale/sube deuda: reverso del pago, nunca gasto.
  if (isReturnedPaymentConcept(concept) && direction === "debit") return "reversal";
  if (isReversalConcept(concept)) return "reversal";
  if (isRefundConcept(concept) && !isReturnedPaymentConcept(concept)) return "refund";
  if (/(payment return|recompensas? qik|cashback|cash back)/.test(c)) return "cashback";
  if (/(pago intereses|intereses cta|interes acreditado|interes pagado|capitalizacion de intereses|credito a cuenta)/.test(c) && direction === "credit") return "interest";
  if (/(capitalizacion de intereses|impuestos? \(10%\)|impuesto sobre intereses)/.test(c) && direction === "debit") return "fee";
  if (statementKind === "credit_card") {
    if (direction === "credit" && /(cashback|cash back|recompensa)/.test(c)) return "cashback";
    if (direction === "credit" && /ajuste a favor/.test(c)) return "income";
    if (direction === "credit") return "card_payment";
    return "expense";
  }
  if (direction === "credit" && /(cashback|cash back|recompensa)/.test(c)) return "cashback";
  if (direction === "credit" && /(ganancia|rendimiento)/.test(c)) return "interest";
  if (direction === "debit" && /(pago.*tarjeta|pago tc\b)/.test(c)) return "card_payment";
  if (direction === "debit" && /(pago.*prestamo|abono.*prestamo|cuota.*prestamo)/.test(c)) return "loan_payment";
  if (direction === "credit" && /(prestamo recibido|desembolso.*prestamo)/.test(c)) return "loan_received";
  if (/^(transf|transferencia)\b/.test(c) || /(pago a cta\.? ?destino|transferencia recibida|pago al instante|lbtr|ach|aporte afi|aporte bdi|aporte|inversion|a mi cuenta|desde mi cuenta)/.test(c)) return "transfer";
  if (/^(mb|toke)\b/.test(c) || /\bmb (a|desde)\b/.test(c)) return "transfer"; // Popular: MB/TOKE
  if (direction === "credit" && /^oficina\b/.test(c)) return "income"; // depósito en oficina
  if (direction === "debit" && /^(banco (popular|bhd|banreservas)|retiro)/.test(c)) return "transfer";
  if (/interes/.test(c) && direction === "credit") return "interest";
  if (direction === "credit" && modelType === "expense") return "income";
  if (direction === "debit" && modelType === "income") return "expense";
  return modelType;
}
function suggestCategoryName(concept, type, direction) {
  const c = norm(concept);
  if (type === "refund") return "Devoluciones";
  if (type === "fee") return /(cargo mensual|uso de td|manejo de cuenta|anualidad)/.test(c) ? "Cargos extras" : "Comisiones";
  if (type === "interest") return "Intereses";
  if (type === "cashback" || type === "cashback_pending") return "Cashback/recompensas";
  if (type === "reversal") return ""; // categoría del original o Sin categoría
  if (/(cargo mensual|uso de td|manejo de cuenta|anualidad)/.test(c)) return "Cargos extras";
  if (["loan_received", "loan_payment"].includes(type)) return "";
  if (["transfer", "card_payment"].includes(type)) {
    if (/(internet|claro|altice|edesur|edenorte|edeeste|electricidad|agua|telefono|celular)/.test(c)) return "Internet y cel";
    if (/(colegio|escuela|matricula)/.test(c)) return "Colegio";
    if (/(farmacia|clinica|hospital|salud)/.test(c)) return "Salud";
    if (/(supermercado|colmado|comida|mercado)/.test(c)) return "Comida";
    return "";
  }
  const rules = [
    ["Salario", /(salario|sueldo|nomina|pago de nomina|empleador)/],
    ["Regalos", /(regalo|gift|bono|bonificacion)/],
    ["Internet y cel", /(claro|altice|internet|telefono|celular|recarga|viva|wind|telecable|fibra|edesur|edenorte|edeeste|electricidad|caasd|inapa|telecom)/],
    ["Salud", /(farmacia|medico|clinica|hospital|laboratorio|salud|dental|odontolog|optica|seguro medico|gmp|carol|los hidalgos|homs|cedimat)/],
    ["Colegio", /\b(colegio|escuela|matricula|uniforme|libro escolar|utiles|universidad|uapa|intec|pucmm|uasd)\b/],
    ["Comida", /(supermarket|supermercado|minimarket|colmado|mercado|comida|restaurante|pizzeria|burger|pollo|carne|panaderia|cafeteria|delivery|pedidosya|uber eats|bravo|jumbo|sirena|\bole\b|plaza lama|pricesmart|nacional|pola|zaglul|iberia|carrefour|mcdonald|kfc|wendy|domino|pizza hut|starbucks)/],
    ["Chucherías", /(chucheria|dulce|helado|snack|galleta|chocolate|refresco|bon|helados)/],
    ["Temu/compras personales", /(temu|shein|amazon|ebay|aliexpress|compra personal|tienda|mall|ropa|zapato|bolso|ikea|corripio|la sirena|multicentro|cuesta|jumbo hogar)/],
    ["Ocio/viajes", /(roblox|garena|minecraft|patreon|netflix|spotify|youtube|disney|hbo|max|cine|juego|viaje|hotel|vuelo|airbnb|ocio|steam|playstation|xbox|nintendo|apple|google|paypal)/],
    ["Transporte", /(uber|didi|taxi|gasolina|combustible|peaje|transporte|\bbus\b|metro|parqueo|shell|texaco|total energies|sunix|next|esso|isla)/],
    ["Familia", /\b(familia|mama|papa|abuela|tio|tia|hermano|hermana)\b/],
    ["Cargos extras", /(cargo extra|mora|penalidad|multa|recargo)/],
  ];
  for (const [name, re] of rules) if (re.test(c)) return name;
  return "";
}
function detectBankName(text) {
  const raw = String(text || "");
  // El logo puede ser imagen (Banfondesa): el IBAN DO..ACFE lo identifica.
  if (/ACFE\d{6,}/i.test(raw.replace(/[\s-]/g, ""))) return "Banfondesa";
  const aliases = [
    ["AFI Universal", /(afi universal|universal liquidez)/],
    ["Banfondesa", /(banfondesa|fondesa)/],
    ["Banreservas", /(banreservas|banco de reservas)/],
    ["Popular", /(banco popular|popular)/],
    ["Qik", /\bqik\b/],
    ["BDI", /(banco bdi|\bbdi\b)/],
  ];
  const findIn = (chunk) => {
    const f = norm(chunk); let best = "", bestAt = Infinity;
    for (const [name, re] of aliases) {
      const m = f.match(re);
      if (m && m.index < bestAt) { best = name; bestAt = m.index; }
    }
    return best;
  };
  // Banco del encabezado, antes de la tabla: un cajero/comercio Popular
  // dentro de los movimientos NO convierte el estado en Popular.
  const tableAt = norm(raw).search(/fecha\s+referencia\s+descripcion/);
  const header = tableAt > 0 ? raw.slice(0, tableAt) : raw.split(/\n/).slice(0, 8).join("\n");
  return findIn(header) || (tableAt > 0 ? "" : findIn(raw));
}
function labeledMoney(raw, labels) {
  for (const label of labels) {
    const m = raw.match(new RegExp(`${label}[^\\d-]{0,35}(-?[\\d]{1,3}(?:[.,]\\d{3})*[.,]\\d{2}|-?\\d+[.,]\\d{2})`, "i"));
    if (m) return parseAmountToken(m[1]);
  }
  return null;
}
function labeledText(raw, labels) {
  for (const label of labels) {
    const m = raw.match(new RegExp(`${label}\\s*:?\\s*([^\\n]{2,90})`, "i"));
    if (m) return m[1].replace(/\s+/g, " ").trim().slice(0, 120);
  }
  return "";
}
function extractReference(raw) {
  const m = raw.match(/(?:referencia|ref\.?|no\.?\s*(?:de\s*)?(?:transaccion|operacion|confirmacion)|confirmacion|autorizacion)\s*:?\s*#?\s*([A-Za-z0-9-]{4,40})/i);
  return m ? m[1] : "";
}
function extractOriginalReference(raw) {
  const m = String(raw || "").match(/(?:referencia|ref\.?|transacci[oó]n|operaci[oó]n|compra|cargo)\s+original\s*:?\s*#?\s*([A-Za-z0-9-]{4,40})/i) ||
    String(raw || "").match(/original\s+(?:referencia|ref\.?)\s*:?\s*#?\s*([A-Za-z0-9-]{4,40})/i);
  return m ? m[1] : "";
}
function extractOriginalDate(raw, yearGuess) {
  const m = String(raw || "").match(/fecha\s+original\s*:?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?)/i);
  if (!m) return "";
  const tok = m[1];
  if (/^\d{4}-/.test(tok)) return isValidDate(tok) ? tok : "";
  const parts = tok.split(/[\/.\-]/).map(Number);
  const yy = parts[2] ? (String(parts[2]).length === 2 ? 2000 + parts[2] : parts[2]) : yearGuess;
  const d = `${yy}-${String(parts[1]).padStart(2, "0")}-${String(parts[0]).padStart(2, "0")}`;
  return isValidDate(d) ? d : "";
}
function extractDocumentDate(raw, yearGuess) {
  const labeled = raw.match(/(?:fecha(?:\s+de\s+(?:transaccion|pago|operacion))?|dia)\s*:?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?|\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*(?:\s+(?:de\s+)?\d{4})?)/i);
  const tok = labeled?.[1] || "";
  let m = tok.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return isValidDate(tok) ? tok : "";
  m = tok.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/);
  if (m) {
    const yy = m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : String(yearGuess);
    const d = `${yy}-${String(m[2]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
    return isValidDate(d) ? d : "";
  }
  m = tok.match(/^(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)/i);
  if (m) {
    const yy = (tok.match(/\b(20\d{2})\b/) || [])[1] || yearGuess;
    const d = `${yy}-${String(MONTHS_ES[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
    return isValidDate(d) ? d : "";
  }
  return "";
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Sin internet: la lectura espera conexión la primera vez."));
    document.head.appendChild(s);
  });
}
async function loadScriptAny(sources, ready, label) {
  let lastError = null;
  for (const src of sources) {
    try {
      await loadScript(src);
      if (ready()) return src;
    } catch (e) { lastError = e; }
  }
  throw new Error(label || lastError?.message || "Sin internet: la lectura espera conexión la primera vez.");
}
const PDFJS_SOURCES = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
  "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js",
];
async function loadPdfJs() {
  if (window.pdfjsLib) return;
  const src = await loadScriptAny(PDFJS_SOURCES, () => Boolean(window.pdfjsLib),
    "No cargó el lector PDF. Revisa tu internet y reintenta.");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = src.replace("pdf.min.js", "pdf.worker.min.js");
}
const TESSERACT_SOURCES = [
  "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
  "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.0.4/tesseract.min.js",
];
async function loadTesseract() {
  if (window.Tesseract?.recognize) return;
  const src = await loadScriptAny(TESSERACT_SOURCES, () => Boolean(window.Tesseract?.recognize),
    "No cargó el lector de imágenes. Revisa tu internet y reintenta; si sigue, sube el PDF.");
  window.__pocimaTesseractBase = src.slice(0, src.lastIndexOf("/") + 1);
}
async function extractPdfText(file, password) {
  await loadPdfJs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  if (!head.includes("%PDF-")) throw new Error("Eso no es un PDF.");
  let pdf;
  try {
    pdf = await window.pdfjsLib.getDocument({ data: bytes, ...(password ? { password } : {}) }).promise;
  } catch (e) {
    if (e && e.name === "PasswordException") {
      throw new Error(e.code === 2 || password ? "Esa clave no abrió el PDF." : "Este PDF tiene clave. Escríbela y se abre solo.");
    }
    throw new Error("PDF dañado. Descárgalo otra vez.");
  }
  const pages = [];
  const total = Math.min(pdf.numPages, 100);
  for (let p = 1; p <= total; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = new Map();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const x = item.transform[4] ?? 0;
      const y = Math.round((item.transform[5] ?? 0) / 3) * 3;
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push({ x, w: item.width || 0, str: item.str.trim() });
    }
    const sortedLines = [...lines.entries()].sort((a, b) => b[0] - a[0])
      .map(([, parts]) => parts.sort((a, b) => a.x - b.x));
    // Columnas Débito/Crédito/Saldo por posición real: al unir el texto
    // se perdería si un monto entra o sale. Se marca [D]/[C]/[S].
    let cols = null;
    pages.push(sortedLines.map((parts) => {
      const words = parts.map((part) => norm(part.str));
      const di = words.findIndex((w) => w === "debito" || w === "retiros");
      const ci = words.findIndex((w) => w === "credito" || w === "depositos");
      const si = words.findIndex((w) => w === "saldo" || w === "balance");
      if (di >= 0 && ci > di && si > ci) {
        const center = (part) => part.x + (part.w || 0) / 2;
        cols = { dc: (center(parts[di]) + center(parts[ci])) / 2,
          cs: (center(parts[ci]) + center(parts[si])) / 2 };
      }
      return parts.map((part) => {
        if (cols && /^-?[\d]{1,3}(?:[.,]\d{3})*[.,]\d{2}$|^-?\d+[.,]\d{2}$/.test(part.str)) {
          const c = part.x + (part.w || 0) / 2;
          return `${c < cols.dc ? "[D]" : c < cols.cs ? "[C]" : "[S]"}${part.str}`;
        }
        return part.str;
      }).join(" ");
    }).join("\n"));
    page.cleanup();
  }
  try { await pdf.destroy(); } catch { /* ya cerrado */ }
  return pages.join("\n");
}
async function decodeImageSource(file) {
  // createImageBitmap falla en algunos navegadores de teléfono aunque el
  // JPG sea válido (o el selector entregue otro tipo): se prueba también
  // con el tipo real según la firma del archivo y con <img>, que es la
  // vía que el navegador usa para mostrar la foto.
  try { return await createImageBitmap(file); } catch { /* sigue */ }
  let blob = file;
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const ascii = String.fromCharCode(...head);
    const mime = head[0] === 0xff && head[1] === 0xd8 ? "image/jpeg"
      : ascii.startsWith("\x89PNG") ? "image/png"
      : ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP" ? "image/webp"
      : ascii.startsWith("GIF8") ? "image/gif"
      : ascii.slice(4, 8) === "ftyp" && /avif|avis/.test(ascii.slice(8, 16)) ? "image/avif"
      : ascii.slice(4, 8) === "ftyp" && /heic|heix|hevc|mif1|msf1/.test(ascii.slice(8, 16)) ? "image/heic"
      : "";
    if (mime && file.type !== mime) blob = new Blob([file], { type: mime });
  } catch { /* sin firma legible */ }
  if (blob !== file) {
    try { return await createImageBitmap(blob); } catch { /* sigue */ }
  }
  const loadImg = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => (img.naturalWidth ? resolve(img) : reject(new Error("sin tamaño")));
    img.onerror = reject;
    img.src = src;
  });
  for (const candidate of [blob, file]) {
    const url = URL.createObjectURL(candidate);
    try {
      const img = await loadImg(url);
      return { width: img.naturalWidth, height: img.naturalHeight,
        draw: img, close: () => URL.revokeObjectURL(url) };
    } catch { URL.revokeObjectURL(url); }
  }
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const img = await loadImg(dataUrl);
    return { width: img.naturalWidth, height: img.naturalHeight, draw: img, close: () => {} };
  } catch { /* ningún decodificador pudo */ }
  throw new Error("No se pudo abrir esa imagen en este navegador. Prueba otra captura o sube el PDF.");
}
async function prepareOcrTiles(file, variant = "gray") {
  const bitmap = await decodeImageSource(file);
  const source = bitmap.draw || bitmap;
  // Capturas altas: nunca escalar solo por ancho (eso crea imágenes
  // gigantes y el OCR del teléfono se cae). Se lee por mosaicos.
  let scale = Math.min(1.8, 1800 / Math.max(bitmap.width, 1), 4200 / Math.max(bitmap.height, 1));
  if (bitmap.width < 900) scale = Math.min(2.4, 1800 / Math.max(bitmap.width, 1));
  scale = Math.min(scale, Math.sqrt(7000000 / Math.max(bitmap.width * bitmap.height, 1)));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const tileHeight = 1500, overlap = 180;
  const tiles = [];
  for (let top = 0; top < height; top += tileHeight - overlap) {
    const h = Math.min(tileHeight, height - top);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, h);
    ctx.drawImage(source, 0, top / scale, bitmap.width, h / scale, 0, 0, width, h);
    const img = ctx.getImageData(0, 0, width, h);
    const d = img.data;
    let lumSum = 0, lumCount = 0;
    for (let i = 0; i < d.length; i += 64) {
      lumSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      lumCount++;
    }
    const invert = lumCount > 0 && lumSum / lumCount < 110; // captura en modo oscuro
    for (let i = 0; i < d.length; i += 4) {
      let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (invert) gray = 255 - gray;
      let v = Math.max(0, Math.min(255, (gray - 128) * 1.35 + 128));
      if (variant === "threshold") v = v > 175 ? 255 : v < 95 ? 0 : v;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    tiles.push(await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png")));
    if (top + h >= height) break;
  }
  bitmap.close?.();
  const ok = tiles.filter(Boolean);
  if (!ok.length) throw new Error("Esa imagen no se pudo preparar. Prueba otra captura o sube el PDF.");
  return ok;
}
function ocrStructuredText(data) {
  const words = (data?.words || [])
    .filter((w) => w?.text?.trim() && w.bbox && (w.confidence == null || w.confidence > 15))
    .map((w) => ({ str: w.text.trim(), x: w.bbox.x0, y: (w.bbox.y0 + w.bbox.y1) / 2,
      h: Math.max(1, w.bbox.y1 - w.bbox.y0), w: Math.max(1, w.bbox.x1 - w.bbox.x0) }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (words.length < 8) return data?.text || "";
  const lines = [];
  for (const word of words) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(word.y - line.y) <= Math.max(9, Math.max(word.h, line.h) * 0.65)) {
      line.parts.push(word);
      line.y = line.parts.reduce((sum, p) => sum + p.y, 0) / line.parts.length;
      line.h = Math.max(line.h, word.h);
    } else lines.push({ y: word.y, h: word.h, parts: [word] });
  }
  // Igual que el PDF: Débito/Crédito/Saldo por posición real [D]/[C]/[S].
  let cols = null;
  return lines.map((line) => {
    const parts = line.parts.sort((a, b) => a.x - b.x);
    const ws = parts.map((part) => norm(part.str));
    const di = ws.findIndex((w) => w === "debito" || w === "retiros");
    const ci = ws.findIndex((w) => w === "credito" || w === "depositos");
    const si = ws.findIndex((w) => w === "saldo" || w === "balance");
    if (di >= 0 && ci > di && si > ci) {
      const center = (part) => part.x + part.w / 2;
      cols = { dc: (center(parts[di]) + center(parts[ci])) / 2,
        cs: (center(parts[ci]) + center(parts[si])) / 2 };
    }
    return parts.map((part) => {
      if (cols && /^-?[\d]{1,3}(?:[.,]\d{3})*[.,]\d{2}$|^-?\d+[.,]\d{2}$/.test(part.str)) {
        const c = part.x + part.w / 2;
        return `${c < cols.dc ? "[D]" : c < cols.cs ? "[C]" : "[S]"}${part.str}`;
      }
      return part.str;
    }).join(" ");
  }).join("\n");
}
async function ocrOnce(image, onProgress, label, psm = "4", lang = "spa+eng") {
  const base = window.__pocimaTesseractBase || "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/";
  const configs = [
    { corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0/",
      langPath: "https://tessdata.projectnaptha.com/4.0.0" },
    { corePath: "https://unpkg.com/tesseract.js-core@5.1.0/",
      langPath: "https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0" },
  ];
  let lastError = null;
  for (const cfg of configs) {
    let engineError = null;
    try {
      const result = await window.Tesseract.recognize(image, lang, {
        tessedit_pageseg_mode: String(psm),
        preserve_interword_spaces: "1",
        workerPath: `${base}worker.min.js`,
        ...cfg,
        cacheMethod: "none",
        errorHandler: (e) => { engineError = e; },
        logger: (m) => {
          if (onProgress && m.status === "recognizing text") {
            onProgress(`${label} ${Math.round((m.progress || 0) * 100)}%`);
          }
        },
      });
      const text = ocrStructuredText(result?.data);
      if (!text.trim() && engineError) throw engineError;
      return text;
    } catch (e) { lastError = e; }
  }
  throw lastError || new Error("No cargó el lector de imágenes.");
}
function joinOcrTiles(texts) {
  const out = [];
  for (const text of texts) {
    const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const tail = new Set(out.slice(-14).map((l) => norm(l)));
    let skipped = 0;
    for (const line of lines) {
      // Solo se quita el solape entre mosaicos, no movimientos repetidos.
      if (skipped < 14 && tail.has(norm(line))) { skipped++; continue; }
      out.push(line);
    }
  }
  return out.join("\n");
}
async function extractImageText(file, onProgress) {
  await loadTesseract();
  const scoreText = (t) => {
    if (!t?.trim()) return -1;
    const afi = parseAfiStatement(t);
    if (afi?.complete) return 1000 + afi.score;
    let rows = 0;
    try { rows = buildImportPreview(parseStatementText(t, "image"), "image").rows.length; } catch { rows = 0; }
    const f = norm(t);
    return rows * 25 +
      (t.match(/\d{1,2}[\/.\-]\d{1,2}/g) || []).length * 3 +
      (t.match(/[\d]{1,3}(?:[.,]\d{3})*[.,]\d{2}/g) || []).length * 2 +
      (detectBankName(t) ? 8 : 0) +
      (/(estado de cuenta|debito|credito|saldo|balance|total|monto|comision|referencia|transferencia|pago)/.test(f) ? 8 : 0) +
      Math.min(10, t.replace(/\s+/g, "").length / 200);
  };
  const passes = [
    async () => {
      const tiles = await prepareOcrTiles(file, "gray");
      const texts = [];
      for (let i = 0; i < tiles.length; i++) {
        texts.push(await ocrOnce(tiles[i], onProgress,
          tiles.length > 1 ? `Leyendo tu imagen ${i + 1}/${tiles.length}…` : "Leyendo tu imagen…", "4"));
      }
      return joinOcrTiles(texts);
    },
    async () => ocrOnce(file, onProgress, "Releyendo…", "6"),
    async () => {
      const tiles = await prepareOcrTiles(file, "threshold");
      const texts = [];
      for (let i = 0; i < tiles.length; i++) {
        texts.push(await ocrOnce(tiles[i], onProgress, "Releyendo…", "6", "eng"));
      }
      return joinOcrTiles(texts);
    },
  ];
  let best = "", bestScore = -1, lastError = null;
  for (const pass of passes) {
    try {
      const text = await pass();
      const score = scoreText(text);
      if (score > bestScore) { best = text; bestScore = score; }
      if (parseAfiStatement(best)?.complete || bestScore >= 90) break;
    } catch (e) { lastError = e; }
  }
  if (!best.trim()) {
    if (lastError && /abrir|preparar|JPG|PNG/i.test(lastError.message || "")) throw lastError;
    throw new Error("No se vio texto en esa imagen. Sube una captura nítida y completa, o el PDF del estado.");
  }
  return best;
}

async function ocrScannedPdf(file, password, onProgress) {
  if (!window.pdfjsLib) await extractPdfText(file, password).catch(() => "");
  await loadTesseract();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await window.pdfjsLib.getDocument({ data: bytes, ...(password ? { password } : {}) }).promise;
  const out = [];
  const total = Math.min(pdf.numPages, 20);
  for (let p = 1; p <= total; p++) {
    const page = await pdf.getPage(p);
    const baseViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 1800 / Math.max(baseViewport.width, 1), 2600 / Math.max(baseViewport.height, 1)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) out.push(await ocrOnce(blob, onProgress, `Leyendo página ${p}…`));
    page.cleanup();
  }
  try { await pdf.destroy(); } catch { /* cerrado */ }
  return out.join("\n");
}
const MONTHS_ES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
function parseAmountToken(tok) {
  const clean = String(tok).replace(/[^0-9.,-]/g, "");
  if (!/\d/.test(clean)) return null;
  return Math.abs(toCents(clean));
}

/* AFI Universal: el estado es una tabla de saldos, no movimientos sueltos.
   Se lee aparte para no convertir fecha/cuota en una fila Concepto 0.00. */
function afiNumber(tok) {
  let t = String(tok || "").trim().replace(/[Oo]/g, "0").replace(/[^0-9.,-]/g, "");
  if (!/\d/.test(t)) return null;
  if (t.includes(",") && t.includes(".")) {
    t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    const parts = t.split(",");
    t = parts.length === 2 && parts[1].length !== 3 ? t.replace(",", ".") : t.replace(/,/g, "");
  } else if ((t.match(/\./g) || []).length > 1) {
    const i = t.lastIndexOf(".");
    t = t.slice(0, i).replace(/\./g, "") + t.slice(i);
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function afiNumbersIn(text) {
  return [...String(text || "").matchAll(/-?\d[\d.,]*/g)]
    .map((m) => ({ raw: m[0], value: afiNumber(m[0]), index: m.index }))
    .filter((x) => x.value != null);
}
function afiDate(tok) {
  const m = String(tok || "").match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
  if (!m) return "";
  const d = `${m[3]}-${String(m[2]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  return isValidDate(d) ? d : "";
}
function parseAfiStatement(text) {
  const raw = String(text || "");
  const flat = norm(raw);
  const isAfi = /afi universal|universal liquidez|resumen saldos de la cuenta|valor cuota/.test(flat) &&
    /saldo actual|aportes|rendimientos|cuotas/.test(flat);
  if (!isAfi) return null;
  const clean = raw.replace(/[|]/g, " ").replace(/\s+/g, " ");
  const segment = (label, nextLabels) => {
    const m = clean.match(new RegExp(label, "i"));
    if (!m) return "";
    let end = clean.length;
    for (const n of nextLabels) {
      const j = clean.slice(m.index + m[0].length).search(new RegExp(n, "i"));
      if (j >= 0) end = Math.min(end, m.index + m[0].length + j);
    }
    return clean.slice(m.index + m[0].length, Math.min(end, m.index + m[0].length + 220));
  };
  const moneyAfter = (label, next) => {
    const nums = afiNumbersIn(segment(label, next));
    const money = nums.filter((n) => /\.\d{2}$|,\d{2}$/.test(n.raw));
    return money.length ? Math.round(money[0].value * 100) : null;
  };
  const currentSeg = segment("saldo actual", ["fecha\\s*\\(d/m/a\\)", "descripcion transaccion", "rentabilidades"]);
  const dateMatch = currentSeg.match(/\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}/);
  const untilMatch = clean.match(/hasta\\s*:?\\s*(\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{4})/i);
  let date = afiDate(dateMatch?.[0]) || afiDate(untilMatch?.[1]);
  const afterDate = dateMatch ? currentSeg.slice(dateMatch.index + dateMatch[0].length) : currentSeg;
  const nums = afiNumbersIn(afterDate).filter((n) => n.value > 0);
  // Orden de la tabla: valor cuota (4-6 decimales), cuotas, valor.
  let quota = nums.find((n) => n.value > 100 && n.value < 100000 && /[.,]\d{4,6}$/.test(n.raw))?.value || 0;
  let units = nums.find((n) => n.value > 0 && n.value < 1000 && /[.,]\d{4,6}$/.test(n.raw) && n.value !== quota)?.value || 0;
  if (!quota && nums.length >= 3) quota = nums[0].value;
  if (!units && nums.length >= 3) units = nums[1].value;
  let balanceCents = null;
  const moneyNums = nums.filter((n) => /[.,]\d{2}$/.test(n.raw));
  if (moneyNums.length) {
    const expected = quota > 0 && units > 0 ? quota * units : null;
    const chosen = expected
      ? moneyNums.reduce((best, n) => Math.abs(n.value - expected) < Math.abs(best.value - expected) ? n : best)
      : moneyNums[0];
    balanceCents = Math.round(chosen.value * 100);
  }
  if (balanceCents == null && quota > 0 && units > 0) balanceCents = Math.round(quota * units * 100);
  let contributionsCents = moneyAfter("aportes", ["rescates", "rendimientos", "retenciones", "saldo actual"]);
  let gainsCents = moneyAfter("rendimientos?", ["retenciones", "saldo actual"]);
  let withholdingsCents = moneyAfter("retenciones", ["saldo actual", "fecha\\s*\\(d/m/a\\)"]);
  // OCR de tabla: a veces la etiqueta queda DESPUÉS de sus números
  // (p. ej. "31/12/2026 1,776.455487 1.132959 2,012.65 Saldo actual").
  const triples = [...clean.matchAll(/(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4})\s+(-?\d[\d.,]*)\s+(-?\d[\d.,]*)\s+(-?\d[\d.,]*)/g)]
    .map((m) => ({ date: afiDate(m[1]), quota: afiNumber(m[2]), units: afiNumber(m[3]),
      balance: afiNumber(m[4]), index: m.index }))
    .filter((t) => t.date && t.quota > 100 && t.units > 0 && t.units < 1000 && t.balance > 0 &&
      Math.abs(t.quota * t.units - t.balance) <= Math.max(0.05, t.balance * 0.001));
  if (triples.length) {
    const saldoAt = clean.search(/saldo actual/i);
    const best = triples.sort((a, b) =>
      (Math.abs(a.index - saldoAt) - Math.abs(b.index - saldoAt)) || b.date.localeCompare(a.date))[0];
    if (!date || best.date >= date || Math.abs(best.index - saldoAt) < 120) {
      date = best.date; quota = best.quota; units = best.units;
      balanceCents = Math.round(best.balance * 100);
    }
    if (!date) return { date: best.date, quotaValueMicro: Math.round(best.quota * 1e6),
      unitsMicro: Math.round(best.units * 1e6), balanceCents,
      contributionsCents, gainsCents, withholdingsCents, complete: true, score: 6 };
  }
  const moneyAround = (label) => {
    const m = clean.match(new RegExp(label, "i")); if (!m) return null;
    const before = afiNumbersIn(clean.slice(Math.max(0, m.index - 30), m.index))
      .filter((n) => /[.,]\d{2}$/.test(n.raw));
    if (before.length) return Math.round(before[before.length - 1].value * 100);
    const after = afiNumbersIn(clean.slice(m.index + m[0].length, m.index + m[0].length + 60))
      .filter((n) => /[.,]\d{2}$/.test(n.raw));
    return after.length ? Math.round(after[0].value * 100) : null;
  };
  if (gainsCents == null || gainsCents === 0) gainsCents = moneyAround("rendimientos?");
  if (contributionsCents == null) contributionsCents = moneyAround("aportes");
  if (withholdingsCents != null && withholdingsCents === balanceCents) {
    withholdingsCents = moneyAround("retenciones");
  }
  const aporteRows = [...clean.matchAll(/(?:aporte inicial|incremento de aportes?)\s+(-?\d[\d.,]*)/gi)]
    .map((m) => Math.round((afiNumber(m[1]) || 0) * 100)).filter((x) => x > 0);
  if (aporteRows.length) contributionsCents = aporteRows.reduce((a, b) => a + b, 0);
  if (balanceCents != null && contributionsCents != null && (gainsCents == null || gainsCents === 0)) {
    gainsCents = balanceCents - contributionsCents + (withholdingsCents || 0);
  }
  const score = [date, quota > 0, units > 0, balanceCents != null, contributionsCents != null, gainsCents != null]
    .filter(Boolean).length;
  return {
    date, quotaValueMicro: Math.round(quota * 1e6), unitsMicro: Math.round(units * 1e6),
    balanceCents, contributionsCents, gainsCents, withholdingsCents,
    complete: Boolean(date && quota > 0 && units > 0 && balanceCents != null), score,
  };
}
function coherentRow(row) {
  if (row.conceptTouched) { row.concept = String(row.concept || "").trim().slice(0,160); }
  const cleaned = row.conceptTouched ? { concept: row.concept, reference: "", note: "" } : cleanImportConcept(row.concept);
  if (cleaned.concept) row.concept = cleaned.concept;
  if (!row.reference && cleaned.reference) row.reference = cleaned.reference;
  if (cleaned.note && !(row.note || "").includes(cleaned.note)) {
    row.note = [row.note, cleaned.note].filter(Boolean).join(" · ").slice(0, 300);
  }
  if (/(cargo mensual|uso de td|manejo de cuenta|anualidad)/.test(norm(row.concept)) && row.direction === "debit") row.type = "fee";
  else if (isReturnedPaymentConcept(row.concept) && row.direction === "debit") {
    row.type = "reversal";
    row.originalType = row.originalType || "card_payment";
  }
  else if (isRefundConcept(row.concept) && !isReturnedPaymentConcept(row.concept)) row.type = "refund";
  else if (/(payment return|recompensas? qik|cashback|cash back)/.test(norm(row.concept))) row.type = "cashback";
  else if (isReversalConcept(row.concept)) row.type = "reversal";
  if (row.type === "cashback") row.direction = "credit";
  if (row.type === "refund") row.direction = "credit";
  if (row.type === "reversal") {
    // La dirección la manda el documento/original, no se fuerza crédito:
    // revertir un ingreso sale; revertir un cargo entra.
    row.commissionCents = 0;
    row.commissionReversedCents = row.commissionReversedCents || 0;
    row.linkedMovementId = row.linkedMovementId ?? row.originalMovementId ?? null;
    row.originalMovementId = row.originalMovementId ?? row.linkedMovementId;
    row.originalType = row.originalType || "";
    row.originalReference = row.originalReference || "";
    row.originalDate = row.originalDate || "";
  } else {
    row.commissionReversedCents = 0;
  }
  if (row.direction === "credit" && row.type === "expense") row.type = "income";
  if (row.direction === "debit" && row.type === "income") row.type = "expense";
  if (row.type === "income") row.direction = "credit";
  if (row.type === "expense" || row.type === "fee") row.direction = "debit";
  if (!["transfer", "card_payment", "loan_payment"].includes(row.type)) row.commissionCents = 0;
  return row;
}

/* Lista de transacciones de la app del banco (captura): concepto y monto
   en una línea, fecha debajo y encabezado por día. Ej. Qik:
   "27 de Agosto / Paypal *robloxcorpo RD$ 85.39 / 27 Ago 2026".
   Compras en positivo; pago a tarjeta y cashback en negativo (entran). */
function parseAppListRows(raw, currency, yearGuess) {
  const lines = String(raw || "").split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const monthFull = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7,
    agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const headingRe = /^(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)$/i;
  const dateLineRe = /^(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?\s+(\d{4})$/i;
  const amountLineRe = /^(.+?)\s+(-)?\s*(RD[$S]|US[$S])\s*(-?[\d]{1,3}(?:[.,]\d{3})*[.,]\d{2}|-?\d+[.,]\d{2})\s*[>»›]?\s*$/i;
  const years = lines.map((l) => (l.match(dateLineRe) || [])[3]).filter(Boolean).map(Number);
  const year = years[0] || yearGuess;
  const isCardList = /(pago a tarjeta|cashback)/i.test(raw);
  const rows = [];
  let heading = null, pending = null;
  const flush = (date) => {
    if (!pending) return;
    pending.date = date || pending.date;
    if (isValidDate(pending.date)) {
      const prev = rows[rows.length - 1];
      // Solape de mosaicos OCR: la misma fila dos veces seguidas.
      if (!(prev && prev.date === pending.date && prev.amountCents === pending.amountCents &&
          prev.direction === pending.direction && norm(prev.concept) === norm(pending.concept))) {
        rows.push(pending);
      }
    }
    pending = null;
  };
  for (const line of lines) {
    const hm = line.match(headingRe);
    if (hm) {
      flush(heading);
      heading = `${year}-${String(monthFull[hm[2].toLowerCase()]).padStart(2, "0")}-${String(hm[1]).padStart(2, "0")}`;
      continue;
    }
    const dm = line.match(dateLineRe);
    if (dm) {
      const date = `${dm[3]}-${String(MONTHS_ES[dm[2].toLowerCase()]).padStart(2, "0")}-${String(dm[1]).padStart(2, "0")}`;
      flush(date);
      continue;
    }
    const am = line.match(amountLineRe);
    if (!am) continue;
    flush(heading);
    let concept = am[1].replace(/[|•]+/g, " ").trim();
    // Basura OCR del icono a la izquierda ("e", "+6", "36", "de", "Ff"…).
    for (;;) {
      const parts = concept.split(/\s+/);
      if (parts.length < 2) break;
      const first = parts[0];
      if (/^[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/.test(first)) break;
      concept = parts.slice(1).join(" ");
    }
    concept = concept.replace(/\s+\d{9,}\b/g, "").replace(/\s*-\s*$/, "").trim().slice(0, 160);
    if (!concept || /^(transacciones|de \d)/i.test(concept)) continue;
    const amountCents = parseAmountToken(am[4]);
    if (!amountCents) continue;
    const negative = Boolean(am[2]) || /^-/.test(am[4]);
    const direction = negative || /(pago a tarjeta|cashback|cash back)/i.test(concept) ? "credit" : "debit";
    const type = classifyRow(concept, direction, isCardList ? "credit_card" : "account",
      direction === "credit" ? "income" : "expense");
    pending = {
      date: heading || "", concept, amountCents, commissionCents: 0,
      commissionSource: "documento", direction, type,
      commissionReversedCents: 0, commissionMentioned: 0,
      linkedMovementId: null, originalMovementId: null, originalType: "",
      originalReference: "", originalDate: "",
      currency: /^US/i.test(am[3]) ? "USD" : currency,
      categoryId: null, categoryName: suggestCategoryName(concept, type, direction),
      balanceAfterCents: null, reference: "", suggestedToAccountId: null,
      matchMovementId: null, matchLabel: "", destinationName: "",
      destinationBank: "", destinationLast4: "", isAccumulatedGain: false,
    };
  }
  flush(heading);
  const dated = rows.filter((r) => isValidDate(r.date)).length;
  if (rows.length < 3 || dated < Math.ceil(rows.length / 2)) return null;
  if (!/transacciones/i.test(raw) && !isCardList) return null;
  return {
    rows, isCard: isCardList,
    bankHint: /pago a tarjeta\s*-\s*(cuenta d|ach)/i.test(raw) ? "Qik" : "",
  };
}
function parseStatementText(text, sourceKind) {
  const raw = String(text || "");
  const flat = norm(raw);
  let bank = detectBankName(raw);
  const labeledAccount = raw.match(/(?:n[uú]mero de cuenta|cuenta n[uú]mero|account number|cuenta compartida|cuenta estandar|producto[^\n]{0,30}cuenta[^\n]{0,30})\s*:?\s*([0-9-]{6,30})/i) ||
    raw.match(/\bcuenta\s+(\d{8,20})\b/i) || raw.match(/\bLIQ-(\d{4,})\b/i);
  const ibanAccount = raw.replace(/\s+/g, "").match(/\bDO\d{2}[A-Z]{4}(\d{10,24})\b/i);
  const last4Match = raw.match(/(?:\*{2,}|x{2,}|···|\.\.\.)\s*(\d{4})\b/) || raw.match(/(?:cuenta|tarjeta)[^\d]{0,20}(\d{4})\b/i);
  const accountDigits = (labeledAccount?.[1] || ibanAccount?.[1] || "").replace(/\D/g, "");
  const accountLast4 = accountDigits ? accountDigits.slice(-4) : (last4Match ? last4Match[1] : "");
  const isAccountStatement = /(cuenta digital|cuenta corriente|cuenta de ahorros|depositos y otros creditos|cheques y otro)/.test(flat);
  const isCard = !isAccountStatement &&
    /(tarjeta de credito|credito disponible|limite de credito|limite aprobado|monto minimo a pagar|numero de tarjeta)/.test(flat);
  const isFund = /afi|fondo/.test(flat);
  const afi = parseAfiStatement(raw);
  if (afi) {
    return {
      bank: "AFI Universal", accountLast4, currency: "DOP", documentKind: "statement",
      statementKind: "account", periodStart: "", periodEnd: afi.date, cutDate: "", dueDate: "",
      openingCents: null, closingCents: afi.balanceCents, minimumPaymentCents: null,
      totalPaymentCents: null, availableCents: null,
      fundUnitsMicro: afi.unitsMicro, quotaValueMicro: afi.quotaValueMicro,
      accumulatedGainCents: afi.gainsCents || 0, reconcileClosing: false, rows: [], afi,
    };
  }
  let statementKind = isCard ? "credit_card" : "account";
  const currency = /(us\$|usd|dolares)/.test(flat) && !/(rd\$|dop|pesos)/.test(flat) ? "USD" : "DOP";
  const findMoney = (re) => {
    const m = raw.match(re);
    return m ? parseAmountToken(m[1]) : null;
  };
  let closingCents = findMoney(/(?:saldo final(?: del periodo)?|balance actual|balance final|balance al corte|saldo actual|saldo total|total a pagar|deuda actual)[^\d-]{0,35}(?:\[[DCS]\])?\s*(-?[\d.,]+)/i);
  let openingCents = findMoney(/(?:saldo inicial(?: del periodo)?|balance anterior|balance inicial|saldo anterior)[^\d-]{0,35}(?:\[[DCS]\])?\s*(-?[\d.,]+)/i);
  const availableCents = findMoney(/(?:credito disponible|disponible)[^\d-]{0,25}(-?[\d.,]+)/i);
  let minimumPaymentCents = findMoney(/(?:pago m[ií]nimo|monto m[ií]nimo a pagar)[^\d-]{0,25}(-?[\d.,]+)/i);
  let totalPaymentCents = findMoney(/pago total[^\d-]{0,25}(-?[\d.,]+)/i);
  // Qik tarjeta: etiquetas en una línea y valores en la siguiente.
  const qikHead = raw.match(/fecha l[ií]mite de pago\s+balance al corte\s+monto m[ií]nimo a pagar\s+balance al corte anterior[\s\S]{0,220}?(\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*\s+\d{4})\s+(?:RD\$\s*)?(-?[\d.,]+)\s+(?:RD\$\s*)?(-?[\d.,]+)\s+(-?[\d.,]+)/i) ||
    raw.match(/balance al corte\s+monto m[ií]nimo a pagar\s+balance al corte anterior\s+fecha l[ií]mite de pago\s+(?:RD\$\s*)?(-?[\d.,]+)\s+(?:RD\$\s*)?(-?[\d.,]+)\s+(-?[\d.,]+)\s+(\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*\s+\d{4})/i);
  let qikDueDate = "";
  if (qikHead) {
    const vals = qikHead.slice(1).filter((x) => /^-?[\d.,]+$/.test(x));
    qikDueDate = qikHead.slice(1).find((x) => /\d{4}/.test(x) && /[a-z]/i.test(x)) || "";
    if (vals.length >= 3) { closingCents = parseAmountToken(vals[0]); minimumPaymentCents = parseAmountToken(vals[1]); openingCents = parseAmountToken(vals[2]); totalPaymentCents = closingCents; }
  }
  const bdiSummary = raw.match(/saldo anterior\s+total retiros[^\n]*saldo total\s+(?:\[[DCS]\])?(-?[\d.,]+)\s+(?:\[[DCS]\])?(-?[\d.,]+)\s+(?:\[[DCS]\])?(-?[\d.,]+)\s+(?:\[[DCS]\])?(-?[\d.,]+)/i);
  if (bdiSummary) { openingCents = parseAmountToken(bdiSummary[1]); closingCents = parseAmountToken(bdiSummary[4]); }
  const qikBalance = raw.match(/balance al \d{2}-\d{2}-\d{4}[\s\S]{0,180}?RD\$\s*(-?[\d.,]+)/i);
  if (closingCents == null && qikBalance) closingCents = parseAmountToken(qikBalance[1]);
  const gainCents = findMoney(/(?:ganancia|rendimiento)(?:\s+acumulad[oa])?[^\d-]{0,25}(-?[\d.,]+)/i) || 0;
  const unitsMatch = raw.match(/cuotas?[^\d]{0,20}([\d.,]+)/i);
  const quotaMatch = raw.match(/valor cuota[^\d]{0,20}([\d.,]+)/i);
  const fundUnitsMicro = isFund && unitsMatch ? Math.round((parseFloat(unitsMatch[1].replace(/,/g, "")) || 0) * 1e6) : 0;
  const quotaValueMicro = isFund && quotaMatch ? Math.round((parseFloat(quotaMatch[1].replace(/,/g, "")) || 0) * 1e6) : 0;

  const parseSpanishDate = (tok) => {
    const m = String(tok || "").match(/(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?\s+(\d{4})/i);
    if (!m) return "";
    const d = `${m[3]}-${String(MONTHS_ES[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
    return isValidDate(d) ? d : "";
  };
  const periodStartLabel = parseSpanishDate((raw.match(/desde\s*:?\s*([^\n]+)/i) || [])[1]) ||
    parseSpanishDate((raw.match(/resumen entre\s*:?\s*([^\n]+)/i) || [])[1]);
  const periodEndLabel = parseSpanishDate((raw.match(/hasta\s*:?\s*([^\n]+)/i) || [])[1]) ||
    parseSpanishDate(((raw.match(/resumen entre\s*:?\s*[^\n]*?[-–]\s*([^\n]+)/i) || [])[1]));
  let periodStart = periodStartLabel, periodEnd = periodEndLabel;
  const monthNum = (x) => MONTHS_ES[norm(x).slice(0, 3)];
  const per = raw.match(/per[ií]odo\s*:?\s*(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\s*-\s*(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\s+(\d{4})/i);
  if (per) {
    periodStart = `${per[5]}-${String(monthNum(per[2])).padStart(2, "0")}-${String(per[1]).padStart(2, "0")}`;
    periodEnd = `${per[5]}-${String(monthNum(per[4])).padStart(2, "0")}-${String(per[3]).padStart(2, "0")}`;
  }
  const perMonths = raw.match(/per[ií]odo\s*:?\s*(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})\s*-\s*(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})/i);
  if (perMonths) {
    const sm = monthNum(perMonths[1]), em = monthNum(perMonths[3]);
    periodStart = `${perMonths[2]}-${String(sm).padStart(2, "0")}-01`;
    periodEnd = `${perMonths[4]}-${String(em).padStart(2, "0")}-${String(new Date(Date.UTC(+perMonths[4], em, 0)).getUTCDate()).padStart(2, "0")}`;
  }
  const statementDate = parseSpanishDate((raw.match(/\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+de\s+\d{4}/i) || [])[0]?.replace(/\s+de\s+/g, " "));
  const compactDate = (label) => {
    const m = raw.match(new RegExp(`(\\d{1,2})(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\\s+${label}`, "i"));
    if (!m || !statementDate) return "";
    let y = Number(statementDate.slice(0, 4));
    const d = `${y}-${String(MONTHS_ES[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
    if (d > statementDate) y -= 1;
    return `${y}-${String(MONTHS_ES[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  };
  if (!periodStart) periodStart = compactDate("BALANCE ANTERIOR");
  if (!periodEnd) periodEnd = compactDate("BALANCE AL CORTE") || statementDate;
  const bdiUntil = raw.match(/fecha hasta\s+(\d{4})\/(\d{2})\/(\d{2})/i);
  if (bdiUntil) { periodEnd = `${bdiUntil[1]}-${bdiUntil[2]}-${bdiUntil[3]}`; periodStart = `${bdiUntil[1]}-${bdiUntil[2]}-01`; }
  const yearGuess = Number((periodEnd || periodStart).slice(0, 4)) ||
    Number((raw.match(/\b(20\d{2})\b/) || [])[1] || todayDO().slice(0, 4));
  const appList = parseAppListRows(raw, currency, yearGuess);
  if (appList) {
    if (appList.isCard) statementKind = "credit_card";
    if (!bank && appList.bankHint) bank = appList.bankHint;
  }
  const rows = appList ? appList.rows : [];
  const dateRe = /(\d{4})[\/\-.](\d{2})[\/\-.](\d{2})|(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?|(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?:\s+(?:de\s+)?(\d{4}))?|(\d{1,2})(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)\b/i;
  let prevBalanceCents = openingCents;
  for (const lineRaw of appList ? [] : raw.split(/\n+/)) {
    const line = lineRaw.replace(/\s+/g, " ").trim();
    if (line.length < 3) continue;
    const dm = line.match(dateRe);
    const isSummary = /^(cuenta estandar|resumen entre|saldo (inicial|final)|total de (debitos|creditos)|monto en transito|fecha referencia)/i.test(norm(line));
    if (!dm) {
      const splitAmt = line.match(/^(capitalizacion de intereses|impuesto sobre intereses|impuestos? \(10%\))\s+(?:\[([DCS])\])?\s*(-?[\d.,]+)(?:\s+(?:\[S\])?\s*(-?[\d.,]+))?$/i);
      if (splitAmt && rows.length) {
        const amt = parseAmountToken(splitAmt[3]);
        const dir = splitAmt[2] === "C" ? "credit" : "debit";
        const concept = dir === "debit" ? "Impuesto DGII sobre intereses" : splitAmt[1].replace(/\s+/g, " ");
        const type = classifyRow(concept, dir, statementKind, dir === "credit" ? "income" : "expense");
        rows.push({ date: rows[rows.length - 1].date, concept, amountCents: amt, commissionCents: 0,
          commissionSource: "documento", direction: dir, type, commissionReversedCents: 0, commissionMentioned: 0,
          linkedMovementId: null, originalMovementId: null, originalType: "", originalReference: "", originalDate: "",
          currency, categoryId: null, categoryName: suggestCategoryName(concept, type, dir),
          balanceAfterCents: splitAmt[4] ? parseAmountToken(splitAmt[4]) : null, reference: "",
          suggestedToAccountId: null, matchMovementId: null, matchLabel: "", destinationName: "",
          destinationBank: "", destinationLast4: "", isAccumulatedGain: false });
        if (splitAmt[4]) prevBalanceCents = parseAmountToken(splitAmt[4]);
        continue;
      }
      // Concepto partido en otra línea (ej. "OLE BSANTO DOMINGODO",
      // "POR USO DE TD", "AHORROS"): se une a la fila anterior.
      if (rows.length && !isSummary && !/^(estado de cuenta|pagina|desde|hasta|numero de cuenta|tipo de cuenta)/i.test(norm(line)) &&
          !/^\d{1,2}\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/i.test(line)) {
        const extra = line.replace(/\[[DCS]\]-?[\d.,]+/g, "").trim();
        if (extra && extra.length <= 80 && !/(www\.|qik banco|informacion adicional|definiciones|tasas|balance promedio|recompensas qik|fecha entrada|continuacion de detalles|saldo anterior|favor verificar|disponible|cheques|fondos|saldo promedio|notas de|resumen|compras y retiros|el valor del cashback|evita cargos|evitar afectar)/i.test(norm(extra)) && !rows[rows.length - 1].concept.endsWith(extra)) {
          rows[rows.length - 1].concept = `${rows[rows.length - 1].concept} ${extra}`.slice(0, 160);
          const r = rows[rows.length - 1];
          r.type = classifyRow(r.concept, r.direction, statementKind, r.direction === "credit" ? "income" : "expense");
          r.categoryName = suggestCategoryName(r.concept, r.type, r.direction);
        }
      }
      continue;
    }
    if (isSummary || /^(desde|hasta)\b/i.test(norm(line))) continue;
    let date = "";
    if (dm[1]) date = `${dm[1]}-${dm[2]}-${dm[3]}`;
    else if (dm[4]) {
      const yy = dm[6] ? (dm[6].length === 2 ? `20${dm[6]}` : dm[6]) : String(yearGuess);
      date = `${yy}-${String(dm[5]).padStart(2, "0")}-${String(dm[4]).padStart(2, "0")}`;
    } else if (dm[7]) {
      date = `${dm[9] || yearGuess}-${String(MONTHS_ES[dm[8].toLowerCase()]).padStart(2, "0")}-${String(dm[7]).padStart(2, "0")}`;
    } else if (dm[10]) {
      let y = yearGuess;
      date = `${y}-${String(MONTHS_ES[dm[11].toLowerCase()]).padStart(2, "0")}-${String(dm[10]).padStart(2, "0")}`;
      if (periodEnd && date > periodEnd) {
        y -= 1;
        date = `${y}-${String(MONTHS_ES[dm[11].toLowerCase()]).padStart(2, "0")}-${String(dm[10]).padStart(2, "0")}`;
      }
    }
    if (!isValidDate(date)) continue;
    if (periodStart && periodEnd && (date < periodStart || date > periodEnd)) continue;
    if (/^(fecha limite|balance al corte|resumen de lo|compras y retiros|informacion adicional|definiciones|tasas|saldo inicial|saldo anterior)/i.test(norm(line))) continue;
    const rest = line.slice(dm.index + dm[0].length).trim();
    const amounts = [...rest.matchAll(/(\[D\]|\[C\]|\[S\])?\s*(-?[\d]{1,3}(?:[.,]\d{3})*[.,]\d{2}|-?\d+[.,]\d{2})(?:\s*(CR|DR)|([+-]))?/gi)];
    if (!amounts.length) continue;
    const marked = amounts.filter((a) => a[1]);
    let amountCents, balanceAfterCents = null, conceptEnd, columnDirection = "";
    if (marked.length) {
      const saldo = marked.find((a) => a[1] === "[S]");
      const mov = marked.find((a) => a[1] === "[D]" || a[1] === "[C]");
      if (!mov) continue;
      amountCents = parseAmountToken(mov[2]);
      columnDirection = mov[1] === "[C]" ? "credit" : "debit";
      balanceAfterCents = saldo ? Math.sign(Number(saldo[2].replace(/,/g, "")) || 1) * parseAmountToken(saldo[2]) : null;
      conceptEnd = mov.index;
    } else {
      amountCents = parseAmountToken(amounts[amounts.length - 1][2]);
      conceptEnd = amounts[amounts.length - 1].index;
      if (amounts.length >= 2) {
        const balTok = amounts[amounts.length - 1][2];
        balanceAfterCents = Math.sign(Number(balTok.replace(/,/g, "")) || 1) * amountCents;
        amountCents = parseAmountToken(amounts[amounts.length - 2][2]);
        conceptEnd = amounts[amounts.length - 2].index;
      }
    }
    if (!amountCents) continue;
    let concept = rest.slice(0, conceptEnd).replace(/[|•]+/g, " ").replace(/\s+/g, " ").trim();
    let reference = "";
    const refMatch = concept.match(/^(\d{5,12})\s+(.+)$/);
    if (refMatch) { reference = refMatch[1]; concept = refMatch[2]; }
    const tailRef = concept.match(/^(.+?)\s+(\d{5,12})$/);
    if (!reference && tailRef && /(trf|ach|pago de tarjeta)/i.test(concept)) { concept = tailRef[1]; reference = tailRef[2]; }
    concept = concept.replace(/\s+(www\.[^\s]+|av\. john f\. kennedy.*|monto de cuotas vencidas:.*|tasa anual efectiva.*|emitido por.*|fecha descripcion.*|debitos creditos tasa.*|codigo cash\..*|bancos\. impuestos.*)$/i, "").trim();
    concept = concept.replace(/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\s+/, "")
      .replace(/^\d{1,2}(?:ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\s+/i, "")
      .replace(/\s+RD\$\s*\.00\b/i, "")
      .replace(/\s*-?\s*(RD\$|US\$|\$)\s*$/i, "")
      .replace(/^(RD\$|US\$|\$)\s*/i, "")
      .replace(/^ND\s+/i, "").replace(/^N\/D\s+/i, "")
      .replace(/\s*\+?\d{9,}\b/g, "").replace(/:\s*$/, "").trim().slice(0, 160);
    if (!concept || /^(balance|saldo|total|subtotal|pago minimo|pago total|disponible|limite)/i.test(concept)) continue;
    const tail = rest.slice(conceptEnd);
    const cNorm = norm(concept);
    const reversalRow = isReversalConcept(concept);
    const signedTok = marked.length ? marked.find((a) => a[1] === "[D]" || a[1] === "[C]")?.[2]
      : amounts.length >= 2 ? amounts[amounts.length - 2][2] : amounts[amounts.length - 1][2];
    let direction = columnDirection || "debit";
    if (!columnDirection && /^-/.test(String(signedTok || "").trim())) direction = statementKind === "credit_card" ? "credit" : "debit";
    else if (!columnDirection && statementKind !== "credit_card" && /(^|\s)(a mi cuenta|desde mi cuenta|interes pagado|credito a cuenta)/.test(norm(line)) && !/^-/.test(String(signedTok || "").trim())) direction = "credit";
    if (!columnDirection && balanceAfterCents != null && prevBalanceCents != null) {
      const delta = balanceAfterCents - prevBalanceCents;
      if (Math.abs(Math.abs(delta) - amountCents) <= 1 && delta !== 0) {
        direction = statementKind === "credit_card"
          ? (delta > 0 ? "debit" : "credit")
          : (delta > 0 ? "credit" : "debit");
      }
    }
    if (!columnDirection && /\bDR\b/i.test(tail)) direction = "debit";
    else if (!columnDirection && (/\bCR\b/i.test(tail) || /(cashback|recompensa|transferencia recibida|deposito recibido|abono recibido|credito a favor|interes acreditado|pago intereses|ganancia|rendimiento|salario|sueldo|nomina|devolucion|reembolso|refund|purchase returns?)/.test(cNorm))) {
      direction = "credit";
    }
    if (reversalRow && !columnDirection && !/\b(DR|CR)\b/i.test(tail)) {
      direction = /(deposito|ingreso|salario|sueldo|nomina|abono recibido|transferencia recibida)/.test(cNorm) &&
          !/(cargo|compra|transferencia enviada|pago)/.test(cNorm) ? "debit"
        : statementKind === "credit_card" && /(pago|abono)/.test(cNorm) &&
          !/(compra|cargo|comision)/.test(cNorm) ? "debit"
        : "credit";
    }
    if (!reversalRow && statementKind === "credit_card" && /(pago|abono)/.test(cNorm)) direction = "credit";
    const modelType = direction === "credit" ? "income" : "expense";
    const type = classifyRow(concept, direction, statementKind, modelType);
    const commissionOnly = type === "reversal" && /comision/.test(cNorm) &&
      !/(transferencia|pago|compra|cargo|prestamo)/.test(cNorm.replace(/comision/g, ""));
    const isAtm = type === "transfer" && direction === "debit" && /^(banco (popular|bhd|banreservas)|retiro)/i.test(cNorm);
    if (isAtm && !/^retiro/i.test(concept)) concept = `Retiro cajero ${concept}`;
    rows.push({
      date, concept, amountCents, commissionCents: 0,
      // En un estado, la comisión/impuesto viene como fila propia o no
      // viene: nunca se inventa 0.20% encima del monto del estado.
      commissionSource: "documento", direction, type,
      commissionReversedCents: commissionOnly ? amountCents : 0,
      commissionMentioned: type === "reversal" && /comision/.test(cNorm) ? 1 : 0,
      linkedMovementId: null, originalMovementId: null, originalType: "",
      originalReference: extractOriginalReference(line),
      originalDate: extractOriginalDate(line, yearGuess),
      currency: /US\$/i.test(line) ? "USD" : currency,
      categoryId: null, categoryName: suggestCategoryName(concept, type, direction), balanceAfterCents,
      reference: reference || extractReference(line), suggestedToAccountId: null, matchMovementId: null, matchLabel: "",
      destinationName: isAtm ? "Efectivo" : "", destinationBank: "",
      destinationLast4: (concept.match(/(?:a|desde) mi cuenta\s+(\d{4})/i) || [])[1] || "",
      isAccumulatedGain: false,
    });
    if (balanceAfterCents != null) prevBalanceCents = balanceAfterCents;
  }
  // Comprobante/recibo: formulario según tipo, no fila genérica.
  const docDate = extractDocumentDate(raw, yearGuess) || todayDO();
  const docReference = extractReference(raw);
  const realCommission = labeledMoney(raw, ["comisi[oó]n(?:\\s+bancaria)?", "cargo por (?:transferencia|pago)"]);
  const labeledAmount = labeledMoney(raw, ["monto(?:\\s+a\\s+(?:transferir|pagar))?", "importe", "valor"]);
  const labeledTotal = labeledMoney(raw, ["total(?:\\s+a\\s+pagar)?", "total debitado", "monto total"]);
  const originName = labeledText(raw, ["cuenta origen", "origen", "desde"]);
  const destinationName = labeledText(raw, ["cuenta destino", "beneficiario", "destino", "para", "a favor de"]);
  const destinationBank = detectBankName(destinationName) ||
    (/(destino|beneficiario)/.test(flat) ? detectBankName(raw.slice(Math.max(0, flat.indexOf("destino")))) : "");
  const destLast4 = (destinationName.match(/(\d{4})\b/) || [])[1] || "";
  const isTransferDoc = /(comprobante de transferencia|transferencia (?:realizada|exitosa|enviada)|pago al instante|lbtr)/.test(flat);
  const isCardPaymentDoc = /(pago de tarjeta|pago a tarjeta|pago tarjeta de credito)/.test(flat);
  const isRefundDoc = REFUND_RE.test(flat);
  const isReversalDoc = REVERSAL_RE.test(flat);
  const grossInterest = labeledMoney(raw, ["inter[eé]s(?:es)? bruto", "inter[eé]s generado"]);
  const dgiiWithholding = labeledMoney(raw, ["retenci[oó]n(?:\\s+dgii)?", "impuesto dgii"]);
  const netInterest = labeledMoney(raw, ["inter[eé]s(?:es)? neto", "inter[eé]s acreditado", "inter[eé]s pagado"]);
  if (!rows.length && isReversalDoc) {
    const commRevDoc = labeledMoney(raw, [
      "comisi[oó]n reversada", "comisi[oó]n devuelta", "comisi[oó]n anulada",
      "comisi[oó]n revertida", "reverso de comisi[oó]n", "anulaci[oó]n de comisi[oó]n",
    ]);
    const commissionOnlyDoc = /(reverso|anulacion|cancelacion) (?:de )?(?:la )?comision/.test(flat) &&
      !/(transferencia|pago de tarjeta|compra|cargo|prestamo)/.test(flat);
    let amount = labeledTotal || labeledAmount || commRevDoc;
    let commissionReversedCents = commRevDoc || 0;
    if (amount && commissionOnlyDoc && !commRevDoc) commissionReversedCents = amount;
    if (amount && commRevDoc && !labeledTotal && labeledAmount && commRevDoc < labeledAmount) {
      amount = labeledAmount + commRevDoc; // principal + comisión devuelta
    }
    if (amount > 0) {
      const merchant = labeledText(raw, ["comercio", "establecimiento", "negocio"]);
      const who = merchant || destinationName;
      const concept = (commissionOnlyDoc ? "Reverso comisión"
        : `Reverso${who ? ` ${who}` : ""}`).slice(0, 160);
      const direction = /(reverso|anulacion|cancelacion) (?:de )?(?:deposito|ingreso|salario|nomina|abono recibido)/.test(flat)
        ? "debit" : "credit";
      rows.push({
        date: docDate, concept, amountCents: amount, commissionCents: 0, commissionSource: "",
        commissionReversedCents,
        commissionMentioned: /comision/.test(flat) ? 1 : 0,
        linkedMovementId: null, originalMovementId: null, originalType: "",
        originalReference: extractOriginalReference(raw),
        originalDate: extractOriginalDate(raw, yearGuess),
        direction, type: "reversal", currency, categoryId: null, categoryName: "",
        balanceAfterCents: closingCents, reference: docReference, suggestedToAccountId: null,
        matchMovementId: null, matchLabel: "", destinationName: who,
        destinationBank, destinationLast4: destLast4, originName,
        totalCents: labeledTotal, isAccumulatedGain: false,
      });
    }
  }
  if (!rows.length && !isReversalDoc && (isTransferDoc || isCardPaymentDoc)) {
    const principal = labeledAmount || (labeledTotal != null && realCommission != null ? labeledTotal - realCommission : labeledTotal);
    if (principal > 0) {
      const type = isCardPaymentDoc ? "card_payment" : "transfer";
      const concept = isCardPaymentDoc ? `Pago tarjeta${destinationBank ? ` ${destinationBank}` : ""}`
        : `Transferencia${destinationName ? ` a ${destinationName}` : destinationBank ? ` a ${destinationBank}` : ""}`;
      rows.push({
        date: docDate, concept: concept.slice(0, 160), amountCents: principal,
        commissionCents: realCommission || 0, commissionSource: realCommission != null ? "documento" : "",
        direction: "debit", type, currency, categoryId: null, categoryName: "",
        balanceAfterCents: closingCents, reference: docReference, suggestedToAccountId: null,
        matchMovementId: null, matchLabel: "", destinationName, destinationBank,
        destinationLast4: destLast4, originName, totalCents: labeledTotal,
        isAccumulatedGain: false,
      });
    }
  }
  if (!rows.length && (grossInterest != null || netInterest != null)) {
    const net = netInterest != null ? netInterest
      : grossInterest != null ? grossInterest - (dgiiWithholding || 0) : null;
    if (net > 0) {
      rows.push({
        date: docDate, concept: "Interés acreditado", amountCents: net, commissionCents: 0,
        commissionSource: "", direction: "credit", type: "interest", currency,
        categoryId: null, categoryName: "Intereses", balanceAfterCents: closingCents,
        reference: docReference, suggestedToAccountId: null, matchMovementId: null, matchLabel: "",
        destinationName: "", destinationBank: "", destinationLast4: "",
        grossCents: grossInterest, withholdingCents: dgiiWithholding,
        isAccumulatedGain: false,
      });
    }
  }
  if (!rows.length && !isReversalDoc && isRefundDoc) {
    const total = labeledTotal || labeledAmount;
    if (total) {
      const merchant = labeledText(raw, ["comercio", "establecimiento", "negocio"]);
      const concept = (merchant ? `Devolución ${merchant}` : "Devolución").slice(0, 160);
      rows.push({
        date: docDate, concept, amountCents: total, commissionCents: 0, commissionSource: "",
        direction: "credit", type: "refund", currency, categoryId: null,
        categoryName: suggestCategoryName(concept, "refund", "credit"),
        balanceAfterCents: closingCents, reference: docReference, suggestedToAccountId: null,
        matchMovementId: null, matchLabel: "", destinationName: merchant,
        destinationBank: "", destinationLast4: "", isAccumulatedGain: false,
      });
    }
  }
  if (!rows.length && sourceKind === "image") {
    const total = labeledTotal || labeledAmount;
    if (total) {
      const lines = raw.split(/\n+/).map((x) => x.trim()).filter((x) => x.length >= 3);
      const merchant = labeledText(raw, ["comercio", "establecimiento", "negocio"]) ||
        lines.find((x) => !/(total|monto|fecha|referencia|comision|itbis|subtotal|balance|saldo|rd\$|us\$)/i.test(x) &&
          /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/.test(x)) || "";
      const concept = merchant.slice(0, 160);
      rows.push({
        date: docDate, concept, amountCents: total, commissionCents: 0, commissionSource: "",
        direction: "debit", type: "expense", currency, categoryId: null,
        categoryName: suggestCategoryName(concept, "expense", "debit"),
        balanceAfterCents: null, reference: docReference, suggestedToAccountId: null,
        matchMovementId: null, matchLabel: "", destinationName: merchant,
        destinationBank: "", destinationLast4: "", isAccumulatedGain: false,
      });
    }
  }
  if (isFund && gainCents > 0 && !rows.some((r) => /(ganancia|rendimiento)/i.test(r.concept) && r.amountCents === gainCents)) {
    rows.push({
      date: todayDO(), concept: "Ganancia AFI acumulada", amountCents: gainCents, commissionCents: 0,
      direction: "credit", type: "interest", currency, categoryId: null, categoryName: "Intereses",
      balanceAfterCents: closingCents, reference: "", suggestedToAccountId: null,
      matchMovementId: null, matchLabel: "", isAccumulatedGain: true,
    });
  }
  for (const r of rows) {
    r.isAccumulatedGain = r.isAccumulatedGain ||
      (r.type === "interest" && /(ganancia|rendimiento)/i.test(r.concept) &&
        (gainCents === r.amountCents || /acumulad/i.test(r.concept)));
  }
  for (const r of rows) r.concept = r.concept
    .replace(/\s+(www\.[^\s]+|av\. john f\. kennedy.*|monto de cuotas vencidas:.*|tasa anual efectiva.*|emitido por.*)$/i, "")
    .replace(/(\s+(?:RD\$|US\$)\s*-?[\d.,]+){2,}\s*$/i, "")
    .replace(/\s+-\s*$/, "").trim();
  rows.forEach(coherentRow);
  if (openingCents == null && closingCents != null && rows.length > 1 && statementKind === "account") {
    const signed = rows.reduce((sum, r) => sum + (r.direction === "credit" ? r.amountCents : -(r.amountCents + r.commissionCents)), 0);
    openingCents = closingCents - signed;
  }
  const periodDates = rows.map((r) => r.date).sort();
  return {
    bank, accountLast4, currency,
    documentKind: rows.length > 1 ? "statement"
      : isCardPaymentDoc ? "payment" : isTransferDoc ? "transfer" : "receipt",
    reference: docReference, originName, destinationName, destinationBank,
    statementKind,
    periodStart: periodStart || periodDates[0] || "", periodEnd: periodEnd || periodDates[periodDates.length - 1] || "",
    cutDate: periodEnd || "", dueDate: parseSpanishDate(qikDueDate),
    openingCents, closingCents, minimumPaymentCents, totalPaymentCents, availableCents,
    fundUnitsMicro, quotaValueMicro, accumulatedGainCents: gainCents,
    reconcileClosing: sourceKind === "pdf" || (openingCents != null && closingCents != null),
    rows,
  };
}

/* Enlaza un reverso con su original por referencia, monto, cuenta,
   fecha y concepto. Si duda (sin original, varios candidatos o monto
   que no coincide), devuelve razones de Revisar y bloquea hasta que
   la usuaria confirme o elija el original en el desplegable. */
function reversalTypeHint(concept) {
  const c = norm(concept);
  if (/comision/.test(c) && !/(transferencia|pago|compra|cargo|prestamo)/.test(c.replace(/comision/g, ""))) return "fee";
  if (/pago.*tarjeta|tarjeta.*pago/.test(c)) return "card_payment";
  if (/prestamo/.test(c)) return /recibido|desembolso/.test(c) ? "loan_received" : "loan_payment";
  if (/transferencia/.test(c)) return "transfer";
  if (/(deposito|ingreso|salario|sueldo|nomina)/.test(c)) return "income";
  if (/cashback|recompensa/.test(c)) return "cashback";
  if (/(devolucion|reembolso|refund)/.test(c)) return "refund";
  if (/interes/.test(c)) return "interest";
  if (/(compra|cargo|comision)/.test(c)) return "expense";
  return "";
}
function linkReversalRow(row, accountId, movements) {
  const commRev = row.commissionReversedCents || 0;
  const principal = Math.max(0, (row.amountCents || 0) - commRev);
  const manualId = row.linkedManually ? (row.linkedMovementId ?? row.originalMovementId ?? null) : null;
  if (manualId != null) {
    const original = movements.find((m) => m.id === Number(manualId) &&
      !["reversal", "cashback_pending"].includes(m.type)) || null;
    if (!original) return { original: null, reasons: ["original"], commissionReversedCents: commRev };
    const inferred = original.type === "fee" ? row.amountCents : commRev;
    const reasons = [];
    if (inferred > row.amountCents) reasons.push("comisión");
    if (reversalCapError(original, row.amountCents, inferred, row.id)) reasons.push("ya revertido");
    return { original, reasons, commissionReversedCents: inferred };
  }
  const strip = (x) => norm(x).replace(/\b(reverso|reversion|reversal|anulacion|cancelacion|anulado|anulada|de|la|el|comision|devuelta|revertida|reversada)\b/g, " ").replace(/\s+/g, " ").trim();
  const hint = reversalTypeHint(row.concept);
  const refs = [row.originalReference, row.reference].filter(Boolean).map(String);
  const candidates = [];
  for (const m of movements) {
    if (["reversal", "cashback_pending"].includes(m.type)) continue;
    if (m.currency !== row.currency) continue;
    if (isValidDate(row.date) && m.date > row.date) continue;
    if (accountId && m.accountId !== accountId && m.toAccountId !== accountId) continue;
    const mRef = String(m.bankRef || "").replace(/^(client:|rec:)/, "");
    const exactRef = Boolean(mRef && refs.includes(mRef));
    const exactPrincipal = principal > 0 && principal === m.amountCents;
    const exactTotal = (m.commissionCents || 0) > 0 && row.amountCents === m.amountCents + m.commissionCents;
    const commissionAlone = commRev > 0 && commRev === row.amountCents &&
      (row.amountCents === (m.commissionCents || 0) || (m.type === "fee" && row.amountCents === m.amountCents));
    const partial = principal > 0 && principal < m.amountCents;
    const amountMatch = exactPrincipal || exactTotal || commissionAlone;
    if (!amountMatch && !partial && !exactRef) continue;
    const effectiveComm = m.type === "fee" ? row.amountCents
      : exactTotal && commRev === 0 && row.commissionMentioned ? m.commissionCents : commRev;
    const capError = reversalCapError(m, row.amountCents, effectiveComm, row.id);
    let score = 0;
    if (exactRef) score += 100;
    if (row.originalDate && m.date === row.originalDate) score += 25;
    if (amountMatch) score += 50;
    else if (partial) score += 15;
    if (accountId) score += 20;
    const stripped = strip(row.concept);
    if (stripped && strip(m.concept) && conceptSimilar(stripped, strip(m.concept))) score += 25;
    if (row.destinationName && conceptSimilar(m.concept, row.destinationName)) score += 15;
    const age = isValidDate(row.date) ? daysBetween(m.date, row.date) : 999;
    score += age <= 7 ? 10 : age <= 30 ? 7 : age <= 90 ? 3 : 0;
    if (hint) score += (hint === m.type || (hint === "expense" && m.type === "fee") ||
      (hint === "fee" && (m.commissionCents || 0) > 0)) ? 15 : -20;
    if (capError) score -= 60;
    candidates.push({ m, score, exactRef, amountMatch, partial, capError, effectiveComm });
  }
  candidates.sort((a, b) => b.score - a.score || b.m.date.localeCompare(a.m.date));
  const top = candidates[0] || null;
  if (!top) return { original: null, reasons: ["original"], commissionReversedCents: commRev };
  const second = candidates[1] || null;
  const reasons = [];
  if (top.capError) reasons.push("ya revertido");
  if (!top.amountMatch) reasons.push("monto original");
  const ambiguous = second && second.score >= top.score - 14 &&
    !(top.exactRef && !second.exactRef);
  if (ambiguous || top.score < 75) reasons.push("original");
  if (row.commissionMentioned && top.effectiveComm === 0 &&
      (top.m.commissionCents || 0) > 0 && row.amountCents === top.m.amountCents) {
    reasons.push("comisión"); // dice comisión pero el monto es solo principal
  }
  if (top.effectiveComm > row.amountCents) reasons.push("comisión");
  return {
    original: top.m,
    reasons: [...new Set(reasons)],
    commissionReversedCents: top.effectiveComm,
  };
}
function refreshReversalPreviewRow(row, accountId) {
  if (row.type !== "reversal") return null;
  const link = linkReversalRow(row, accountId, visible("movements"));
  row.linkedMovementId = link.original?.id ?? null;
  row.originalMovementId = link.original?.id ?? null;
  row.originalType = link.original?.type || row.originalType || "";
  row.commissionReversedCents = link.commissionReversedCents;
  row.commissionCents = 0;
  if (link.original && !row.categoryTouched) row.categoryId = link.original.categoryId ?? null;
  row.toAccountId = link.original &&
    ["transfer", "card_payment", "loan_payment"].includes(link.original.type)
    ? (link.original.toAccountId ?? null) : null;
  const keep = (row.reviewReasons || []).filter((r) =>
    !["original", "monto original", "ya revertido", "comisión"].includes(r));
  row.reviewReasons = [...keep, ...link.reasons];
  if (link.reasons.length) row.reviewed = false;
  else if (!row.reviewReasons.length) row.reviewed = true;
  return link;
}

function buildImportPreview(extracted, sourceKind) {
  const data = sortedVisible();
  const last4 = extracted.accountLast4;
  const bankNorm = norm(extracted.bank);
  let suggested = null;
  if (["transfer", "payment"].includes(extracted.documentKind) && extracted.bank) {
    const origins = data.accounts.filter((a) => norm(a.bank) === bankNorm && a.currency === extracted.currency && a.kind !== "credit");
    suggested = origins.length === 1 ? origins[0] : null;
  }
  suggested = suggested ||
    data.accounts.find((a) => last4 && a.last4 === last4 && a.currency === extracted.currency &&
      (extracted.statementKind !== "credit_card" || a.kind === "credit")) ||
    data.accounts.find((a) => last4 && a.last4 === last4) || null;
  if (!suggested && extracted.afi) {
    suggested = data.accounts.find((a) => /afi/i.test(`${a.name} ${a.bank}`)) || null;
  }
  if (!suggested && bankNorm) {
    const candidates = data.accounts.filter((a) => norm(a.bank) === bankNorm && a.currency === extracted.currency &&
      (extracted.statementKind === "credit_card" ? a.kind === "credit" : a.kind !== "credit"));
    suggested = candidates.length === 1 ? candidates[0] : null;
  }
  const movDirection = (m, accId) => {
    if (m.type === "reversal") return reversalDirectionForAccount(m, accId);
    if (m.toAccountId === accId && ["transfer", "card_payment"].includes(m.type)) return "credit";
    if (m.accountId !== accId) return null;
    return ["income", "interest", "loan_received", "cashback", "cashback_pending", "refund"].includes(m.type) ? "credit" : "debit";
  };
  const family = (t) => (t === "cashback_pending" ? "cashback" : t === "fee" ? "expense" : t);
  const used = new Set();
  const rows = extracted.rows.map((r) => {
    let match = null;
    if (suggested && r.isAccumulatedGain) {
      match = data.movements.find((m) => !used.has(m.id) && m.accountId === suggested.id &&
        m.type === "interest" && /(ganancia|rendimiento)/i.test(m.concept) && m.currency === r.currency);
    }
    if (suggested && !match && r.amountCents > 0 && r.type === "reversal") {
      // Reimportar el mismo reverso no duplica; el original NO es duplicado.
      match = data.movements.find((m) => !used.has(m.id) && m.type === "reversal" &&
        m.currency === r.currency &&
        ((r.reference && m.bankRef === r.reference) ||
          (m.amountCents === r.amountCents &&
            (m.accountId === suggested.id || m.toAccountId === suggested.id) &&
            Math.abs(daysBetween(m.date, r.date)) <= 4 &&
            conceptSimilar(m.concept, r.concept))));
    }
    if (suggested && !match && r.amountCents > 0 && r.type !== "reversal") {
      const scored = data.movements.filter((m) => !used.has(m.id) && m.type !== "reversal" &&
        m.currency === r.currency &&
        (m.amountCents === r.amountCents || m.amountCents + (m.commissionCents || 0) === r.amountCents ||
          m.amountCents === r.amountCents + (r.commissionCents || 0))).map((m) => {
        let score = 0;
        if (r.reference && m.bankRef && String(m.bankRef) === String(r.reference)) score += 100;
        if (m.accountId === suggested.id || m.toAccountId === suggested.id) score += 30;
        const dd = Math.abs(daysBetween(m.date, r.date));
        if (dd === 0) score += 25; else if (dd <= 4) score += 18; else if (dd <= 10) score += 8;
        if (movDirection(m, suggested.id) === r.direction) score += 15;
        if (family(m.type) === family(r.type) || m.type === r.type) score += 15;
        if (conceptSimilar(cleanImportConcept(m.concept).concept, r.concept)) score += 25;
        if (r.reference && (m.note || "").includes(r.reference)) score += 20;
        return { m, score, dd };
      }).filter((x) => x.score >= 70 && (x.dd <= (r.type === "cashback" ? 45 : 10) || x.score >= 100))
        .sort((a, b) => b.score - a.score || a.dd - b.dd);
      match = scored[0]?.m || null;
    }
    if (match) used.add(match.id);
    const wantedCat = r.categoryName || suggestCategoryName(r.concept, r.type, r.direction);
    let cat = wantedCat ? data.categories.find((c) => norm(c.name) === norm(wantedCat) &&
      (["income", "interest", "cashback"].includes(r.type) ? c.kind === "income"
        : ["expense", "fee"].includes(r.type) ? c.kind === "expense" : true)) : null;
    if (!cat && r.type !== "reversal") {
      const stripGeneric = (x) => norm(cleanImportConcept(x).concept)
        .replace(/\b(purchase|returns?|refund|devolucion|reembolso|pago|compra|credito|comercio|transferencia|transf|abono|cargo|cuenta|tarjeta|ach|mb|a|de|desde|hacia)\b/g, " ")
        .replace(/\s+/g, " ").trim();
      const core = stripGeneric(r.concept);
      const priors = core ? data.movements.filter((m) => m.categoryId != null && stripGeneric(m.concept) &&
        conceptSimilar(stripGeneric(m.concept), core)) : [];
      priors.sort((a, b) => (family(b.type) === family(r.type)) - (family(a.type) === family(r.type)) ||
        String(b.date).localeCompare(String(a.date)));
      const prior = priors[0] || null;
      if (prior) cat = data.categories.find((c) => c.id === prior.categoryId &&
        (["income", "interest", "cashback"].includes(r.type) ? c.kind === "income"
          : ["transfer", "card_payment"].includes(r.type) ? true : c.kind === "expense")) || null;
    }
    if (/(cargo mensual|uso de td|manejo de cuenta|anualidad)/.test(norm(r.concept))) {
      r.type = "fee";
      cat = data.categories.find((c) => norm(c.name) === norm("Cargos extras")) ||
        data.categories.find((c) => norm(c.name) === norm("Comisiones")) || cat;
    }
    let dest = null;
    let sourceOwn = null;
    const ownFromText = () => {
      const hay = norm(`${r.concept} ${r.destinationName || ""} ${r.destinationBank || ""}`);
      const last4s = [...String(r.concept).matchAll(/\b(\d{4})\b/g)].map((m) => m[1]);
      return data.accounts.find((a) => a.id !== suggested?.id && a.last4 && last4s.includes(a.last4)) ||
        data.accounts.find((a) => a.id !== suggested?.id && norm(a.name).length > 3 && hay.includes(norm(a.name))) ||
        null;
    };
    if (["transfer", "card_payment"].includes(r.type) && r.direction === "credit") sourceOwn = ownFromText();
    if (["transfer", "card_payment"].includes(r.type) && r.direction === "debit") {
      const rec = suggested ? data.recurrents.find((x) => x.active && x.type === r.type &&
        x.accountId === suggested.id && x.amountCents === r.amountCents && x.toAccountId) : null;
      if (rec) dest = data.accounts.find((a) => a.id === rec.toAccountId && a.id !== suggested.id) || null;
      dest = dest || data.accounts.find((a) => a.id !== suggested?.id && r.destinationLast4 && a.last4 === r.destinationLast4) ||
        data.accounts.find((a) => a.id !== suggested?.id && r.destinationBank && norm(a.bank) === norm(r.destinationBank) &&
          (r.type === "card_payment" ? a.kind === "credit" : true) &&
          data.accounts.filter((x) => x.id !== suggested?.id && norm(x.bank) === norm(r.destinationBank)).length === 1) ||
        data.accounts.find((a) => a.id !== suggested?.id && r.destinationName &&
          (norm(a.name) === norm(r.destinationName) || conceptSimilar(a.name, r.destinationName))) ||
        ownFromText() || null;
    }
    const commissionCents = r.commissionSource === "documento" ? (r.commissionCents || 0)
      : ["transfer", "card_payment", "loan_payment"].includes(r.type) && r.direction === "debit" && suggested
        ? suggestedCommission(r.type, r.amountCents, suggested, dest)
        : r.commissionCents || 0;
    const reviewReasons = [];
    if (!suggested) reviewReasons.push("cuenta");
    if (!String(r.concept || "").trim()) reviewReasons.push("concepto");
    if (!(r.amountCents > 0)) reviewReasons.push("monto");
    if (!isValidDate(r.date)) reviewReasons.push("fecha");
    if (r.currency !== extracted.currency) reviewReasons.push("moneda");
    // Sin categoría es válido y Tercero también: no bloquean guardar.
    if (r.type === "card_payment" && r.direction === "debit" && !dest) reviewReasons.push("destino");
    const out = {
      ...r,
      reviewReasons, reviewed: reviewReasons.length === 0,
      commissionCents: r.type === "reversal" ? 0 : commissionCents,
      commissionSource: r.commissionSource || (commissionCents > 0 ? "banco" : ""),
      categoryName: cat ? cat.name : "",
      categoryId: cat?.id ?? null,
      categorySource: cat ? (match && match.categoryId===cat.id ? "movimiento ya registrado" : wantedCat ? "concepto/comercio" : "movimiento parecido") : "",
      destinationSource: dest ? "cuenta propia reconocida" : (["transfer","card_payment"].includes(r.type)&&r.direction==="debit" ? "Tercero/no reconocida" : ""),
      matchMovementId: match?.id ?? null,
      matchLabel: match
        ? (r.isAccumulatedGain && match.amountCents !== r.amountCents
            ? `Ya tienes ${fmt(match.amountCents)} · suma la diferencia`
            : match.type === "cashback_pending"
              ? "Cashback pendiente ya estimado · se acredita, no se duplica"
              : "Ya registrado")
        : "",
      toAccountId: r.suggestedToAccountId ?? dest?.id ?? null,
      sourceAccountId: r.sourceAccountId ?? sourceOwn?.id ?? null,
      include: r.currency === extracted.currency,
    };
    if (out.type === "reversal" && !out.matchMovementId) {
      refreshReversalPreviewRow(out, suggested?.id ?? null);
      const linkedCat = out.categoryId != null
        ? data.categories.find((c) => c.id === out.categoryId) : null;
      out.categoryName = linkedCat ? linkedCat.name : "";
    } else if (out.type === "reversal" && out.matchMovementId) {
      const dup = data.movements.find((m) => m.id === out.matchMovementId);
      out.linkedMovementId = dup?.linkedMovementId ?? dup?.originalMovementId ?? null;
      out.originalMovementId = out.linkedMovementId;
      out.originalType = dup?.originalType || "";
      out.commissionReversedCents = dup?.commissionReversedCents || out.commissionReversedCents || 0;
      if (dup?.categoryId != null) out.categoryId = dup.categoryId;
    }
    return out;
  });
  // Interés bruto + impuesto DGII en filas separadas = un solo interés
  // neto (bruto − DGII), como manda la regla; el saldo no cambia.
  for (let i = rows.length - 1; i >= 0; i--) {
    const fee = rows[i];
    if (fee.type !== "fee" || !/(impuesto|dgii)/.test(norm(fee.concept))) continue;
    const j = [i - 1, i + 1].find((k) => rows[k]?.type === "interest" &&
      rows[k].date === fee.date && rows[k].currency === fee.currency &&
      rows[k].amountCents > fee.amountCents && rows[k].grossCents == null);
    if (j == null) continue;
    const interest = rows[j];
    interest.grossCents = interest.amountCents;
    interest.withholdingCents = fee.amountCents;
    interest.amountCents -= fee.amountCents;
    if (fee.balanceAfterCents != null) interest.balanceAfterCents = fee.balanceAfterCents;
    rows.splice(i, 1);
  }
  // BDI: segunda fila TRF ACH mismo ref = comisión 0.20% del pago tarjeta.
  for (let i = rows.length - 1; i > 0; i--) {
    const r = rows[i], prev = rows[i - 1];
    if (r.type === "card_payment" && prev.type === "card_payment" && r.date === prev.date &&
        r.reference && r.reference === prev.reference && r.amountCents < prev.amountCents &&
        Math.abs(r.amountCents - Math.round(prev.amountCents * 0.002)) <= 1) {
      prev.commissionCents = r.amountCents; prev.commissionSource = "documento";
      rows.splice(i, 1);
    }
  }
  // Original en el mismo estado: aún no está guardado, pero al confirmar
  // se enlaza con la fila que se inserte de este mismo lote.
  for (const r of rows) {
    if (r.type !== "reversal" || r.matchMovementId || r.linkedMovementId) continue;
    const principal = Math.max(0, r.amountCents - (r.commissionReversedCents || 0));
    const strip = (x) => norm(x).replace(/\b(reverso|reversion|reversal|anulacion|cancelacion|anulado|anulada|de|la|el|comision|devuelta|revertida|reversada)\b/g, " ").trim();
    const inBatch = rows.filter((o) => o !== r && o.include && o.type !== "reversal" &&
      o.currency === r.currency && o.date <= r.date &&
      (principal === o.amountCents || r.amountCents === o.amountCents + (o.commissionCents || 0) ||
        ((r.commissionReversedCents || 0) === r.amountCents &&
          (r.amountCents === (o.commissionCents || 0) || (o.type === "fee" && r.amountCents === o.amountCents)))) &&
      strip(r.concept) && conceptSimilar(strip(r.concept), strip(o.concept)));
    if (inBatch.length === 1) {
      r.originalInBatch = true;
      r.matchLabel = "Original en este estado";
      r.reviewReasons = (r.reviewReasons || []).filter((x) => x !== "original");
      if (!r.reviewReasons.length) r.reviewed = true;
    }
  }
  for (const r of rows) {
    if (r.type === "interest" && r.grossCents != null && r.withholdingCents > 0 &&
        r.grossCents - r.amountCents !== r.withholdingCents) {
      r.grossCents = r.amountCents + r.withholdingCents;
    }
  }
  const warnings = [];
  if (extracted.openingCents != null && extracted.closingCents != null) {
    const signed = rows.filter((r) => r.currency === extracted.currency)
      .reduce((s, r) => s + (extracted.statementKind === "credit_card"
        ? (r.direction === "debit" ? r.amountCents + r.commissionCents : -r.amountCents)
        : (r.direction === "credit" ? r.amountCents : -(r.amountCents + r.commissionCents))), 0);
    const expected = extracted.openingCents + signed;
    if (Math.abs(expected - extracted.closingCents) > 1) {
      warnings.push(`No cuadra: ${(expected / 100).toFixed(2)} ≠ ${(extracted.closingCents / 100).toFixed(2)}.`);
    }
  }
  for (const r of rows) {
    if (r.totalCents != null && Math.abs(r.amountCents + r.commissionCents - r.totalCents) > 1) {
      warnings.push(`No cuadra total: ${fmt(r.amountCents + r.commissionCents, r.currency)} ≠ ${fmt(r.totalCents, r.currency)}.`);
    }
    if (r.grossCents != null && r.withholdingCents != null &&
        Math.abs(r.grossCents - r.withholdingCents - r.amountCents) > 1) {
      warnings.push("Interés no cuadra: bruto − DGII ≠ neto.");
    }
  }
  if (rows.some((r) => r.currency !== extracted.currency)) warnings.push("Filas en otra moneda: desmarcadas.");
  const seen = new Set();
  let hasDup = false;
  for (const r of rows) {
    const key = `${r.date}|${r.amountCents}|${r.direction}|${norm(r.concept)}|${r.reference || ""}`;
    if (r.amountCents > 0 && seen.has(key)) {
      hasDup = true;
      r.include = false;
      r.reviewReasons = [...(r.reviewReasons || []), "repetida"];
      r.reviewed = false;
    }
    seen.add(key);
  }
  if (hasDup) warnings.push("Filas repetidas desmarcadas: revisa.");
  if (!rows.length && !extracted.afi?.complete) warnings.push(extracted.afi
    ? "Es AFI, pero no leí todos los datos. Completa los campos AFI."
    : sourceKind === "pdf" ? "Sin movimientos en ese PDF." : "No leí movimientos. Llena a mano.");
  return { ...extracted, suggestedAccountId: suggested?.id ?? null, rows, warning: warnings.join(" ") };
}


function confirmAfiStatement({ accountId, afi, source }) {
  snapshotForUndo();
  const acc = tables.accounts.find((a) => a.id === accountId && !a._del);
  if (!acc) throw new Error("Elige la cuenta AFI.");
  if (!afi?.complete) throw new Error("Faltan fecha, cuota, cuotas o saldo AFI.");
  const expected = Math.round((afi.unitsMicro / 1e6) * (afi.quotaValueMicro / 1e6) * 100);
  if (Math.abs(expected - afi.balanceCents) > 5) {
    throw new Error(`AFI no cuadra: cuotas × valor cuota = ${fmt(expected)}, no ${fmt(afi.balanceCents)}. Revisa.`);
  }
  const current = accountBalance(acc, visible("movements"));
  const delta = afi.balanceCents - current;
  const ref = `afi-statement:${afi.date}:${afi.quotaValueMicro}:${afi.unitsMicro}`;
  let inserted = 0;
  if (delta !== 0 && !visible("movements").some((m) => m.bankRef === ref)) {
    const cat = visible("categories").find((c) => norm(c.name) === "intereses");
    const row = {
      id: nextId("movements"), date: afi.date, type: delta > 0 ? "interest" : "fee",
      amountCents: Math.abs(delta), commissionCents: 0, accountId: acc.id, toAccountId: null,
      categoryId: cat?.id ?? null, debtId: null, goalId: null, concept: "Rendimiento AFI",
      note: "Estado AFI Universal", currency: acc.currency, source, confirmedBank: 1,
      bankRef: ref, affectsBalance: 1, createdAt: new Date().toISOString(), _del: 0,
    };
    tables.movements.push(row); markChanged("movements", row); inserted = 1;
  }
  acc.unitsMicro = afi.unitsMicro;
  acc.quotaValueMicro = afi.quotaValueMicro;
  acc.quotaDate = afi.date;
  markChanged("accounts", acc);
  saveLocal();
  return { inserted, delta, balanceCents: afi.balanceCents };
}

function confirmImport({ accountId, currency, asHistory, closingCents, periodEnd, fundUnitsMicro, quotaValueMicro, source, reconcileClosing, rows }) {
  const acc = tables.accounts.find((a) => a.id === accountId && !a._del);
  if (!acc) throw new Error("Elige la cuenta.");
  if (rows.some((r) => r.include && (r.currency ?? currency) !== acc.currency)) {
    throw new Error("Filas en otra moneda.");
  }
  const cats = visible("categories");
  let inserted = 0, confirmed = 0, skipped = 0, balanceDelta = 0;
  const claimed = new Set();
  const cashbackPurchases = [];
  const directionOf = (m) => {
    if (m.type === "reversal") return reversalDirectionForAccount(m, acc.id);
    if (m.toAccountId === acc.id && ["transfer", "card_payment"].includes(m.type)) return "credit";
    if (m.accountId !== acc.id) return null;
    return ["income", "interest", "loan_received", "cashback", "cashback_pending", "refund"].includes(m.type) ? "credit" : "debit";
  };
  const family = (t) => (t === "cashback_pending" ? "cashback" : t === "fee" ? "expense" : t);
  const rowQueue = [...rows];
  const deferredReversals = new Set();
  while (rowQueue.length) {
    const r = rowQueue.shift();
    coherentRow(r);
    if (!r.include || !(r.amountCents > 0)) { skipped++; continue; }
    if (r.reviewReasons?.length && !r.reviewed) throw new Error(`Revisa antes de guardar: ${r.reviewReasons.join(", ")}.`);
    if (!String(r.concept || "").trim() || !isValidDate(r.date)) throw new Error("Falta concepto o fecha válida.");
    if ((r.currency ?? currency) !== acc.currency) throw new Error("Moneda distinta a la cuenta.");
    if (r.categoryId != null) {
      const cat = cats.find((c) => c.id === r.categoryId);
      if (!cat) r.categoryId = null;
      else if (["income", "interest", "cashback"].includes(r.type) && cat.kind !== "income") throw new Error("Categoría no coincide con el tipo.");
      else if (["expense", "fee"].includes(r.type) && cat.kind !== "expense") throw new Error("Categoría no coincide con el tipo.");
    }
    if (r.type === "reversal") {
      // Si el original viene después en el mismo lote (estado en orden
      // inverso), el reverso espera a que esa fila se inserte.
      if ((r.linkedMovementId ?? r.originalMovementId ?? null) == null &&
          !deferredReversals.has(r) &&
          rowQueue.some((o) => o.include && o.type !== "reversal" &&
            o.amountCents > 0 && conceptSimilar(o.concept, r.concept))) {
        deferredReversals.add(r);
        rowQueue.push(r);
        continue;
      }
      if ((r.commissionReversedCents || 0) < 0 ||
          (r.commissionReversedCents || 0) > r.amountCents) {
        throw new Error("La comisión revertida va incluida en el monto: no puede pasarlo.");
      }
      const existingRev = visible("movements");
      const linkedId = r.linkedMovementId ?? r.originalMovementId ?? null;
      // Antiduplicado: reimportar el mismo reverso confirma, no duplica.
      const dup = existingRev.find((m) => !claimed.has(m.id) && m.type === "reversal" &&
        m.currency === acc.currency &&
        ((r.matchMovementId && m.id === r.matchMovementId) ||
          (r.reference && m.bankRef === r.reference) ||
          (linkedId != null && (m.linkedMovementId ?? m.originalMovementId) === linkedId &&
            m.amountCents === r.amountCents && m.date === r.date &&
            conceptSimilar(m.concept, r.concept)) ||
          (m.amountCents === r.amountCents && m.date === r.date &&
            (m.accountId === acc.id || m.toAccountId === acc.id) &&
            norm(m.concept) === norm(r.concept))));
      if (dup) {
        claimed.add(dup.id);
        const beforeDup = dup.affectsBalance ? movementEffect(acc, dup) : 0;
        dup.date = r.date;
        dup.amountCents = r.amountCents;
        dup.commissionReversedCents = r.commissionReversedCents || 0;
        dup.concept = r.concept;
        if (r.categoryTouched || r.categoryId != null) dup.categoryId = r.categoryId ?? null;
        if (linkedId != null) { dup.linkedMovementId = Number(linkedId); dup.originalMovementId = Number(linkedId); }
        dup.confirmedBank = 1;
        if (r.reference) dup.bankRef = r.reference;
        markChanged("movements", dup);
        if (dup.affectsBalance) balanceDelta += movementEffect(acc, dup) - beforeDup;
        confirmed++;
        continue;
      }
      let original = null;
      if (linkedId == null) {
        // Original insertado en este mismo lote o ya existente sin enlazar
        // en la vista previa: enlazar solo si no hay duda.
        const link = linkReversalRow({ ...r, linkedManually: false }, acc.id, existingRev);
        if (link.original && !link.reasons.length) {
          original = link.original;
          r.commissionReversedCents = link.commissionReversedCents;
        }
      }
      if (linkedId != null) {
        original = existingRev.find((m) => m.id === Number(linkedId) &&
          !["reversal", "cashback_pending"].includes(m.type)) || null;
        if (!original) throw new Error("Revisa el reverso: el original ya no existe.");
        if (original.accountId !== acc.id && original.toAccountId !== acc.id) {
          throw new Error("El original no es de esta cuenta. Revisa el reverso.");
        }
        if (original.type === "fee") r.commissionReversedCents = r.amountCents;
        const capError = reversalCapError(original, r.amountCents,
          r.commissionReversedCents || 0, null);
        if (capError) throw new Error(capError);
      }
      if (original && linkedId == null) {
        const capError = reversalCapError(original, r.amountCents,
          r.commissionReversedCents || 0, null);
        if (capError) throw new Error(capError);
      }
      const hint = reversalTypeHint(r.concept);
      let accountId = acc.id;
      let toAccountId = null;
      let originalType = original?.type || r.originalType || "";
      let debtId = original?.debtId ?? r.debtId ?? null;
      let goalId = original?.goalId ?? r.goalId ?? null;
      if (original) {
        accountId = original.accountId ?? null;
        toAccountId = ["transfer", "card_payment", "loan_payment"].includes(original.type)
          ? (original.toAccountId ?? null) : null;
      } else if (!originalType) {
        // Desconocido confirmado tras Revisar: se interpreta por el
        // documento y la dirección, sin inventar comisión ni original.
        if (hint === "card_payment" && acc.kind === "credit" && r.direction === "debit") {
          originalType = "card_payment"; accountId = null; toAccountId = acc.id;
        } else if (hint === "card_payment" || hint === "loan_payment" || hint === "transfer") {
          originalType = hint;
        } else if (r.direction === "debit") {
          originalType = "income";
        } else {
          originalType = hint === "fee" ? "fee" : "expense";
        }
      } else if (["transfer", "card_payment", "loan_payment"].includes(originalType)) {
        toAccountId = r.toAccountId ?? null;
        if (toAccountId === acc.id && r.direction === "debit") accountId = null;
      }
      const row = {
        id: nextId("movements"), date: r.date, type: "reversal", amountCents: r.amountCents,
        commissionCents: 0, commissionReversedCents: r.commissionReversedCents || 0,
        linkedMovementId: original?.id ?? null, originalMovementId: original?.id ?? null,
        originalType, originalReference: r.originalReference || "",
        accountId, toAccountId, thirdParty: 0,
        categoryId: r.categoryId ?? (!r.categoryTouched ? (original?.categoryId ?? null) : null),
        debtId, goalId, concept: r.concept, note: r.note || (r.reference ? `Ref. ${r.reference}` : ""),
        currency: r.currency ?? currency, source, confirmedBank: 1,
        bankRef: r.reference || "",
        affectsBalance: asHistory || (original && !original.affectsBalance) ? 0 : 1,
        createdAt: new Date().toISOString(), _del: 0,
      };
      tables.movements.push(row);
      markChanged("movements", row);
      if (row.affectsBalance) {
        balanceDelta += movementEffect(acc, row);
        if (originalType === "transfer") {
          for (const a of visible("accounts").filter((x) =>
            x.id === row.accountId || x.id === row.toAccountId)) {
            if (a.id !== acc.id) adjustFundUnits(a.id, movementEffect(a, row), "transfer");
          }
        }
      }
      if (original) syncCashbackPending(original);
      inserted++;
      continue;
    }
    const existing = visible("movements");
    let match = r.matchMovementId
      ? existing.find((m) => m.id === r.matchMovementId && !claimed.has(m.id)) : null;
    if (!match && r.isAccumulatedGain) {
      match = existing.find((m) => !claimed.has(m.id) && m.accountId === acc.id &&
        m.type === "interest" && /(ganancia|rendimiento)/i.test(m.concept));
    }
    if (!match) {
      const scored = existing.filter((m) => !claimed.has(m.id) && m.type !== "reversal" &&
        m.currency === (r.currency ?? currency) &&
        (m.amountCents === r.amountCents || m.amountCents + (m.commissionCents || 0) === r.amountCents ||
          m.amountCents === r.amountCents + (r.commissionCents || 0))).map((m) => {
        let score = 0;
        if (r.reference && m.bankRef && String(m.bankRef) === String(r.reference)) score += 100;
        if (m.accountId === acc.id || m.toAccountId === acc.id) score += 30;
        const dd = Math.abs(daysBetween(m.date, r.date));
        if (dd === 0) score += 25; else if (dd <= 4) score += 18; else if (dd <= 10) score += 8;
        if (directionOf(m) === r.direction) score += 15;
        if (family(m.type) === family(r.type) || m.type === r.type) score += 15;
        if (conceptSimilar(cleanImportConcept(m.concept).concept, r.concept)) score += 25;
        return { m, score, dd };
      }).filter((x) => x.score >= 70 && (x.dd <= (r.type === "cashback" ? 45 : 10) || x.score >= 100))
        .sort((a, b) => b.score - a.score || a.dd - b.dd);
      match = scored[0]?.m || null;
    }
    if (match) {
      claimed.add(match.id);
      if (match.type === "cashback_pending" && r.type === "cashback") {
        if (asHistory) {
          match._del = 1;
          match.deletedAt = new Date().toISOString();
          markChanged("movements", match);
        } else {
          match.type = "cashback";
          match.affectsBalance = 1;
          match.confirmedBank = 1;
          match.date = r.date;
          match.concept = r.concept || match.concept.replace("estimado", "aplicado");
          match.note = "Cashback acreditado según estado; sin DGII ni ingreso ordinario";
          if (r.reference && !/^(client:|rec:|cashback-for:)/.test(match.bankRef || "")) match.bankRef = r.reference;
          markChanged("movements", match);
          balanceDelta += movementEffect(acc, match);
        }
      } else if (r.isAccumulatedGain && match.type === "interest") {
        const deltaGain = r.amountCents - match.amountCents;
        match.amountCents = r.amountCents;
        match.date = r.date;
        match.confirmedBank = 1;
        markChanged("movements", match);
        if (!asHistory && deltaGain !== 0) {
          if (match.affectsBalance) {
            balanceDelta += deltaGain;
          } else {
            const cat = cats.find((c) => norm(c.name) === "intereses");
            const row = {
              id: nextId("movements"), date: r.date, type: deltaGain > 0 ? "interest" : "fee",
              amountCents: Math.abs(deltaGain), commissionCents: 0, accountId: acc.id,
              toAccountId: null, categoryId: cat?.id ?? null, debtId: null, goalId: null,
              concept: "Rendimiento AFI", note: "", currency: acc.currency, source,
              confirmedBank: 1, bankRef: "", affectsBalance: 1,
              createdAt: new Date().toISOString(), _del: 0,
            };
            tables.movements.push(row);
            markChanged("movements", row);
            balanceDelta += deltaGain;
            inserted++;
          }
        }
      } else {
        const before = match.affectsBalance ? movementEffect(acc, match) : 0;
        const beforeDest = match.toAccountId && match.toAccountId !== acc.id
          ? visible("accounts").find((a) => a.id === match.toAccountId) : null;
        const beforeDestEffect = beforeDest && match.affectsBalance
          ? movementEffect(beforeDest, match) : 0;
        let type = r.type;
        const destAcc = visible("accounts").find((a) => a.id === r.toAccountId);
        if (acc.kind !== "credit" && type === "card_payment" && r.direction === "debit" && destAcc?.kind !== "credit") {
          throw new Error("Elige la tarjeta destino del pago; no se guardará como gasto.");
        }
        if (r.categoryId == null && match.categoryId != null) r = { ...r, categoryId: match.categoryId };
        const enters = r.direction === "credit" && ["card_payment", "transfer"].includes(type);
        match.date = r.date;
        match.type = type;
        match.amountCents = r.amountCents;
        match.commissionCents = commissionApplies(type) ? (r.commissionCents || 0) : 0;
        match.accountId = enters ? (r.sourceAccountId && r.sourceAccountId !== acc.id ? r.sourceAccountId : null) : acc.id;
        match.toAccountId = enters ? acc.id
          : (["transfer", "card_payment"].includes(type) ? (r.toAccountId ?? null) : null);
        match.thirdParty = type === "transfer" && !enters && !r.toAccountId ? 1 : 0;
        match.categoryId = r.categoryId ?? null;
        match.concept = r.concept;
        match.currency = r.currency ?? currency;
        if (type === "interest") {
          match.interestGrossCents = isBankInterestAccount(acc) && r.grossCents != null
            ? (r.withholdingCents > 0 && r.grossCents - r.amountCents !== r.withholdingCents
              ? r.amountCents + r.withholdingCents : r.grossCents)
            : r.amountCents;
          match.interestTaxCents = isBankInterestAccount(acc) ? (r.withholdingCents || 0) : 0;
          match.interestTaxBps = isBankInterestAccount(acc) ? accountTaxBps(acc) : 0;
        }
        match.confirmedBank = 1;
        if (r.reference && !/^(client:|rec:|cashback-for:)/.test(match.bankRef || "")) match.bankRef = r.reference;
        markChanged("movements", match);
        if (match.affectsBalance) {
          balanceDelta += movementEffect(acc, match) - before;
          const afterDest = match.toAccountId && match.toAccountId !== acc.id
            ? visible("accounts").find((a) => a.id === match.toAccountId) : null;
          if (beforeDest && beforeDest.id !== afterDest?.id) {
            adjustFundUnits(beforeDest.id, -beforeDestEffect, "transfer");
          }
          if (afterDest) {
            const base = beforeDest?.id === afterDest.id ? beforeDestEffect : 0;
            adjustFundUnits(afterDest.id, movementEffect(afterDest, match) - base, "transfer");
          }
        }
      }
      confirmed++;
      continue;
    }
    if (!asHistory && r.direction === "debit" &&
        ["transfer", "card_payment", "loan_payment"].includes(r.type) && acc.kind !== "credit") {
      const available = accountBalance(acc, visible("movements"));
      const totalOut = r.amountCents + (r.commissionCents || 0);
      if (available < totalOut) {
        throw new Error(`${shortAccountName(acc.name)} no alcanza: tiene ${fmt(available, acc.currency)} y salen ${fmt(totalOut, acc.currency)} con comisión.`);
      }
    }
    const isCreditCard = acc.kind === "credit";
    const destAcc = visible("accounts").find((a) => a.id === r.toAccountId);
    if (destAcc && destAcc.id === acc.id) throw new Error("Origen y destino son la misma cuenta.");
    if (destAcc && destAcc.currency !== acc.currency) throw new Error("Destino en otra moneda.");
    let type = r.type;
    if (!isCreditCard && type === "card_payment" && r.direction === "debit" && destAcc?.kind !== "credit") {
      throw new Error("Elige la tarjeta destino del pago; no se guardará como gasto.");
    }
    const enters = r.direction === "credit" && ["card_payment", "transfer"].includes(type);
    const refundOriginal = type === "refund"
      ? findRefundOriginal({ ...r, accountId: acc.id }, visible("movements")) : null;
    const rowAffectsBalance = asHistory || (refundOriginal && !refundOriginal.affectsBalance) ? 0 : 1;
    const row = {
      id: nextId("movements"), date: r.date, type, amountCents: r.amountCents,
      commissionCents: commissionApplies(type) ? (r.commissionCents || 0) : 0,
      accountId: enters ? (r.sourceAccountId && r.sourceAccountId !== acc.id ? r.sourceAccountId : null) : acc.id,
      toAccountId: enters ? acc.id : (["transfer", "card_payment"].includes(type) ? (r.toAccountId ?? null) : null),
      thirdParty: type === "transfer" && !enters && !r.toAccountId ? 1 : 0,
      interestGrossCents: type === "interest" && isBankInterestAccount(acc) && r.grossCents != null
        ? (r.withholdingCents > 0 && r.grossCents - r.amountCents !== r.withholdingCents
          ? r.amountCents + r.withholdingCents : r.grossCents)
        : (type === "interest" ? r.amountCents : 0),
      interestTaxCents: type === "interest" && isBankInterestAccount(acc) ? (r.withholdingCents || 0) : 0,
      interestTaxBps: type === "interest" && isBankInterestAccount(acc) ? accountTaxBps(acc) : 0,
      categoryId: r.categoryId,
      commissionReversedCents: 0,
      linkedMovementId: refundOriginal?.id ?? null,
      originalMovementId: refundOriginal?.id ?? null,
      originalType: refundOriginal?.type || "",
      debtId: null, goalId: null, concept: r.concept, note: r.note || (r.reference ? `Ref. ${r.reference}` : ""),
      currency: r.currency ?? currency, source, confirmedBank: 1,
      bankRef: r.reference || "", affectsBalance: rowAffectsBalance,
      createdAt: new Date().toISOString(), _del: 0,
    };
    tables.movements.push(row);
    markChanged("movements", row);
    if (source === "image" && !asHistory && type === "expense" && isCreditCard) {
      cashbackPurchases.push({ id: row.id, ...row });
    }
    if (row.affectsBalance) balanceDelta += movementEffect(acc, row);
    inserted++;
  }
  const allIncluded = rows.every((r) => r.include);
  if (!asHistory && reconcileClosing && allIncluded && closingCents != null && rows.length > 1) {
    const projected = accountBalance(acc, visible("movements"));
    const diff = closingCents - projected;
    if (diff !== 0) {
      const date = isValidDate(periodEnd) ? periodEnd : todayDO();
      const cat = cats.find((c) => norm(c.name) === "intereses");
      let row;
      if (acc.kind === "credit") {
        row = diff > 0
          ? { type: "fee", amountCents: diff, accountId: acc.id, toAccountId: null, categoryId: null }
          : { type: "card_payment", amountCents: -diff, accountId: null, toAccountId: acc.id, categoryId: null };
      } else {
        row = { type: diff > 0 ? "interest" : "fee", amountCents: Math.abs(diff), accountId: acc.id, toAccountId: null, categoryId: cat?.id ?? null };
      }
      const full = {
        id: nextId("movements"), date, commissionCents: 0, debtId: null, goalId: null,
        concept: "Ajuste según estado", note: "", currency: acc.currency, source,
        confirmedBank: 1, bankRef: "", affectsBalance: 1,
        createdAt: new Date().toISOString(), _del: 0, ...row,
      };
      tables.movements.push(full);
      markChanged("movements", full);
      balanceDelta += movementEffect(acc, full);
      inserted++;
    }
  }
  if (fundUnitsMicro > 0) {
    acc.unitsMicro = fundUnitsMicro;
    if (quotaValueMicro > 0) acc.quotaValueMicro = quotaValueMicro;
    if (isValidDate(periodEnd)) acc.quotaDate = periodEnd;
    markChanged("accounts", acc);
  } else if (!asHistory && balanceDelta !== 0 && isFundAccount(acc)) {
    adjustFundUnits(acc.id, balanceDelta);
  }
  for (const purchase of cashbackPurchases) syncCashbackPending(purchase);
  saveLocal();
  return { inserted, confirmed, skipped };
}

/* ---------- Interfaz ---------- */
function creditLimitInfoHtml(a) {
  const real = a.creditLimitCents;
  const adjusted = a.adjustedLimitCents > 0 ? a.adjustedLimitCents : real;
  if (adjusted <= 0) return "";
  const debt = Math.max(0, a.balanceCents);
  const safeBps = a.safeUseBps > 0 ? a.safeUseBps : 3000;
  const safePct = safeBps / 100;
  const safe = Math.round((adjusted * safeBps) / 10000);
  const pct = (n, d) => (d > 0 ? ((n / d) * 100).toFixed(1) : "0.0");
  const overAdjusted = debt > adjusted;
  const barColor = overAdjusted || debt >= adjusted * 0.8 ? "#ef4444" : debt >= safe ? "#f59e0b" : "#22c55e";
  return `
    <p class="small">Deuda <b>${fmt(debt, a.currency)}</b> · ${pct(debt, adjusted)}%</p>
    <div class="bar" role="img" aria-label="Deuda ${fmt(debt, a.currency)}, ${pct(debt, adjusted)}% de tu techo">
      <div style="width:${Math.min(100, (debt / adjusted) * 100)}%;background:${barColor}"></div>
      <div class="safe-mark" style="left:calc(${Math.min(100, safePct)}% - 1px)"></div>
    </div>
    ${debt >= safe ? `<p role="alert" class="small bold" style="color:#991b1b">${icon("alert", 16)} ${overAdjusted ? `Pasaste tu techo por ${fmt(debt - adjusted, a.currency)}` : `Zona segura: menos de ${fmt(safe, a.currency)}`}</p>` : ""}
    <details class="small">
      <summary class="bold" style="color:var(--petrol)">Ver más</summary>
      ${a.cashbackAppliedCents > 0 ? `<p>Bruta ${fmt(a.grossDebtCents, a.currency)} · cashback ${fmt(a.cashbackAppliedCents, a.currency)}</p>` : ""}
      ${(a.cashbackPendingCents > 0 || a.cashbackAppliedMonthCents > 0) ? `<p>Cashback pend. ${fmt(a.cashbackPendingCents, a.currency)} · mes ${fmt(a.cashbackAppliedMonthCents, a.currency)}</p>` : ""}
      <p>Techo ${fmt(adjusted, a.currency)}${real > 0 && adjusted !== real ? ` · real ${fmt(real, a.currency)} (${pct(debt, real)}%)` : ""}</p>
      <p>Zona segura &lt; ${fmt(safe, a.currency)}${debt < safe ? ` · margen ${fmt(safe - debt, a.currency)}` : ""}</p>
      ${a.guaranteeCents > 0 ? `<p>${icon("shield", 16)} Garantía ${fmt(a.guaranteeCents, a.currency)}</p>` : ""}
    </details>`;
}
function deleteBtnHtml(table, id, label) {
  return `<span class="del-wrap"><button type="button" class="icon-btn" aria-label="${esc(label)}" data-action="delete-ask" data-table="${table}" data-id="${id}">${icon("trash", 16)}</button></span>`;
}
function movementSign(m, data) {
  const amt = fmt(m.amountCents, m.currency);
  const acc = data?.accounts.find((a) => a.id === m.accountId);
  const dst = data?.accounts.find((a) => a.id === m.toAccountId);
  switch (m.type) {
    case "income": case "interest": case "loan_received": return { text: `+${amt}`, cls: "green" };
    case "expense": case "fee": return { text: `−${amt}`, cls: "red" };
    case "refund":
      return acc?.kind === "credit"
        ? { text: `-${amt} deuda`, cls: "green" }
        : { text: `+${amt}`, cls: "green" };
    case "reversal": {
      const t = m.originalType || "";
      if (["transfer", "card_payment", "loan_payment"].includes(t)) {
        if (acc?.kind === "credit") return { text: `-${amt} deuda`, cls: "green" };
        if (!m.accountId && dst?.kind === "credit") {
          return { text: `+${fmt(reversalPrincipalCents(m), m.currency)} deuda`, cls: "red" };
        }
        return { text: `+${amt}`, cls: "green" };
      }
      if (acc?.kind === "credit") {
        return isReversalCreditBack(m)
          ? { text: `-${amt} deuda`, cls: "green" }
          : { text: `+${amt} deuda`, cls: "red" };
      }
      return isReversalCreditBack(m)
        ? { text: `+${amt}`, cls: "green" }
        : { text: `−${amt}`, cls: "red" };
    }
    case "cashback": return acc?.kind === "credit" ? { text: `-${fmt(Math.abs(m.amountCents), m.currency)} deuda`, cls: "green" } : { text: `+${fmt(Math.abs(m.amountCents), m.currency)}`, cls: "green" };
    case "cashback_pending": return { text: `pend. ${amt}`, cls: "amber" };
    case "card_payment":
      return dst?.kind === "credit" && !m.accountId
        ? { text: `-${amt} deuda`, cls: "green" }
        : { text: `−${amt}`, cls: "dim" };
    case "loan_payment": return { text: `−${amt}`, cls: "dim" };
    case "transfer":
      return isThirdPartyTransfer(m) ? { text: `−${amt}`, cls: "red" } : { text: `↔ ${amt}`, cls: "dim" };
    default: return { text: amt, cls: "dim" };
  }
}
function movementListHtml(movs, data, emptyText) {
  if (!movs.length) return `<p class="empty">${esc(emptyText || "Sin movimientos.")}</p>`;
  const accName = (id) => data.accounts.find((a) => a.id === id)?.name || "";
  const catName = (id) => data.categories.find((c) => c.id === id)?.name || "";
  const byDay = new Map();
  for (const m of movs) byDay.set(m.date, [...(byDay.get(m.date) || []), m]);
  return `<div class="grid-gap" style="gap:1rem">${[...byDay.entries()].map(([day, list]) => {
    let hasFlow = false;
    const net = list.reduce((s, m) => {
      if (!m.affectsBalance || m.currency !== "DOP") return s;
      if (["income", "interest", "loan_received", "cashback", "refund"].includes(m.type)) { hasFlow = true; return s + m.amountCents; }
      if (m.type === "reversal") { hasFlow = true; return s + reversalDailyNetCents(m); }
      if (["expense", "fee", "loan_payment"].includes(m.type) || isThirdPartyTransfer(m)) { hasFlow = true; return s - m.amountCents - m.commissionCents; }
      if (m.commissionCents > 0) { hasFlow = true; return s - m.commissionCents; }
      return s;
    }, 0);
    return `<details ${foldAttrs(`mov-${day}`)}>
      <summary class="day-head fold-head"><span>${capFirst(new Date(`${day}T12:00:00`).toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" }))}</span>
      <span class="${net > 0 ? "green" : "red"}">${hasFlow && net !== 0 ? `${net > 0 ? "+" : "−"}${fmt(Math.abs(net))}` : ""}</span><span class="fold-arrow" aria-hidden="true">▾</span></summary>
      <div class="mov-list">${list.map((m) => {
        const sign = movementSign(m, data);
        const conceptNorm = norm(m.concept);
        const typeLabel = TYPE_LABEL[m.type] || "";
        const catLabel = catName(m.categoryId);
        const meta = [
          // Sin repetir: si el concepto ya dice el tipo/categoría, no va otra vez.
          typeLabel && !conceptNorm.includes(norm(typeLabel)) ? typeLabel : "",
          accName(m.accountId),
          accName(m.toAccountId) ? `→ ${accName(m.toAccountId)}` : (isThirdPartyTransfer(m) ? "→ Tercero" : ""),
          catLabel && !conceptNorm.includes(norm(catLabel)) ? catLabel : "",
          m.commissionCents > 0 ? `comisión ${fmt(m.commissionCents, m.currency)}` : "",
          m.type === "reversal" && m.commissionReversedCents > 0
            ? `comisión devuelta ${fmt(m.commissionReversedCents, m.currency)}` : "",
          !m.affectsBalance ? "historial" : "",
        ].filter(Boolean).join(" · ");
        return `<div class="mov">${icon(movementIcon(m.type), 24)}
          <button type="button" class="main" aria-label="Editar ${esc(m.concept || TYPE_LABEL[m.type])}" data-action="edit-movement" data-id="${m.id}">
            <span class="concept" title="${esc(m.concept || TYPE_LABEL[m.type])}">${esc(m.concept || TYPE_LABEL[m.type])}</span>
            <span class="meta">${esc(meta)}</span>
          </button>
          <span class="amt ${sign.cls}">${sign.text}</span>
          ${deleteBtnHtml("movements", m.id, `Eliminar ${m.concept || "movimiento"}`)}
        </div>`;
      }).join("")}</div>
    </details>`;
  }).join("")}</div>`;
}
function monthNavHtml() {
  const [y,m] = month.split("-").map(Number);
  const months = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
  return `<div class="month-nav" style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap">
    <button type="button" class="btn-soft" aria-label="Mes anterior" data-action="month" data-delta="-1">${icon("chevL",18)}</button>
    <select class="input" id="month-select" aria-label="Mes" style="width:auto">${months.map((n,i)=>`<option value="${i+1}" ${m===i+1?"selected":""}>${n}</option>`).join("")}</select>
    <select class="input" id="year-select" aria-label="Año" style="width:auto">${Array.from({length:15},(_,i)=>y-7+i).map((yy)=>`<option value="${yy}" ${yy===y?"selected":""}>${yy}</option>`).join("")}</select>
    <button type="button" class="btn-soft" aria-label="Mes siguiente" data-action="month" data-delta="1">${icon("chevR",18)}</button>
    <button type="button" class="btn-soft" data-action="month-today">Hoy</button></div>`;
}
function upcomingHtml(data) {
  const horizonMonth = shiftMonth(data.today.slice(0, 7), 1);
  const items = data.recurrents
    .filter((r) => r.active && r.nextDate <= `${horizonMonth}-31`)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.sort - b.sort);
  const accById = new Map(data.accounts.map((a) => [a.id, a]));
  const goalById = new Map(data.goals.map((g) => [g.id, g]));
  const occById = new Map(items.map((r) => [r.id, recurrentOccurrencesUntil(r, `${horizonMonth}-31`)]));
  const totalById = new Map(items.map((r) => [r.id,
    occById.get(r.id).reduce((sum, o) => sum + recurrentTotalCents(r, o.amountCents, accById), 0)]));
  const projected = new Map(data.accounts.map((a) => [a.id, a.balanceCents]));
  const insufficient = new Map();
  const events = items.flatMap((r) => occById.get(r.id).map((o) => ({ r, ...o })))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const { r, amountCents } of events) {
    const src = r.accountId != null ? accById.get(r.accountId) : undefined;
    const dst0 = r.toAccountId != null ? accById.get(r.toAccountId) : undefined;
    const total = recurrentTotalCents(r, amountCents, src, dst0);
    if (src && src.kind !== "credit" && r.type !== "income" && (projected.get(src.id) ?? 0) < total) {
      insufficient.set(r.id, `${shortAccountName(src.name)} no alcanza`);
    }
    if (r.type === "income") {
      if (src) projected.set(src.id, (projected.get(src.id) ?? 0) + amountCents);
    } else {
      if (src) projected.set(src.id, (projected.get(src.id) ?? 0) - total);
      const dst = r.toAccountId != null ? accById.get(r.toAccountId) : undefined;
      if (dst && ["transfer", "card_payment"].includes(r.type)) {
        projected.set(dst.id, (projected.get(dst.id) ?? 0) + (dst.kind === "credit" ? -amountCents : amountCents));
      }
    }
  }
  const groups = ["gasto", "ahorro", "mover", "entra"]
    .map((kind) => ({ kind, list: items.filter((r) => recurrentKind(r, data) === kind) }))
    .filter((g) => g.list.length > 0);
  return `<div class="card span2">
    <p class="card-title" style="justify-content:space-between"><span>${icon("clock", 22)} Lo que viene</span>
      <span class="small dim" style="font-weight:500">hasta ${monthNameOnly(horizonMonth)}</span></p>
    ${items.length === 0 ? `<p class="small dim" style="margin-top:.5rem">Sin compromisos hasta ${monthNameOnly(horizonMonth)}.</p>` : ""}
    ${(() => { const cur=data.today.slice(0,7); const buckets=[["Vencido",events.filter(e=>e.date<data.today)],["Este mes",events.filter(e=>e.date>=data.today&&e.date.startsWith(cur))],["Mes siguiente",events.filter(e=>e.date.startsWith(horizonMonth))]];
      return buckets.filter(([,l])=>l.length).map(([label,l])=>`<details class="fold"><summary class="fold-head"><span>${label} · ${l.length}</span><span>${fmt(l.reduce((sum,e)=>sum+(e.r.type==="income"?-e.amountCents:recurrentTotalCents(e.r,e.amountCents,accById)),0))}</span><span class="fold-arrow">▾</span></summary><p class="tiny dim">${l.map(e=>`${dateLabel(e.date)} ${esc(e.r.name)} ${fmt(e.amountCents)}`).join(" · ")}</p></details>`).join(""); })()}
    ${groups.map(({ kind, list }) => `<details ${foldAttrs(`viene-${kind}`)}><div class="up-group">
      <summary class="up-head fold-head"><span>${RECURRENT_KIND_LABEL[kind]}</span><span>${fmt(list.reduce((s, r) => s + (totalById.get(r.id) || 0), 0))}</span><span class="fold-arrow" aria-hidden="true">▾</span></summary>
      ${list.map((r) => {
        const src = r.accountId != null ? accById.get(r.accountId) : undefined;
        const dst = r.toAccountId != null ? accById.get(r.toAccountId) : undefined;
        const goal = r.goalId != null ? goalById.get(r.goalId) : undefined;
        const effCommission = recurrentCommissionCents(r, r.amountCents, src, dst);
        const route = [src?.name, dst?.name ?? (goal && kind === "ahorro" ? goal.name : (isThirdPartyTransfer(r) ? "Tercero" : ""))].filter(Boolean).join(" → ");
        const warn = insufficient.get(r.id);
        return `<button type="button" class="up-item" data-action="goto" data-tab="plan" aria-label="Ver ${esc(r.name)} en el Mapa">
          <span style="display:flex;gap:.5rem;min-width:0">${icon("recurrent", 20)}<span style="min-width:0">
            <span class="name">${esc(r.name)}</span>
            <span class="meta">${dateLabel(r.nextDate)}${(occById.get(r.id)?.length || 1) > 1 ? ` · ×${occById.get(r.id).length} hasta ${monthNameOnly(horizonMonth)}` : ""}${r.nextDate < data.today ? " · vencido" : ""}${route ? ` · ${esc(route)}` : ""}${effCommission > 0 ? ` · incluye ${fmt(effCommission)} comisión` : ""}</span>
            ${warn ? `<span class="warn-text" style="display:block">${esc(warn)}</span>` : ""}
          </span></span>
          <span class="bold">${fmt(totalById.get(r.id) || (r.amountCents + effCommission))}</span>
        </button>`;
      }).join("")}
    </div></details>`).join("")}
    ${groups.some((g) => g.kind === "mover") ? `<p class="tiny dim" style="margin-top:.5rem">Mover entre tus cuentas no es compromiso de gasto.</p>` : ""}
    <button type="button" class="btn-soft" style="margin-top:.75rem" data-action="goto" data-tab="plan">${icon("map", 20)} Mapa</button>
  </div>`;
}

function calderoHtml(data) {
  const currentMonth = data.today.slice(0, 7);
  const shownAccounts = month < currentMonth ? data.closingAccounts : data.accounts;
  const credit = shownAccounts.find((a) => a.kind === "credit");
  const afi = shownAccounts.find((a) => /afi/i.test(a.name));
  const bdi = shownAccounts.find((a) => /bdi/i.test(a.name));
  const reto = data.goals.find((g) => /reto/i.test(g.name));
  const potionCurrent = (afi?.balanceCents ?? 0) + (bdi?.balanceCents ?? 0) || data.summary.investedDopCents;
  const potionMonthly = data.goals.filter((g) => /afi|bdi/i.test(g.name)).reduce((s, g) => s + g.monthlyCents, 0);
  const monthMovs = data.movements.filter((m) => m.date.startsWith(month));
  const s = data.summary;
  return `<section>
    <div class="row-between">
      <p class="month-label">${monthLabel(month)}${month > currentMonth ? " · proyección" : month < currentMonth ? " · historial" : ""}</p>
      ${monthNavHtml()}
    </div>
    <div class="hero">
      <p class="kicker">${icon("sparkle", 18)} Te queda</p>
      <p class="left ${s.leftCents < 0 ? "neg" : ""}">${fmt(s.leftCents)}</p>
      <p class="small dim">Líquido disponible ${fmt(s.liquidDopCents)} − compromisos pendientes ${fmt(s.pendingCents)}</p>
      <div class="flow-grid">
        <button type="button" class="flow in" data-action="goto" data-tab="movimientos" data-flow="in">
          <span class="lbl green">${icon("income", 20)} Entró</span><span class="amt green">${fmt(s.incomeCents)}</span>
        </button>
        <button type="button" class="flow out" data-action="goto" data-tab="movimientos" data-flow="out">
          <span class="lbl red">${icon("expense", 20)} Salió</span><span class="amt red">${fmt(s.expenseCents)}</span>
        </button>
      </div>
      ${(s.historyIncomeCents > 0 || s.historyExpenseCents > 0) ? `<p class="tiny dim" style="margin-top:.4rem">Sin historial${s.historyIncomeCents > 0 ? ` · historial entró ${fmt(s.historyIncomeCents)}` : ""}${s.historyExpenseCents > 0 ? ` · historial salió ${fmt(s.historyExpenseCents)}` : ""}</p>` : ""}
      <div class="mini-grid">
        <div class="mini"><p class="dim">Líquido</p><p class="v">${fmt(s.liquidDopCents)}</p></div>
        <div class="mini"><p class="dim">Invertido</p><p class="v">${fmt(s.investedDopCents)}</p></div>
        <div class="mini"><p class="dim">Deuda tarjeta</p><p class="v">${fmt(s.creditDebtDopCents)}</p><p class="sub">disp. ${fmt(s.creditAvailableDopCents)}</p></div>
        ${s.blockedDopCents > 0 ? `<div class="mini"><p class="dim">Bloqueado</p><p class="v">${fmt(s.blockedDopCents)}</p></div>` : ""}
      </div>
    </div>
    <button type="button" class="btn-gold btn-big" style="margin-top:1rem" data-action="open-hechizo">${icon("wand", 26)} Hechizo lector · PDF o imagen</button>
    <div class="quick-grid">
      <button type="button" class="btn-soft" data-action="new-movement" data-type="expense">${icon("expense", 20)} Gasto</button>
      <button type="button" class="btn-soft" data-action="new-movement" data-type="income">${icon("income", 20)} Ingreso</button>
      <button type="button" class="btn-soft" data-action="new-movement" data-type="transfer">${icon("swap", 20)} Mover</button>
    </div>
    <div class="cards">
      <button type="button" class="card potion" data-action="goto" data-tab="metas">
        <span class="card-title">${icon("potion", 24)} Poción de ahorro</span>
        <span class="big-amt" style="display:block;color:var(--petrol)">${fmt(potionCurrent)}</span>
        <span class="small dim">${afi || bdi ? "AFI + BDI" : "Invertido"}${potionMonthly ? ` · meta/mes ${fmt(potionMonthly)}` : ""}</span>
        ${reto ? `<span class="small" style="display:block;margin-top:.25rem">Reto 52: <b>${fmt(reto.currentComputedCents)}</b></span>` : ""}
      </button>
      ${credit ? `<div class="card dragon">
        <p class="card-title">${icon("dragon", 26)} Dragón ${esc(credit.name)}</p>
        <p class="small bold dim" style="margin-top:.25rem">Disponible</p>
        <p class="big-amt" style="color:var(--petrol)">${fmt(Math.max(0, credit.availableCents))}</p>
        ${creditLimitInfoHtml(credit)}
        ${(credit.cutDay > 0 || credit.dueDay > 0) ? `<p class="small dim" style="margin-top:.5rem">${credit.cutDay ? `Corte día ${credit.cutDay}` : ""}${credit.cutDay && credit.dueDay ? " · " : ""}${credit.dueDay ? `vence ~día ${credit.dueDay}` : ""}</p>` : ""}
        <button type="button" class="btn-gold btn-block" style="margin-top:.75rem" data-action="pay-card" data-id="${credit.id}">Registrar pago</button>
      </div>` : ""}
      ${afi ? `<button type="button" class="card afi-card" data-action="goto" data-tab="metas">
        <span class="card-title">${icon("treasure", 24)} Tesoro AFI</span>
        <span class="big-amt" style="display:block">${fmt(afi.balanceCents)}</span>
        ${afi.quotaDate ? `<span class="small dim">cuota ${dateLabel(afi.quotaDate)}</span>` : ""}
      </button>` : ""}
      ${upcomingHtml(data)}
    </div>
    <h2 class="mt2 mb" style="font-size:1.125rem;font-weight:700">Últimos movimientos</h2>
    ${movementListHtml(monthMovs.slice(0, 8), data, `Sin movimientos en ${monthNameOnly(month)}.`)}
  </section>`;
}

function syncBoxHtml() {
  return `<section aria-label="Cuenta y sincronización" class="card">
    <h3>${icon("shield", 22)} Cuenta y sincronización</h3>
    <p id="sync-status" class="small" style="margin-top:.5rem">${syncStatusHtml()}</p>
    ${FB.user ? `<button type="button" class="btn-soft" style="margin-top:.75rem" data-action="logout">Cerrar sesión</button>
      <button type="button" class="btn-soft" style="margin-top:.75rem" data-action="sync-now">Sincronizar ahora</button>`
    : `<form id="login-form" class="form" method="post" onsubmit="return false" style="margin-top:.75rem">
        <label class="field"><span>Correo</span><input class="input" type="email" name="email" autocomplete="email" required aria-label="Correo" placeholder="tu@correo.com"></label>
        <label class="field"><span>Contraseña</span><input class="input" type="password" name="password" autocomplete="current-password" required minlength="6" aria-label="Contraseña" placeholder="••••••"></label>
        <div class="auth-actions">
          <button type="submit" class="btn-gold" data-mode="login">Entrar</button>
          <button type="submit" class="btn-soft" data-mode="create">Crear cuenta</button>
        </div>
        <p class="tiny dim">Tus datos quedan privados bajo tu usuario. Sin internet entras con lo guardado en el teléfono.</p>
      </form>`}
  </section>`;
}
function backupBoxHtml() {
  return `<section aria-label="Respaldo" class="card" style="margin-top:1rem">
    <h3>${icon("shield", 22)} Respaldo</h3>
    <div class="backup-actions" style="margin-top:.75rem">
      <button type="button" class="btn-soft" data-action="export-backup">${icon("download", 20)} Exportar</button>
      <button type="button" class="btn-soft" data-action="import-backup-ask">${icon("upload", 20)} Importar</button>
    </div>
    <p class="tiny dim" style="margin-top:.5rem">Al importar eliges: <b>Reemplazar</b> todo o <b>Fusionar</b> sin borrar lo actual. Podrás deshacer.</p>
    <button type="button" class="btn-soft btn-block" style="margin-top:.75rem" data-action="reset-blank-ask">Empezar en blanco · borrar todo</button>
    <input type="file" id="backup-file" accept=".json,application/json" class="hidden" aria-label="Elegir archivo de respaldo">
    <div id="backup-pending"></div>
  </section>`;
}
function cofresHtml(data) {
  return `<section>
    <div class="row-between"><h2>${icon("chest", 26)} Cofres</h2>
      <button type="button" class="btn-gold" data-action="new-account">${icon("plus", 18)} Cuenta</button></div>
    ${syncBoxHtml()}
    ${data.accounts.length > 6 ? `<details ${foldAttrs("cofres-cuentas")}><summary class="section-head fold-head"><h3>${icon("chest", 20)} Cuentas · ${data.accounts.length}</h3><span class="fold-arrow">▾</span></summary>` : ""}
    ${data.accounts.length === 0 ? `<p class="empty">Sin cuentas todavía · crea la primera con Cuenta.</p>` : ""}
    <div class="cards">
      ${data.accounts.map((a) => `<article class="card" style="background:${esc(a.color || "#f6c6d8")}">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem">
          <div style="display:flex;gap:.6rem;align-items:flex-start">
            <span style="background:rgba(255,255,255,.7);border-radius:1rem;padding:.35rem;display:inline-flex">${icon(accountIcon(a), 26)}</span>
            <div><h3 style="font-weight:800">${esc(a.name)}</h3>
            <p class="small" style="opacity:.75">${KIND_LABEL[a.kind]}${a.bank ? ` · ${esc(a.bank)}` : ""}${a.last4 ? ` ···${esc(a.last4)}` : ""}</p></div>
          </div>
          <div style="display:flex;gap:.25rem">
            <button type="button" class="icon-btn" aria-label="Editar ${esc(a.name)}" data-action="edit-account" data-id="${a.id}">${icon("pencil", 16)}</button>
            ${deleteBtnHtml("accounts", a.id, `Eliminar ${a.name}`)}
          </div>
        </div>
        ${a.kind === "credit"
          ? `<p class="small bold" style="opacity:.75;margin-top:.5rem">Disponible</p>
             <p class="big-amt">${fmt(Math.max(0, a.availableCents), a.currency)}</p>
             ${creditLimitInfoHtml(a)}`
          : `<p class="big-amt" style="margin-top:.5rem">${fmt(a.balanceCents, a.currency)}</p>`}
        ${a.kind === "blocked" ? `<p class="small" style="margin-top:.25rem">${a.blockedUntilDate ? (a.blockedUntilDate <= data.today ? `Fecha cumplida (${dateLabel(a.blockedUntilDate)}) · ¿ya se liberó?` : `Bloqueado hasta ${dateLabel(a.blockedUntilDate)}`) : "Bloqueado · sin fecha de liberación (opcional)"}</p>${a.blockedUntilDate && a.blockedUntilDate <= data.today ? `<button type="button" class="chip" data-action="unblock-account" data-id="${a.id}">Pasar a disponible</button>` : ""}` : ""}
        ${a.quotaDate && a.unitsMicro > 0 ? `<p class="small" style="opacity:.8;margin-top:.25rem">${a.unitsMicro / 1e6} cuotas · cuota ${dateLabel(a.quotaDate)}</p>` : ""}
        ${a.interestGrossEstimateCents > 0 ? `<p class="small" style="margin-top:.25rem">Interés/mes ${fmt(a.interestGrossEstimateCents, a.currency)} − DGII ${fmt(a.interestTaxEstimateCents, a.currency)} = <b>${fmt(a.interestNetEstimateCents, a.currency)}</b></p>` : ""}
        <button type="button" class="chip" style="margin-top:.75rem" data-action="movement-for-account" data-id="${a.id}">${icon("plus", 16)} Movimiento</button>
      </article>`).join("")}
    </div>
    ${data.accounts.length > 6 ? "</details>" : ""}
    ${backupBoxHtml()}
  </section>`;
}

function libroHtml(data) {
  const flowMatch = (m) => {
    if (!m.affectsBalance || m.currency !== "DOP") return false;
    if (libFilter.type === "flow-in") return ["income", "interest"].includes(m.type) ||
      (m.type === "reversal" && reversalIncomeCompensationCents(m) < 0);
    if (libFilter.type === "flow-out") return ["expense", "fee", "refund", "reversal"].includes(m.type) ||
      isThirdPartyTransfer(m) || (commissionApplies(m.type) && m.commissionCents > 0);
    return true;
  };
  const movs = data.movements.filter((m) =>
    m.date.startsWith(month) &&
    (libFilter.type === "all" || (libFilter.type.startsWith("flow-") ? flowMatch(m) : m.type === libFilter.type)) &&
    (libFilter.account === "all" || m.accountId === Number(libFilter.account) || m.toAccountId === Number(libFilter.account)) &&
    (!libFilter.query || norm(`${m.concept} ${m.note} ${TYPE_LABEL[m.type] || ""} ${data.accounts.find(a=>a.id===m.accountId)?.name || ""} ${data.categories.find(c=>c.id===m.categoryId)?.name || ""} ${m.amountCents/100}`).includes(norm(libFilter.query))));
  return `<section>
    <div class="row-between" style="flex-wrap:wrap"><h2>${icon("book", 26)} Libro</h2>
      <div style="display:flex;gap:.5rem">
        <button type="button" class="btn-soft" data-action="open-hechizo">${icon("wand", 20)} Leer</button>
        <button type="button" class="btn-gold" data-action="new-movement">${icon("plus", 18)} Añadir</button>
      </div></div>
    <div class="filters">
      <div class="field"><span>Mes</span>${monthNavHtml()}</div>
      <label class="field"><span>${icon("search", 15)} Buscar</span><input class="input" id="lib-query" aria-label="Buscar movimiento" value="${esc(libFilter.query)}" placeholder="Concepto…"></label>
      <label class="field"><span>${icon("filter", 15)} Tipo</span>
        <select class="input" id="lib-type" aria-label="Filtrar por tipo">
          <option value="all">Todos</option>
          <option value="flow-in" ${libFilter.type === "flow-in" ? "selected" : ""}>Entró</option>
          <option value="flow-out" ${libFilter.type === "flow-out" ? "selected" : ""}>Salió</option>
          ${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${libFilter.type === k ? "selected" : ""}>${v}</option>`).join("")}
        </select></label>
      <label class="field"><span>${icon("chest", 15)} Cuenta</span>
        <select class="input" id="lib-account" aria-label="Filtrar por cuenta">
          <option value="all">Todas</option>
          ${data.accounts.map((a) => `<option value="${a.id}" ${libFilter.account === String(a.id) ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
        </select></label>
    </div>
    ${(libFilter.query || libFilter.type !== "all" || libFilter.account !== "all") ? `<p class="small" style="margin:.5rem 0">Filtro activo: ${esc([libFilter.type!=="all"?({"flow-in":"Entró","flow-out":"Salió"}[libFilter.type]||TYPE_LABEL[libFilter.type]||libFilter.type):"",libFilter.account!=="all"?"cuenta":"",libFilter.query?`“${libFilter.query}”`:""].filter(Boolean).join(" · "))} · ${movs.length} movimientos <button type="button" class="btn-soft" data-action="clear-lib-filter">Limpiar</button></p>` : ""}
    ${movementListHtml(movs, data, libFilter.query || libFilter.type !== "all" || libFilter.account !== "all"
      ? "Sin resultados con ese filtro." : `Sin movimientos en ${monthNameOnly(month)}.`)}
  </section>`;
}

function mapaHtml(data) {
  const spentByCat = new Map(), receivedByCat = new Map(), historyByCat = new Map();
  const catKindById = new Map(data.categories.map((c) => [c.id, c.kind]));
  for (const m of data.movements) {
    if (!m.date.startsWith(month) || m.categoryId == null || m.currency !== "DOP") continue;
    if (m.type === "reversal") {
      // Compensa la categoría del original, como la devolución:
      // gasto baja lo gastado; ingreso baja lo recibido.
      if (catKindById.get(m.categoryId) === "income") {
        const delta = -reversalIncomeCompensationCents(m);
        if (!m.affectsBalance) historyByCat.set(m.categoryId, (historyByCat.get(m.categoryId) ?? 0) + delta);
        else receivedByCat.set(m.categoryId, (receivedByCat.get(m.categoryId) ?? 0) + delta);
      } else {
        const delta = -reversalExpenseCompensationCents(m);
        if (!m.affectsBalance) historyByCat.set(m.categoryId, (historyByCat.get(m.categoryId) ?? 0) + delta);
        else spentByCat.set(m.categoryId, (spentByCat.get(m.categoryId) ?? 0) + delta);
      }
      continue;
    }
    const isIn = ["income", "interest"].includes(m.type);
    const isOut = ["expense", "fee", "refund"].includes(m.type) || isThirdPartyTransfer(m);
    if (!isIn && !isOut) continue;
    const signedAmt = m.type === "refund" ? -m.amountCents : m.amountCents + m.commissionCents;
    if (!m.affectsBalance) historyByCat.set(m.categoryId, (historyByCat.get(m.categoryId) ?? 0) + (m.type === "refund" ? -m.amountCents : m.amountCents));
    else if (isIn) receivedByCat.set(m.categoryId, (receivedByCat.get(m.categoryId) ?? 0) + m.amountCents);
    else spentByCat.set(m.categoryId, (spentByCat.get(m.categoryId) ?? 0) + signedAmt);
  }
  const expectedByCat = new Map();
  for (const r of data.recurrents) {
    if (r.type !== "income" || !r.active) continue;
    const catKey = r.categoryId ?? 0;
    const occs = recurrentOccurrencesUntil(r, `${month}-31`).filter((o) => o.date.startsWith(month));
    if (occs.length) { expectedByCat.set(catKey, (expectedByCat.get(catKey) ?? 0) + occs.reduce((sum,o)=>sum+o.amountCents,0)); continue; }
    if (r.categoryId == null) continue;
    const monthsStep = r.everyDays >= 28 && r.everyDays <= 31 ? 1
      : r.everyDays >= 59 && r.everyDays <= 62 ? 2
      : r.everyDays >= 360 && r.everyDays <= 366 ? 12 : 0;
    if (!monthsStep) continue;
    const [ny = 2026, nm = 1] = r.nextDate.split("-").map(Number);
    const [vy = 2026, vm = 1] = month.split("-").map(Number);
    const diff = (vy * 12 + vm) - (ny * 12 + nm);
    const received = receivedByCat.get(r.categoryId) ?? 0;
    if (diff === -monthsStep && (month >= data.today.slice(0, 7) || received > 0)) {
      expectedByCat.set(r.categoryId, (expectedByCat.get(r.categoryId) ?? 0) + r.amountCents - r.stepCents);
    }
  }
  const extraByCat = new Map(); const committedByCat = new Map();
  for (const r of data.recurrents) {
    if (!r.active || r.categoryId == null || !["expense","fee","transfer","card_payment","loan_payment"].includes(r.type)) continue;
    if (r.type==="transfer" && !isThirdPartyTransfer(r)) continue;
    const occs = recurrentOccurrencesUntil(r, `${month}-31`).filter(o=>o.date.startsWith(month));
    if (occs.length) { const accById=new Map(data.accounts.map(a=>[a.id,a])); committedByCat.set(r.categoryId,(committedByCat.get(r.categoryId)??0)+occs.reduce((sum,o)=>sum+o.amountCents+recurrentCommissionCents(r,o.amountCents,accById),0)); }
    if (!["expense", "fee"].includes(r.type) || r.everyDays <= 45) continue;
    const entry = extraByCat.get(r.categoryId) ?? { cents: 0, names: [], dueNames: [] };
    entry.names.push(r.name);
    const occ = recurrentOccurrenceInMonth(r, month);
    if (occ) { const accById = new Map(data.accounts.map((a) => [a.id, a])); entry.cents += occ.amountCents + recurrentCommissionCents(r, occ.amountCents, accById); entry.dueNames.push(r.name); }
    extraByCat.set(r.categoryId, entry);
  }
  const incomeCats = data.categories.filter((c) => c.kind === "income");
  const expenseCats = data.categories.filter((c) => c.kind === "expense");
  const isPast = month < data.today.slice(0, 7);
  const doneOf = (c) => {
    const base = c.kind === "income" ? receivedByCat.get(c.id) ?? 0 : spentByCat.get(c.id) ?? 0;
    return isPast ? base + (historyByCat.get(c.id) ?? 0) : base;
  };
  const totalReceived = incomeCats.reduce((s, c) => s + doneOf(c), 0);
  const totalExpected = [...expectedByCat.values()].reduce((s, v) => s + v, 0);
  const totalSpent = expenseCats.reduce((s, c) => s + doneOf(c), 0);
  const totalLimit = expenseCats.reduce((s, c) => s + c.budgetCents + (extraByCat.get(c.id)?.cents ?? 0), 0);
  const currentMonth = data.today.slice(0, 7);
  const monthTag = month > currentMonth ? "proyección" : month < currentMonth ? "historial" : "mes actual";
  const renderCategory = (c) => {
    const isIncome = c.kind === "income";
    const done = doneOf(c);
    const extra = extraByCat.get(c.id);
    const target = isIncome ? expectedByCat.get(c.id) ?? 0 : c.budgetCents + (extra?.cents ?? 0);
    const history = historyByCat.get(c.id) ?? 0;
    const committed = isIncome ? 0 : (committedByCat.get(c.id) ?? 0);
    const available = target - done - committed;
    const pct = target > 0 ? Math.min(100, (done / target) * 100) : 0;
    const amountText = isIncome
      ? (target > 0 ? `Recibido ${fmt(done)} de esperado ${fmt(target)}` : done > 0 ? `Recibido ${fmt(done)} · sin esperado` : "Recibido RD$0.00 · sin esperado")
      : (target > 0 ? `Gastado ${fmt(done)} de límite ${fmt(target)}` : `Gastado ${fmt(done)} · sin límite`);
    return `<div class="cat">
      <div class="cat-head">
        <span class="cat-name"><span class="swatch" style="background:${esc(c.color)}">${icon(categoryIcon(c), 20)}</span><span class="txt">${esc(c.name)}</span></span>
        <span style="display:flex;gap:.25rem;flex:none">
          <button type="button" class="icon-btn soft" aria-label="Editar ${esc(c.name)}" data-action="edit-category" data-id="${c.id}">${icon("pencil", 14)}</button>
          ${deleteBtnHtml("categories", c.id, `Eliminar ${c.name}`)}
        </span>
      </div>
      <button type="button" class="small right bold" style="width:100%;text-align:right" data-action="category-detail" data-id="${c.id}">${amountText} ›</button>
      ${target > 0 ? `<div class="bar thin"><div style="width:${pct}%;background:${!isIncome && done > target ? "#e63946" : "#2fae7d"}"></div></div>` : ""}
      ${!isIncome && target>0 ? `<p class="tiny dim" style="margin-top:.4rem">Comprometido por recurrentes ${fmt(committed)} · Disponible ${fmt(available)}${done>target?` · <b class="red">Te pasaste por ${fmt(done-target)}</b>`:done===target?" · Límite completo":""} · ${isPast?"incluye historial":"sin historial"}</p>` : ""}
      ${!isIncome && extra?.dueNames.length ? `<p class="tiny dim">Límite incluye ${esc(extra.dueNames.join(", "))} este mes.</p>` : ""}
      ${!isPast && history !== 0 ? `<p class="tiny dim" style="margin-top:.4rem">Historial ya en tu saldo: ${fmt(history)}</p>` : ""}
    </div>`;
  };
  const accName = (id) => data.accounts.find((a) => a.id === id)?.name || "";
  return `<section>
    <div class="row-between"><h2>${icon("map", 26)} Mapa del mes</h2>
      ${monthNavHtml()}</div>
    <p class="bold" style="margin-bottom:1rem"><span>${monthLabel(month)}</span> <span class="dim" style="font-weight:500">· ${monthTag}</span></p>
    <details ${foldAttrs("mapa-ingresos")}><summary class="section-head fold-head" style="margin-top:0"><h3>${icon("income", 20)} Ingresos esperados</h3><span class="small dim">${isPast ? "recibido con historial / esperado" : "recibido sin historial / esperado"}</span><span class="fold-arrow">▾</span></summary>
    <div class="grid-gap">${incomeCats.map(renderCategory).join("")}${(expectedByCat.get(0) ?? 0) > 0 ? `<div class="cat"><p class="bold">Sin categoría</p><p class="small right bold">${fmt(expectedByCat.get(0))} esperado</p></div>` : ""}</div>
    ${incomeCats.length === 0 ? `<p class="empty">Sin categorías de ingreso todavía.</p>` : ""}
    ${data.recurrents.filter(r=>r.type==="income"&&r.active).map(r=>{const occs=recurrentOccurrencesUntil(r,`${month}-31`).filter(o=>o.date.startsWith(month));const amt=occs.reduce((sum,o)=>sum+o.amountCents,0);return amt?`<p class="small dim">${esc(r.name)} · esperado ${fmt(amt)}${r.categoryId?` · ${esc(data.categories.find(c=>c.id===r.categoryId)?.name||"")}`:" · Sin categoría"}</p>`:"";}).join("")}
    ${(totalExpected > 0 || totalReceived > 0) ? `<p class="total-line">Recibido ${fmt(totalReceived)}${totalExpected > 0 ? ` de esperado ${fmt(totalExpected)}` : ""}</p>` : ""}</details>
    <details ${foldAttrs("mapa-presupuesto")}><summary class="section-head fold-head"><h3>${icon("tag", 20)} Presupuesto de gastos</h3><span class="small dim">${isPast ? "gastado con historial / límite" : "gastado sin historial / límite"}</span><span class="fold-arrow">▾</span></summary>
    <button type="button" class="btn-soft" data-action="new-category" style="margin-bottom:.5rem">${icon("plus", 16)} Categoría</button>
    <div class="grid-gap">${expenseCats.map(renderCategory).join("")}</div>
    ${(totalLimit > 0 || totalSpent > 0) ? `<p class="total-line">Gastado ${fmt(totalSpent)}${totalLimit > 0 ? ` de límite ${fmt(totalLimit)}` : ""}</p>` : ""}</details>
    <details ${foldAttrs("mapa-recurrentes")}><summary class="section-head fold-head"><h3>${icon("recurrent", 20)} Recurrentes y compromisos</h3><span class="fold-arrow">▾</span></summary>
    <button type="button" class="btn-soft" data-action="new-recurrent" style="margin-bottom:.5rem">${icon("plus", 16)} Recurrente</button>
    <div class="grid-gap">
      ${data.recurrents.map((r) => {
        const src = data.accounts.find((a) => a.id === r.accountId);
        const dst = data.accounts.find((a) => a.id === r.toAccountId);
        const effCommission = recurrentCommissionCents(r, r.amountCents, src, dst);
        const blocks = Boolean(src && src.kind !== "credit" &&
          ["transfer", "card_payment", "loan_payment"].includes(r.type) &&
          src.balanceCents < r.amountCents + effCommission);
        return `<div class="cat">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem">
            <div>
              <p class="bold">${icon("recurrent", 20)} ${esc(r.name)}${!r.active ? " (pausado)" : ""}</p>
              <p class="small dim">${RECURRENT_KIND_LABEL[recurrentKind(r, data)]}${r.categoryId?` · ${esc(data.categories.find(c=>c.id===r.categoryId)?.name||"")}`:" · Sin categoría"} · ${fmt(r.amountCents)}${effCommission ? ` + ${fmt(effCommission)} comisión` : ""}${accName(r.accountId) ? ` · ${r.type === "income" ? "entra a " : ""}${esc(accName(r.accountId))}` : ""}${accName(r.toAccountId) ? ` → ${esc(accName(r.toAccountId))}` : (isThirdPartyTransfer(r) ? " → Tercero" : "")}</p>
              <p class="small dim">${dateLabel(r.nextDate)} · cada ${r.everyDays} días${r.stepCents ? ` · +${fmt(r.stepCents)}` : ""}</p>
              ${blocks && src ? `<p class="small bold" style="color:#b91c1c">${esc(shortAccountName(src.name))} no alcanza · tiene ${fmt(src.balanceCents, src.currency)}</p>` : ""}
            </div>
            <div style="display:flex;gap:.25rem;flex:none">
              <button type="button" class="icon-btn soft" aria-label="Editar ${esc(r.name)}" data-action="edit-recurrent" data-id="${r.id}">${icon("pencil", 14)}</button>
              ${deleteBtnHtml("recurrents", r.id, `Eliminar ${r.name}`)}
            </div>
          </div>
          <button type="button" class="btn-gold btn-block" style="margin-top:.75rem" data-action="register-recurrent" data-id="${r.id}"
            ${!r.active || r.amountCents <= 0 || blocks ? "disabled" : ""}>
            ${!r.active ? "Pausado" : r.amountCents <= 0 ? "Sin monto"
              : blocks && src ? `${esc(shortAccountName(src.name))} no alcanza`
              : r.nextDate > data.today ? `Toca el ${dateLabel(r.nextDate)} · registrar antes`
              : `Registrar ${fmt(r.amountCents + effCommission)}`}
          </button>
        </div>`;
      }).join("")}
    </div>${data.debts.length ? "</details>" : ""}
  </section>`;
}

function weekStartLabel(date) {
  const d = new Date(`${date}T12:00:00`);
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `Semana del ${monday.toLocaleDateString("es-DO", { day: "numeric", month: "short" })}`;
}
function tesoroHtml(data) {
  return `<section>
    <div class="row-between"><h2>${icon("treasure", 26)} Tesoro</h2>
      <div style="display:flex;gap:.5rem">
        <button type="button" class="btn-soft" data-action="new-debt">${icon("loan", 18)} Préstamo</button>
        <button type="button" class="btn-gold" data-action="new-goal">${icon("target", 18)} Meta</button>
      </div></div>
    ${data.goals.length > 3 ? `<details ${foldAttrs("tesoro-metas")}><summary class="section-head fold-head"><h3>${icon("target", 20)} Metas · ${data.goals.length}</h3><span class="fold-arrow">▾</span></summary>` : ""}
    ${data.goals.length === 0 ? `<p class="empty">Sin metas.</p>` : ""}
    <div class="cards" style="margin-top:0">
      ${data.goals.map((g) => {
        const pct = g.targetCents > 0 ? Math.min(100, (g.currentComputedCents / g.targetCents) * 100) : 0;
        const linkedAcc = g.accountId != null ? data.accounts.find((a) => a.id === g.accountId) : null;
        const missing = g.targetCents > 0 ? Math.max(0, g.targetCents - g.currentComputedCents) : 0;
        const goalLine = [
          linkedAcc ? `Saldo en ${esc(linkedAcc.name)}: <b>${fmt(g.linkedBalanceCents ?? 0, linkedAcc.currency)}</b>${(g.baseCents ?? 0) > 0 ? ` · cuenta desde ${fmt(g.baseCents, linkedAcc.currency)}` : ""}` : "",
          g.targetCents > 0 ? (missing > 0 ? `${pct.toFixed(1)}% de ${fmt(g.targetCents)} · faltan ${fmt(missing)}` : `✓ Meta completa · ${fmt(g.targetCents)}`) : "",
          g.monthlyCents > 0 ? `${fmt(g.monthlyCents)}/mes` : "",
        ].filter(Boolean).join(" · ");
        return `<article class="card" style="background:${esc(g.color || "#f6c6d8")}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between">
            <h3 style="font-weight:800">${icon(goalIcon(g), 22)} ${esc(g.name)}</h3>
            <div style="display:flex;gap:.25rem">
              <button type="button" class="icon-btn" aria-label="Editar ${esc(g.name)}" data-action="edit-goal" data-id="${g.id}">${icon("pencil", 14)}</button>
              ${deleteBtnHtml("goals", g.id, `Eliminar ${g.name}`)}
            </div>
          </div>
          <p class="big-amt">${fmt(g.currentComputedCents)}</p>
          ${goalLine ? `<p class="small" style="opacity:.85">${goalLine}</p>` : ""}
          ${g.note ? `<p class="small" style="opacity:.75">${esc(g.note)}</p>` : ""}
          ${g.targetCents > 0 ? `<div class="bar" style="background:rgba(255,255,255,.7)"><div style="width:${pct}%;background:var(--petrol)"></div></div>` : ""}
          <button type="button" class="chip" style="margin-top:.75rem" data-action="contribute-goal" data-id="${g.id}">${icon("plus", 16)} Aportar</button>
        </article>`;
      }).join("")}
    </div>${data.goals.length > 3 ? "</details>" : ""}
    ${data.accounts.some((a) => a.kind === "credit") ? `<h3 class="section-head" style="justify-content:flex-start">${icon("card", 20)} Tarjeta</h3>` : ""}
    <div class="grid-gap">
      ${data.accounts.filter((a) => a.kind === "credit").map((a) => {
        const pending = data.movements.filter((m) => m.accountId === a.id && m.type === "cashback_pending");
        const byWeek = new Map();
        for (const m of pending) byWeek.set(weekStartLabel(m.date), [...(byWeek.get(weekStartLabel(m.date)) || []), m]);
        return `<article class="card dragon">
          <p class="card-title">${icon("dragon", 26)} ${esc(a.name)}${a.last4 ? ` ···${esc(a.last4)}` : ""}</p>
          <p class="small bold dim" style="margin-top:.25rem">Disponible</p>
          <p class="big-amt" style="color:var(--petrol)">${fmt(Math.max(0, a.availableCents), a.currency)}</p>
          ${creditLimitInfoHtml(a)}
          ${pending.length ? `<div class="grid-gap" style="margin-top:.75rem"><p class="small bold">Cashback pendiente · ${fmt(pending.reduce((s, m) => s + m.amountCents, 0), a.currency)}</p>
            ${[...byWeek.entries()].map(([week, list]) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;background:rgba(255,255,255,.8);border-radius:1rem;padding:.5rem .75rem" class="small">
              <span>${esc(week)}${list.some(m=>daysBetween(m.date,data.today)>14) ? " · revisar, es viejo" : ""} · <b>${fmt(list.reduce((s, m) => s + m.amountCents, 0), a.currency)}</b></span>
              <button type="button" class="btn-gold" style="padding:.4rem .8rem;min-height:2.25rem" data-action="apply-cashback" data-ids="${list.map((m) => m.id).join(",")}" aria-label="Marcar cashback acreditado ${esc(week)}">Ya se acreditó</button>
            </div>`).join("")}</div>` : ""}
          <button type="button" class="btn-gold btn-block" style="margin-top:.75rem" data-action="pay-card" data-id="${a.id}">Registrar pago</button>
        </article>`;
      }).join("")}
    </div>
    ${data.debts.length ? `<details ${foldAttrs("tesoro-prestamos")}><summary class="section-head fold-head" style="justify-content:flex-start"><h3>${icon("loan", 20)} Préstamos</h3><span class="fold-arrow">▾</span></summary>
    ${data.summary.activeDebtCents > 0 ? `<p class="small bold">Deuda activa: ${fmt(data.summary.activeDebtCents)}</p>` : ""}` : ""}
    <div class="grid-gap">
      ${[...data.debts].sort((a,b)=>(a.status==="settled")-(b.status==="settled")).map((d) => {
        const settled = d.status === "settled";
        return `<div class="cat">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem">
          <div style="min-width:0"><p class="bold">${icon("loan", 20)} ${esc(d.name)}${d.creditor ? ` · ${esc(d.creditor)}` : ""}</p>
          <p style="font-size:1.5rem;font-weight:800" class="${settled ? "green" : "red"}">${settled ? "✓ Saldado" : fmt(d.balanceCents, d.currency)}</p>
          ${d.note ? `<p class="small dim">${esc(d.note)}</p>` : (settled && d.closedDate ? `<p class="small dim">${esc(dateLabel(d.closedDate) + " " + d.closedDate.slice(0,4))}</p>` : "")}
          </div>
          <div style="display:flex;gap:.25rem">
            <button type="button" class="icon-btn soft" aria-label="Editar ${esc(d.name)}" data-action="edit-debt" data-id="${d.id}">${icon("pencil", 14)}</button>
            ${deleteBtnHtml("debts", d.id, `Eliminar ${d.name}`)}
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.5rem">
          ${settled ? "" : `<button type="button" class="chip" data-action="pay-debt" data-id="${d.id}">Pagar</button>
          <button type="button" class="chip" data-action="pay-debt-historical" data-id="${d.id}">Abono histórico</button>`}
          <button type="button" class="chip" data-action="receive-debt" data-id="${d.id}">Recibir</button>
        </div>
      </div>`;}).join("")}
    </div></details>
  </section>`;
}

function welcomeHtml() {
  return `<section class="welcome">
    <img src="icon-192.png" alt="Pócima">
    <h2 style="font-size:1.5rem;font-weight:800;margin-top:.75rem">Pócima</h2>
    <p class="dim" style="margin:.5rem 0 1rem">Tu dinero, sin hechizos raros.</p>
    <div class="form">
      <button type="button" class="btn-gold btn-block" data-action="import-backup-ask">${icon("upload", 20)} Importar mi respaldo</button>
      <button type="button" class="btn-soft btn-block" data-action="goto" data-tab="cuentas">Iniciar sesión y sincronizar</button>
      <button type="button" class="btn-soft btn-block" data-action="start-blank">Empezar en blanco</button>
    </div>
    <input type="file" id="backup-file" accept=".json,application/json" class="hidden" aria-label="Elegir archivo de respaldo">
    <div id="backup-pending"></div>
    <p id="sync-status" class="small dim" style="margin-top:1rem">${syncStatusHtml()}</p>
  </section>`;
}

function lockHtml() {
  return `<section class="welcome">
    <img src="icon-192.png" alt="Pócima">
    <h2 style="font-size:1.5rem;font-weight:800;margin-top:.75rem">Pócima</h2>
    <p class="dim" style="margin:.5rem 0 1rem">Tu dinero, sin hechizos raros.</p>
    <form id="login-form" class="form" method="post" onsubmit="return false" style="text-align:left">
      <label class="field"><span>Correo</span><input class="input" type="email" name="email" autocomplete="email" required aria-label="Correo" placeholder="tu@correo.com"></label>
      <label class="field"><span>Contraseña</span><input class="input" type="password" name="password" autocomplete="current-password" required minlength="6" aria-label="Contraseña" placeholder="••••••"></label>
      <div class="auth-actions">
        <button type="submit" class="btn-gold" data-mode="login">Entrar</button>
        <button type="submit" class="btn-soft" data-mode="create">Crear cuenta</button>
      </div>
      <p class="tiny dim">Tus datos están ocultos hasta iniciar sesión. Importar respaldo: después de entrar, en Cofres.</p>
    </form>
  </section>`;
}
function claimHtml() {
  const counts = TABLES.map((t) => `${tables[t].filter(r=>!r._del).length} ${t}`).join(" · ");
  return `<section class="welcome">
    <img src="icon-192.png" alt="Pócima">
    <h2 style="font-size:1.5rem;font-weight:800;margin-top:.75rem">Datos en este teléfono</h2>
    <p class="dim" style="margin:.5rem 0 1rem">Entraste como ${esc(FB.user?.email || "tu cuenta")}. Hay datos sin dueño (${esc(counts)}). <b>Reclamar</b> los sube a esta cuenta sin duplicar. <b>Empezar en blanco</b> los guarda aparte y no los mezcla.</p>
    <div class="form">
      <button type="button" class="btn-gold btn-block" data-action="claim-data">Son míos · reclamarlos para ${esc(FB.user?.email || "esta cuenta")}</button>
      <button type="button" class="btn-soft btn-block" data-action="claim-blank">No son míos · empezar en blanco</button>
      <button type="button" class="btn-soft btn-block" data-action="logout">Cerrar sesión</button>
    </div>
    <p class="tiny dim" style="margin-top:1rem">Si empiezas en blanco, esos datos quedan guardados aparte, sin mezclarse.</p>
  </section>`;
}
function render() {
  const preservedSheet = !sheetFresh && sheetHtml ? document.querySelector(".sheet-back") : null;
  sheetFresh = false;
  if (FB.user && pendingClaimUid === FB.user.uid) {
    sheetHtml = "";
    $("#app").innerHTML = `<main>${claimHtml()}</main>`;
    bindDynamic(null);
    return;
  }
  if (isLocked()) {
    sheetHtml = "";
    $("#app").innerHTML = `<main>${lockHtml()}</main>`;
    bindDynamic(null);
    return;
  }
  const data = deriveState(month);
  const isEmpty = data.accounts.length === 0 && data.movements.length === 0;
  const tabs = [
    ["inicio", "Caldero", "cauldron"], ["cuentas", "Cofres", "chest"],
    ["movimientos", "Libro", "book"], ["plan", "Mapa", "map"], ["metas", "Tesoro", "treasure"],
  ];
  let body = "";
  if (isEmpty && tab === "inicio" && !FB.user && !savedSession?.uid && !localOwner()) body = welcomeHtml();
  else if (tab === "inicio") body = calderoHtml(data);
  else if (tab === "cuentas") body = cofresHtml(data);
  else if (tab === "movimientos") body = libroHtml(data);
  else if (tab === "plan") body = mapaHtml(data);
  else if (tab === "metas") body = tesoroHtml(data);
  $("#app").innerHTML = `
    <main>
      ${deferredInstall ? `<button type="button" class="install-btn" data-action="install">${icon("install", 22)} Instalar app</button>` : ""}
      ${body}
    </main>
    <nav class="tabs" aria-label="Secciones"><div class="inner">
      ${tabs.map(([key, label, ic]) => `<button type="button" aria-label="${label}" aria-current="${tab === key}" data-action="goto" data-tab="${key}">
        <span class="pill">${icon(ic, 24)}</span>${label}</button>`).join("")}
    </div></nav>
    <button type="button" id="to-top" class="to-top" data-action="to-top" aria-label="Ir arriba">↑</button>
    ${sheetHtml}`;
  if (preservedSheet) { const freshSheet=document.querySelector(".sheet-back"); if(freshSheet) freshSheet.replaceWith(preservedSheet); }
  bindDynamic(data);
}

/* ---------- Hojas y formularios ---------- */
function openSheet(title, iconName, inner) {
  sheetFresh = true;
  sheetHtml = `<div class="sheet-back" role="dialog" aria-label="${esc(title)}">
    <div class="sheet">
      <div class="sheet-head"><h2>${icon(iconName, 26)} ${esc(title)}</h2>
      <button type="button" class="icon-btn soft" aria-label="Cerrar" data-action="close-sheet">${icon("x", 20)}</button></div>
      ${inner}
    </div></div>`;
  render();
}
function closeSheet() { sheetHtml = ""; render(); }
const field = (label, inner) => `<label class="field"><span>${label}</span>${inner}</label>`;
const accountOptions = (data, selected, withBalance = true) => {
  // Efectivo es una cuenta más: siempre en las opciones (primero, sin duplicar).
  const seen = new Set();
  const rows = [...data.accounts].sort((a, b) =>
    ((b.kind === "cash" || /efectivo/i.test(b.name || "")) - (a.kind === "cash" || /efectivo/i.test(a.name || ""))))
    .filter((a) => !seen.has(a.id) && seen.add(a.id));
  return rows.map((a) => `<option value="${a.id}" ${String(selected ?? "") === String(a.id) ? "selected" : ""}>${esc(a.name)}${withBalance ? (a.kind === "credit"
    ? ` · debes ${fmt(Math.max(0, a.balanceCents), a.currency)} · disp. ${fmt(Math.max(0, a.availableCents), a.currency)}`
    : ` · ${fmt(a.balanceCents, a.currency)}`) : ""}</option>`).join("");
};

let movementPreset = {};
function openMovementForm(preset = {}) {
  movementPreset = preset;
  const data = deriveState(month);
  const p = preset;
  const draftKey = `pocima-borrador-v2:${localOwner() || "local"}:${p.type || "expense"}`;
  const draft = (() => {
    if (p.id || p.toAccountId != null || p.goalId != null || p.accountId != null || p.concept) return null;
    try {
      const raw = localStorage.getItem(draftKey);
      const d = raw ? JSON.parse(raw) : null;
      return d && d.type === (p.type || "expense") ? d : null;
    } catch { return null; }
  })();
  const type = draft?.type || p.type || "expense";
  const needsDest = ["transfer", "card_payment"].includes(type);
  const destInit = draft?.toAccountId ?? p.toAccountId ??
    ((p.thirdParty || (p.id && type === "transfer" && !p.goalId)) ? "third" : "");
  const srcInit = data.accounts.find((a) => a.id === Number(draft?.accountId ?? p.accountId));
  const dstInit = data.accounts.find((a) => a.id === Number(destInit));
  const amountInit = toCents(draft?.amount ?? (p.amountCents ? toInput(p.amountCents) : ""));
  const commissionInit = draft?.commission != null && draft?.commission !== ""
    ? toCents(draft.commission)
    : (type === "reversal" ? (p.commissionReversedCents || 0) : (p.commissionCents || 0));
  const linkedInit = draft?.linkedMovementId ?? p.linkedMovementId ?? p.originalMovementId ?? "";
  const noteGross = /Bruto\s*([\d.,]+)\s*[-\u2212\u2013]\s*DGII\s*([\d.,]+)\s*=\s*neto\s*([\d.,]+)/i.exec(p.note || "")
    || /Bruto\s*([\d.,]+)[^=]*DGII\s*([\d.,]+)/i.exec(p.note || "");
  const noteCoherent = Boolean(noteGross && amountInit > 0 &&
    toCents(noteGross[1]) - toCents(noteGross[2]) === amountInit &&
    (!noteGross[3] || toCents(noteGross[3]) === amountInit));
  const grossInitRaw = draft?.interestGross ?? (noteCoherent
    ? toInput(toCents(noteGross[1]))
    : (p.interestGrossCents ? toInput(p.interestGrossCents)
      : (noteGross ? toInput(toCents(noteGross[1])) : "")));
  const taxInitRaw = draft?.interestTax ?? (noteCoherent
    ? toInput(toCents(noteGross[2]))
    : (p.interestTaxCents ? toInput(p.interestTaxCents)
      : (noteGross ? toInput(toCents(noteGross[2])) : "")));
  const grossInit = toCents(grossInitRaw) ? grossInitRaw : "";
  const taxInit = toCents(taxInitRaw) ? taxInitRaw : "";
  const taxPctInit = draft?.interestTaxPct ??
    numValue((p.interestTaxBps ?? accountTaxBps(srcInit)) / 100);
  const cats = data.categories.filter((c) => type === "reversal" ? true
    : categoryKindForType(type) ? c.kind === categoryKindForType(type) : true);
  const originalOptions = data.movements
    .filter((m) => !["reversal", "cashback_pending"].includes(m.type) && m.id !== p.id)
    .slice(0, 200)
    .map((m) => `<option value="${m.id}" ${String(linkedInit) === String(m.id) ? "selected" : ""}>${dateLabel(m.date)} · ${esc(m.concept || TYPE_LABEL[m.type])} · ${fmt(m.amountCents, m.currency)}</option>`)
    .join("");
  openSheet(p.id ? "Editar movimiento" : "Nuevo movimiento", movementIcon(type), `
    <form id="movement-form" class="form" method="post" onsubmit="return false" novalidate>
      ${draft?.amount || draft?.concept ? `<p class="warn-box" style="display:flex;justify-content:space-between">Borrador recuperado.
        <button type="button" class="bold" style="border:0;background:transparent;color:var(--petrol);text-decoration:underline" data-action="discard-draft">Descartar</button></p>` : ""}
      ${field("Tipo", `<select class="input" name="type" aria-label="Tipo de movimiento" id="mov-type">
        ${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${type === k ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
      <div class="cols2">
        <div id="mov-amount-wrap">${field("Monto (RD$)", `<input class="input" name="amount" aria-label="Monto" inputmode="decimal" placeholder="0.00" value="${esc(amountInit ? (draft?.amount ?? toInput(p.amountCents)) : "")}">`)}</div>
        <div id="mov-commission-wrap" class="${commissionApplies(type) || type === "reversal" ? "" : "hidden"}">
        ${field(type === "reversal" ? "Comisión revertida" : "Comisión", `<input class="input" name="commission" aria-label="${type === "reversal" ? "Comisión revertida incluida en el monto" : "Comisión"}" inputmode="decimal" placeholder="0.00" value="${esc(commissionInit ? (draft?.commission ?? toInput(commissionInit)) : "")}">`)}
        </div>
      </div>
      <div id="mov-interest-wrap" class="${type === "interest" && isBankInterestAccount(srcInit) ? "" : "hidden"}">
        <div class="cols2">
          ${field("Interés bruto", `<input class="input" name="interestGross" aria-label="Interés bruto" inputmode="decimal" placeholder="0.00" value="${esc(grossInit)}">`)}
          ${field("DGII %", `<input class="input" name="interestTaxPct" aria-label="Retención DGII porcentaje" inputmode="decimal" placeholder="${srcInit && !accountTaxBps(srcInit) ? "0" : "10"}" value="${esc(taxPctInit)}">`)}
        </div>
        <div class="cols2">
          ${field("Retención DGII", `<input class="input" name="interestTax" aria-label="Retención DGII" inputmode="decimal" placeholder="0.00" value="${esc(taxInit)}">`)}
          <div id="mov-interest-note"></div>
        </div>
      </div>
      <div id="mov-commission-note"></div>
      <div id="mov-account-wrap">${field(type === "card_payment" ? "Sale de (tu cuenta)" : needsDest ? "Sale de" : ["income", "refund", "reversal", "interest", "loan_received", "cashback"].includes(type) ? "Entra a" : "Cuenta",
        `<select class="input" name="accountId" aria-label="Cuenta origen" id="mov-account">
          <option value="">Elige…</option>${accountOptions(data, draft?.accountId ?? p.accountId)}</select>`)}</div>
      <div id="mov-dest-wrap" class="${needsDest ? "" : "hidden"}">
        ${field(type === "card_payment" ? "Tarjeta que pagas" : "Entra a",
          `<select class="input" name="toAccountId" aria-label="Cuenta destino" id="mov-to">
            <option value="">${p.goalId ? "Meta (sin cuenta)" : "Elige…"}</option>
            ${p.goalId ? "" : `<option value="third" ${String(destInit) === "third" ? "selected" : ""}>Tercero</option>`}
            ${accountOptions(data, destInit, false)}</select>`)}
      </div>
      <div id="mov-original-wrap" class="${type === "reversal" ? "" : "hidden"}">
        ${field("Original", `<select class="input" name="linkedMovementId" aria-label="Movimiento original del reverso">
          <option value="">Sin original en la app</option>${originalOptions}</select>`)}
      </div>
      <div id="mov-debt-wrap" class="${["loan_received", "loan_payment"].includes(type) ? "" : "hidden"}">
        ${field("Préstamo/deuda", `<select class="input" name="debtId" aria-label="Préstamo">
          <option value="">Elige…</option>
          ${data.debts.map((d) => `<option value="${d.id}" ${String(draft?.debtId ?? p.debtId ?? "") === String(d.id) ? "selected" : ""}>${esc(d.name)} · ${fmt(d.balanceCents)}</option>`).join("")}</select>`)}
        ${type === "loan_received" ? field("O préstamo nuevo", `<input class="input" name="newDebtName" aria-label="Nombre del préstamo nuevo" placeholder="Ej. Tío Camilo" value="${esc(draft?.newDebtName ?? "")}">`) : ""}
      </div>
      <div id="mov-historical-wrap" class="${["loan_received", "loan_payment"].includes(type) ? "" : "hidden"}">
        <label class="field"><span>Histórico</span>
          <span style="display:flex;gap:.5rem;align-items:center"><input type="checkbox" name="historical" id="mov-historical" ${draft?.historical || p.historical || (p.id && !p.affectsBalance && ["loan_received","loan_payment"].includes(type)) ? "checked" : ""}>
          Ya ocurrió antes · no toca cuentas ni saldos de hoy</span></label>
        <p class="note-box">${type === "loan_received" ? "Préstamo recibido: entra a tu cuenta y sube la deuda; no es ingreso. Histórico: sube la deuda sin tocar cuentas de hoy." : "Pago de préstamo: sale de tu cuenta y baja la deuda; no es gasto nuevo. Histórico: baja la deuda sin tocar cuentas de hoy."}</p>
      </div>
      ${field("Categoría", `<select class="input" name="categoryId" aria-label="Categoría" id="mov-category">
        <option value="">Sin categoría</option>
        ${cats.map((c) => `<option value="${c.id}" ${String(draft?.categoryId ?? p.categoryId ?? "") === String(c.id) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`)}
      <div class="cols2">
        ${field("Fecha", `<input class="input" type="date" name="date" aria-label="Fecha" value="${esc(draft?.date ?? p.date ?? data.today)}">`)}
        ${field("Concepto", `<input class="input" name="concept" aria-label="Concepto" maxlength="160" placeholder="${esc(p.id ? "Ej. compra Temu" : (p.concept || "Ej. compra Temu"))}" value="${esc(draft?.concept ?? (p.id ? p.concept ?? "" : ""))}">`)}
      </div>
      ${field("Nota (opcional)", `<input class="input" name="note" aria-label="Nota" maxlength="300" placeholder="Opcional" value="${esc(draft?.note ?? p.note ?? "")}">`)}
      <p id="mov-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar</button>
    </form>`);
  const form = $("#movement-form");
  let commissionTouched = draft?._commissionTouched != null
    ? Boolean(draft._commissionTouched)
    : (p.id || draft?.commission || p.commissionCents != null
      ? commissionInit !== suggestedCommission(type, amountInit, srcInit, dstInit)
      : false);
  let lastType = type;
  let lastAccountId = String(draft?.accountId ?? p.accountId ?? "");
  const syncInterest = (changed, t, src) => {
    const bankInterest = t === "interest" && isBankInterestAccount(src);
    $("#mov-interest-wrap").classList.toggle("hidden", !bankInterest);
    const label = $("#mov-amount-wrap .field > span");
    if (label) label.textContent = bankInterest ? "Neto acreditado (RD$)" : "Monto (RD$)";
    if (!bankInterest) {
      $("#mov-interest-note").innerHTML = "";
      return;
    }
    const grossEl = form.elements.interestGross;
    const pctEl = form.elements.interestTaxPct;
    const taxEl = form.elements.interestTax;
    const amountEl = form.elements.amount;
    if (changed === "accountId" || (changed === "type" && lastType !== "interest")) {
      pctEl.value = numValue(accountTaxBps(src) / 100);
      pctEl.placeholder = accountTaxBps(src) ? "10" : "0";
    }
    const taxBps = Math.round((parseFloat(pctEl.value) || 0) * 100);
    const gross = toCents(grossEl.value);
    const tax = toCents(taxEl.value);
    const net = toCents(amountEl.value);
    const fromGross = () => {
      const b = interestBreakdown(gross, taxBps);
      taxEl.value = moneyValue(b.taxCents);
      amountEl.value = moneyValue(b.netCents);
    };
    const fromNet = () => {
      if (net <= 0) return;
      const g = taxBps >= 10000 ? net : Math.round(net / (1 - taxBps / 10000));
      grossEl.value = moneyValue(g);
      taxEl.value = moneyValue(g - net);
    };
    if (changed === "interestGross" || changed === "interestTaxPct") {
      if (gross > 0) fromGross(); else fromNet();
    } else if (changed === "interestTax") {
      if (gross > 0) {
        amountEl.value = moneyValue(Math.max(0, gross - tax));
        pctEl.value = numValue(Number(((tax / gross) * 100).toFixed(2)));
      }
    } else if (changed === "amount") {
      if (gross > 0 && gross >= net) {
        taxEl.value = moneyValue(gross - net);
        pctEl.value = numValue(Number(((gross - net) / gross * 100).toFixed(2)));
      } else fromNet();
    } else if (changed === "accountId" || changed === "type") {
      if (gross > 0 && gross - tax === net) { /* ya cuadra: no tocar el neto */ }
      else if (net > 0 && tax > 0) grossEl.value = moneyValue(net + tax);
      else if (gross > 0) fromGross(); else fromNet();
    } else if (gross > 0 && gross - tax !== net) {
      // Al abrir, el neto acreditado manda; el bruto se deriva de neto + DGII.
      if (net > 0 && tax > 0) grossEl.value = moneyValue(net + tax);
      else fromGross();
    } else if (!gross && net > 0 && tax > 0) {
      grossEl.value = moneyValue(net + tax);
    }
    const g2 = toCents(grossEl.value), t2 = toCents(taxEl.value), n2 = toCents(amountEl.value);
    $("#mov-interest-note").innerHTML = g2 > 0
      ? `<p class="note-box">Bruto ${fmt(g2)} − DGII ${fmt(t2)} = <b>${fmt(n2)}</b></p>` : "";
  };
  const updateCommission = (changed) => {
    if (changed === "linkedMovementId") {
      const original = data.movements.find((m) =>
        m.id === Number(form.elements.linkedMovementId?.value));
      if (original) {
        form.elements.accountId.value = String(original.accountId ?? original.toAccountId ?? "");
        if (form.elements.categoryId) form.elements.categoryId.value = String(original.categoryId ?? "");
        if (!form.elements.amount.value) form.elements.amount.value = toInput(original.amountCents);
        if (!form.elements.concept.value) {
          form.elements.concept.value = `Reverso ${original.concept || TYPE_LABEL[original.type]}`.slice(0, 160);
        }
      }
    }
    if (changed === "type") {
      const t0 = form.elements.type.value;
      const sel = form.elements.categoryId;
      if (sel) {
        const cur = sel.value;
        const list = data.categories.filter((c) => t0 === "reversal" ? true
          : categoryKindForType(t0) ? c.kind === categoryKindForType(t0) : true);
        sel.innerHTML = `<option value="">Sin categoría</option>` +
          list.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
        sel.value = list.some((c) => String(c.id) === cur) ? cur : "";
      }
    }
    const fd = new FormData(form);
    const t = fd.get("type");
    const src = data.accounts.find((a) => a.id === Number(fd.get("accountId")));
    const destRaw = fd.get("toAccountId");
    const isThird = t === "transfer" && destRaw === "third" && !p.goalId;
    const dst = data.accounts.find((a) => a.id === Number(destRaw));
    syncInterest(changed, t, src);
    const amountCents = toCents(form.elements.amount.value);
    const hist = ["loan_received", "loan_payment"].includes(t) && form.elements.historical?.checked;
    const applies = commissionApplies(t) && !hist;
    const showCommission = applies || t === "reversal";
    $("#mov-commission-wrap").classList.toggle("hidden", !showCommission);
    const commLabel = $("#mov-commission-wrap .field > span");
    if (commLabel) commLabel.textContent = t === "reversal" ? "Comisión revertida" : "Comisión";
    if (form.elements.commission) {
      form.elements.commission.setAttribute("aria-label",
        t === "reversal" ? "Comisión revertida incluida en el monto" : "Comisión");
    }
    $("#mov-original-wrap")?.classList.toggle("hidden", t !== "reversal");
    if (applies && !commissionTouched) {
      const suggested = suggestedCommission(t, amountCents, src, dst);
      form.elements.commission.value = suggested > 0 ? toInput(suggested) : "";
    }
    const commissionCents = showCommission ? toCents(form.elements.commission.value) : 0;
    const totalOut = amountCents + commissionCents;
    let html = "";
    if (applies && amountCents > 0 && (commissionCents > 0 || isThird)) {
      html += `<p class="note-box">Salen <b>${fmt(totalOut)}</b>${src ? ` de ${esc(src.name)}` : ""} (${fmt(amountCents)} + ${fmt(commissionCents)} comisión)${dst && ["transfer", "card_payment"].includes(t) ? ` · entra ${fmt(amountCents)} a ${esc(dst.name)}` : isThird ? ` · entra ${fmt(amountCents)} a Tercero` : ""}</p>`;
    }
    if (src && src.kind !== "credit" && applies && amountCents > 0) {
      let available = src.balanceCents;
      if (p.id && p.accountId === src.id && p.amountCents != null && p.type) {
        available -= movementEffect(src, p);
      }
      const historical = p.id && p.affectsBalance === 0 && p.type !== "cashback_pending";
      if (!historical && totalOut > available) {
        html += `<p role="alert" class="error-box">${esc(shortAccountName(src.name))} no alcanza · tiene ${fmt(available, src.currency)} · salen ${fmt(totalOut, src.currency)}</p>`;
      }
    }
    if (t === "reversal" && amountCents > 0) {
      html += commissionCents > amountCents
        ? `<p role="alert" class="error-box">La comisión revertida va incluida en el monto.</p>`
        : `<p class="note-box">Vuelve <b>${fmt(amountCents)}</b>${commissionCents ? ` · comisión ${fmt(commissionCents)} incluida` : ""}</p>`;
    }
    if (t === "interest" && src && !isBankInterestAccount(src)) {
      html += `<p class="note-box">Sin DGII.</p>`;
    }
    if (form.elements.date?.value > todayDO()) html += `<p class="note-box">Programado: no baja el saldo de hoy hasta esa fecha.</p>`;
    if (p.goalId && src && dst && src.id === dst.id) html += `<p class="note-box">Aportar desde la misma cuenta vinculada no mueve dinero: el progreso ya es su saldo. Elige otra cuenta origen.</p>`;
    $("#mov-commission-note").innerHTML = html;
    $("#mov-dest-wrap").classList.toggle("hidden", !["transfer", "card_payment"].includes(t));
    $("#mov-debt-wrap").classList.toggle("hidden", !["loan_received", "loan_payment"].includes(t));
    $("#mov-historical-wrap")?.classList.toggle("hidden", !["loan_received", "loan_payment"].includes(t));
    $("#mov-account-wrap")?.classList.toggle("hidden", Boolean(hist));
    if (hist) $("#mov-commission-note").innerHTML = `<p class="note-box">Histórico: no sale de ninguna cuenta de hoy.</p>`;
    lastType = t;
    lastAccountId = String(fd.get("accountId") ?? "");
  };
  form.addEventListener("input", (e) => {
    if (e.target.name === "commission") commissionTouched = true;
    updateCommission(e.target.name);
    if (!p.id) {
      const fd = new FormData(form);
      try {
        if (fd.get("amount") || fd.get("concept")) {
          localStorage.setItem(draftKey,
            JSON.stringify({ ...Object.fromEntries(fd.entries()), _commissionTouched: commissionTouched ? 1 : 0 }));
        } else localStorage.removeItem(draftKey);
      } catch { /* sin almacenamiento: el formulario sigue */ }
    }
  });
  updateCommission();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const typeVal = fd.get("type");
    const amountCents = toCents(fd.get("amount"));
    const accountId = fd.get("accountId") ? Number(fd.get("accountId")) : null;
    const destRaw = fd.get("toAccountId");
    const isThird = typeVal === "transfer" && destRaw === "third" && !p.goalId;
    const toAccountId = ["transfer", "card_payment"].includes(typeVal) && destRaw && destRaw !== "third"
      ? Number(destRaw) : null;
    const err = (msg) => {
      const el = $("#mov-error");
      el.textContent = msg;
      el.classList.remove("hidden");
    };
    if (amountCents <= 0) return err("Pon un monto mayor que cero.");
    const historical = ["loan_received", "loan_payment"].includes(typeVal) && Boolean(fd.get("historical"));
    if (!historical && !accountId) return err(typeVal === "card_payment" ? "Elige de qué cuenta sale el pago." : "Elige la cuenta.");
    if (typeVal === "card_payment" && !toAccountId) return err("Elige la tarjeta que pagas.");
    if (typeVal === "transfer" && !toAccountId && !p.goalId && !isThird) return err("Elige la cuenta destino o Tercero.");
    if (accountId && accountId === toAccountId) return err("Origen y destino son la misma cuenta.");
    if (!fd.get("date")) return err("Pon la fecha.");
    if (["loan_received", "loan_payment"].includes(typeVal) && !fd.get("debtId") && !String(fd.get("newDebtName") || "").trim()) return err("Elige el préstamo o escribe uno nuevo.");
    const srcAcc = data.accounts.find((a) => a.id === accountId);
    const bankInterest = typeVal === "interest" && isBankInterestAccount(srcAcc);
    let interestGrossCents, interestTaxCents, interestTaxBps;
    let note = String(fd.get("note") || "").trim();
    if (bankInterest) {
      interestTaxCents = toCents(fd.get("interestTax"));
      interestGrossCents = toCents(fd.get("interestGross")) || amountCents + interestTaxCents;
      if (interestGrossCents - interestTaxCents !== amountCents) {
        interestGrossCents = amountCents + interestTaxCents;
      }
      interestTaxBps = Math.round((parseFloat(fd.get("interestTaxPct")) || 0) * 100);
      const short = `Bruto ${toInput(interestGrossCents)} − DGII ${toInput(interestTaxCents)} = neto ${toInput(amountCents)}`;
      note = note.replace(/\s*·?\s*Bruto [\d.,]+ − DGII [\d.,]+ = neto [\d.,]+/i, "").trim();
      note = (note ? `${note} · ${short}` : short).slice(0, 300);
    }
    try {
      saveMovement({
        id: p.id || undefined, date: fd.get("date"), type: typeVal, amountCents,
        commissionCents: historical || !commissionApplies(typeVal) ? 0 : toCents(fd.get("commission")),
        commissionReversedCents: typeVal === "reversal" ? toCents(fd.get("commission")) : 0,
        linkedMovementId: typeVal === "reversal" && fd.get("linkedMovementId")
          ? Number(fd.get("linkedMovementId")) : null,
        originalMovementId: typeVal === "reversal" && fd.get("linkedMovementId")
          ? Number(fd.get("linkedMovementId")) : null,
        originalType: typeVal === "reversal" ? (p.originalType || "") : "",
        clientRef: p.bankRef?.startsWith("client:") ? p.bankRef.slice(7)
          : `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        accountId: historical ? null : accountId, toAccountId: historical ? null : toAccountId,
        thirdParty: historical ? 0 : (isThird ? 1 : 0), historical,
        interestGrossCents, interestTaxCents, interestTaxBps,
        categoryId: fd.get("categoryId") ? Number(fd.get("categoryId")) : null,
        debtId: fd.get("debtId") ? Number(fd.get("debtId")) : (p.debtId ?? null),
        newDebtName: String(fd.get("newDebtName") || "").trim(),
        goalId: p.goalId ?? null,
        concept: (String(fd.get("concept") || "").trim() ||
          (p.id ? "" : p.concept || (typeVal === "reversal" ? "Reverso" : ""))).slice(0, 160),
        note,
        currency: srcAcc?.currency ?? "DOP",
      });
    } catch (ex) {
      return err(ex.message);
    }
    try { localStorage.removeItem(draftKey); } catch { /* nada */ }
    sheetHtml = "";
    announceChange({ count: 1, unit: "movimiento", undo: true, doneKey: p.id ? "movimiento-actualizado" : "movimiento-registrado", done: (c) => c === 1 ? (p.id ? "1 movimiento actualizado." : "1 movimiento registrado.") : `${c} movimientos ${p.id ? "actualizados" : "registrados"}.` });
    render();
  });
}

function openAccountForm(account) {
  const a = account;
  const kind = a?.kind ?? "savings";
  openSheet(a ? `Editar ${a.name}` : "Nueva cuenta", "chest", `
    <form id="account-form" class="form" method="post" onsubmit="return false" novalidate>
      <div class="cols2">
        ${field("Nombre", `<input class="input" name="name" aria-label="Nombre de la cuenta" maxlength="60" placeholder="Ej. BDI digital" value="${esc(a?.name ?? "")}">`)}
        ${field("Banco", `<input class="input" name="bank" aria-label="Banco" maxlength="40" placeholder="Qik, Popular…" value="${esc(a?.bank ?? "")}">`)}
      </div>
      <div class="cols2">
        ${field("Tipo", `<select class="input" name="kind" aria-label="Tipo de cuenta" id="acc-kind">
          ${Object.entries(KIND_LABEL).map(([k, v]) => `<option value="${k}" ${kind === k ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
        ${field("Moneda", `<select class="input" name="currency" aria-label="Moneda">
          <option value="DOP" ${a?.currency !== "USD" ? "selected" : ""}>RD$ pesos</option>
          <option value="USD" ${a?.currency === "USD" ? "selected" : ""}>US$ dólares</option></select>`)}
      </div>
      <div id="acc-blocked-wrap" class="${kind === "blocked" ? "" : "hidden"}">
        ${field("Se libera el (opcional)", `<input class="input" type="date" name="blockedUntilDate" aria-label="Fecha de liberación opcional" value="${esc(a?.blockedUntilDate ?? "")}">`)}
        <p class="tiny dim">Déjalo vacío si no sabes cuándo. No cuenta como líquido.</p>
      </div>
      <div class="cols2">
        <div id="acc-balance-wrap" class="${kind === "credit" ? "hidden" : ""}">
          ${field(a ? "Saldo actual" : "Saldo inicial", `<input class="input" name="opening" aria-label="${a ? "Saldo actual" : "Saldo inicial"}" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(a.balanceCents) : ""}">`)}
        </div>
        ${field("Últimos 4 dígitos", `<input class="input" name="last4" aria-label="Últimos 4 dígitos" inputmode="numeric" maxlength="8" placeholder="0000" value="${esc(a?.last4 ?? "")}">`)}
      </div>
      <div id="acc-rate-wrap" class="${isBankInterestAccount(a || { kind, name: "", bank: "" }) ? "" : "hidden"}">
        <div class="cols2">
          ${field("Tasa nominal anual %", `<input class="input" name="rate" aria-label="Tasa nominal anual" inputmode="decimal" placeholder="0" value="${a ? numValue((a.rateBps || 0) / 100) : ""}">`)}
          <div id="acc-tax-wrap">${field("Retención DGII %", `<input class="input" name="tax" aria-label="Retención DGII porcentaje" inputmode="decimal" placeholder="${a ? "0" : "10"}" value="${a ? numValue(accountTaxBps(a) / 100) : ""}">`)}</div>
        </div>
        <p id="acc-net-rate" class="note-box"></p>
      </div>
      <div id="acc-fund-wrap" class="${kind === "investment" ? "" : "hidden"}">
        <div class="cols2">
          ${field("Cuotas", `<input class="input" name="units" aria-label="Cuotas del fondo" inputmode="decimal" placeholder="0.000000" value="${a && a.unitsMicro > 0 ? a.unitsMicro / 1e6 : ""}">`)}
          ${field(`Valor cuota${a?.quotaDate ? ` · ${dateLabel(a.quotaDate)}` : ""}`, `<input class="input" name="quotaValue" aria-label="Valor cuota" inputmode="decimal" placeholder="0.00" value="${a && a.quotaValueMicro > 0 ? a.quotaValueMicro / 1e6 : ""}">`)}
        </div>
      </div>
      <div id="acc-credit-wrap" class="${kind === "credit" ? "" : "hidden"}">
        <div class="cols2">
          ${field("Límite real del banco", `<input class="input" name="limit" aria-label="Límite real del banco" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(a.creditLimitCents) : ""}">`)}
          ${field("Límite ajustado", `<input class="input" name="adjustedLimit" aria-label="Límite ajustado por ti" inputmode="decimal" placeholder="Ej. 5000" value="${a && a.adjustedLimitCents > 0 ? toInput(a.adjustedLimitCents) : ""}">`)}
          ${field("Deuda bruta actual", `<input class="input" name="grossDebt" aria-label="Deuda bruta actual" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(a.grossDebtCents) : ""}">`)}
          ${field("Cashback ya aplicado", `<input class="input" name="cashbackApplied" aria-label="Cashback ya aplicado" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(a.cashbackAppliedCents) : ""}">`)}
          ${field("Disponible", `<input class="input" name="available" aria-label="Disponible bajo tu techo" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(Math.max(0, a.availableCents)) : ""}">`)}
          ${field("Zona segura %", `<input class="input" name="safeUse" aria-label="Zona segura porcentaje del límite ajustado" inputmode="decimal" placeholder="${a ? "0" : "30"}" value="${a ? numValue((a.safeUseBps || 0) / 100) : ""}">`)}
          ${field("Garantía bloqueada", `<input class="input" name="guarantee" aria-label="Garantía" inputmode="decimal" placeholder="0.00" value="${a ? moneyValue(a.guaranteeCents) : ""}">`)}
          ${field("Día de corte", `<input class="input" name="cutDay" aria-label="Día de corte" inputmode="numeric" placeholder="0" value="${numValue(a?.cutDay ?? 0)}">`)}
          ${field("Día de vencimiento", `<input class="input" name="dueDay" aria-label="Día de vencimiento" inputmode="numeric" placeholder="0" value="${numValue(a?.dueDay ?? 0)}">`)}
        </div>
        <p class="note-box" id="acc-net-debt"></p>
        <div class="cols2">
          ${field("Cashback %", `<input class="input" name="cashbackRate" aria-label="Cashback base porcentaje" inputmode="decimal" placeholder="${a ? "0" : "1"}" value="${a ? numValue((a.cashbackRateBps || 0) / 100) : ""}">`)}
          ${field("Promo % extra", `<input class="input" name="promoRate" aria-label="Promoción cashback porcentaje extra" inputmode="decimal" placeholder="0" value="${a ? numValue((a.cashbackPromoRateBps || 0) / 100) : ""}">`)}
        </div>
        ${field("Nota promo", `<input class="input" name="promoNote" aria-label="Nota de la promoción" maxlength="160" placeholder="Opcional" value="${esc(a?.cashbackPromoNote ?? "")}">`)}
        <label class="check"><input type="checkbox" name="qikUpActive" aria-label="Qik Up activo" ${a?.qikUpActive ? "checked" : ""}><span><b>Qik Up activo</b></span></label>
        <div class="cols2">
          ${field("Qik Up %", `<input class="input" name="qikUpRate" aria-label="Qik Up porcentaje" inputmode="decimal" placeholder="${a ? "0" : "2"}" value="${a ? numValue((a.qikUpRateBps || 0) / 100) : ""}">`)}
          ${field("Nota Qik Up", `<input class="input" name="qikUpNote" aria-label="Nota Qik Up" maxlength="200" placeholder="Opcional" value="${esc(a?.qikUpNote ?? "")}">`)}
        </div>
      </div>
      ${field("Nota del producto", `<input class="input" name="productNote" aria-label="Nota del producto" maxlength="200" placeholder="Opcional" value="${esc(a?.productNote ?? "")}">`)}
      <p id="acc-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar cuenta</button>
    </form>`);
  const form = $("#account-form");
  const ceiling = () => toCents(form.elements.adjustedLimit.value) > 0
    ? toCents(form.elements.adjustedLimit.value) : toCents(form.elements.limit.value);
  const syncAvailable = () => {
    const c = ceiling();
    if (c > 0) {
      form.elements.available.value = moneyValue(Math.max(0,
        c - (toCents(form.elements.grossDebt.value) - toCents(form.elements.cashbackApplied.value))));
    }
    $("#acc-net-debt").innerHTML =
      `Deuda neta <b>${fmt(toCents(form.elements.grossDebt.value) - toCents(form.elements.cashbackApplied.value), form.elements.currency.value)}</b>`;
  };
  const update = (e) => {
    const k = form.elements.kind.value;
    $("#acc-balance-wrap").classList.toggle("hidden", k === "credit");
    const bankInterest = isBankInterestAccount({ kind: k, name: form.elements.name.value, bank: form.elements.bank.value });
    $("#acc-rate-wrap").classList.toggle("hidden", !bankInterest);
    $("#acc-tax-wrap").classList.toggle("hidden", !bankInterest);
    $("#acc-fund-wrap").classList.toggle("hidden", k !== "investment");
    $("#acc-credit-wrap").classList.toggle("hidden", k !== "credit");
    const rateNum = parseFloat(form.elements.rate.value) || 0;
    const taxNum = parseFloat(form.elements.tax.value) || 0;
    $("#acc-net-rate").innerHTML = bankInterest && rateNum > 0
      ? `Neta aprox. <b>${(rateNum * (1 - taxNum / 100)).toFixed(2)}%</b>` : "";
    $("#acc-net-rate").classList.toggle("hidden", !bankInterest || rateNum <= 0);
    if (e && e.target.name === "available") {
      const c = ceiling();
      if (c > 0) {
        form.elements.grossDebt.value = moneyValue(Math.max(0,
          c - toCents(form.elements.available.value) + toCents(form.elements.cashbackApplied.value)));
      }
      $("#acc-net-debt").innerHTML =
        `Deuda neta <b>${fmt(toCents(form.elements.grossDebt.value) - toCents(form.elements.cashbackApplied.value), form.elements.currency.value)}</b>`;
    } else if (k === "credit") syncAvailable();
  };
  form.addEventListener("input", update);
  update();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const k = fd.get("kind");
    const err = (msg) => {
      const el = $("#acc-error");
      el.textContent = msg;
      el.classList.remove("hidden");
    };
    if (!String(fd.get("name")).trim()) return err("Ponle un nombre.");
    if (k === "credit" && toCents(fd.get("limit")) > 0 && toCents(fd.get("adjustedLimit")) > toCents(fd.get("limit"))) {
      return err("El ajustado no puede pasar el real.");
    }
    if (k === "credit" && ceiling() > 0) {
      const net = toCents(fd.get("grossDebt")) - toCents(fd.get("cashbackApplied"));
      if (net <= ceiling() && net + toCents(fd.get("available")) !== ceiling()) {
        return err(`No cuadra con tu techo de ${fmt(ceiling(), fd.get("currency"))}.`);
      }
    }
    try {
      saveAccount({
        id: a?.id, name: String(fd.get("name")).trim(), bank: String(fd.get("bank") || "").trim(),
        kind: k, currency: fd.get("currency"), blockedUntilDate: k === "blocked" ? String(fd.get("blockedUntilDate") || "") : "",
        openingCents: k === "credit" ? (a?.openingCents ?? toCents(fd.get("grossDebt"))) : toCents(fd.get("opening")),
        currentBalanceCents: k !== "credit" && a ? toCents(fd.get("opening")) : undefined,
        unitsMicro: k === "investment" ? Math.round((parseFloat(fd.get("units")) || 0) * 1e6) : (a?.unitsMicro ?? 0),
        quotaValueMicro: k === "investment" ? Math.round((parseFloat(fd.get("quotaValue")) || 0) * 1e6) : (a?.quotaValueMicro ?? 0),
        quotaDate: a?.quotaDate ?? "",
        last4: String(fd.get("last4") || "").trim(),
        rateBps: k === "credit" || k === "cash" || k === "blocked"
          ? (k === "credit" ? (a?.rateBps ?? 0) : 0)
          : Math.round((parseFloat(fd.get("rate")) || 0) * 100),
        taxBps: isBankInterestAccount({ kind: k, name: fd.get("name"), bank: fd.get("bank") })
          ? (String(fd.get("tax") ?? "").trim() === "" ? (a ? 0 : 1000)
            : Math.round((parseFloat(fd.get("tax")) || 0) * 100))
          : 0,
        productNote: String(fd.get("productNote") || "").trim(),
        creditLimitCents: toCents(fd.get("limit")), adjustedLimitCents: toCents(fd.get("adjustedLimit")),
        safeUseBps: String(fd.get("safeUse") ?? "").trim() === "" && !a
          ? 3000 : Math.round((parseFloat(fd.get("safeUse")) || 0) * 100),
        guaranteeCents: toCents(fd.get("guarantee")),
        cutDay: Number(fd.get("cutDay")) || 0, dueDay: Number(fd.get("dueDay")) || 0,
        color: a?.color ?? "#f6c6d8",
        cashbackRateBps: String(fd.get("cashbackRate") ?? "").trim() === "" && !a
          ? 100 : Math.round((parseFloat(fd.get("cashbackRate")) || 0) * 100),
        cashbackPromoRateBps: Math.round((parseFloat(fd.get("promoRate")) || 0) * 100),
        cashbackPromoNote: String(fd.get("promoNote") || "").trim(),
        qikUpActive: fd.get("qikUpActive") ? 1 : 0,
        qikUpRateBps: String(fd.get("qikUpRate") ?? "").trim() === "" && !a
          ? 200 : Math.round((parseFloat(fd.get("qikUpRate")) || 0) * 100),
        qikUpNote: String(fd.get("qikUpNote") || "").trim(),
        debtCents: k === "credit" ? toCents(fd.get("grossDebt")) : undefined,
        cashbackCents: k === "credit" ? toCents(fd.get("cashbackApplied")) : undefined,
        availableCents: k === "credit" ? toCents(fd.get("available")) : undefined,
      });
    } catch (ex) { return err(ex.message); }
    sheetHtml = "";
    announceChange({ count: 1, unit: "cambio", done: "Cuenta guardada.", undo: true, doneKey: "cuenta" });
    render();
  });
}

function openCategoryForm(category) {
  const data = deriveState(month);
  const c = category;
  const linkedIncome = c ? data.recurrents.find((r) => r.type === "income" && r.categoryId === c.id) : undefined;
  const linkedExtras = c ? data.recurrents.filter((r) =>
    ["expense", "fee"].includes(r.type) && r.categoryId === c.id && r.everyDays > 45 && r.active) : [];
  const kind = c?.kind ?? "expense";
  const budget = c?.kind === "income"
    ? (linkedIncome ? moneyValue(linkedIncome.amountCents) : "")
    : (c ? moneyValue(c.budgetCents) : "");
  openSheet(c ? `Editar ${c.name}` : "Nueva categoría", "tag", `
    <form id="category-form" class="form" method="post" onsubmit="return false" novalidate>
      ${field("Nombre", `<input class="input" name="name" aria-label="Nombre de la categoría" maxlength="50" placeholder="Ej. Comida" value="${esc(c?.name ?? "")}">`)}
      <div class="cols2">
        ${field("Tipo", `<select class="input" name="kind" aria-label="Tipo de categoría" id="cat-kind">
          <option value="expense" ${kind === "expense" ? "selected" : ""}>Gasto</option>
          <option value="income" ${kind === "income" ? "selected" : ""}>Ingreso</option></select>`)}
        ${field(kind === "income" ? "Esperado mensual" : "Límite mensual",
          `<input class="input" name="budget" aria-label="${kind === "income" ? "Esperado mensual" : "Límite mensual"}" inputmode="decimal" placeholder="0.00" value="${budget}">`)}
      </div>
      ${kind === "income" && linkedIncome ? `<p class="small dim">Sale del recurrente ${esc(linkedIncome.name)} · se cuenta una sola vez.</p>` : ""}
      ${kind === "expense" && linkedExtras.length ? `<p class="small dim">Base sin ${linkedExtras.map((r) => `${esc(r.name)} ${fmt(r.amountCents)}`).join(", ")}: se suma solo el mes que toca.</p>` : ""}
      <div class="cols2">
        ${field("Icono", `<select class="input" name="icon" aria-label="Icono de categoría"><option value="">Automático</option>${window.PocimaIcons.iconNames.map(n=>`<option value="${n}" ${c?.iconManual&&c?.icon===n?"selected":""}>${esc(window.PocimaIcons.labels[n]||n)}</option>`).join("")}</select>`)}
        ${field("Color", `<select class="input" name="color" aria-label="Color de categoría"><option value="">Automático</option>${CATEGORY_COLORS.map(col=>`<option value="${col}" ${c?.colorManual&&c?.color===col?"selected":""}>${col}</option>`).join("")}</select>`)}
      </div>
      ${c && /internet/.test(norm(c.name)) && /cel/.test(norm(c.name)) ? `<button type="button" class="btn-soft" data-action="split-internet-cel" data-id="${c.id}">Separar en Internet y Celular</button>` : ""}
      <label class="check hidden" id="cat-confirm-wrap"><input type="checkbox" name="confirmTypeChange"> Confirmo cambiar el tipo y migrar asociados</label>
      <p id="cat-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar</button>
    </form>`);
  $("#category-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const err = (msg) => {
      const el = $("#cat-error");
      el.textContent = msg;
      el.classList.remove("hidden");
    };
    if (!String(fd.get("name")).trim()) return err("Ponle un nombre.");
    const cents = toCents(fd.get("budget"));
    if (fd.get("kind") === "income" && cents > 0 && !linkedIncome) {
      return err(c
        ? "El esperado sale de un recurrente: créalo abajo en Recurrentes y elige esta categoría."
        : "Guarda primero la categoría sin esperado; luego crea su recurrente abajo eligiéndola.");
    }
    try { saveCategory({
      id: c?.id, name: String(fd.get("name")).trim(), kind: fd.get("kind"),
      budgetCents: fd.get("kind") === "income" ? 0 : cents,
      icon: String(fd.get("icon")||""), iconManual: fd.get("icon")?1:0,
      color: String(fd.get("color")||c?.color||""), colorManual: fd.get("color")?1:0,
      confirmTypeChange: Boolean(fd.get("confirmTypeChange")),
    }); } catch(ex) {
      if (/Cambiar el tipo/.test(ex.message)) $("#cat-confirm-wrap")?.classList.remove("hidden");
      if (ex.existingCategoryId) { err(ex.message+" Toca Guardar otra vez para abrirla."); if(e.target.dataset.openExisting){openCategoryForm(deriveState(month).categories.find(x=>x.id===ex.existingCategoryId));} e.target.dataset.openExisting="1"; return; }
      return err(ex.message);
    }
    if (fd.get("kind") === "income" && linkedIncome && cents !== linkedIncome.amountCents) {
      saveRecurrent({ ...linkedIncome, amountCents: cents });
    }
    sheetHtml = "";
    announceChange({ count: 1, unit: "cambio", done: "Categoría guardada.", undo: true, doneKey: "categoria" });
    render();
  });
}

function openCategoryDetail(id){
  const data=deriveState(month); const c=data.categories.find(x=>x.id===id); if(!c)return;
  const movs=data.movements.filter(m=>m.categoryId===id&&m.date.startsWith(month));
  const recs=data.recurrents.filter(r=>r.categoryId===id&&r.active);
  const spent=movs.filter(m=>m.affectsBalance).reduce((sum,m)=>sum+(m.type==="refund"?-m.amountCents:m.amountCents+(m.commissionCents||0)),0);
  openSheet(c.name,"tag",`<p class="small dim">${c.kind==="income"?"Ingreso":"Gasto"} · ${monthLabel(month)} · ${c.kind==="income"?`Recibido ${fmt(spent)}`:`Gastado ${fmt(spent)} de límite ${fmt(c.budgetCents||0)}`}</p>
  <h3 class="section-head">Movimientos</h3>${movs.length?movs.map(m=>`<p class="small">${dateLabel(m.date)} · ${esc(m.concept)} · ${esc(data.accounts.find(a=>a.id===m.accountId)?.name||"")} · <b>${fmt(m.amountCents+(m.commissionCents||0))}</b> · ${esc(m.source||"manual")}${m.affectsBalance?"":" · historial"}</p>`).join(""):`<p class="empty">Sin movimientos este mes.</p>`}
  <h3 class="section-head">Recurrentes comprometidos</h3>${recs.length?recs.map(r=>`<p class="small">${esc(r.name)} · ${fmt(r.amountCents)} · ${dateLabel(r.nextDate)}</p>`).join(""):`<p class="empty">Sin recurrentes.</p>`}
  <button type="button" class="btn-gold btn-block" data-action="edit-category" data-id="${c.id}">Editar límite/categoría</button>`);
}
function openResetBlank(){
  openSheet("Empezar en blanco","shield",`<form id="reset-form" class="form" method="post" onsubmit="return false">
    <p class="small">Borra <b>todo</b>: movimientos, saldos, cuentas, categorías, presupuestos, recurrentes, metas, préstamos y cashback, en el teléfono y en la nube al sincronizar.</p>
    <button type="button" class="btn-soft" data-action="export-backup">Exportar respaldo primero</button>
    <label class="check"><input type="checkbox" name="exported" required> Ya exporté o no necesito respaldo</label>
    ${field("Escribe BORRAR",`<input class="input" name="typed" aria-label="Escribe BORRAR" autocomplete="off">`)}
    <p id="reset-error" class="small bold red"></p>
    <button type="submit" class="btn-gold">Borrar todo y empezar en blanco</button></form>`);
  $("#reset-form").addEventListener("submit",e=>{e.preventDefault();const fd=new FormData(e.target);try{const r=resetBlankTotal(fd.get("typed"));sheetHtml="";announceChange({count:Math.max(1,r.changed),unit:"cambio",done:"En blanco. Sin datos.",doneKey:"reset",undo:true});tab="cuentas";render();}catch(ex){$("#reset-error").textContent=ex.message;}});
}
function openRecurrentForm(recurrent) {
  const data = deriveState(month);
  const r = recurrent;
  const draftKey = `pocima-borrador-recurrente:${localOwner() || "local"}`;
  const draft = (() => {
    if (r) return null;
    try { const d = JSON.parse(localStorage.getItem(draftKey) || "null"); return d && (d.name || d.amount) ? d : null; }
    catch { return null; }
  })();
  const typeInit = r?.type ?? draft?.type ?? "expense";
  const cashAcc = cashAccountOf(data.accounts);
  const accountInit = r?.accountId ?? (draft?.accountId ? Number(draft.accountId) : null) ??
    (typeInit === "income" ? cashAcc?.id ?? null : null);
  const destInit = r?.toAccountId ?? (draft?.toAccountId || null) ??
    ((r?.thirdParty || (r && r.type === "transfer" && !r.goalId)) ? "third" : "");
  openSheet(r ? `Editar ${r.name}` : "Nuevo recurrente", "recurrent", `
    <form id="recurrent-form" class="form" method="post" onsubmit="return false" novalidate>
      ${draft ? `<p class="warn-box" style="display:flex;justify-content:space-between">Borrador recuperado.
        <button type="button" class="bold" style="border:0;background:transparent;color:var(--petrol);text-decoration:underline" data-action="discard-recurrent-draft">Descartar</button></p>` : ""}
      ${field("Nombre", `<input class="input" name="name" aria-label="Nombre del recurrente" maxlength="70" placeholder="Ej. Internet" value="${esc(r?.name ?? draft?.name ?? "")}">`)}
      <div class="cols2">
        ${field("Tipo", `<select class="input" name="type" aria-label="Tipo de recurrente">
          ${["income", "expense", "transfer", "card_payment", "loan_payment", "fee"].map((k) =>
            `<option value="${k}" ${typeInit === k ? "selected" : ""}>${TYPE_LABEL[k]}</option>`).join("")}</select>`)}
        ${field("Monto", `<input class="input" name="amount" aria-label="Monto recurrente" inputmode="decimal" placeholder="0.00" value="${r ? moneyValue(r.amountCents) : esc(draft?.amount ?? "")}">`)}
      </div>
      <div class="cols2">
        <div id="rec-commission-wrap" class="${commissionApplies(typeInit) ? "" : "hidden"}">
        ${field("Comisión", `<input class="input" name="commission" aria-label="Comisión recurrente" inputmode="decimal" placeholder="0.00" value="${r ? moneyValue(r.commissionCents) : esc(draft?.commission ?? "")}">`)}
        </div>
        ${field("Sube cada vez", `<input class="input" name="step" aria-label="Incremento por vez" inputmode="decimal" placeholder="0.00" value="${r ? moneyValue(r.stepCents) : esc(draft?.step ?? "")}">`)}
      </div>
      <div id="rec-commission-note"></div>
      <label class="field"><span id="rec-account-label">${typeInit === "income" ? "Cuenta destino" : "Cuenta origen"}</span><select class="input" name="accountId" aria-label="${typeInit === "income" ? "Cuenta destino recurrente" : "Cuenta origen recurrente"}">
        <option value="">Elige…</option>${accountOptions(data, accountInit)}</select></label>
      <div id="rec-dest-wrap">${field("Cuenta destino", `<select class="input" name="toAccountId" aria-label="Cuenta destino recurrente">
        <option value="">${r?.goalId ? "Meta (sin cuenta)" : "Ninguna"}</option>
        ${r?.goalId ? "" : `<option value="third" ${String(destInit) === "third" ? "selected" : ""}>Tercero</option>`}
        ${accountOptions(data, destInit, false)}</select>`)}</div>
      ${field("Categoría", `<select class="input" name="categoryId" aria-label="Categoría recurrente">
        <option value="">Sin categoría</option>
        ${data.categories.map((c) => `<option value="${c.id}" ${String(r?.categoryId ?? draft?.categoryId ?? "") === String(c.id) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`)}
      <div class="cols2">
        ${field("Cada cuántos días", `<select class="input" name="everyDays" aria-label="Frecuencia">
          ${[[7, "Semanal (7)"], [8, "Cada 8 días"], [15, "Quincenal (15)"], [30, "Mensual (30)"], [60, "Cada 2 meses (60)"], [365, "Anual (365)"]]
            .map(([v, l]) => `<option value="${v}" ${String(r?.everyDays ?? draft?.everyDays ?? 30) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
        ${field("Próxima fecha", `<input class="input" type="date" name="nextDate" aria-label="Próxima fecha" value="${r?.nextDate ?? draft?.nextDate ?? data.today}">`)}
      </div>
      <label class="check" style="background:transparent;padding:0"><input type="checkbox" name="active" ${r ? (r.active ? "checked" : "") : (!draft || draft.active ? "checked" : "")}> Activo</label>
      ${field("Nota", `<input class="input" name="note" aria-label="Nota recurrente" maxlength="200" placeholder="Opcional" value="${esc(r?.note ?? draft?.note ?? "")}">`)}
      <p id="rec-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar</button>
    </form>`);
  const form = $("#recurrent-form");
  const srcInit = data.accounts.find((a) => a.id === accountInit);
  const dstInit = data.accounts.find((a) => a.id === r?.toAccountId);
  let commissionTouched = Boolean(r) &&
    (r.commissionCents || 0) !== suggestedCommission(r.type, r.amountCents, srcInit, dstInit);
  const updateRecurrent = () => {
    const fd0 = new FormData(form);
    const t0 = fd0.get("type");
    const label = $("#rec-account-label");
    if (label) label.textContent = t0 === "income" ? "Cuenta destino" : "Cuenta origen";
    form.elements.accountId.setAttribute("aria-label", t0 === "income" ? "Cuenta destino recurrente" : "Cuenta origen recurrente");
    if (t0 === "income" && !form.elements.accountId.value && cashAcc) form.elements.accountId.value = String(cashAcc.id);
    const fd = new FormData(form);
    const t = fd.get("type");
    const amountCents = toCents(fd.get("amount"));
    const src = data.accounts.find((a) => a.id === Number(fd.get("accountId")));
    const destRaw = fd.get("toAccountId");
    const isThird = t === "transfer" && destRaw === "third" && !r?.goalId;
    const dst = data.accounts.find((a) => a.id === Number(destRaw));
    const applies = commissionApplies(t);
    $("#rec-commission-wrap").classList.toggle("hidden", !applies);
    $("#rec-dest-wrap").classList.toggle("hidden", !["transfer", "card_payment"].includes(t));
    if (applies && !commissionTouched) {
      const suggested = suggestedCommission(t, amountCents, src, dst);
      form.elements.commission.value = suggested > 0 ? toInput(suggested) : "";
    }
    const commissionCents = applies ? toCents(form.elements.commission.value) : 0;
    $("#rec-commission-note").innerHTML = applies && amountCents > 0 && (commissionCents > 0 || isThird)
      ? `<p class="note-box">Salen <b>${fmt(amountCents + commissionCents)}</b>${src ? ` de ${esc(src.name)}` : ""} (${fmt(amountCents)} + ${fmt(commissionCents)} comisión)${dst ? ` · entra ${fmt(amountCents)} a ${esc(dst.name)}` : isThird ? ` · entra ${fmt(amountCents)} a Tercero` : ""}</p>`
      : "";
  };
  form.addEventListener("input", (e) => {
    if (e.target.name === "commission") commissionTouched = true;
    updateRecurrent();
    if (!r) {
      const fd = new FormData(form);
      try {
        if (String(fd.get("name") || "").trim() || fd.get("amount")) {
          localStorage.setItem(draftKey, JSON.stringify(Object.fromEntries(fd.entries())));
        } else localStorage.removeItem(draftKey);
      } catch { /* sin almacenamiento: el formulario sigue */ }
    }
  });
  updateRecurrent();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const err = (msg) => {
      const el = $("#rec-error");
      el.textContent = msg;
      el.classList.remove("hidden");
    };
    if (!String(fd.get("name")).trim()) return err("Ponle un nombre.");
    if (toCents(fd.get("amount")) <= 0) return err("Pon un monto mayor que cero.");
    if (fd.get("type") === "income") {
      if (!fd.get("accountId") && cashAcc) form.elements.accountId.value = String(cashAcc.id);
      if (!form.elements.accountId.value) return err("Elige la cuenta destino donde entra.");
    } else if (!fd.get("accountId")) return err("Elige la cuenta origen.");
    const destRaw = fd.get("toAccountId");
    if (["transfer", "card_payment"].includes(fd.get("type")) && destRaw && destRaw !== "third" &&
        String(fd.get("accountId")) === String(destRaw)) {
      return err("Origen y destino son la misma cuenta. Elige otra destino.");
    }
    const isThird = fd.get("type") === "transfer" && destRaw === "third" && !r?.goalId;
    if (fd.get("type") === "card_payment" && (!destRaw || destRaw === "third")) {
      return err("Elige la tarjeta que pagas.");
    }
    if (fd.get("type") === "transfer" && !destRaw && !r?.goalId) {
      return err("Elige la cuenta destino o Tercero.");
    }
    try {
      saveRecurrent({
        id: r?.id, name: String(fd.get("name")).trim(), type: fd.get("type"),
        amountCents: toCents(fd.get("amount")),
        commissionCents: commissionApplies(fd.get("type")) ? toCents(fd.get("commission")) : 0,
        accountId: form.elements.accountId.value ? Number(form.elements.accountId.value) : null,
        toAccountId: destRaw && destRaw !== "third" && ["transfer", "card_payment"].includes(fd.get("type"))
          ? Number(destRaw) : null,
        thirdParty: isThird ? 1 : 0,
        categoryId: fd.get("categoryId") ? Number(fd.get("categoryId")) : null,
        debtId: r?.debtId ?? null, goalId: r?.goalId ?? null,
        everyDays: Number(fd.get("everyDays")) || 30, nextDate: fd.get("nextDate"),
        stepCents: toCents(fd.get("step")), active: fd.get("active") ? 1 : 0,
        note: String(fd.get("note") || "").trim(),
      });
    } catch (ex) { return err(ex.message); }
    try { localStorage.removeItem(draftKey); } catch { /* nada */ }
    sheetHtml = "";
    announceChange({ count: 1, unit: "cambio", done: "Recurrente guardado.", undo: true, doneKey: "recurrente" });
    render();
  });
}

function openDebtForm(debt) {
  const d = debt;
  const settled = d?.status === "settled";
  openSheet(d ? `Editar ${d.name}` : "Nuevo préstamo/deuda", "loan", `
    <form id="debt-form" class="form" method="post" onsubmit="return false" novalidate>
      ${field("Nombre", `<input class="input" name="name" aria-label="Nombre de la deuda" maxlength="60" placeholder="Ej. préstamo tío" value="${esc(d?.name ?? "")}">`)}
      ${field("Acreedor", `<input class="input" name="creditor" aria-label="Acreedor" maxlength="60" placeholder="Ej. tío" value="${esc(d?.creditor ?? "")}">`)}
      ${field("Estado", `<select class="input" name="status" id="debt-status" aria-label="Estado del préstamo">
        <option value="active" ${!settled ? "selected" : ""}>Activo · todavía debo</option>
        <option value="settled" ${settled ? "selected" : ""}>Ya saldado · histórico</option></select>`)}
      <div id="debt-active-wrap" class="${settled ? "hidden" : ""}">
        ${field("Monto que debes hoy", `<input class="input" name="opening" aria-label="Monto de la deuda" inputmode="decimal" placeholder="0.00" value="${d && !settled ? moneyValue(d.balanceCents) : ""}">`)}
      </div>
      <div id="debt-settled-wrap" class="${settled ? "" : "hidden"}">
        <p class="note-box">Histórico: no pide cuenta y no descuenta tus saldos de hoy. Saldo queda en RD$0.</p>
        <div class="cols2">
          ${field("Deuda original", `<input class="input" name="original" aria-label="Deuda original" inputmode="decimal" placeholder="0.00" value="${d?.originalCents ? moneyValue(d.originalCents) : ""}">`)}
          ${field("Total pagado / reconocido", `<input class="input" name="historicalPaid" aria-label="Total pagado o reconocido" inputmode="decimal" placeholder="0.00" value="${d?.historicalPaidCents ? moneyValue(d.historicalPaidCents) : ""}">`)}
        </div>
        <p class="small bold" id="debt-diff"></p>
        <div class="cols2">
          ${field("Fecha de cierre", `<input class="input" type="date" name="closedDate" aria-label="Fecha de cierre" value="${esc(d?.closedDate ?? "")}">`)}
          ${field("Forma histórica", `<select class="input" name="historicalMethod" aria-label="Forma histórica">
            ${["Efectivo mensual","Efectivo","Transferencia","Otro"].map((x)=>`<option ${d?.historicalMethod===x?"selected":""}>${x}</option>`).join("")}</select>`)}
        </div>
      </div>
      ${field("Nota (opcional)", `<input class="input" name="note" aria-label="Nota de la deuda" maxlength="300" placeholder="Ej. diferencia por sueldo/doble sueldo no pagado" value="${esc(d?.note ?? "")}">`)}
      <p id="debt-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar</button>
    </form>`);
  const form = $("#debt-form");
  const syncDebtForm = () => {
    const isSettled = form.elements.status.value === "settled";
    $("#debt-active-wrap").classList.toggle("hidden", isSettled);
    $("#debt-settled-wrap").classList.toggle("hidden", !isSettled);
    const diff = toCents(form.elements.historicalPaid.value) - toCents(form.elements.original.value);
    $("#debt-diff").textContent = diff ? `Diferencia / compensación: ${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))}` : "";
  };
  form.addEventListener("input", syncDebtForm); syncDebtForm();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const err = (msg) => { const el = $("#debt-error"); el.textContent = msg; el.classList.remove("hidden"); };
    if (!String(fd.get("name")).trim()) return err("Ponle un nombre.");
    const status = fd.get("status");
    if (status === "settled" && toCents(fd.get("original")) <= 0) return err("Pon la deuda original.");
    saveDebt({
      id: d?.id, name: String(fd.get("name")).trim(), creditor: String(fd.get("creditor") || "").trim(),
      status, openingCents: status === "settled" ? 0 : toCents(fd.get("opening")),
      originalCents: toCents(fd.get("original")), historicalPaidCents: toCents(fd.get("historicalPaid")),
      closedDate: String(fd.get("closedDate") || ""), historicalMethod: String(fd.get("historicalMethod") || ""),
      currency: "DOP", note: String(fd.get("note") || "").trim(),
    });
    sheetHtml = "";
    announceChange({ count: 1, unit: "cambio", done: status === "settled" ? "Préstamo saldado guardado." : "Préstamo guardado.", doneKey: "prestamo", undo: true });
    render();
  });
}

function openGoalForm(goal) {
  const data = deriveState(month);
  const g = goal;
  openSheet(g ? `Editar ${g.name}` : "Nueva meta", "target", `
    <form id="goal-form" class="form" method="post" onsubmit="return false" novalidate>
      ${field("Nombre", `<input class="input" name="name" aria-label="Nombre de la meta" maxlength="60" placeholder="Ej. Viaje" value="${esc(g?.name ?? "")}">`)}
      <div class="cols2">
        ${field("Meta total", `<input class="input" name="target" aria-label="Meta total" inputmode="decimal" placeholder="0.00" value="${g ? moneyValue(g.targetCents) : ""}">`)}
        ${field("Ya acumulado", `<input class="input" name="current" aria-label="Ya acumulado" inputmode="decimal" placeholder="0.00" value="${g ? moneyValue(g.currentCents) : ""}">`)}
      </div>
      ${field("Aporte mensual", `<input class="input" name="monthly" aria-label="Aporte mensual" inputmode="decimal" placeholder="0.00" value="${g ? moneyValue(g.monthlyCents) : ""}">`)}
      ${field("Cuenta vinculada", `<select class="input" name="accountId" aria-label="Cuenta vinculada">
        <option value="">Ninguna</option>${accountOptions(data, g?.accountId)}</select>`)}
      <label class="check"><input type="checkbox" name="countExisting" ${!g || g.accountId == null || (g.baseCents ?? 0) <= 0 ? "checked" : ""}> <span>Contar el saldo que ya tiene la cuenta</span></label>
      ${field("Nota", `<input class="input" name="note" aria-label="Nota de la meta" maxlength="200" placeholder="Opcional" value="${esc(g?.note ?? "")}">`)}
      <p id="goal-error" role="alert" class="small bold red hidden"></p>
      <button type="submit" class="btn-gold">Guardar</button>
    </form>`);
  $("#goal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (!String(fd.get("name")).trim()) {
      const el = $("#goal-error");
      el.textContent = "Ponle un nombre.";
      el.classList.remove("hidden");
      return;
    }
    saveGoal({
      id: g?.id, name: String(fd.get("name")).trim(), targetCents: toCents(fd.get("target")),
      currentCents: toCents(fd.get("current")), monthlyCents: toCents(fd.get("monthly")),
      accountId: fd.get("accountId") ? Number(fd.get("accountId")) : null,
      countExisting: fd.get("accountId") ? !!fd.get("countExisting") : undefined,
      note: String(fd.get("note") || "").trim(), color: g?.color ?? "#f6c6d8",
    });
    sheetHtml = "";
    announceChange({ count: 1, unit: "cambio", done: "Meta guardada.", undo: true, doneKey: "meta" });
    render();
  });
}

/* ---------- Hechizo lector: vista previa editable ---------- */
let hechizo = null; // {preview, rows, accountId, asHistory, sourceKind, file, error, busy}
function openHechizo() {
  hechizo = { preview: null, rows: [], accountId: "", asHistory: false, sourceKind: "pdf", file: null, error: "", busy: "", showPassword: false, pdfPassword: "", pdfPasswordTimer: 0, pdfReading: false, pdfPasswordPending: false };
  renderHechizo();
}

function hechizoSelector(el) {
  if (!el || !el.closest?.(".sheet")) return "";
  if (el.id) return `#${el.id}`;
  if (el.dataset?.hz) return `[data-hz="${el.dataset.hz}"][data-i="${el.dataset.i}"]`;
  if (el.dataset?.afi) return `[data-afi="${el.dataset.afi}"]`;
  if (el.dataset?.action) return `[data-action="${el.dataset.action}"]${el.dataset.i != null ? `[data-i="${el.dataset.i}"]` : ""}`;
  return "";
}
function captureHechizoView(el) {
  const sheet = document.querySelector(".sheet");
  if (!sheet || !el) return null;
  const active = document.activeElement;
  const focusEl = active && active !== document.body && active.closest?.(".sheet") ? active : null;
  const pending = hechizo?.pendingFocusSelector && Date.now() - (hechizo.pendingFocusAt || 0) < 1500
    ? hechizo.pendingFocusSelector : "";
  if (hechizo) { hechizo.pendingFocusSelector = ""; hechizo.pendingFocusAt = 0; }
  return {
    selector: hechizoSelector(el),
    focusSelector: hechizoSelector(focusEl) || pending,
    scrollTop: sheet.scrollTop,
    rowsScrollTop: document.querySelector(".import-rows")?.scrollTop || 0,
    windowY: window.scrollY,
    anchorTop: el.getBoundingClientRect().top,
    selectionStart: focusEl && "selectionStart" in focusEl ? focusEl.selectionStart : null,
    selectionEnd: focusEl && "selectionEnd" in focusEl ? focusEl.selectionEnd : null,
  };
}
function restoreHechizoView(view) {
  if (!view) return;
  const sheet = document.querySelector(".sheet");
  if (!sheet) return;
  sheet.scrollTop = view.scrollTop;
  const rows = document.querySelector(".import-rows");
  if (rows) rows.scrollTop = view.rowsScrollTop || 0;
  window.scrollTo(0, view.windowY);
  const anchor = view.selector ? document.querySelector(view.selector) : null;
  if (anchor) {
    // El aviso de ya registrados y los campos que aparecen/desaparecen
    // cambian la altura: se ancla el control tocado en el mismo sitio.
    // La lista de filas tiene su propio scroll dentro de la hoja.
    const delta = anchor.getBoundingClientRect().top - view.anchorTop;
    if (delta) {
      if (rows && rows.contains(anchor)) rows.scrollTop += delta;
      else sheet.scrollTop += delta;
    }
  }
  const focusEl = view.focusSelector ? document.querySelector(view.focusSelector) : null;
  if (focusEl) {
    focusEl.focus({ preventScroll: true });
    if (view.selectionStart != null && "setSelectionRange" in focusEl) {
      try { focusEl.setSelectionRange(view.selectionStart, view.selectionEnd); } catch { /* campo sin selección */ }
    }
  }
}
function renderHechizo(view = null) {
  const data = deriveState(month);
  const h = hechizo;
  if (!h) return;
  let inner = "";
  if (!h.preview) {
    inner = `<div class="form">
      ${h.file ? `<p class="note-box">${icon(h.file.type === "application/pdf" ? "pdf" : "upload", 20)} ${esc(h.file.name)} · ${(h.file.size / 1024).toFixed(0)} KB</p>` : ""}
      <input type="file" id="hz-pdf" accept=".pdf,application/pdf" class="hidden" aria-label="Elegir PDF del estado de cuenta">
      <input type="file" id="hz-image" accept="image/*,.heic,.heif" class="hidden" aria-label="Elegir foto o captura">
      <input type="file" id="hz-camera" accept="image/*" capture="environment" class="hidden" aria-label="Tomar foto con la cámara">
      <button type="button" class="btn-gold" data-action="hz-pick-image" ${h.busy ? "disabled" : ""}>${h.busy && h.sourceKind === "image" ? esc(h.busy) : `${icon("upload", 20)} Foto o captura`}</button>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem">
        <button type="button" class="btn-soft" data-action="hz-pick-camera" ${h.busy ? "disabled" : ""}>Cámara</button>
        <button type="button" class="btn-soft" data-action="hz-pick-pdf" ${h.busy ? "disabled" : ""}>${h.busy && h.sourceKind === "pdf" ? esc(h.busy) : `${icon("pdf", 20)} PDF`}</button>
      </div>
      ${h.file && h.file.type === "application/pdf" && !h.busy ? `<button type="button" class="btn-soft" data-action="hz-read-pdf">Leer este PDF</button>` : ""}
      ${h.showPassword
        ? field("Clave del PDF (no se guarda)", `<input class="input" type="password" id="hz-password" aria-label="Clave del PDF" autocomplete="off" placeholder="••••••" value="${esc(h.pdfPassword || "")}">`)
        : `<button type="button" class="bold" style="border:0;background:transparent;color:var(--petrol);text-decoration:underline;justify-self:start" data-action="hz-show-password">¿Tu PDF tiene clave?</button>`}
      ${h.error ? `<p role="alert" class="error-box">${esc(h.error)}</p>
        <button type="button" class="btn-soft" data-action="hz-manual">Llenar a mano</button>
        <button type="button" class="btn-soft" data-action="hz-manual-afi">AFI a mano</button>` : ""}
      <p class="tiny dim">El archivo se lee en tu teléfono y no se guarda. Revisas todo antes de guardar.</p>
    </div>`;
  } else {
    const p = h.preview;
    const selectedAccount = data.accounts.find((a) => a.id === Number(h.accountId));
    const currencyMismatch = h.rows.some((r) => r.include && selectedAccount && r.currency !== selectedAccount.currency);
    const includedCount = h.rows.filter((r) => r.include).length;
    const invalidIncluded = h.rows.some((r) => r.include &&
      ((r.reviewReasons?.length && !r.reviewed) ||
        (r.type === "reversal" && (r.commissionReversedCents || 0) > r.amountCents) ||
        !String(r.concept || "").trim() || r.amountCents <= 0 || !isValidDate(r.date) ||
        (["transfer", "card_payment"].includes(r.type) && r.direction === "debit" &&
          r.toAccountId != null && r.toAccountId === Number(h.accountId))));
    const signedSum = h.rows.filter((r) => r.currency === p.currency)
      .reduce((s, r) => s + (p.statementKind === "credit_card"
        ? (r.direction === "debit" ? r.amountCents + r.commissionCents : -r.amountCents)
        : (r.direction === "credit" ? r.amountCents : -(r.amountCents + r.commissionCents))), 0);
    const balanceOk = p.openingCents == null || p.closingCents == null ||
      Math.abs(p.openingCents + signedSum - p.closingCents) <= 1;
    const docLabel = { statement: "Estado", receipt: "Recibo", transfer: "Transferencia", payment: "Pago", other: "Imagen" }[p.documentKind] || "Estado";
    if (p.afi) {
      const a = p.afi;
      const delta = selectedAccount && a.balanceCents != null ? a.balanceCents - selectedAccount.balanceCents : null;
      const quotaText = a.quotaValueMicro ? (a.quotaValueMicro / 1e6).toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 }) : "";
      const unitsText = a.unitsMicro ? (a.unitsMicro / 1e6).toFixed(6) : "";
      inner = `<div class="form">
        <p><b>AFI</b>${a.date ? ` · ${dateLabel(a.date)} ${a.date.slice(0, 4)}` : ""}${quotaText ? ` · cuota ${quotaText}` : ""}${unitsText ? ` · ${unitsText} cuotas` : ""}${a.balanceCents != null ? ` · ${fmt(a.balanceCents)}` : ""}</p>
        ${delta != null && delta !== 0 ? `<p class="ok-box">Ganancia ${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))} desde ${fmt(selectedAccount.balanceCents)}</p>` : delta === 0 ? `<p class="ok-box">Ya actualizado ✓</p>` : ""}
        ${p.warning ? `<p role="alert" class="warn-box">${esc(p.warning)}</p>` : ""}
        ${field("Cuenta", `<select class="input" id="hz-account" aria-label="Cuenta AFI">
          <option value="">Elige la cuenta…</option>
          ${data.accounts.map((x) => `<option value="${x.id}" ${String(h.accountId) === String(x.id) ? "selected" : ""}>${esc(x.name)}${x.last4 ? ` ···${esc(x.last4)}` : ""} · ${x.currency === "USD" ? "US$" : "RD$"}</option>`).join("")}</select>`)}
        <div class="grid2">
          ${field("Fecha", `<input class="input" type="date" data-afi="date" value="${a.date || ""}">`)}
          ${field("Valor cuota", `<input class="input" data-afi="quota" inputmode="decimal" placeholder="1,776.455487" value="${quotaText}">`)}
          ${field("Cuotas", `<input class="input" data-afi="units" inputmode="decimal" placeholder="1.132959" value="${unitsText}">`)}
          ${field("Saldo", `<input class="input" data-afi="balance" inputmode="decimal" placeholder="0.00" value="${a.balanceCents != null ? moneyValue(a.balanceCents) : ""}">`)}
        </div>
        <button type="button" class="btn-gold" data-action="hz-confirm-afi" ${!h.accountId || !a.complete ? "disabled" : ""}>Actualizar AFI</button>
        ${h.error ? `<p role="alert" class="warn-box">${esc(h.error)}</p>` : ""}
        <button type="button" class="btn-soft" data-action="hz-reset">Leer otro</button>
      </div>`;
      openSheet("Hechizo lector", "wand", inner);
      restoreHechizoView(view);
      return;
    }
    inner = `<div class="form">
      <div class="small">
        <p><b>${esc(p.bank || docLabel)}</b>${p.bank && p.documentKind !== "statement" ? ` · ${docLabel}` : ""}${p.statementKind === "credit_card" ? " · Tarjeta de crédito" : ""}${p.accountLast4 ? ` ···${esc(p.accountLast4)}` : ""} · ${p.currency === "USD" ? "US$" : "RD$"}${p.periodStart ? ` · ${dateLabel(p.periodStart)} ${p.periodStart.slice(0, 4)} a ${dateLabel(p.periodEnd)} ${p.periodEnd.slice(0, 4)}` : ""}</p>
        ${(p.openingCents != null && p.closingCents != null) ? `<p class="dim" style="margin-top:.25rem">Saldo ${fmt(p.openingCents, p.currency)} → ${fmt(p.closingCents, p.currency)}${balanceOk ? " ✓ cuadra" : ""}</p>` : (p.closingCents != null || p.availableCents != null || p.minimumPaymentCents != null || p.totalPaymentCents != null) ? `<p class="dim" style="margin-top:.25rem">${p.closingCents != null ? `${p.statementKind === "credit_card" ? "deuda" : "saldo"} ${fmt(p.closingCents, p.currency)}` : ""}${p.availableCents != null ? ` · disp. ${fmt(p.availableCents, p.currency)}` : ""}${p.minimumPaymentCents != null ? ` · pago mínimo ${fmt(p.minimumPaymentCents, p.currency)}` : ""}${p.totalPaymentCents != null ? ` · pago total ${fmt(p.totalPaymentCents, p.currency)}` : ""}</p>` : ""}
      </div>
      ${field("Cuenta", `<select class="input" id="hz-account" aria-label="Cuenta del movimiento">
        <option value="">Elige la cuenta…</option>
        ${data.accounts.map((a) => `<option value="${a.id}" ${String(h.accountId) === String(a.id) ? "selected" : ""}>${esc(a.name)}${a.last4 ? ` ···${esc(a.last4)}` : ""} · ${a.currency === "USD" ? "US$" : "RD$"}</option>`).join("")}</select>`)}
      <label class="check"><input type="checkbox" id="hz-history" aria-label="Guardar como historial sin mover saldos" ${h.asHistory ? "checked" : ""}>
        <span><b>Historial</b> (no mueve saldos)</span></label>
      ${!h.asHistory && p.periodEnd && p.periodEnd < data.today ? `<p role="alert" class="warn-box">Estado pasado sin Historial: aplicaría movimientos viejos a saldos de hoy. Marca Historial o confirma abajo.</p><label class="check"><input type="checkbox" id="hz-apply-old" ${h.applyOldConfirmed?"checked":""}> Confirmo aplicar a saldos de hoy</label>` : ""}
      ${p.warning ? `<p role="alert" class="warn-box">${esc(p.warning)}</p>` : ""}
      ${currencyMismatch ? `<p role="alert" class="error-box">Filas en otra moneda que ${esc(selectedAccount?.name || "")}.</p>` : ""}
      ${!balanceOk && !p.warning.includes("No cuadra") ? `<p role="alert" class="warn-box">No cuadra: ${fmt((p.openingCents ?? 0) + signedSum, p.currency)} ≠ ${fmt(p.closingCents ?? 0, p.currency)}.</p>` : ""}
      ${h.rows.some((r) => r.matchMovementId && r.include) ? `<p class="ok-box">${h.rows.filter((r) => r.matchMovementId && r.include).length} ya registrado${h.rows.filter((r) => r.matchMovementId && r.include).length === 1 ? "" : "s"} · si cambias algo, sustituye el mismo movimiento</p>` : ""}
      <div class="import-rows">
        ${h.rows.map((r, i) => `<div class="import-row ${r.matchMovementId ? "matched" : ""}">
          <div class="top">
            <input type="checkbox" data-hz="include" data-i="${i}" ${r.include ? "checked" : ""} aria-label="Incluir ${esc(r.concept || "movimiento")}">
            <span class="concept-wrap">
              <label class="tiny dim">Concepto</label>
              <input class="concept" data-hz="concept" data-i="${i}" aria-label="Concepto del movimiento" placeholder="Ej. compra, pago, aporte" value="${esc(r.concept)}">
            </span>
            <button type="button" class="icon-btn soft" aria-label="Quitar fila" data-action="hz-remove-row" data-i="${i}">${icon("x", 14)}</button>
          </div>
          <div class="amount-row">
            <span class="small dim">${r.direction === "credit" ? "entra" : "sale"} · ${TYPE_LABEL[r.type]}${r.matchLabel ? ` · ${esc(r.matchLabel)}` : ""}</span>
            <label class="amount-wrap"><span class="tiny dim">Monto</span>
            <input class="amount" data-hz="amount" data-i="${i}" aria-label="Monto del movimiento" inputmode="decimal" placeholder="0.00" value="${r.amountCents ? toInput(r.amountCents) : ""}"></label>
          </div>
          ${!r.categoryId ? `<span class="small" style="display:block;color:#991b1b;margin-top:.35rem"><b>Sin categoría:</b> elige una o déjala así a propósito.</span>` : `<span class="tiny dim" style="display:block;margin-top:.35rem">Categoría por ${esc(r.categorySource||"concepto")}${r.destinationSource?` · Destino: ${esc(r.destinationSource)}`:""}</span>`}
          ${r.reviewReasons?.length ? `<span class="small" style="display:block;color:#991b1b;margin-top:.35rem"><b>Revisar:</b> ${esc(r.reviewReasons.join(", "))}</span>
          <label class="check" style="margin-top:.35rem"><input type="checkbox" data-hz="reviewed" data-i="${i}" ${r.reviewed ? "checked" : ""} aria-label="Confirmo que revisé esta fila"><span>Confirmo que lo revisé</span></label>` : ""}
          <div class="grid2">
            <input class="input" type="date" data-hz="date" data-i="${i}" aria-label="Fecha del movimiento" value="${r.date}">
            <select class="input" data-hz="type" data-i="${i}" aria-label="Tipo del movimiento">
              ${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${r.type === k ? "selected" : ""}>${v}</option>`).join("")}</select>
            <select class="input" data-hz="categoryId" data-i="${i}" aria-label="Categoría del movimiento">
              <option value="">Sin categoría</option>
              ${data.categories.filter((c) => !categoryKindForType(r.type) || c.kind === categoryKindForType(r.type)).map((c) => `<option value="${c.id}" ${String(r.categoryId ?? "") === String(c.id) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
            ${r.type === "reversal" ? `<label class="tiny dim">Comisión revertida<input class="input" data-hz="commissionReversed" data-i="${i}" aria-label="Comisión revertida incluida en el monto" inputmode="decimal" placeholder="0.00" value="${r.commissionReversedCents ? moneyValue(r.commissionReversedCents) : ""}"></label>` : ""}
            ${!selectedAccount || r.currency !== selectedAccount.currency ? `<select class="input" data-hz="currency" data-i="${i}" aria-label="Moneda del movimiento">
              <option value="DOP" ${r.currency === "DOP" ? "selected" : ""}>RD$</option>
              <option value="USD" ${r.currency === "USD" ? "selected" : ""}>US$</option></select>` : ""}
            ${["transfer", "card_payment", "loan_payment"].includes(r.type) ? `<input class="input" data-hz="commission" data-i="${i}" aria-label="Comisión del movimiento" inputmode="decimal" placeholder="0.00" value="${r.commissionCents ? moneyValue(r.commissionCents) : ""}">` : ""}
          </div>
          ${["transfer", "card_payment", "loan_payment"].includes(r.type) && r.direction === "debit" ? `<p class="small dim" style="margin-top:.5rem">Salen ${fmt(r.amountCents + r.commissionCents, r.currency)}${r.commissionCents ? ` (${fmt(r.amountCents, r.currency)} + ${fmt(r.commissionCents, r.currency)} comisión${r.commissionSource === "documento" ? " del documento" : " según banco"})` : " · sin comisión"}${r.reference ? ` · ref. ${esc(r.reference)}` : ""}</p>` : ""}
          ${r.type === "reversal" ? `<div style="margin-top:.5rem">
            <label class="tiny dim">Original</label>
            <select class="input" data-hz="linkedMovementId" data-i="${i}" aria-label="Movimiento original del reverso">
              <option value="">Sin original en la app</option>
              ${data.movements.filter((m) => !["reversal", "cashback_pending"].includes(m.type) && m.currency === r.currency).slice(0, 200).map((m) =>
                `<option value="${m.id}" ${String(r.linkedMovementId ?? r.originalMovementId ?? "") === String(m.id) ? "selected" : ""}>${dateLabel(m.date)} · ${esc(m.concept || TYPE_LABEL[m.type])} · ${fmt(m.amountCents, m.currency)}</option>`).join("")}
            </select>
            <p class="small dim" style="margin-top:.25rem">${r.direction === "credit" ? "Vuelve" : "Sale"} ${fmt(r.amountCents, r.currency)}${r.commissionReversedCents ? ` · comisión ${fmt(r.commissionReversedCents, r.currency)} incluida` : ""}${r.originalReference ? ` · ref. original ${esc(r.originalReference)}` : r.reference ? ` · ref. ${esc(r.reference)}` : ""}</p>
          </div>` : ""}
          ${r.grossCents != null ? `<p class="small dim" style="margin-top:.5rem">Bruto ${fmt(r.grossCents, r.currency)} − DGII ${fmt(r.withholdingCents || 0, r.currency)} = neto ${fmt(r.amountCents, r.currency)}</p>` : ""}
          ${["transfer", "card_payment"].includes(r.type) && r.direction === "debit" ? `<div style="margin-top:.5rem">
            <select class="input" data-hz="toAccountId" data-i="${i}" aria-label="Cuenta destino">
              <option value="">${r.type === "transfer" ? "Tercero" : "Elige la tarjeta…"}</option>
              ${data.accounts.filter((a) => a.id !== Number(h.accountId)).map((a) =>
                `<option value="${a.id}" ${String(r.toAccountId ?? "") === String(a.id) ? "selected" : ""}>→ ${esc(a.name)}${a.last4 ? ` ···${esc(a.last4)}` : ""}</option>`).join("")}
            </select></div>` : ""}
          ${r.balanceAfterCents != null ? `<p class="small dim" style="margin-top:.5rem">Saldo tras movimiento: ${fmt(r.balanceAfterCents, r.currency)}</p>` : ""}
        </div>`).join("")}
      </div>
      <button type="button" class="btn-soft" data-action="hz-add-row">${icon("plus", 16)} Añadir fila</button>
      <button type="button" class="btn-gold" data-action="hz-confirm"
        ${!h.accountId || currencyMismatch || includedCount === 0 || invalidIncluded || (!h.asHistory && p.periodEnd && p.periodEnd < data.today && !h.applyOldConfirmed) ? "disabled" : ""}>
        Guardar ${includedCount} movimiento${includedCount === 1 ? "" : "s"}</button>
      ${h.error ? `<p role="alert" class="warn-box">${esc(h.error)}</p>` : ""}
      ${!h.accountId ? `<p class="small dim">Elige la cuenta.</p>` : ""}
      ${invalidIncluded ? `<p class="small dim">${h.rows.some((r) => r.include && r.reviewReasons?.length && !r.reviewed) ? "Revisa y confirma las filas marcadas." : h.rows.some((r) => r.include && !String(r.concept || "").trim()) ? "Falta el concepto." : h.rows.some((r) => r.include && r.amountCents <= 0) ? "Falta el monto." : h.rows.some((r) => r.include && !isValidDate(r.date)) ? "Falta la fecha." : "Revisa el destino."}</p>` : ""}
      <button type="button" class="btn-soft" data-action="hz-reset">Leer otro</button>
    </div>`;
  }
  openSheet("Hechizo lector", "wand", inner);
  restoreHechizoView(view);
}
function applyHechizoPreview(preview, sourceKind) {
  const data = deriveState(month);
  clearTimeout(hechizo.pdfPasswordTimer);
  hechizo.pdfPassword = "";
  hechizo.pdfPasswordPending = false;
  hechizo.sourceKind = sourceKind;
  hechizo.preview = preview;
  hechizo.rows = preview.rows;
  hechizo.accountId = preview.suggestedAccountId ? String(preview.suggestedAccountId) : "";
  hechizo.asHistory = preview.documentKind === "statement" && Boolean(preview.periodEnd) && preview.periodEnd < data.today;
  hechizo.error = "";
  hechizo.busy = "";
  renderHechizo();
}
async function hechizoReadPdf() {
  const h = hechizo;
  if (!h?.file) return;
  if (h.pdfReading) { h.pdfPasswordPending = true; return; }
  // La clave se captura antes de re-renderizar; solo vive en memoria.
  const password = ($("#hz-password")?.value ?? h.pdfPassword ?? "").trim();
  h.pdfPassword = password;
  h.pdfReading = true;
  h.pdfPasswordPending = false;
  h.sourceKind = "pdf";
  h.busy = "Leyendo tu estado…";
  h.error = "";
  renderHechizo();
  try {
    let text = await extractPdfText(h.file, password || undefined);
    if (text.replace(/\s+/g, "").length < 80) {
      h.busy = "PDF escaneado: leyendo por OCR…";
      renderHechizo();
      text = await ocrScannedPdf(h.file, password || undefined, (msg) => { h.busy = msg; });
    }
    if (text.replace(/\s+/g, "").length < 20) {
      throw new Error("No pude leer ese PDF. Prueba con una foto o captura.");
    }
    h.pdfReading = false;
    applyHechizoPreview(buildImportPreview(parseStatementText(text, "pdf"), "pdf"), "pdf");
  } catch (e) {
    h.pdfReading = false;
    h.busy = "";
    // Si escribió otra clave mientras se intentaba, se prueba esa sin
    // mostrar el error de la anterior.
    if (h.pdfPasswordPending && h.pdfPassword && h.pdfPassword !== password) {
      h.pdfPasswordPending = false;
      void hechizoReadPdf();
      return;
    }
    h.pdfPasswordPending = false;
    h.error = e.message || "No pude leer ese PDF.";
    if (/tiene clave|clave no abrió|se abre solo/i.test(h.error)) h.showPassword = true;
    renderHechizo();
    const pw = $("#hz-password");
    if (pw && h.showPassword) {
      pw.focus();
      try { pw.setSelectionRange(pw.value.length, pw.value.length); } catch { /* sin selección */ }
    }
  }
}
async function hechizoReadImage(file) {
  const h = hechizo;
  clearTimeout(h.pdfPasswordTimer);
  h.pdfPassword = "";
  h.file = file;
  h.sourceKind = "image";
  h.busy = "Leyendo tu imagen…";
  h.error = "";
  renderHechizo();
  try {
    const text = await extractImageText(file, (msg) => {
      h.busy = msg;
      const btn = $('[data-action="hz-pick-image"]');
      if (btn) btn.textContent = msg;
    });
    if (text.replace(/\s+/g, "").length < 10) {
      throw new Error("No se vio texto en esa imagen. Sube una captura nítida y completa, o el PDF del estado.");
    }
    applyHechizoPreview(buildImportPreview(parseStatementText(text, "image"), "image"), "image");
  } catch (e) {
    h.busy = "";
    h.error = e?.message || "No cargó el lector de imágenes. Revisa tu internet y reintenta; si sigue, sube el PDF.";
    renderHechizo();
  }
}
function bindHechizo() {
  const h = hechizo;
  if (!h) return;
  const sheetEl = document.querySelector(".sheet");
  if (sheetEl && !sheetEl.dataset.hzFocusBound) {
    sheetEl.dataset.hzFocusBound = "1";
    // Al tabular o tocar otro campo, el cambio del campo anterior
    // redibuja la hoja: se recuerda a dónde iba el foco.
    sheetEl.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const focusables = [...sheetEl.querySelectorAll("input:not([type=file]):not([disabled]), select:not([disabled]), button:not([disabled]), textarea:not([disabled])")]
        .filter((x) => x.offsetParent !== null);
      const idx = focusables.indexOf(document.activeElement);
      const target = focusables[idx + (e.shiftKey ? -1 : 1)];
      if (target) { h.pendingFocusSelector = hechizoSelector(target); h.pendingFocusAt = Date.now(); }
    }, true);
    sheetEl.addEventListener("pointerdown", (e) => {
      const target = e.target.closest?.("input:not([type=file]), select, button, textarea");
      if (target && target !== document.activeElement) {
        h.pendingFocusSelector = hechizoSelector(target);
        h.pendingFocusAt = Date.now();
      }
    }, true);
  }
  const pdfInput = $("#hz-pdf");
  const imageInput = $("#hz-image");
  const cameraInput = $("#hz-camera");
  if (pdfInput) pdfInput.addEventListener("change", () => {
    const f = pdfInput.files?.[0];
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { h.error = "PDF muy pesado (máx. 15 MB)."; renderHechizo(); return; }
    clearTimeout(h.pdfPasswordTimer);
    h.pdfPassword = "";
    h.showPassword = false;
    h.file = f;
    void hechizoReadPdf();
  });
  const pwInput = $("#hz-password");
  if (pwInput) {
    pwInput.addEventListener("input", () => {
      h.pdfPassword = pwInput.value;
      if (h.error) {
        h.error = "";
        document.querySelector(".sheet .error-box")?.remove();
      }
      clearTimeout(h.pdfPasswordTimer);
      if (!h.file || !pwInput.value.trim()) return;
      // Al escribir/pegar la clave se abre solo, sin tocar otro botón.
      h.pdfPasswordTimer = setTimeout(() => {
        if (hechizo === h && h.pdfPassword === pwInput.value) void hechizoReadPdf();
      }, 650);
    });
    pwInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      clearTimeout(h.pdfPasswordTimer);
      void hechizoReadPdf();
    });
  }
  const onImage = (input) => () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { h.error = "Imagen muy pesada (máx. 25 MB)."; renderHechizo(); return; }
    void hechizoReadImage(f);
  };
  if (imageInput) imageInput.addEventListener("change", onImage(imageInput));
  if (cameraInput) cameraInput.addEventListener("change", onImage(cameraInput));
  const accountSel = $("#hz-account");
  if (accountSel) accountSel.addEventListener("change", () => {
    const view = captureHechizoView(accountSel);
    h.accountId = accountSel.value;
    const src = visible("accounts").find((a) => a.id === Number(h.accountId));
    for (const row of h.rows) {
      if (row.commissionSource !== "documento" && !row.commissionTouched &&
          ["transfer", "card_payment", "loan_payment"].includes(row.type) && row.direction === "debit") {
        const dst = visible("accounts").find((a) => a.id === row.toAccountId);
        row.commissionCents = suggestedCommission(row.type, row.amountCents, src, dst);
        row.commissionSource = row.commissionCents > 0 ? "banco" : "";
      }
      if (row.type === "reversal" && !row.matchMovementId) {
        if (row.linkedManually) {
          const original = visible("movements").find((m) =>
            m.id === (row.linkedMovementId ?? row.originalMovementId));
          if (original && original.accountId !== Number(h.accountId) &&
              original.toAccountId !== Number(h.accountId)) {
            row.linkedManually = false;
            row.linkedMovementId = null;
            row.originalMovementId = null;
          }
        }
        refreshReversalPreviewRow(row, Number(h.accountId) || null);
      }
    }
    // Cambiar cuenta rehace emparejamientos ya registrados contra esa cuenta.
    if (h.preview && typeof buildImportPreview === "function") {
      const fresh = buildImportPreview({ ...h.preview, rows: h.rows.map((r) => ({ ...r, matchMovementId: null, alreadyRegistered: false })) });
      h.rows.forEach((row, i) => { const f = fresh.rows[i]; if (f) { row.matchMovementId = f.matchMovementId ?? null; row.alreadyRegistered = Boolean(f.alreadyRegistered); } });
    }
    renderHechizo(view);
  });
  const historyChk = $("#hz-history");
  const applyOldChk = $("#hz-apply-old"); if (applyOldChk) applyOldChk.addEventListener("change",()=>{hechizo.applyOldConfirmed=applyOldChk.checked;renderHechizo();});
  if (historyChk) historyChk.addEventListener("change", () => {
    const view = captureHechizoView(historyChk);
    h.asHistory = historyChk.checked;
    // Histórico no mueve saldos ni exige fondos: el aviso anterior de
    // "no alcanza" deja de aplicar en cuanto se marca.
    if (h.asHistory) { h.error = ""; clearFundsNotice(); }
    renderHechizo(view);
  });
  document.querySelectorAll("[data-afi]").forEach((el) => {
    el.addEventListener("change", () => {
      const view = captureHechizoView(el);
      const a = h.preview?.afi; if (!a) return;
      if (el.dataset.afi === "date") a.date = el.value;
      else if (el.dataset.afi === "quota") a.quotaValueMicro = Math.round((afiNumber(el.value) || 0) * 1e6);
      else if (el.dataset.afi === "units") a.unitsMicro = Math.round((afiNumber(el.value) || 0) * 1e6);
      else if (el.dataset.afi === "balance") a.balanceCents = el.value.trim() ? toCents(el.value) : null;
      a.complete = Boolean(a.date && a.quotaValueMicro > 0 && a.unitsMicro > 0 && a.balanceCents != null);
      h.preview.periodEnd = a.date; h.preview.closingCents = a.balanceCents;
      h.preview.fundUnitsMicro = a.unitsMicro; h.preview.quotaValueMicro = a.quotaValueMicro;
      h.preview.warning = a.complete ? "" : "Completa fecha, cuota, cuotas y saldo AFI.";
      renderHechizo(view);
    });
  });
  document.querySelectorAll("[data-hz]").forEach((el) => {
    el.addEventListener("change", () => {
      const view = captureHechizoView(el);
      const i = Number(el.dataset.i);
      const row = h.rows[i];
      if (!row) return;
      const key = el.dataset.hz;
      if (key === "include") row.include = el.checked;
      else if (key === "reviewed") row.reviewed = el.checked;
      else if (key === "concept") { row.concept = el.value; row.conceptTouched = true; }
      else if (key === "amount") {
        row.amountCents = toCents(el.value);
        if (row.type === "interest" && row.grossCents != null) {
          row.withholdingCents = Math.max(0, row.grossCents - row.amountCents);
        }
      }
      else if (key === "commission") { row.commissionCents = toCents(el.value); row.commissionTouched = true; row.commissionSource = "manual"; }
      else if (key === "commissionReversed") row.commissionReversedCents = toCents(el.value);
      else if (key === "linkedMovementId") {
        row.linkedMovementId = el.value ? Number(el.value) : null;
        row.originalMovementId = row.linkedMovementId;
        row.linkedManually = Boolean(el.value);
      }
      else if (key === "date") row.date = el.value;
      else if (key === "direction") row.direction = el.value;
      else if (key === "type") row.type = el.value;
      else if (key === "currency") row.currency = el.value;
      else if (key === "categoryId") row.categoryId = el.value ? Number(el.value) : null;
      else if (key === "toAccountId") row.toAccountId = el.value ? Number(el.value) : null;
      else if (key === "balance") row.balanceAfterCents = el.value.trim() ? toCents(el.value) : null;
      coherentRow(row);
      if (["concept", "type"].includes(key) && !row.categoryTouched && row.type !== "reversal") {
        const wanted = suggestCategoryName(row.concept, row.type, row.direction);
        const found = wanted ? visible("categories").find((c) => norm(c.name) === norm(wanted) &&
          (!categoryKindForType(row.type) || c.kind === categoryKindForType(row.type))) : null;
        row.categoryId = found?.id ?? null;
        row.categoryName = found ? found.name : "";
      }
      if (key === "categoryId") row.categoryTouched = true;
      if (["amount", "type", "toAccountId"].includes(key) && row.commissionSource !== "documento" && !row.commissionTouched &&
          ["transfer", "card_payment", "loan_payment"].includes(row.type) && row.direction === "debit") {
        const src = visible("accounts").find((a) => a.id === Number(h.accountId));
        const dst = visible("accounts").find((a) => a.id === row.toAccountId);
        row.commissionCents = suggestedCommission(row.type, row.amountCents, src, dst);
        row.commissionSource = row.commissionCents > 0 ? "banco" : "";
      }
      const cat = visible("categories").find((c) => c.id === row.categoryId);
      if (cat && categoryKindForType(row.type) && cat.kind !== categoryKindForType(row.type)) row.categoryId = null;
      if (row.type === "reversal" &&
          ["concept", "amount", "date", "type", "commissionReversed", "linkedMovementId", "currency"].includes(key)) {
        refreshReversalPreviewRow(row, Number(h.accountId) || null);
      }
      renderHechizo(view);
    });
  });
}

/* ---------- Acciones globales ---------- */
function bindDynamic(data) {
  // Cada render recrea el DOM: si la hoja del Hechizo sigue abierta hay
  // que re-enlazarla, o Historial/filas se ven marcados pero el estado
  // interno no cambia (y Guardar valida fondos como si no fuera historial).
  if (hechizo && document.querySelector("#hz-history, #hz-pdf, #hz-image")) bindHechizo();
  document.querySelectorAll("details[data-fold]").forEach((d) => {
    d.addEventListener("toggle", () => {
      foldState[d.dataset.fold] = d.open;
      try { localStorage.setItem("pocima-pliegues-v1", JSON.stringify(foldState)); } catch { /* sin almacenamiento */ }
    });
  });
  const toTop = $("#to-top");
  if (toTop) {
    const show = window.scrollY > 720;
    toTop.classList.toggle("show", show);
  }
  const loginForm = $("#login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const mode = e.submitter?.dataset.mode || "login";
      const fd = new FormData(loginForm);
      try {
        await firebaseLogin(String(fd.get("email")).trim(), String(fd.get("password")), mode === "create");
        const sessionMsg = mode === "create" ? "Cuenta creada. Sincronizado." : "Sesión iniciada. Sincronizado.";
        if (FB.error) setNotice(mode === "create" ? "Cuenta creada. Error de sincronización." : "Sesión iniciada. Error de sincronización.", "err", { retry: true });
        else if (queue.length || FB.syncing) announceChange({ count: Math.max(1, queue.length), unit: "cambio", done: sessionMsg, doneKey: "sesion" });
        else setNotice(sessionMsg);
      } catch (ex) {
        const msg = /auth\/invalid-credential|auth\/wrong-password|auth\/user-not-found/.test(ex.code || "")
          ? "Correo o contraseña incorrectos."
          : /auth\/email-already-in-use/.test(ex.code || "")
            ? "Ese correo ya tiene cuenta. Entra con tu contraseña."
            : /auth\/weak-password/.test(ex.code || "")
              ? "Contraseña muy corta: mínimo 6 caracteres."
              : ex.message || "No se pudo iniciar sesión.";
        setNotice(msg, "err");
      }
      render();
    });
  }
  const backupFile = $("#backup-file");
  if (backupFile) {
    backupFile.addEventListener("change", async () => {
      const f = backupFile.files?.[0];
      backupFile.value = "";
      if (!f) return;
      if (f.size > 8_000_000) { setNotice("Archivo muy pesado.", "err"); render(); return; }
      const text = await f.text();
      try {
        const parsed = JSON.parse(text);
        if (parsed.app !== "mis-finanzas" || !parsed.tables) throw new Error("bad");
        window.__pocimaBackupMeta = { exportedAt: parsed.exportedAt || "",
          counts: Object.fromEntries(TABLES.map((n) => [n, Array.isArray(parsed.tables[n]) ? parsed.tables[n].length : 0])) };
      } catch {
        setNotice("Ese archivo no es un respaldo de esta app.", "err");
        render();
        return;
      }
      const box = $("#backup-pending");
      if (box) {
        box.innerHTML = `<div class="warn-box" style="margin-top:.75rem">
          <p><b>${esc(f.name)}</b>${window.__pocimaBackupMeta?.exportedAt ? ` · respaldo del ${esc(String(window.__pocimaBackupMeta.exportedAt).slice(0,10))}` : ""} · ${esc(Object.entries(window.__pocimaBackupMeta?.counts || {}).map(([k,v]) => `${v} ${{accounts:"cuentas",categories:"categorías",movements:"movimientos",recurrents:"recurrentes",goals:"metas",debts:"préstamos"}[k]||k}`).join(", "))}. <b>Reemplazar</b> borra lo actual y deja el respaldo. <b>Fusionar</b> añade/actualiza sin borrar lo demás: si es viejo, su pasado vuelve junto a lo actual. Podrás deshacer.</p>
          <div style="display:flex;gap:.5rem;margin-top:.5rem;flex-wrap:wrap">
            <button type="button" class="btn-gold" id="backup-replace">Reemplazar</button>
            <button type="button" class="btn-soft" id="backup-merge">Fusionar</button>
            <button type="button" class="btn-soft" id="backup-cancel">Cancelar</button>
          </div></div>`;
        $("#backup-cancel").addEventListener("click", () => { box.innerHTML = ""; });
        const doImport = (mode) => () => {
          try {
            const res = importBackupText(text, mode);
            announceChange({ count: Math.max(1, queue.length), unit: "cambio", done: `Respaldo importado: ${res.accounts} cuentas, ${res.movements} movimientos.`, doneKey: "respaldo", undo: true });
            tab = "inicio";
          } catch (ex) {
            setNotice(ex.message, "err");
          }
          render();
        };
        $("#backup-replace").addEventListener("click", doImport("replace"));
        $("#backup-merge").addEventListener("click", doImport("merge"));
      }
    });
  }
  const monthSelect = $("#month-select"), yearSelect = $("#year-select");
  const applyMonth = () => { if (monthSelect && yearSelect) { month = `${yearSelect.value}-${String(monthSelect.value).padStart(2,"0")}`; render(); } };
  monthSelect?.addEventListener("change", applyMonth); yearSelect?.addEventListener("change", applyMonth);
  const accKind = $("#acc-kind");
  if (accKind) accKind.addEventListener("change", () => {
    $("#acc-blocked-wrap")?.classList.toggle("hidden", accKind.value !== "blocked");
    $("#acc-credit-wrap")?.classList.toggle("hidden", accKind.value !== "credit");
    $("#acc-fund-wrap")?.classList.toggle("hidden", accKind.value !== "investment");
    $("#acc-balance-wrap")?.classList.toggle("hidden", accKind.value === "credit");
  });
  const libMonth = $("#lib-month");
  if (libMonth) libMonth.addEventListener("change", () => { if (libMonth.value) { month = libMonth.value; render(); } });
  const libQuery = $("#lib-query");
  if (libQuery) libQuery.addEventListener("input", () => {
    libFilter.query = libQuery.value;
    const pos = libQuery.selectionStart;
    render();
    const again = $("#lib-query");
    if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  });
  const libType = $("#lib-type");
  if (libType) libType.addEventListener("change", () => { libFilter.type = libType.value; render(); });
  const libAccount = $("#lib-account");
  if (libAccount) libAccount.addEventListener("change", () => { libFilter.account = libAccount.value; render(); });
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const data = deriveState(month);
  try {
    switch (action) {
      case "goto":
        if (btn.dataset.flow) libFilter = { query: "", account: "all", type: `flow-${btn.dataset.flow}` };
        tab = btn.dataset.tab; sheetHtml = ""; render(); break;
      case "month": month = shiftMonth(month, Number(btn.dataset.delta)); render(); break;
      case "month-today": month = todayDO().slice(0,7); render(); break;
      case "clear-lib-filter": libFilter = { query: "", type: "all", account: "all" }; render(); break;
      case "receive-debt": openMovementForm({ type: "loan_received", debtId: Number(btn.dataset.id) }); break;
      case "dismiss-notice": finishNotice(); break;
      case "undo": { const snap = noticeActive?.undoSnapshot || undoSnapshot; finishNotice({ keepUndo: true }); doUndo(snap); break; }
      case "close-sheet":
        if (hechizo?.rows?.length && btn.dataset.confirmed !== "1") {
          btn.dataset.confirmed = "1"; btn.textContent = "¿Descartar? Toca otra vez";
          setNotice("Propuesta sin guardar: toca × otra vez para descartarla.", "warn");
          break;
        }
        hechizo = null; closeSheet(); break;
      case "install":
        if (deferredInstall) {
          const ev = deferredInstall;
          deferredInstall = null;
          await ev.prompt();
          await ev.userChoice.catch(() => null);
          render();
        }
        break;
      case "new-movement": openMovementForm({ type: btn.dataset.type || "expense" }); break;
      case "edit-movement": {
        const m = data.movements.find((x) => x.id === Number(btn.dataset.id));
        if (m) openMovementForm({ ...m });
        break;
      }
      case "movement-for-account":
        openMovementForm({ type: "expense", accountId: Number(btn.dataset.id) });
        break;
      case "pay-card": {
        const a = data.accounts.find((x) => x.id === Number(btn.dataset.id));
        openMovementForm({ type: "card_payment", toAccountId: Number(btn.dataset.id), concept: a ? `Pago ${a.name}` : "" });
        break;
      }
      case "pay-debt-historical": {
        const d = data.debts.find((x) => x.id === Number(btn.dataset.id));
        openMovementForm({ type: "loan_payment", debtId: Number(btn.dataset.id), historical: true, concept: d ? `Abono histórico ${d.name}` : "" });
        break;
      }
      case "pay-debt": {
        const d = data.debts.find((x) => x.id === Number(btn.dataset.id));
        openMovementForm({ type: "loan_payment", debtId: Number(btn.dataset.id), concept: d ? `Pago ${d.name}` : "" });
        break;
      }
      case "contribute-goal": {
        const g = data.goals.find((x) => x.id === Number(btn.dataset.id));
        openMovementForm({ type: "transfer", toAccountId: g?.accountId ?? null, goalId: Number(btn.dataset.id), concept: g ? `Aporte ${g.name}` : "" });
        break;
      }
      case "discard-draft":
        try { for (const k of Object.keys(localStorage)) if (k.startsWith("pocima-borrador")) localStorage.removeItem(k); } catch { /* nada */ }
        openMovementForm({ type: movementPreset.type || "expense" });
        break;
      case "unblock-account": { const a=tables.accounts.find(x=>x.id===Number(btn.dataset.id)&&!x._del); if(a){snapshotForUndo();a.kind="savings";a.blockedUntilDate="";markChanged("accounts",a);announceChange({count:1,unit:"cambio",done:"Cuenta disponible.",undo:true,doneKey:"cuenta"});render();} break; }
      case "new-account": openAccountForm(null); break;
      case "edit-account": openAccountForm(data.accounts.find((a) => a.id === Number(btn.dataset.id))); break;
      case "new-category": openCategoryForm(null); break;
      case "category-detail": openCategoryDetail(Number(btn.dataset.id)); break;
      case "split-internet-cel": { const r=splitInternetCelCategory(Number(btn.dataset.id)); sheetHtml=""; announceChange({count:Math.max(1,r.moved),unit:"cambio",done:"Internet y Celular separados.",doneKey:"split",undo:true}); render(); break; }
      case "reset-blank-ask": openResetBlank(); break;
      case "edit-category": openCategoryForm(data.categories.find((c) => c.id === Number(btn.dataset.id))); break;
      case "discard-recurrent-draft":
        try { for (const k of Object.keys(localStorage)) if (k.startsWith("pocima-borrador-recurrente")) localStorage.removeItem(k); } catch { /* nada */ }
        openRecurrentForm(null); break;
      case "new-recurrent": openRecurrentForm(null); break;
      case "edit-recurrent": openRecurrentForm(data.recurrents.find((r) => r.id === Number(btn.dataset.id))); break;
      case "register-recurrent": {
        const rec = data.recurrents.find((r) => r.id === Number(btn.dataset.id));
        if (rec && rec.nextDate > data.today && btn.dataset.early !== "1") {
          btn.dataset.early = "1"; btn.textContent = `¿Registrar antes del ${dateLabel(rec.nextDate)}? Toca otra vez`;
          break;
        }
        registerRecurrent(Number(btn.dataset.id), data.today, { early: btn.dataset.early === "1" });
        announceChange({ count: 1, unit: "movimiento", undo: true, doneKey: "movimiento-registrado",
          done: (c) => c === 1 ? "1 movimiento registrado." : `${c} movimientos registrados.` });
        render();
        break; }
      case "new-debt": openDebtForm(null); break;
      case "edit-debt": openDebtForm(data.debts.find((d) => d.id === Number(btn.dataset.id))); break;
      case "new-goal": openGoalForm(null); break;
      case "edit-goal": openGoalForm(data.goals.find((g) => g.id === Number(btn.dataset.id))); break;
      case "apply-cashback": {
        const total = applyCashback(btn.dataset.ids.split(",").map(Number));
        announceChange({ count: btn.dataset.ids.split(",").length, unit: "movimiento", done: `Cashback acreditado: ${fmt(total)}`, doneKey: "cashback", undo: true });
        render();
        break;
      }
      case "delete-ask": {
        const wrap = btn.closest(".del-wrap");
        if (wrap) {
          wrap.innerHTML = `<span class="del-confirm">
            <button type="button" class="del-yes" aria-label="Confirmar eliminar" data-action="delete-confirm" data-table="${btn.dataset.table}" data-id="${btn.dataset.id}">Sí</button>
            <button type="button" class="del-no" aria-label="Cancelar" data-action="delete-cancel">No</button></span>`;
        }
        break;
      }
      case "delete-cancel": render(); break;
      case "delete-confirm":
        deleteRow(btn.dataset.table, Number(btn.dataset.id));
        announceChange({ count: 1, unit: "cambio", done: "Eliminado.", doneKey: "eliminado", undo: true });
        render();
        break;
      case "export-backup": {
        const url = URL.createObjectURL(new Blob([exportBackupText()], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `pocima-${todayDO()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setNotice("Respaldo descargado.");
        render();
        break;
      }
      case "import-backup-ask": $("#backup-file")?.click(); break;
      case "start-blank":
        startBlank();
        announceChange({ count: Math.max(1, queue.length), unit: "cambio", done: "Listo. Crea tus cuentas en Cofres.", doneKey: "blank" });
        tab = "cuentas";
        render();
        break;
      case "claim-data": {
        if (btn.dataset.confirmed!=="1"){btn.dataset.confirmed="1";btn.textContent="Confirmar: son míos, subir a esta cuenta sin duplicar";break;}
        if (FB.user?.uid) { setLocalOwner(FB.user.uid); pendingClaimUid = ""; prepareMergeForUser(FB.user); render();
          if (queue.length) announceChange({ count: queue.length, unit: "cambio", done: "Sincronizado.", doneKey: "sesion" }); else void syncNow(); }
        break;
      }
      case "claim-blank": {
        if (btn.dataset.confirmed!=="1"){btn.dataset.confirmed="1";btn.textContent="Confirmar: no son míos, guardar aparte y empezar en blanco";break;}
        if (FB.user?.uid) {
          stashLocal(`sin-cuenta:${new Date().toISOString()}`);
          loadStash(FB.user.uid);
          setLocalOwner(FB.user.uid);
          pendingClaimUid = "";
          saveLocal(); prepareMergeForUser(FB.user); render();
          if (queue.length) announceChange({ count: queue.length, unit: "cambio", done: "Sincronizado.", doneKey: "sesion" }); else void syncNow();
        }
        break;
      }
      case "logout": await firebaseLogout(); break;
      case "sync-now":
        finishNotice({ keepUndo: true });
        if (syncNoticeWaiters.length) { void syncNow(); }
        else if (queue.length) announceChange({ count: queue.length, unit: "cambio", done: "Sincronizado.", doneKey: "sesion" });
        else { void syncNow(); setNotice("Sincronizado."); }
        render(); break;
      case "open-hechizo": openHechizo(); break;
      case "to-top": window.scrollTo({ top: 0, behavior: "smooth" }); break;
      case "hz-pick-image": $("#hz-image")?.click(); break;
      case "hz-pick-camera": $("#hz-camera")?.click(); break;
      case "hz-pick-pdf": $("#hz-pdf")?.click(); break;
      case "hz-read-pdf": await hechizoReadPdf(); break;
      case "hz-show-password": hechizo.showPassword = true; renderHechizo(); $("#hz-password")?.focus(); break;
      case "hz-manual": {
        clearTimeout(hechizo.pdfPasswordTimer); hechizo.pdfPassword = "";
        hechizo.sourceKind = "image";
        hechizo.preview = {
          bank: "", accountLast4: "", currency: "DOP", documentKind: "other", statementKind: "other",
          periodStart: "", periodEnd: "", cutDate: "", dueDate: "", openingCents: null, closingCents: null,
          minimumPaymentCents: null, totalPaymentCents: null, availableCents: null,
          fundUnitsMicro: 0, quotaValueMicro: 0, accumulatedGainCents: 0, reconcileClosing: false,
          rows: [], warning: "", suggestedAccountId: null,
        };
        hechizo.rows = [{
          date: data.today, concept: "", amountCents: 0, commissionCents: 0, direction: "debit",
          type: "expense", currency: "DOP", categoryId: null, categoryName: "", balanceAfterCents: null,
          reference: "", suggestedToAccountId: null, matchMovementId: null, matchLabel: "",
          isAccumulatedGain: false, toAccountId: null, include: true,
        }];
        hechizo.accountId = "";
        hechizo.asHistory = false;
        hechizo.error = "";
        renderHechizo();
        break;
      }
      case "hz-manual-afi": {
        clearTimeout(hechizo.pdfPasswordTimer); hechizo.pdfPassword = "";
        const afiAcc = data.accounts.find((a) => /afi/i.test(`${a.name} ${a.bank}`));
        hechizo.preview = {
          bank: "AFI Universal", accountLast4: afiAcc?.last4 || "", currency: "DOP",
          documentKind: "statement", statementKind: "account", periodStart: "", periodEnd: "",
          cutDate: "", dueDate: "", openingCents: null, closingCents: null,
          minimumPaymentCents: null, totalPaymentCents: null, availableCents: null,
          fundUnitsMicro: 0, quotaValueMicro: 0, accumulatedGainCents: 0,
          reconcileClosing: false, rows: [], warning: "Completa fecha, cuota, cuotas y saldo AFI.",
          suggestedAccountId: afiAcc?.id ?? null,
          afi: { date: "", quotaValueMicro: 0, unitsMicro: 0, balanceCents: null,
            contributionsCents: null, gainsCents: null, withholdingsCents: null, complete: false, score: 0 },
        };
        hechizo.rows = []; hechizo.accountId = afiAcc ? String(afiAcc.id) : "";
        hechizo.asHistory = false; hechizo.error = ""; renderHechizo(); break;
      }
      case "hz-confirm-afi": {
        const res = confirmAfiStatement({
          accountId: Number(hechizo.accountId), afi: hechizo.preview.afi, source: hechizo.sourceKind,
        });
        hechizo = null; sheetHtml = "";
        announceChange({ count: 1, unit: "cambio", done: res.delta === 0 ? "AFI ya estaba actualizado ✓" : `AFI actualizado · ${fmt(res.balanceCents)}`, doneKey: "afi", undo: true });
        render(); break;
      }
      case "hz-add-row": {
        const view = captureHechizoView(btn);
        hechizo.rows.push({
          date: data.today, concept: "", amountCents: 0, commissionCents: 0, direction: "debit",
          type: "expense", currency: hechizo.preview?.currency ?? "DOP", categoryId: null, categoryName: "",
          balanceAfterCents: null, reference: "", suggestedToAccountId: null, matchMovementId: null,
          matchLabel: "", isAccumulatedGain: false, toAccountId: null, include: true,
        });
        renderHechizo(view);
        break;
      }
      case "hz-remove-row": {
        const view = captureHechizoView(btn);
        hechizo.rows = hechizo.rows.filter((_, j) => j !== Number(btn.dataset.i));
        renderHechizo(view);
        break;
      }
      case "hz-reset":
        if (hechizo?.rows?.length && btn.dataset.confirmed !== "1") { btn.dataset.confirmed = "1"; btn.textContent = "¿Descartar y leer otro?"; break; }
        openHechizo(); break;
      case "hz-confirm": {
        const p = hechizo.preview;
        snapshotForUndo();
        const res = confirmImport({
          accountId: Number(hechizo.accountId), currency: p.currency, asHistory: hechizo.asHistory,
          closingCents: p.closingCents, periodEnd: p.periodEnd,
          fundUnitsMicro: p.fundUnitsMicro, quotaValueMicro: p.quotaValueMicro,
          source: hechizo.sourceKind, reconcileClosing: p.reconcileClosing,
          rows: hechizo.rows.map((r) => ({ ...r })),
        });
        hechizo = null;
        sheetHtml = "";
        announceChange({ count: Math.max(1, res.inserted + res.confirmed), unit: "movimiento", doneKey: "movimiento-registrado", undo: true,
          done: (c) => `${c} movimiento${c === 1 ? "" : "s"} registrado${c === 1 ? "" : "s"}${res.skipped ? ` · ${res.skipped} omitido${res.skipped === 1 ? "" : "s"}` : ""}.` });
        render();
        break;
      }
      default: break;
    }
  } catch (ex) {
    setNotice(ex.message || "Algo salió mal. Prueba otra vez.", "err");
    render();
  }
});

/* ---------- Arranque ---------- */
window.addEventListener("scroll", () => {
  const b = document.querySelector("#to-top");
  const show = window.scrollY > 720;
  if (b) b.classList.toggle("show", show);
}, { passive: true });
document.addEventListener("submit", (e) => { e.preventDefault(); }, true);
loadLocal();
void idbLoadQueue();
const startParams = new URLSearchParams(window.location.search);
if (!isLocked() && (startParams.get("accion") === "gasto" || startParams.get("accion") === "ingreso")) {
  render();
  openMovementForm({ type: startParams.get("accion") === "gasto" ? "expense" : "income" });
} else {
  render();
}
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  render();
});
window.addEventListener("appinstalled", () => { deferredInstall = null; render(); });
window.addEventListener("online", () => { renderSyncStatus(); void syncNow(); });
window.addEventListener("offline", () => renderSyncStatus());
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => { /* sin SW la app sigue igual */ });
}
void initFirebase();
void refreshAfi().then((r) => { if (r.updated) { announceChange({ count: 1, unit: "cambio", done: "AFI actualizado.", undo: true, doneKey: "afi" }); render(); } });
