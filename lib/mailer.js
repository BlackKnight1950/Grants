'use strict';
/**
 * Outgoing email. Three ways to send, tried in this order:
 *
 *   1. MAIL_WEBHOOK_URL  The app POSTs {to, subject, text, html} as JSON to a URL you control. This is the easiest route
 *                        inside a County Microsoft 365 tenant: a Power Automate flow ("When an HTTP request is received"
 *                        then "Send an email (V2)") sends the message from a mailbox IT already approved. Add
 *                        MAIL_WEBHOOK_TOKEN to send "Authorization: Bearer <token>" with it.
 *   2. SMTP_HOST         Any SMTP service (SendGrid, Postmark, Amazon SES, an approved relay). Also set SMTP_PORT (587 default),
 *                        SMTP_USER, SMTP_PASS, SMTP_SECURE=1 for port 465, and MAIL_FROM.
 *   3. Neither           Nothing is sent. The message is still written to the "Reminder Emails" sheet with status
 *                        "Not sent: email is not set up", so you can see exactly what people would receive.
 *
 * Reminder emails contain award names, task names and dates and a link back to the app. They never contain dollar amounts,
 * salaries or staff names, because email leaves the system you control.
 */
const https = require('https');
const http = require('http');
const { URL } = require('url');

function configured() {
  if (process.env.MAIL_WEBHOOK_URL) return 'webhook';
  if (process.env.SMTP_HOST) return 'smtp';
  return '';
}

function postJson(urlStr, body, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(urlStr); } catch (e) { return reject(new Error('MAIL_WEBHOOK_URL is not a valid URL.')); }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return reject(new Error('MAIL_WEBHOOK_URL must start with https://'));
    const data = Buffer.from(JSON.stringify(body));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request({ method: 'POST', hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': data.length }, headers || {}), timeout: timeoutMs || 15000 }, (res) => {
      let buf = ''; res.on('data', (c) => { if (buf.length < 2000) buf += c; });
      res.on('end', () => (res.statusCode >= 200 && res.statusCode < 300 ? resolve({ status: res.statusCode }) : reject(new Error('The mail webhook answered ' + res.statusCode + (buf ? ': ' + buf.replace(/\s+/g, ' ').slice(0, 120) : '')))));
    });
    req.on('timeout', () => req.destroy(new Error('The mail webhook did not answer in time.')));
    req.on('error', reject);
    req.end(data);
  });
}

let smtp = null;
function smtpTransport() {
  if (smtp) return smtp;
  let nodemailer; try { nodemailer = require('nodemailer'); } catch (e) { throw new Error('SMTP is set up but the "nodemailer" package is not installed. Run npm install.'); }
  const port = parseInt(process.env.SMTP_PORT, 10) || 587;
  smtp = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: process.env.SMTP_SECURE === '1' || port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
  return smtp;
}

const clean = (s) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim();
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Sends one message. Never throws: returns { ok, via, error }. */
async function send(msg, hooks) {
  const to = clean(msg.to).toLowerCase(); const subject = clean(msg.subject).slice(0, 200);
  if (!EMAIL_RE.test(to)) return { ok: false, via: '', error: 'Not a valid email address: ' + to.slice(0, 60) };
  const via = (hooks && hooks.via) || configured();
  if (!via) return { ok: false, via: '', error: 'Not sent: email is not set up' };
  try {
    if (via === 'webhook') {
      await postJson(process.env.MAIL_WEBHOOK_URL, { to, subject, text: String(msg.text || ''), html: String(msg.html || ''), from: process.env.MAIL_FROM || undefined },
        process.env.MAIL_WEBHOOK_TOKEN ? { Authorization: 'Bearer ' + process.env.MAIL_WEBHOOK_TOKEN } : {});
      return { ok: true, via };
    }
    const from = process.env.MAIL_FROM; if (!from) return { ok: false, via, error: 'MAIL_FROM is not set' };
    await smtpTransport().sendMail({ from, to, subject, text: String(msg.text || ''), html: String(msg.html || '') });
    return { ok: true, via };
  } catch (e) { return { ok: false, via, error: String(e.message || e).replace(/\s+/g, ' ').slice(0, 200) }; }
}

module.exports = { send, configured, EMAIL_RE };
