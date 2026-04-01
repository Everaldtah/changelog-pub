'use strict';
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const { sendConfirmationEmail, sendChangelogEmail } = require('./mailer');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DATABASE_PATH || './changelog.db';
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

app.use(cors());
app.use(express.json());

// ── Database ───────────────────────────────────────────────────────────────────
const db = new Database(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    website_url TEXT,
    logo_url TEXT,
    accent_color TEXT DEFAULT '#6366f1',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body_markdown TEXT,
    body_html TEXT,
    version TEXT,
    tags_json TEXT DEFAULT '[]',
    is_published INTEGER DEFAULT 0,
    published_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (product_id) REFERENCES products(id)
  );
  CREATE TABLE IF NOT EXISTS subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    confirmed INTEGER DEFAULT 0,
    confirm_token TEXT,
    unsubscribe_token TEXT,
    subscribed_at TEXT DEFAULT (datetime('now')),
    unsubscribed_at TEXT,
    UNIQUE(product_id, email),
    FOREIGN KEY (product_id) REFERENCES products(id)
  );
  CREATE TABLE IF NOT EXISTS email_sends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id INTEGER NOT NULL,
    subscriber_id INTEGER NOT NULL,
    sent_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (entry_id) REFERENCES entries(id),
    FOREIGN KEY (subscriber_id) REFERENCES subscribers(id)
  );
`);

// ── Markdown to HTML (simple) ──────────────────────────────────────────────────
function mdToHtml(md) {
  if (!md) return '';
  return md
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">$1</code>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>(\n|$))+/g, s => `<ul style="padding-left:20px;margin:8px 0">${s}</ul>`)
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(?!<[hul])(.+)$/gm, '$1')
    .replace(/^<\/p><p>$/, '')
    .trim();
}

// ── Seed demo data ─────────────────────────────────────────────────────────────
function seedDemo() {
  const existing = db.prepare('SELECT COUNT(*) as n FROM products').get();
  if (existing.n > 0) return;

  const prod = db.prepare(
    `INSERT INTO products (name, slug, description, website_url, accent_color) VALUES (?,?,?,?,?)`
  ).run('Demo App', 'demo-app', 'A fast-growing productivity SaaS for remote teams', 'https://demoapp.io', '#6366f1');
  const pid = prod.lastInsertRowid;

  const entries = [
    {
      title: 'Dark Mode & New Dashboard', version: 'v2.4.0',
      tags: ['feature', 'improvement'], days: 2,
      body: `## What's New\n\nWe shipped two big things this week that our users have been asking for.\n\n**Dark Mode** is now available across the entire app. Toggle it in Settings → Appearance.\n\n**New Dashboard** — completely redesigned with a cleaner layout, better metrics, and a customizable widget grid.\n\n## Bug Fixes\n\n- Fixed an issue where notifications weren't clearing after being read\n- Resolved a layout bug on Safari 17\n- Improved load time by 40% on the reports page`,
    },
    {
      title: 'Zapier Integration + Bulk Export', version: 'v2.3.0',
      tags: ['feature', 'integration'], days: 12,
      body: `## Zapier Integration\n\nYou can now connect Demo App to 6,000+ apps via our new Zapier integration. Trigger automations when tasks are created, completed, or assigned.\n\n**Popular workflows:**\n- New task → Slack notification\n- Task completed → update Google Sheet\n- New member → send onboarding email via Mailchimp\n\n## Bulk Export\n\nExport your entire workspace as CSV or JSON from Settings → Data → Export.`,
    },
    {
      title: 'Performance Improvements', version: 'v2.2.1',
      tags: ['improvement', 'bugfix'], days: 25,
      body: `## Performance\n\nThis release focuses entirely on speed and reliability.\n\n- **50% faster** initial page load\n- Reduced API response times by an average of 120ms\n- Background sync now uses less battery on mobile\n\n## Fixes\n\n- Fixed rare data sync issue affecting teams with 100+ members\n- Resolved timezone bug in recurring tasks`,
    },
    {
      title: 'We Launched!', version: 'v1.0.0',
      tags: ['feature'], days: 60,
      body: `## Welcome to Demo App 🎉\n\nAfter 8 months of building, we're officially live.\n\n**Core features in v1.0:**\n- Task management with subtasks and dependencies\n- Real-time collaboration\n- Mobile apps for iOS and Android\n- Integrations with Slack, GitHub, and Google Calendar\n\nThank you to our 400 beta users who helped shape the product. We're just getting started.`,
    },
  ];

  const insertEntry = db.prepare(
    `INSERT INTO entries (product_id, title, body_markdown, body_html, version, tags_json, is_published, published_at)
     VALUES (?,?,?,?,?,?,1,datetime('now', ?))`
  );
  for (const e of entries) {
    insertEntry.run(pid, e.title, e.body, mdToHtml(e.body), e.version, JSON.stringify(e.tags), `-${e.days} days`);
  }

  // Seed subscribers
  const insertSub = db.prepare(
    `INSERT INTO subscribers (product_id, email, confirmed, confirm_token, unsubscribe_token) VALUES (?,?,1,?,?)`
  );
  ['alice@example.com','bob@example.com','carol@example.com','dave@example.com','eve@example.com',
   'frank@example.com','grace@example.com','henry@example.com'].forEach(email => {
    insertSub.run(pid, email, uuidv4(), uuidv4());
  });
}
seedDemo();

// ── Helpers ────────────────────────────────────────────────────────────────────
function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const d = Math.floor(diff / 86400000);
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  if (d < 365) return `${Math.floor(d/30)} months ago`;
  return `${Math.floor(d/365)} years ago`;
}

// ── Public routes ──────────────────────────────────────────────────────────────
app.get('/changelog/:slug', (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE slug=?').get(req.params.slug);
  if (!product) return res.status(404).send('Not found');
  const entries = db.prepare(
    `SELECT * FROM entries WHERE product_id=? AND is_published=1 ORDER BY published_at DESC`
  ).all(product.id);
  const totalSubs = db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE product_id=? AND confirmed=1 AND unsubscribed_at IS NULL').get(product.id).n;

  const entryHtml = entries.map(e => {
    const tags = JSON.parse(e.tags_json || '[]');
    const tagBadges = tags.map(t => {
      const colors = { feature: '#dbeafe:#2563eb', bugfix: '#fee2e2:#dc2626', improvement: '#d1fae5:#059669', breaking: '#fef3c7:#d97706' };
      const [bg, fg] = (colors[t] || '#f1f5f9:#475569').split(':');
      return `<span style="background:${bg};color:${fg};padding:2px 8px;border-radius:9999px;font-size:.75rem;font-weight:600">${t}</span>`;
    }).join(' ');
    return `
    <article style="border-left:3px solid ${product.accent_color};padding:0 0 40px 28px;margin-bottom:8px;position:relative">
      <div style="position:absolute;left:-8px;top:4px;width:13px;height:13px;background:${product.accent_color};border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 2px ${product.accent_color}"></div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
        ${e.version ? `<span style="background:${product.accent_color};color:#fff;padding:2px 10px;border-radius:9999px;font-size:.8rem;font-weight:700">${e.version}</span>` : ''}
        ${tagBadges}
        <span style="color:#94a3b8;font-size:.8rem">${timeAgo(e.published_at)}</span>
      </div>
      <h2 style="margin:0 0 12px;font-size:1.25rem;color:#1e293b">${e.title}</h2>
      <div style="color:#374151;line-height:1.7">${e.body_html || ''}</div>
    </article>`;
  }).join('');

  res.send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${product.name} — Changelog</title>
<meta name="description" content="${product.description || ''}">
<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;color:#1e293b}
.hero{background:${product.accent_color};color:#fff;padding:48px 32px;text-align:center}
.container{max-width:720px;margin:0 auto;padding:0 24px}.card{background:#fff;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:24px;margin:32px 0}
input{border:1px solid #cbd5e1;border-radius:6px;padding:10px 14px;font-size:.9rem;flex:1;outline:none}
input:focus{border-color:${product.accent_color}}
.btn{background:${product.accent_color};color:#fff;border:none;padding:10px 20px;border-radius:6px;cursor:pointer;font-size:.9rem;white-space:nowrap}
#successMsg{display:none;margin-top:12px;color:#16a34a;font-size:.9rem}</style></head>
<body>
<div class="hero">
  <h1 style="font-size:2rem;font-weight:800;margin-bottom:8px">${product.name}</h1>
  <p style="opacity:.85;margin-bottom:4px">${product.description || 'Product changelog'}</p>
  <p style="opacity:.65;font-size:.85rem">${totalSubs} subscribers</p>
</div>
<div class="container">
  <div class="card">
    <p style="font-weight:600;margin-bottom:12px">Get notified when we ship something new</p>
    <div style="display:flex;gap:8px">
      <input type="email" id="subEmail" placeholder="your@email.com">
      <button class="btn" onclick="subscribe()">Subscribe</button>
    </div>
    <p id="successMsg">✓ Check your inbox to confirm your subscription!</p>
  </div>
  <div style="padding:32px 0">
    ${entryHtml || '<p style="text-align:center;color:#94a3b8;padding:48px">No updates published yet.</p>'}
  </div>
</div>
<script>
async function subscribe() {
  const email = document.getElementById('subEmail').value;
  if (!email) return;
  const res = await fetch('/api/subscribe/${product.slug}', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
  if (res.ok) { document.getElementById('successMsg').style.display='block'; document.getElementById('subEmail').value=''; }
  else { alert(await res.text()); }
}
</script>
</body></html>`);
});

app.post('/api/subscribe/:slug', async (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE slug=?').get(req.params.slug);
  if (!product) return res.status(404).json({ error: 'Not found' });
  const { email } = req.body;
  if (!email || !email.includes('@')) return res.status(400).json({ error: 'Valid email required' });
  const token = uuidv4();
  const unsubToken = uuidv4();
  try {
    db.prepare(
      `INSERT INTO subscribers (product_id, email, confirm_token, unsubscribe_token) VALUES (?,?,?,?)
       ON CONFLICT(product_id, email) DO UPDATE SET confirm_token=excluded.confirm_token, unsubscribed_at=NULL`
    ).run(product.id, email, token, unsubToken);
    const confirmUrl = `${BASE_URL}/api/confirm/${token}`;
    await sendConfirmationEmail(email, product.name, confirmUrl).catch(() => {});
    res.json({ message: 'Check your inbox to confirm!' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/confirm/:token', (req, res) => {
  const sub = db.prepare('SELECT * FROM subscribers WHERE confirm_token=?').get(req.params.token);
  if (!sub) return res.status(404).send('Invalid or expired link');
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(sub.product_id);
  db.prepare('UPDATE subscribers SET confirmed=1 WHERE id=?').run(sub.id);
  res.redirect(`/changelog/${product.slug}?confirmed=1`);
});

app.get('/api/unsubscribe/:token', (req, res) => {
  const sub = db.prepare('SELECT * FROM subscribers WHERE unsubscribe_token=?').get(req.params.token);
  if (!sub) return res.status(404).send('Invalid link');
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(sub.product_id);
  db.prepare("UPDATE subscribers SET unsubscribed_at=datetime('now') WHERE id=?").run(sub.id);
  res.redirect(`/changelog/${product.slug}?unsubscribed=1`);
});

// ── Admin routes ───────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all();
  const rows = products.map(p => {
    const entryCount = db.prepare('SELECT COUNT(*) as n FROM entries WHERE product_id=?').get(p.id).n;
    const subCount = db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE product_id=? AND confirmed=1 AND unsubscribed_at IS NULL').get(p.id).n;
    return `<tr>
      <td style="padding:12px 16px"><a href="/admin/${p.slug}" style="color:#6366f1;font-weight:600">${p.name}</a></td>
      <td style="padding:12px 16px">${p.slug}</td>
      <td style="padding:12px 16px">${entryCount}</td>
      <td style="padding:12px 16px">${subCount}</td>
      <td style="padding:12px 16px"><a href="/changelog/${p.slug}" style="color:#6366f1" target="_blank">View Public →</a></td>
    </tr>`;
  }).join('');

  res.send(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Changelog Pub — Admin</title>
<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;color:#1e293b}
header{background:#6366f1;color:#fff;padding:16px 32px}.container{max-width:1000px;margin:32px auto;padding:0 24px}
.card{background:#fff;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:24px;margin-bottom:24px}
table{width:100%;border-collapse:collapse}th{background:#f1f5f9;padding:10px 16px;text-align:left;font-size:.8rem;color:#64748b;text-transform:uppercase}
td{border-bottom:1px solid #f1f5f9}input{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;font-size:.9rem;width:100%;margin-bottom:8px}
button{background:#6366f1;color:#fff;border:none;padding:10px 20px;border-radius:6px;cursor:pointer}</style></head>
<body>
<header><h1 style="font-size:1.4rem">📋 Changelog Pub — Admin</h1></header>
<div class="container">
  <div class="card">
    <h2 style="margin-bottom:16px">Products</h2>
    <table><thead><tr><th>Name</th><th>Slug</th><th>Entries</th><th>Subscribers</th><th>Link</th></tr></thead>
    <tbody>${rows || '<tr><td colspan=5 style="padding:24px;text-align:center;color:#94a3b8">No products yet</td></tr>'}</tbody></table>
  </div>
  <div class="card">
    <h2 style="margin-bottom:16px">Create Product</h2>
    <form onsubmit="createProduct(event)">
      <input id="pname" placeholder="Product name" required>
      <input id="pslug" placeholder="slug (e.g. my-app)">
      <input id="pdesc" placeholder="Short description">
      <input id="pcolor" placeholder="Accent color (e.g. #6366f1)" value="#6366f1">
      <button type="submit">+ Create Product</button>
    </form>
  </div>
</div>
<script>
async function createProduct(e) {
  e.preventDefault();
  const slug = document.getElementById('pslug').value || document.getElementById('pname').value.toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9-]/g,'');
  await fetch('/api/products',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('pname').value,slug,description:document.getElementById('pdesc').value,accent_color:document.getElementById('pcolor').value})});
  location.reload();
}
</script></body></html>`);
});

app.get('/admin/:slug', (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE slug=?').get(req.params.slug);
  if (!product) return res.status(404).send('Not found');
  const entries = db.prepare('SELECT * FROM entries WHERE product_id=? ORDER BY created_at DESC').all(product.id);
  const stats = {
    total: entries.length,
    published: entries.filter(e => e.is_published).length,
    subs: db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE product_id=? AND confirmed=1 AND unsubscribed_at IS NULL').get(product.id).n,
    emails: db.prepare('SELECT COUNT(*) as n FROM email_sends es JOIN entries e ON es.entry_id=e.id WHERE e.product_id=?').get(product.id).n,
  };
  const entryRows = entries.map(e => {
    const tags = JSON.parse(e.tags_json || '[]').join(', ');
    return `<tr>
      <td style="padding:10px 14px;font-weight:600">${e.title}</td>
      <td style="padding:10px 14px;color:#64748b">${e.version || '—'}</td>
      <td style="padding:10px 14px">${tags}</td>
      <td style="padding:10px 14px"><span style="color:${e.is_published?'#16a34a':'#f59e0b'};font-weight:600">${e.is_published?'Published':'Draft'}</span></td>
      <td style="padding:10px 14px">
        ${!e.is_published ? `<button onclick="publish(${e.id})" style="background:#16a34a;color:#fff;border:none;padding:4px 12px;border-radius:4px;cursor:pointer;margin-right:4px">Publish & Email</button>` : ''}
        <button onclick="deleteEntry(${e.id})" style="background:#dc2626;color:#fff;border:none;padding:4px 12px;border-radius:4px;cursor:pointer">Delete</button>
      </td>
    </tr>`;
  }).join('');

  res.send(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>${product.name} — Admin</title>
<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;color:#1e293b}
header{background:#6366f1;color:#fff;padding:16px 32px}header a{color:#c7d2fe;font-size:.85rem}
.container{max-width:1000px;margin:32px auto;padding:0 24px}.card{background:#fff;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08);padding:24px;margin-bottom:24px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:24px}
.stat{background:#fff;border-radius:10px;padding:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);text-align:center}
.stat .v{font-size:1.8rem;font-weight:700;color:#6366f1}.stat .l{font-size:.8rem;color:#64748b}
table{width:100%;border-collapse:collapse}th{background:#f1f5f9;padding:8px 14px;text-align:left;font-size:.8rem;color:#64748b;text-transform:uppercase}
td{border-bottom:1px solid #f1f5f9}input,textarea,select{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;font-size:.9rem;width:100%;margin-bottom:8px}
button.submit{background:#6366f1;color:#fff;border:none;padding:10px 20px;border-radius:6px;cursor:pointer}</style></head>
<body>
<header><a href="/">← All Products</a><h1 style="margin-top:4px">${product.name}</h1></header>
<div class="container">
  <div class="stats">
    <div class="stat"><div class="v">${stats.total}</div><div class="l">Total Entries</div></div>
    <div class="stat"><div class="v">${stats.published}</div><div class="l">Published</div></div>
    <div class="stat"><div class="v">${stats.subs}</div><div class="l">Subscribers</div></div>
    <div class="stat"><div class="v">${stats.emails}</div><div class="l">Emails Sent</div></div>
  </div>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2>Entries</h2>
      <a href="/changelog/${product.slug}" style="color:#6366f1;font-size:.9rem" target="_blank">View Public Page →</a>
    </div>
    <table><thead><tr><th>Title</th><th>Version</th><th>Tags</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody id="entryList">${entryRows || '<tr><td colspan=5 style="text-align:center;color:#94a3b8;padding:24px">No entries yet</td></tr>'}</tbody></table>
  </div>
  <div class="card">
    <h2 style="margin-bottom:16px">Write New Entry</h2>
    <form onsubmit="createEntry(event)">
      <input id="etitle" placeholder="Entry title" required>
      <input id="eversion" placeholder="Version (e.g. v2.5.0) — optional">
      <input id="etags" placeholder="Tags (comma-separated: feature, bugfix, improvement, breaking)">
      <textarea id="ebody" rows="8" placeholder="Entry body (Markdown supported)&#10;&#10;## New Features&#10;&#10;- **Dark Mode** is now available&#10;- Improved performance by 30%&#10;&#10;## Bug Fixes&#10;&#10;- Fixed login issue on Safari" required></textarea>
      <label style="display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:.9rem">
        <input type="checkbox" id="epublish" style="width:auto;margin:0"> Publish immediately & send to ${stats.subs} subscribers
      </label>
      <button type="submit" class="submit">+ Create Entry</button>
    </form>
  </div>
</div>
<script>
const PRODUCT_ID = ${product.id};
async function createEntry(e) {
  e.preventDefault();
  const tags = document.getElementById('etags').value.split(',').map(t=>t.trim()).filter(Boolean);
  const body = document.getElementById('ebody').value;
  const publish = document.getElementById('epublish').checked;
  const res = await fetch('/api/entries',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({product_id:PRODUCT_ID,title:document.getElementById('etitle').value,body_markdown:body,version:document.getElementById('eversion').value||null,tags,is_published:publish})});
  if(res.ok){const d=await res.json();if(publish){await fetch('/api/entries/'+d.id+'/publish',{method:'POST'});}location.reload();}
  else{alert('Error: '+await res.text());}
}
async function publish(id){if(!confirm('Publish and email all subscribers?'))return;await fetch('/api/entries/'+id+'/publish',{method:'POST'});location.reload();}
async function deleteEntry(id){if(!confirm('Delete this entry?'))return;await fetch('/api/entries/'+id,{method:'DELETE'});location.reload();}
</script></body></html>`);
});

// ── API ────────────────────────────────────────────────────────────────────────
app.post('/api/products', (req, res) => {
  const { name, slug, description, website_url, accent_color } = req.body;
  if (!name || !slug) return res.status(400).json({ error: 'name and slug required' });
  try {
    const r = db.prepare(
      `INSERT INTO products (name, slug, description, website_url, accent_color) VALUES (?,?,?,?,?)`
    ).run(name, slug, description || null, website_url || null, accent_color || '#6366f1');
    res.status(201).json({ id: r.lastInsertRowid, name, slug });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/api/products', (req, res) => {
  res.json(db.prepare('SELECT * FROM products').all());
});

app.post('/api/entries', (req, res) => {
  const { product_id, title, body_markdown, version, tags, is_published } = req.body;
  if (!product_id || !title) return res.status(400).json({ error: 'product_id and title required' });
  const html = mdToHtml(body_markdown || '');
  const r = db.prepare(
    `INSERT INTO entries (product_id, title, body_markdown, body_html, version, tags_json, is_published, published_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(product_id, title, body_markdown || '', html,
        version || null, JSON.stringify(tags || []),
        is_published ? 1 : 0, is_published ? new Date().toISOString() : null);
  res.status(201).json({ id: r.lastInsertRowid, title });
});

app.put('/api/entries/:id', (req, res) => {
  const { title, body_markdown, version, tags, is_published } = req.body;
  const html = mdToHtml(body_markdown || '');
  db.prepare(
    `UPDATE entries SET title=?, body_markdown=?, body_html=?, version=?, tags_json=?, is_published=?,
     published_at=CASE WHEN ?=1 AND published_at IS NULL THEN datetime('now') ELSE published_at END WHERE id=?`
  ).run(title, body_markdown, html, version, JSON.stringify(tags || []),
        is_published ? 1 : 0, is_published ? 1 : 0, req.params.id);
  res.json({ updated: true });
});

app.post('/api/entries/:id/publish', async (req, res) => {
  const entry = db.prepare('SELECT * FROM entries WHERE id=?').get(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Not found' });
  db.prepare("UPDATE entries SET is_published=1, published_at=datetime('now') WHERE id=?").run(entry.id);
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(entry.product_id);
  const subscribers = db.prepare(
    'SELECT * FROM subscribers WHERE product_id=? AND confirmed=1 AND unsubscribed_at IS NULL'
  ).all(entry.product_id);

  let sent = 0;
  for (const sub of subscribers) {
    const alreadySent = db.prepare('SELECT id FROM email_sends WHERE entry_id=? AND subscriber_id=?').get(entry.id, sub.id);
    if (alreadySent) continue;
    const unsubUrl = `${BASE_URL}/api/unsubscribe/${sub.unsubscribe_token}`;
    try {
      await sendChangelogEmail(sub, entry, product, unsubUrl);
      db.prepare('INSERT INTO email_sends (entry_id, subscriber_id) VALUES (?,?)').run(entry.id, sub.id);
      sent++;
    } catch (e) { console.error('Email failed:', e.message); }
  }
  res.json({ published: true, emails_sent: sent });
});

app.delete('/api/entries/:id', (req, res) => {
  db.prepare('DELETE FROM entries WHERE id=?').run(req.params.id);
  res.json({ deleted: true });
});

app.get('/api/products/:slug/subscribers', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE slug=?').get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  res.json(db.prepare('SELECT id, email, confirmed, subscribed_at, unsubscribed_at FROM subscribers WHERE product_id=? ORDER BY subscribed_at DESC').all(p.id));
});

app.get('/api/products/:slug/stats', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE slug=?').get(req.params.slug);
  if (!p) return res.status(404).json({ error: 'Not found' });
  res.json({
    total_entries: db.prepare('SELECT COUNT(*) as n FROM entries WHERE product_id=?').get(p.id).n,
    published_entries: db.prepare('SELECT COUNT(*) as n FROM entries WHERE product_id=? AND is_published=1').get(p.id).n,
    total_subscribers: db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE product_id=?').get(p.id).n,
    confirmed_subscribers: db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE product_id=? AND confirmed=1 AND unsubscribed_at IS NULL').get(p.id).n,
    emails_sent: db.prepare('SELECT COUNT(*) as n FROM email_sends es JOIN entries e ON es.entry_id=e.id WHERE e.product_id=?').get(p.id).n,
  });
});

app.listen(PORT, () => console.log(`Changelog Pub running on http://localhost:${PORT}`));
