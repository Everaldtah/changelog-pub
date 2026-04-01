# changelog-pub

**Public changelog publisher with email subscriber digests.** Write product updates in Markdown, publish them to a beautiful public page, and automatically email your subscriber list every time you ship something new.

## The Problem

Most SaaS products have no public changelog. Customers don't know what's being built. Trust erodes. Churn increases. Existing tools like Beamer ($49/month) and Headway ($29/month) are overpriced and SaaS-only. There's no good open-source, self-hostable option with built-in email subscribers.

changelog-pub gives you a complete changelog system — writer, publisher, and emailer — that you own and run yourself.

## Features

- **Multi-product support** — manage changelogs for multiple products from one admin
- **Markdown editor** — write rich updates with headings, lists, code, and bold/italic
- **Version tags** — badge each entry with a version number (v2.4.0)
- **Tag system** — color-coded tags: feature, bugfix, improvement, breaking
- **Draft / publish workflow** — write drafts, publish when ready
- **Email subscriber list** — double opt-in confirmation emails
- **Automatic email blast** — publish an entry → all confirmed subscribers get it instantly
- **Unsubscribe management** — one-click unsubscribe links in every email
- **Beautiful public changelog page** — timeline layout with version badges, relative timestamps
- **Admin dashboard** — per-product entry management with stats
- **REST API** — integrate with CI/CD to auto-publish on deploy

## Tech Stack

- **Node.js** / Express
- **SQLite** via better-sqlite3 (zero-config)
- **nodemailer** for email delivery
- **uuid** for secure tokens

## Installation

```bash
git clone https://github.com/Everaldtah/changelog-pub
cd changelog-pub
npm install
cp .env.example .env
# Edit .env with your SMTP credentials
node src/index.js
```

Open http://localhost:3000 — a demo product with 4 entries and 8 subscribers is pre-loaded.

## Usage

### Admin Dashboard
- `GET /` — list all products, create new products
- `GET /admin/:slug` — manage entries for a product, write new entries, publish

### Public Changelog
- `GET /changelog/:slug` — public page (share this URL with users)

### Writing an Entry
1. Go to `/admin/your-product`
2. Fill in title, version, tags, and Markdown body
3. Check "Publish immediately" to push to subscribers now, or save as draft
4. Click **Create Entry**

### Publishing a Draft
Click **Publish & Email** next to any draft entry — sends to all confirmed subscribers instantly.

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/products` | Create a product |
| `GET` | `/api/products` | List all products |
| `POST` | `/api/entries` | Create entry |
| `PUT` | `/api/entries/:id` | Update entry |
| `POST` | `/api/entries/:id/publish` | Publish + email subscribers |
| `DELETE` | `/api/entries/:id` | Delete entry |
| `POST` | `/api/subscribe/:slug` | Subscribe email to changelog |
| `GET` | `/api/confirm/:token` | Confirm subscription |
| `GET` | `/api/unsubscribe/:token` | Unsubscribe |
| `GET` | `/api/products/:slug/subscribers` | List subscribers |
| `GET` | `/api/products/:slug/stats` | Stats: entries, subscribers, emails sent |

### Example: publish from CI/CD

```bash
curl -X POST http://localhost:3000/api/entries \
  -H "Content-Type: application/json" \
  -d '{
    "product_id": 1,
    "title": "v2.5.0 — Performance improvements",
    "body_markdown": "## Changes\n\n- 50% faster load times\n- Fixed Safari bug",
    "version": "v2.5.0",
    "tags": ["improvement", "bugfix"],
    "is_published": true
  }'
```

## Monetization Model

| Plan | Price | Notes |
|------|-------|-------|
| Self-hosted | Free | Forever, unlimited everything |
| Hosted Starter | $14/month | 1 product, unlimited subscribers + custom domain |
| Hosted Pro | $29/month | 5 products + analytics + priority support |
| Agency | $79/month | Unlimited products + white-label |

**Why it makes money:** Beamer has 10,000+ paying customers at $49/month. The open-source self-hosted version drives word-of-mouth; the hosted version converts teams that don't want to manage infrastructure. Every SaaS founder needs this immediately after launch.

## License

MIT
