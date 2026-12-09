import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, query, where, onSnapshot, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./firebase-config.js";

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- Translations (English / Marathi) ----------
const T = {
  en: { dashboard:"Dashboard", farm:"Farm", crops:"Crops", tasks:"Tasks", weather:"Weather", team:"Team",
        overdue:"Overdue", today:"Due today", noTasks:"Nothing due. Good work!", addFarm:"Add farm", addCrop:"Start crop cycle",
        addTask:"Add task", save:"Save", water:"Mark watered", fert:"Mark fertilized", done:"Done", del:"Delete",
        nextWater:"Next water", lastWater:"Last watered", never:"Never", area:"Area (acres)", name:"Name", crop:"Crop",
        sowDate:"Sowing date", interval:"Water every (days)", lat:"Latitude", lon:"Longitude", title:"Task", due:"Due date",
        fertDays:"Fertilizer every (days)", logout:"Logout", weatherNow:"Now", forecast:"7-day forecast",
        family:"Family members can see the same farm. Share this app link and ask them to create an account using the same family code.",
        familyCode:"Family code", joinFamily:"Family code (ask the owner)", createFamily:"New family code (create)" },
  mr: { dashboard:"डॅशबोर्ड", farm:"शेत", crops:"पिके", tasks:"कामे", weather:"हवामान", team:"कुटुंब",
        overdue:"उशीर झालेली", today:"आज करायची", noTasks:"काहीही बाकी नाही. छान!", addFarm:"शेत जोडा", addCrop:"पीक सुरू करा",
        addTask:"काम जोडा", save:"जतन करा", water:"पाणी दिले", fert:"खत दिले", done:"पूर्ण", del:"काढा",
        nextWater:"पुढील पाणी", lastWater:"शेवटचे पाणी", never:"कधीच नाही", area:"क्षेत्र (एकर)", name:"नाव", crop:"पीक",
        sowDate:"पेरणी तारीख", interval:"किती दिवसांनी पाणी", lat:"अक्षांश", lon:"रेखांश", title:"काम", due:"शेवटची तारीख",
        fertDays:"किती दिवसांनी खत", logout:"बाहेर पडा", weatherNow:"आत्ता", forecast:"७ दिवसांचा अंदाज",
        family:"कुटुंबातील सर्वजण एकच शेत पाहू शकतात. अ‍ॅपची लिंक पाठवा आणि त्याच कुटुंब कोडने खाते उघडायला सांगा.",
        familyCode:"कुटुंब कोड", joinFamily:"कुटुंब कोड (मालकाकडून घ्या)", createFamily:"नवीन कुटुंब कोड (तयार करा)" },
};
let lang = localStorage.getItem("lang") || "en";
const t = (k) => T[lang][k] || k;

// ---------- State ----------
let user = null, familyId = null, currentTab = "dashboard";
let farms = [], cycles = [], tasks = [], members = [];
let unsubs = [];
let weatherCache = null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const day = (ms) => 24 * 60 * 60 * 1000 * ms;
const toDate = (v) => v?.toDate ? v.toDate() : (v ? new Date(v) : null);
const fmt = (d) => d ? d.toLocaleDateString(lang === "mr" ? "mr-IN" : "en-IN", { day:"2-digit", month:"short", year:"numeric" }) : "—";
const toast = (msg) => { const el = document.createElement("div"); el.className = "toast"; el.textContent = msg; document.body.appendChild(el); setTimeout(() => el.remove(), 2200); };

function dueState(date) {
  if (!date) return "";
  const now = new Date(); now.setHours(0,0,0,0);
  const d = new Date(date); d.setHours(0,0,0,0);
  if (d < now) return `<span class="tag overdue">${t("overdue")}</span>`;
  if (d.getTime() === now.getTime()) return `<span class="tag soon">${t("today")}</span>`;
  return "";
}

// ---------- Auth and family ----------
onAuthStateChanged(auth, async (u) => {
  user = u;
  unsubs.forEach((f) => f()); unsubs = [];
  if (!u) { show("auth"); return; }
  const profile = await getDoc(doc(db, "users", u.uid));
  if (!profile.exists()) { show("auth"); renderFamilyChoice(); return; }
  familyId = profile.data().familyId;
  show("app");
  listen();
  render();
});

function show(which) {
  document.getElementById("auth-view").classList.toggle("hidden", which !== "auth");
  document.getElementById("app-view").classList.toggle("hidden", which !== "app");
}

let authMode = "signin";
document.getElementById("auth-toggle").onclick = () => {
  authMode = authMode === "signin" ? "signup" : "signin";
  document.getElementById("auth-title").textContent = authMode === "signin" ? "Sign in to MyFarm" : "Create family account";
  document.getElementById("auth-submit").textContent = authMode === "signin" ? "Sign in" : "Create account";
  document.getElementById("auth-toggle").textContent = authMode === "signin" ? "Create a family account instead" : "Back to sign in";
};

document.getElementById("auth-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const err = document.getElementById("auth-error"); err.textContent = "";
  try {
    if (authMode === "signin") await signInWithEmailAndPassword(auth, f.get("email"), f.get("password"));
    else await createUserWithEmailAndPassword(auth, f.get("email"), f.get("password"));
  } catch (ex) { err.textContent = ex.message; }
};

// Family setup after first sign-in: owner creates a code, others join with it
function renderFamilyChoice() {
  document.getElementById("auth-title").textContent = "Set up your family";
  const form = document.getElementById("auth-form");
  form.innerHTML = `
    <p class="muted">${t("family")}</p>
    <label>${t("createFamily")} <input name="code" required placeholder="e.g. kumbhar-farm"></label>
    <label>${t("name")} <input name="who" required placeholder="Your name"></label>
    <button class="primary" type="submit">${t("save")}</button>`;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const code = String(f.get("code")).trim().toLowerCase();
    await setDoc(doc(db, "families", code), { createdBy: user.uid, createdAt: serverTimestamp() });
    await setDoc(doc(db, "users", user.uid), { familyId: code, name: f.get("who"), email: user.email });
    location.reload();
  };
  show("auth");
}

// ---------- Real-time listeners (shared by whole family) ----------
function listen() {
  const q = (name) => query(collection(db, name), where("familyId", "==", familyId));
  unsubs.push(onSnapshot(q("farms"), (s) => { farms = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }));
  unsubs.push(onSnapshot(q("cycles"), (s) => { cycles = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }));
  unsubs.push(onSnapshot(q("tasks"), (s) => { tasks = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); checkNotifications(); }));
  unsubs.push(onSnapshot(query(collection(db, "users"), where("familyId", "==", familyId)), (s) => { members = s.docs.map((d) => d.data()); render(); }));
}

// ---------- Navigation ----------
document.getElementById("nav").onclick = (e) => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  currentTab = b.dataset.tab;
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("active", x === b));
  render();
};
document.getElementById("logout-btn").onclick = () => signOut(auth);
document.getElementById("lang-btn").onclick = () => {
  lang = lang === "en" ? "mr" : "en"; localStorage.setItem("lang", lang);
  applyLabels(); render();
};
function applyLabels() {
  document.querySelectorAll("nav button[data-tab]").forEach((b) => b.textContent = t(b.dataset.tab));
  document.getElementById("lang-btn").textContent = lang === "en" ? "मराठी" : "English";
  document.getElementById("logout-btn").textContent = t("logout");
}

// ---------- Rendering ----------
function render() {
  if (!familyId) return;
  applyLabels();
  const el = document.getElementById("content");
  const views = { dashboard: viewDashboard, farm: viewFarm, crops: viewCrops, tasks: viewTasks, weather: viewWeather, team: viewTeam };
  el.innerHTML = views[currentTab]();
  bindActions(el);
  if (currentTab === "weather" && !weatherCache) loadWeather();
}

function cycleNextWater(c) {
  if (!c.lastWatered) return null;
  return new Date(toDate(c.lastWatered).getTime() + day(c.waterIntervalDays || 3));
}

function viewDashboard() {
  const overdue = cycles.filter((c) => { const n = cycleNextWater(c); return n && n < new Date(); });
  const today = tasks.filter((x) => !x.done);
  return `
    <div class="grid">
      <div class="card"><div class="muted">${t("farm")}</div><div class="stat">${farms.length}</div></div>
      <div class="card"><div class="muted">${t("crops")}</div><div class="stat">${cycles.length}</div></div>
      <div class="card"><div class="muted">${t("overdue")}</div><div class="stat" style="color:var(--red)">${overdue.length}</div></div>
      <div class="card"><div class="muted">${t("tasks")}</div><div class="stat">${today.length}</div></div>
    </div>
    <div class="card"><h2>${t("water")}</h2>
      ${cycles.length ? cycles.map((c) => {
        const n = cycleNextWater(c);
        return `<div class="row"><div><strong>${esc(c.crop)}</strong> <span class="muted">· ${esc(farmName(c.farmId))}</span><div class="muted">${t("nextWater")}: ${n ? fmt(n) : "—"}</div></div>
          <div>${dueState(n)} <button data-act="water" data-id="${c.id}">${t("water")}</button></div></div>`;
      }).join("") : `<p class="muted">${t("addCrop")}</p>`}
    </div>
    <div class="card"><h2>${t("tasks")}</h2>
      ${today.length ? today.slice(0, 8).map(taskRow).join("") : `<p class="muted">${t("noTasks")}</p>`}
    </div>`;
}

function farmName(id) { return farms.find((f) => f.id === id)?.name || "—"; }

function viewFarm() {
  return `
    <div class="card"><h2>${t("addFarm")}</h2>
      <form data-form="farm">
        <label>${t("name")} <input name="name" required></label>
        <label>${t("area")} <input name="area" type="number" step="0.1" min="0" required></label>
        <label>${t("lat")} <input name="lat" type="number" step="any" required></label>
        <label>${t("lon")} <input name="lon" type="number" step="any" required></label>
        <button class="primary" type="submit">${t("save")}</button>
      </form>
    </div>
    <div class="card"><h2>${t("farm")}</h2>
      ${farms.length ? farms.map((f) => `<div class="row"><div><strong>${esc(f.name)}</strong><div class="muted">${f.area} ${t("area").includes("एकर") ? "एकर" : "acres"} · ${f.lat}, ${f.lon}</div></div>
        <button class="danger" data-act="delFarm" data-id="${f.id}">${t("del")}</button></div>`).join("") : `<p class="muted">${t("addFarm")}</p>`}
    </div>`;
}

function viewCrops() {
  return `
    <div class="card"><h2>${t("addCrop")}</h2>
      <form data-form="crop">
        <label>${t("farm")} <select name="farmId" required>${farms.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>
        <label>${t("crop")} <input name="crop" required placeholder="Pomegranate"></label>
        <label>${t("sowDate")} <input name="sowDate" type="date" required></label>
        <label>${t("interval")} <input name="waterIntervalDays" type="number" min="1" value="3" required></label>
        <label>${t("fertDays")} <input name="fertIntervalDays" type="number" min="1" value="30" required></label>
        <button class="primary" type="submit">${t("save")}</button>
      </form>
    </div>
    ${cycles.map((c) => {
      const n = cycleNextWater(c);
      return `<div class="card">
        <div class="row"><div><h2>${esc(c.crop)}</h2><div class="muted">${esc(farmName(c.farmId))} · ${t("sowDate")}: ${fmt(toDate(c.sowDate))}</div></div>
          <button class="danger" data-act="delCycle" data-id="${c.id}">${t("del")}</button></div>
        <div class="row"><div class="muted">${t("lastWater")}: ${c.lastWatered ? fmt(toDate(c.lastWatered)) : t("never")} · ${t("nextWater")}: ${n ? fmt(n) : "—"} ${dueState(n)}</div>
          <button data-act="water" data-id="${c.id}">${t("water")}</button></div>
        <div class="row"><div class="muted">${t("fert")}: ${c.lastFertilized ? fmt(toDate(c.lastFertilized)) : t("never")}</div>
          <button data-act="fert" data-id="${c.id}">${t("fert")}</button></div>
      </div>`;
    }).join("")}`;
}

function taskRow(x) {
  const dueDate = toDate(x.dueDate);
  return `<div class="row"><div><strong>${esc(x.title)}</strong> ${dueState(dueDate)}
      <div class="muted">${fmt(dueDate)} · ${esc(x.assignee || "")}${x.done ? ` · ✓ ${esc(x.doneBy || "")}` : ""}</div></div>
    <div>${x.done ? "" : `<button class="primary" data-act="doneTask" data-id="${x.id}">${t("done")}</button>`}
      <button class="danger" data-act="delTask" data-id="${x.id}">${t("del")}</button></div></div>`;
}

function viewTasks() {
  const open = tasks.filter((x) => !x.done).sort((a, b) => toDate(a.dueDate) - toDate(b.dueDate));
  const done = tasks.filter((x) => x.done).slice(0, 10);
  return `
    <div class="card"><h2>${t("addTask")}</h2>
      <form data-form="task">
        <label>${t("title")} <input name="title" required></label>
        <label>${t("due")} <input name="dueDate" type="date" required></label>
        <label>Assign to <select name="assignee">${members.map((m) => `<option>${esc(m.name)}</option>`).join("")}</select></label>
        <button class="primary" type="submit">${t("save")}</button>
      </form>
    </div>
    <div class="card">${open.map(taskRow).join("") || `<p class="muted">${t("noTasks")}</p>`}</div>
    <div class="card"><h2>${t("done")}</h2>${done.map(taskRow).join("") || `<p class="muted">—</p>`}</div>`;
}

function viewWeather() {
  if (!farms.length) return `<div class="card"><p class="muted">${t("addFarm")}</p></div>`;
  return farms.map((f) => `<div class="card"><h2>${esc(f.name)}</h2><div id="w-${f.id}" class="muted">…</div></div>`).join("");
}

async function loadWeather() {
  weatherCache = true;
  for (const f of farms) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${f.lat}&longitude=${f.lon}&current=temperature_2m,relative_humidity_2m,rain,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
    const box = document.getElementById(`w-${f.id}`); if (!box) continue;
    try {
      const d = await (await fetch(url)).json();
      const c = d.current, dy = d.daily;
      box.innerHTML = `<div>${t("weatherNow")}: <strong>${c.temperature_2m}°C</strong> · ${t("humidity") || "Humidity"} ${c.relative_humidity_2m}% · Rain ${c.rain} mm · Wind ${c.wind_speed_10m} km/h</div>
        <h2 style="margin-top:12px">${t("forecast")}</h2>
        ${dy.time.map((tm, i) => `<div class="row"><span>${fmt(new Date(tm))}</span><span class="muted">${dy.temperature_2m_min[i]}° / ${dy.temperature_2m_max[i]}° · ${dy.precipitation_sum[i]} mm</span></div>`).join("")}`;
    } catch { box.textContent = "Weather unavailable (check internet)."; }
  }
}

function viewTeam() {
  return `<div class="card"><h2>${t("team")}</h2>
    ${members.map((m) => `<div class="row"><strong>${esc(m.name)}</strong><span class="muted">${esc(m.email)}</span></div>`).join("")}
    <p class="muted" style="margin-top:12px">${t("familyCode")}: <strong>${esc(familyId)}</strong><br>${t("family")}</p></div>`;
}

// ---------- Forms and actions ----------
function bindActions(root) {
  root.querySelectorAll("form[data-form]").forEach((form) => form.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const base = { familyId, createdBy: user.uid, createdAt: serverTimestamp() };
    try {
      if (form.dataset.form === "farm") await addDoc(collection(db, "farms"), { ...base, name: f.name, area: +f.area, lat: +f.lat, lon: +f.lon });
      if (form.dataset.form === "crop") await addDoc(collection(db, "cycles"), { ...base, farmId: f.farmId, crop: f.crop, sowDate: new Date(f.sowDate), waterIntervalDays: +f.waterIntervalDays, fertIntervalDays: +f.fertIntervalDays, lastWatered: null, lastFertilized: null });
      if (form.dataset.form === "task") await addDoc(collection(db, "tasks"), { ...base, title: f.title, dueDate: new Date(f.dueDate), assignee: f.assignee, done: false });
      form.reset(); toast(t("save") + " ✓");
    } catch (ex) { toast(ex.message); }
  });
  root.querySelectorAll("[data-act]").forEach((btn) => btn.onclick = () => act(btn.dataset.act, btn.dataset.id));
}

async function act(name, id) {
  const now = new Date();
  try {
    if (name === "water") {
      const c = cycles.find((x) => x.id === id);
      await updateDoc(doc(db, "cycles", id), { lastWatered: now });
      await addDoc(collection(db, "logs"), { familyId, text: `Watered ${c.crop}`, by: user.email, at: now });
      toast(t("water") + " ✓");
    }
    if (name === "fert") {
      const c = cycles.find((x) => x.id === id);
      await updateDoc(doc(db, "cycles", id), { lastFertilized: now });
      await addDoc(collection(db, "logs"), { familyId, text: `Fertilized ${c.crop}`, by: user.email, at: now });
      toast(t("fert") + " ✓");
    }
    if (name === "doneTask") {
      const me = members.find((m) => m.email === user.email)?.name || user.email;
      await updateDoc(doc(db, "tasks", id), { done: true, doneBy: me, doneAt: now });
    }
    if (name === "delTask") await deleteDoc(doc(db, "tasks", id));
    if (name === "delCycle" && confirm("Delete this crop?")) await deleteDoc(doc(db, "cycles", id));
    if (name === "delFarm" && confirm("Delete this farm?")) await deleteDoc(doc(db, "farms", id));
  } catch (ex) { toast(ex.message); }
}

// Reminders: browser notification for overdue watering/fertilizing, and today's tasks
let notified = new Set();
function checkNotifications() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const now = new Date();
  cycles.forEach((c) => {
    const n = cycleNextWater(c);
    const key = `w-${c.id}-${n?.toDateString()}`;
    if (n && n < now && !notified.has(key)) { notified.add(key); new Notification(`${c.crop}: ${t("water")}!`); }
  });
}
if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
setInterval(checkNotifications, 60 * 1000);
