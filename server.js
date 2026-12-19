// Полка игр: сервер без зависимостей (локально или Render + GitHub API). Запуск: node server.js
const http = require('http'), fs = require('fs'), path = require('path');

const PORT = process.env.PORT || 3000;
const PASS = process.env.ADMIN_PASSWORD || 'changeme';
const GH_TOKEN = process.env.GITHUB_TOKEN || '';
const GH_OWNER = process.env.GITHUB_OWNER || 'kiselevd882-source';
const GH_REPO = process.env.GITHUB_REPO || 'gameserver';
const GH_BRANCH = process.env.GITHUB_BRANCH || 'main';
const USE_GH = Boolean(GH_TOKEN);

const ROOT = __dirname, GD = path.join(ROOT, 'games'), DB = path.join(ROOT, 'games.json');
if (!USE_GH) {
  fs.mkdirSync(GD, { recursive: true });
  if (!fs.existsSync(DB)) fs.writeFileSync(DB, '[]');
}

const send = (res, code, b, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b));
};

const readBody = req => new Promise((ok, no) => {
  let s = '', n = 0;
  req.on('data', c => {
    n += c.length;
    if (n > 3e6) { no(new Error('big')); req.destroy(); } else s += c;
  });
  req.on('end', () => {
    try { ok(JSON.parse(s)); } catch (e) { no(e); }
  });
});

const BACK = '<a href="/" style="position:fixed;right:8px;bottom:8px;z-index:99999;background:#26323f;color:#e9e4d6;font:13px sans-serif;padding:6px 10px;border:1px solid #4a5a6a;border-radius:4px;text-decoration:none;opacity:.9">← Все игры</a>';

async function ghReq(filePath, opts = {}) {
  const url = `https://github.com{GH_OWNER}/${GH_REPO}/contents/${filePath}${opts.query || ''}`;
  const r = await fetch(url, {
    method: opts.method || 'GET',
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gameserver-app',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {})
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (r.status === 404) return null;
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || 'GitHub API error');
  return data;
}

async function ghGetFile(filePath) {
  const data = await ghReq(filePath, { query: `?ref=${encodeURIComponent(GH_BRANCH)}` });
  if (!data || !data.content) return null;
  return {
    sha: data.sha,
    text: Buffer.from(data.content, 'base64').toString('utf8')
  };
}

async function ghPutFile(filePath, text, message, sha) {
  const body = {
    message,
    content: Buffer.from(text, 'utf8').toString('base64'),
    branch: GH_BRANCH
  };
  if (sha) body.sha = sha;
  return ghReq(filePath, { method: 'PUT', body });
}

async function ghDeleteFile(filePath, message) {
  const existing = await ghReq(filePath, { query: `?ref=${encodeURIComponent(GH_BRANCH)}` });
  if (!existing || !existing.sha) return;
  await ghReq(filePath, {
    method: 'DELETE',
    body: { message, sha: existing.sha, branch: GH_BRANCH }
  });
}

async function loadGames() {
  if (!USE_GH) return { list: JSON.parse(fs.readFileSync(DB, 'utf8')), sha: null };
  const f = await ghGetFile('games.json');
  if (!f) return { list: [], sha: null };
  const parsed = f.text.trim() ? JSON.parse(f.text) : [];
  return { list: Array.isArray(parsed) ? parsed : [], sha: f.sha };
}

async function saveGames(list, sha, message) {
  const text = JSON.stringify(list, null, 1);
  if (!USE_GH) {
    fs.writeFileSync(DB, text);
    return;
  }
  await ghPutFile('games.json', text, message, sha);
}

async function loadGameHtml(slug) {
  if (!USE_GH) {
    const f = path.join(GD, slug + '.html');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  }
  const f = await ghGetFile(`games/${slug}.html`);
  return f ? f.text : null;
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    if (req.method === 'GET' && p === '/') {
      return send(res, 200, fs.readFileSync(path.join(ROOT, 'index.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && p === '/api/games') {
      const { list } = await loadGames();
      return send(res, 200, list);
    }
    const m = p.match(/^\/play\/([a-z0-9]+)$/);
    if (req.method === 'GET' && m) {
      let h = await loadGameHtml(m[1]);
      if (h === null) return send(res, 404, 'Нет такой игры', 'text/plain; charset=utf-8');
      h = /<body[^>]*>/i.test(h) ? h.replace(/<body[^>]*>/i, x => x + BACK) : BACK + h;
      return send(res, 200, h, 'text/html; charset=utf-8');
    }
    if (req.method === 'POST' && p === '/api/games') {
      const b = await readBody(req);
      if (b.password !== PASS) return send(res, 403, { error: 'Неверный пароль' });
      const title = String(b.title || '').trim().slice(0, 60), html = String(b.html || '');
      if (!title || !/<html|<canvas|<script|<body/i.test(html)) {
        return send(res, 400, { error: 'Нужны название и HTML-файл игры' });
      }
      const slug = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      if (USE_GH) {
        await ghPutFile(`games/${slug}.html`, html, `Add game ${slug}`);
      } else {
        fs.writeFileSync(path.join(GD, slug + '.html'), html);
      }
      const { list, sha } = await loadGames();
      list.push({
        slug,
        title,
        kind: String(b.kind || '').slice(0, 40),
        desc: String(b.desc || '').slice(0, 300),
        how: String(b.how || '').slice(0, 200)
      });
      await saveGames(list, sha, `Update games.json (+${slug})`);
      return send(res, 200, { ok: 1, slug });
    }
    if (req.method === 'POST' && p === '/api/delete') {
      const b = await readBody(req);
      if (b.password !== PASS) return send(res, 403, { error: 'Неверный пароль' });
      const slug = String(b.slug || '');
      if (!/^[a-z0-9]+$/.test(slug)) return send(res, 400, { error: 'Плохой id' });
      const { list, sha } = await loadGames();
      await saveGames(list.filter(g => g.slug !== slug), sha, `Update games.json (-${slug})`);
      if (USE_GH) {
        await ghDeleteFile(`games/${slug}.html`, `Delete game ${slug}`);
      } else {
        try { fs.unlinkSync(path.join(GD, slug + '.html')); } catch (e) {}
      }
      return send(res, 200, { ok: 1 });
    }
    send(res, 404, 'Не найдено', 'text/plain; charset=utf-8');
  } catch (e) {
    console.error(e);
    send(res, 500, { error: e.message || 'Ошибка запроса' });
  }
}).listen(PORT, () => {
  console.log('Полка игр: http://localhost:' + PORT, USE_GH ? '(GitHub API)' : '(локальный диск)');
  if (PASS === 'changeme') console.log('ВНИМАНИЕ: поменяй пароль, задай переменную ADMIN_PASSWORD');
});
