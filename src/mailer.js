'use strict';
const nodemailer = require('nodemailer');

function createTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
}

async function sendConfirmationEmail(email, productName, confirmUrl) {
  if (!process.env.SMTP_USER) return;
  const transporter = createTransporter();
  await transporter.sendMail({
    from: `"${process.env.FROM_NAME || productName}" <${process.env.FROM_EMAIL || process.env.SMTP_USER}>`,
    to: email,
    subject: `Confirm your subscription to ${productName} updates`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:0 auto;padding:32px">
      <h2 style="color:#6366f1">Confirm your subscription</h2>
      <p>You requested to receive changelog updates for <strong>${productName}</strong>.</p>
      <p><a href="${confirmUrl}" style="display:inline-block;background:#6366f1;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;margin:16px 0">Confirm Subscription</a></p>
      <p style="color:#94a3b8;font-size:.85rem">If you didn't request this, you can safely ignore this email.</p>
    </div>`,
  });
}

async function sendChangelogEmail(subscriber, entry, product, unsubscribeUrl) {
  if (!process.env.SMTP_USER) return;
  const transporter = createTransporter();
  const tags = JSON.parse(entry.tags_json || '[]');
  const tagBadges = tags.map(t => `<span style="background:#e0e7ff;color:#6366f1;padding:2px 8px;border-radius:9999px;font-size:.75rem;margin-right:4px">${t}</span>`).join('');
  await transporter.sendMail({
    from: `"${process.env.FROM_NAME || product.name}" <${process.env.FROM_EMAIL || process.env.SMTP_USER}>`,
    to: subscriber.email,
    subject: `${product.name} update: ${entry.title}${entry.version ? ` (${entry.version})` : ''}`,
    html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
      <div style="background:${product.accent_color || '#6366f1'};padding:24px 32px;border-radius:12px 12px 0 0">
        <h1 style="color:#fff;margin:0;font-size:1.4rem">${product.name}</h1>
        <p style="color:rgba(255,255,255,.8);margin:4px 0 0;font-size:.9rem">Product Update</p>
      </div>
      <div style="background:#fff;padding:32px;border:1px solid #e2e8f0;border-top:none">
        <div style="margin-bottom:8px">${tagBadges}</div>
        ${entry.version ? `<p style="color:#94a3b8;font-size:.85rem;margin-bottom:8px">Version ${entry.version}</p>` : ''}
        <h2 style="margin:0 0 16px;color:#1e293b">${entry.title}</h2>
        <div style="color:#374151;line-height:1.7">${entry.body_html}</div>
        <div style="margin-top:24px">
          <a href="${process.env.BASE_URL}/changelog/${product.slug}" style="background:${product.accent_color || '#6366f1'};color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:.9rem">View on web →</a>
        </div>
      </div>
      <div style="padding:16px 32px;text-align:center;color:#94a3b8;font-size:.8rem">
        <a href="${unsubscribeUrl}" style="color:#94a3b8">Unsubscribe</a>
      </div>
    </div>`,
  });
}

module.exports = { sendConfirmationEmail, sendChangelogEmail };
