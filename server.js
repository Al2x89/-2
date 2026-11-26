// Сервер без зависимостей: только встроенные модули Node.js
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
let db = { users: [], rates: [], msgs: [], sessions: {} };
try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
const save = () => { try { fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE); } catch (e) { console.error(e.message); } };
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString("hex");
const nid = () => crypto.randomBytes(6).toString("hex");

function addUser(u, pw, bot) {
  const salt = nid();
  const user = { id: nid(), salt, pass: hash(pw, salt), bot: !!bot, ...u };
  db.users.push(user); return user;
}
if (!db.users.length) {
  [["Анна", 27, "Москва", "Женщина", "Люблю кофе, книги и долгие прогулки."],
   ["Дмитрий", 31, "Санкт-Петербург", "Мужчина", "Хожу в походы, снимаю на плёнку."],
   ["Мария", 24, "Казань", "Женщина", "Рисую, обожаю джаз и котов."],
   ["Алексей", 35, "Москва", "Мужчина", "Готовлю пасту, играю на гитаре."]
  ].forEach(([name, age, city, gender, bio]) => addUser({ name, age, city, gender, bio }, nid(), true));
  save();
}

const pub = u => ({ id: u.id, name: u.name, age: u.age, city: u.city, gender: u.gender, bio: u.bio });
const liked = (a, b) => db.rates.some(r => r.from === a && r.to === b && r.like);
const rated = (a, b) => db.rates.some(r => r.from === a && r.to === b);
const matched = (a, b) => liked(a, b) && liked(b, a);
const byId = id => db.users.find(u => u.id === id);
const clean = (s, n) => String(s || "").trim().slice(0, n);

function send(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); }
function readBody(req) {
  return new Promise(ok => {
    let s = ""; req.on("data", c => { s += c; if (s.length > 10000) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { ok({}); } });
  });
}
function login(res, user) {
  const token = crypto.randomBytes(24).toString("hex");
  db.sessions[token] = user.id; save();
  send(res, 200, { token, me: pub(user) });
}

const STATIC = { "/": "index.html", "/index.html": "index.html", "/style.css": "style.css", "/script.js": "script.js" };
const TYPES = { html: "text/html", css: "text/css", js: "text/javascript" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (req.method === "GET" && STATIC[p]) {
    const f = STATIC[p];
    res.writeHead(200, { "Content-Type": TYPES[f.split(".")[1]] + "; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, f)));
  }
  if (!p.startsWith("/api/")) return send(res, 404, { error: "Не найдено" });
  const b = req.method === "POST" ? await readBody(req) : {};

  if (p === "/api/register" && req.method === "POST") {
    const name = clean(b.name, 30), pw = String(b.password || "");
    const age = Number(b.age);
    if (!name || pw.length < 6 || !(age >= 18 && age <= 99) || !clean(b.city, 40) || !clean(b.bio, 200))
      return send(res, 400, { error: "Заполните все поля. Пароль от 6 символов, возраст от 18." });
    if (db.users.some(u => u.name.toLowerCase() === name.toLowerCase())) return send(res, 400, { error: "Это имя занято" });
    const gender = b.gender === "Мужчина" ? "Мужчина" : "Женщина";
    return login(res, addUser({ name, age, city: clean(b.city, 40), gender, bio: clean(b.bio, 200) }, pw));
  }
  if (p === "/api/login" && req.method === "POST") {
    const u = db.users.find(x => x.name.toLowerCase() === clean(b.name, 30).toLowerCase() && !x.bot);
    if (!u || hash(String(b.password || ""), u.salt) !== u.pass) return send(res, 401, { error: "Неверное имя или пароль" });
    return login(res, u);
  }

  const me = byId(db.sessions[req.headers["x-token"]]);
  if (!me) return send(res, 401, { error: "Войдите заново" });

  if (p === "/api/me") return send(res, 200, { me: pub(me) });

  if (p === "/api/feed") {
    const list = db.users.filter(u => u.id !== me.id && !rated(me.id, u.id));
    list.sort((a, b) => liked(b.id, me.id) - liked(a.id, me.id)); // кто лайкнул вас, показываем первыми
    return send(res, 200, list.slice(0, 10).map(pub));
  }
  if (p === "/api/likes") {
    return send(res, 200, db.users.filter(u => liked(u.id, me.id) && !rated(me.id, u.id)).map(pub));
  }
  if (p === "/api/like" && req.method === "POST") {
    const to = byId(b.to);
    if (!to || to.id === me.id || rated(me.id, to.id)) return send(res, 400, { error: "Недоступно" });
    db.rates.push({ from: me.id, to: to.id, like: !!b.like });
    if (b.like && to.bot && to.name.length % 2 === 0 || b.like && to.bot && to.age % 2 === 1)
      db.rates.push({ from: to.id, to: me.id, like: true }); // демо-анкеты отвечают взаимностью
    save();
    return send(res, 200, { match: !!b.like && matched(me.id, to.id) });
  }
  if (p === "/api/matches") {
    return send(res, 200, db.users.filter(u => matched(me.id, u.id)).map(pub));
  }
  if (p === "/api/chat") {
    const other = byId(url.searchParams.get("with") || b.with);
    if (!other || !matched(me.id, other.id)) return send(res, 403, { error: "Писать можно только при взаимной симпатии" });
    if (req.method === "POST") {
      const text = clean(b.text, 500);
      if (!text) return send(res, 400, { error: "Пустое сообщение" });
      db.msgs.push({ from: me.id, to: other.id, text, t: Date.now() });
      if (other.bot) setTimeout(() => {
        db.msgs.push({ from: other.id, to: me.id, text: "Привет! Рада знакомству. Расскажи о себе?", t: Date.now() }); save();
      }, 1200);
      save();
    }
    return send(res, 200, db.msgs.filter(m => (m.from === me.id && m.to === other.id) || (m.from === other.id && m.to === me.id))
      .slice(-200).map(m => ({ mine: m.from === me.id, text: m.text, t: m.t })));
  }
  send(res, 404, { error: "Не найдено" });
}).listen(PORT, () => console.log("Сервер запущен: http://localhost:" + PORT));