const $ = id => document.getElementById(id);
const COLORS = ["#e8445f", "#1c8a7a", "#5b4bd6", "#d9822b", "#2f7fc1", "#9b3f8f"];
let token = "", me = null, queue = [], chatWith = null, timer = null, mode = "login";
try { token = localStorage.getItem("tok") || ""; } catch {}

async function api(url, method = "GET", body) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json", "x-token": token }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { logout(); }
  if (!r.ok) throw new Error(d.error || "Ошибка");
  return d;
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(text, cls, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }
let tt; function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), 2500); }

function card(p) {
  const c = el("article", "card"), av = el("div", "avatar", p.name[0].toUpperCase());
  av.style.background = COLORS[p.name.length % COLORS.length];
  const i = el("div", "info");
  i.append(el("h3", "", `${p.name}, ${p.age}`), el("div", "meta", `${p.city} · ${p.gender}`), el("p", "bio", p.bio));
  c.append(av, i); return { c, i };
}

// ---- вход ----
document.querySelectorAll("#authForm .tab").forEach(b => b.onclick = () => {
  mode = b.dataset.mode;
  document.querySelectorAll("#authForm .tab").forEach(x => x.classList.toggle("active", x === b));
  $("regOnly").hidden = mode === "login";
  $("submitBtn").textContent = mode === "login" ? "Войти" : "Создать анкету";
});
$("authForm").onsubmit = async e => {
  e.preventDefault(); $("err").textContent = "";
  try {
    const d = await api("/api/" + mode, "POST", Object.fromEntries(new FormData(e.target)));
    token = d.token; me = d.me;
    try { localStorage.setItem("tok", token); } catch {}
    start();
  } catch (x) { $("err").textContent = x.message; }
};
function logout() { token = ""; try { localStorage.removeItem("tok"); } catch {} clearInterval(timer); $("app").hidden = true; $("auth").hidden = false; }
$("logout").onclick = logout;

function start() {
  $("auth").hidden = true; $("app").hidden = false;
  show("feed"); clearInterval(timer); timer = setInterval(tick, 4000);
}
async function tick() {
  try {
    const l = await api("/api/likes"); $("likeCount").textContent = l.length;
    if (chatWith) loadChat();
  } catch {}
}

// ---- вкладки ----
function show(v) {
  document.querySelectorAll("nav [data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === v));
  document.querySelectorAll(".view").forEach(s => s.hidden = s.id !== v);
  chatWith = v === "chat" ? chatWith : null;
  if (v === "feed") renderFeed(); if (v === "likes") renderLikes(); if (v === "matches") renderMatches();
  tick();
}
document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => show(b.dataset.view));

async function rate(p, like) {
  try {
    const r = await api("/api/like", "POST", { to: p.id, like });
    if (r.match) toast(`Взаимная симпатия с ${p.name}! Теперь можно написать`);
  } catch (x) { toast(x.message); }
}
async function renderFeed() {
  const box = $("feedBox");
  if (!queue.length) queue = await api("/api/feed");
  box.replaceChildren();
  if (!queue.length) { box.append(el("p", "empty", "Анкеты закончились. Загляните позже.")); return; }
  const p = queue[0], { c, i } = card(p);
  const act = like => async () => { queue.shift(); await rate(p, like); renderFeed(); tick(); };
  const row = el("div", "btns");
  row.append(btn("Пропустить", "like skip", act(false)), btn("Нравится", "like", act(true)));
  i.append(row); box.append(c);
}
async function renderLikes() {
  const box = $("likesBox"), list = await api("/api/likes");
  box.replaceChildren();
  if (!list.length) box.append(el("p", "empty", "Пока никто не лайкнул. Это временно."));
  list.forEach(p => {
    const { c, i } = card(p), row = el("div", "btns");
    const done = like => async () => { await rate(p, like); renderLikes(); tick(); };
    row.append(btn("Пропустить", "like skip", done(false)), btn("Лайк в ответ", "like", done(true)));
    i.append(row); box.append(c);
  });
}
async function renderMatches() {
  const box = $("matchBox"), list = await api("/api/matches");
  box.replaceChildren();
  if (!list.length) box.append(el("p", "empty", "Пар пока нет. Ставьте лайки, и когда симпатия станет взаимной, здесь появится чат."));
  list.forEach(p => {
    const r = el("div", "row"); r.append(el("span", "", `${p.name}, ${p.age} · ${p.city}`), btn("Написать", "like", () => openChat(p)));
    box.append(r);
  });
}

// ---- чат ----
function openChat(p) {
  chatWith = p; $("chatName").textContent = p.name;
  document.querySelectorAll(".view").forEach(s => s.hidden = s.id !== "chat");
  loadChat();
}
$("back").onclick = () => show("matches");
async function loadChat() {
  if (!chatWith) return;
  try {
    const list = await api("/api/chat?with=" + chatWith.id), box = $("msgs");
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.replaceChildren(...list.map(m => el("div", "msg" + (m.mine ? " mine" : ""), m.text)));
    if (atEnd) box.scrollTop = box.scrollHeight;
  } catch (x) { toast(x.message); }
}
$("msgForm").onsubmit = async e => {
  e.preventDefault();
  const text = $("msgText").value.trim(); if (!text || !chatWith) return;
  $("msgText").value = "";
  try { await api("/api/chat", "POST", { with: chatWith.id, text }); await loadChat(); $("msgs").scrollTop = $("msgs").scrollHeight; }
  catch (x) { toast(x.message); }
};

// автовход, если токен сохранён
if (token) api("/api/me").then(d => { me = d.me; start(); }).catch(() => {});