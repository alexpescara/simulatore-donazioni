Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);
const nowIso = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const cookie = (request, name) => (request.headers.get('Cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1) || '';
const cookieHeader = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
const csrfCookie = (value, maxAge = 28800) => `sim_csrf=${value}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Strict`;
const visitorCookie = value => `sim_visitor=${value}; Path=/; Max-Age=15552000; HttpOnly; Secure; SameSite=Lax`;
const safeEqual = (a, b) => { if (a.length !== b.length) return false; let out = 0; for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i); return out === 0; };
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function visitorHash(value) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function trackVisitor(request, env) {
  let raw = cookie(request, 'sim_visitor');
  if (!raw || !/^[A-Za-z0-9_-]{40,50}$/.test(raw)) raw = b64(crypto.getRandomValues(new Uint8Array(32)));
  const visitorId = await visitorHash(raw), current = nowIso();
  const existing = await env.DB.prepare('SELECT last_seen_at FROM analytics_visitors WHERE visitor_id=?').bind(visitorId).first();
  if (!existing) await env.DB.prepare('INSERT INTO analytics_visitors (visitor_id,first_seen_at,last_seen_at) VALUES (?,?,?)').bind(visitorId, current, current).run();
  else if (Date.parse(existing.last_seen_at) < Date.now() - 86400000) await env.DB.prepare('UPDATE analytics_visitors SET last_seen_at=? WHERE visitor_id=?').bind(current, visitorId).run();
  return { visitorId, setCookie: visitorCookie(raw) };
}
async function cleanupAnalytics(env) {
  try {
    const settings = await env.DB.prepare('SELECT last_cleanup_at FROM analytics_settings WHERE id=1').first();
    if (settings && Date.now() - Date.parse(settings.last_cleanup_at) < 86400000) return;
    const cutoff = new Date(Date.now() - 180 * 86400000).toISOString(), stamp = nowIso();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM analytics_visitors WHERE last_seen_at < ?').bind(cutoff),
      env.DB.prepare('UPDATE analytics_settings SET last_cleanup_at=? WHERE id=1').bind(stamp)
    ]);
  } catch (error) { console.error('Analytics cleanup failed:', error?.message || 'database error'); }
}
async function analyticsSummary(env) {
  const cutoff = new Date(Date.now() - 180 * 86400000).toISOString();
  const visitors = await env.DB.prepare('SELECT COUNT(*) AS count FROM analytics_visitors WHERE last_seen_at>=?').bind(cutoff).first();
  const conversions = await env.DB.prepare('SELECT COUNT(DISTINCT c.visitor_id) AS count FROM analytics_conversions c JOIN analytics_visitors v ON v.visitor_id=c.visitor_id WHERE v.last_seen_at>=?').bind(cutoff).first();
  const participationVisitors = await env.DB.prepare("SELECT COUNT(DISTINCT c.visitor_id) AS count FROM analytics_conversions c JOIN analytics_visitors v ON v.visitor_id=c.visitor_id WHERE v.last_seen_at>=? AND c.conversion_type='participation'").bind(cutoff).first();
  const proposalVisitors = await env.DB.prepare("SELECT COUNT(DISTINCT c.visitor_id) AS count FROM analytics_conversions c JOIN analytics_visitors v ON v.visitor_id=c.visitor_id WHERE v.last_seen_at>=? AND c.conversion_type='proposal'").bind(cutoff).first();
  const proposalEvents = await env.DB.prepare('SELECT COUNT(*) AS count FROM recipient_proposals WHERE created_at>=?').bind(cutoff).first();
  const participationEvents = await env.DB.prepare('SELECT COUNT(*) AS count FROM votes WHERE created_at>=?').bind(cutoff).first();
  const uniqueVisitors = Number(visitors.count), convertedVisitors = Number(conversions.count);
  return { uniqueVisitors, convertedVisitors, conversionRate: uniqueVisitors ? Math.round(convertedVisitors / uniqueVisitors * 1000) / 10 : 0, participationVisitors: Number(participationVisitors.count), proposalVisitors: Number(proposalVisitors.count), participationEvents: Number(participationEvents.count), proposalEvents: Number(proposalEvents.count), periodDays: 180 };
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}
async function adminSession(request, env) {
  if (!env.ADMIN_EMAIL || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;
  const raw = cookie(request, 'sim_admin');
  const csrf = cookie(request, 'sim_csrf');
  const parts = raw.split('.');
  if (parts.length !== 3 || !csrf || !safeEqual(csrf, parts[1]) || Number(parts[0]) < Date.now()) return null;
  const expected = await sign(`${parts[0]}.${parts[1]}`, env.SESSION_SECRET || '');
  if (!safeEqual(expected, parts[2])) return null;
  return { email: env.ADMIN_EMAIL };
}
async function requireAdmin(request, env, write = false) {
  const admin = await adminSession(request, env);
  if (!admin) return { response: fail(401, 'Accesso amministratore richiesto.') };
  if (write && (!cookie(request, 'sim_csrf') || !safeEqual(cookie(request, 'sim_csrf'), request.headers.get('X-CSRF-Token') || ''))) return { response: fail(403, 'Sessione scaduta. Ricarica la pagina e riprova.') };
  return { admin };
}
async function body(request) { try { return await request.json(); } catch { return {}; } }
async function campaign(env) {
  const row = await env.DB.prepare('SELECT * FROM campaigns WHERE id=1').first();
  if (!row) throw new Error('Campagna non inizializzata.');
  if (row.status === 'active' && row.closes_at && Date.parse(row.closes_at) <= Date.now()) row.status = 'closed';
  return row;
}
async function results(env) {
  const { results: recipients } = await env.DB.prepare(`SELECT r.id, r.name_it, r.name_en, SUM(v.amount) AS total FROM votes v JOIN recipients r ON r.id=v.recipient_id WHERE v.invalidated_at IS NULL GROUP BY r.id ORDER BY total DESC, r.name_it`).all();
  const total = recipients.reduce((n, r) => n + Number(r.total), 0);
  return { total, recipients, winners: recipients.length ? recipients.filter(r => Number(r.total) === Number(recipients[0].total)).map(r => r.id) : [] };
}
async function audit(env, email, action, type, recordId = null) {
  await env.DB.prepare('INSERT INTO admin_audit_log (admin_email,action,record_type,record_id) VALUES (?,?,?,?)').bind(email, action, type, recordId).run();
}
async function notifyAdmin(env, { subject, text, idempotencyKey }) {
  if (!env.RESEND_API_KEY || !env.ADMIN_EMAIL) return;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ from: 'onboarding@resend.dev', to: [env.ADMIN_EMAIL], subject, text })
    });
    if (!response.ok) console.error('Email notification failed:', response.status);
  } catch (error) { console.error('Email notification failed:', error?.message || 'network error'); }
}

async function api(request, env, url, ctx) {
  const method = request.method, path = url.pathname;
  if (path === '/api/analytics/visit' && method === 'POST') {
    const visitor = await trackVisitor(request, env);
    ctx.waitUntil(cleanupAnalytics(env));
    return json({ ok: true }, 200, { 'Set-Cookie': visitor.setCookie });
  }
  if ((path === '/api/votes' || path === '/api/proposals') && method === 'POST' && env.WRITE_LIMITER) {
    const limited = await env.WRITE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!limited.success) return fail(429, 'Troppe richieste. Riprova tra poco.');
  }
  if (path === '/api/health' && method === 'GET') return json({ ok: true });
  if (path === '/api/campaign' && method === 'GET') {
    const c = await campaign(env);
    const { results: recipients } = await env.DB.prepare('SELECT id,slug,name_it,name_en,kind FROM recipients WHERE active=1 ORDER BY kind,name_it').all();
    const payload = { title: c.title, status: c.status, startsAt: c.starts_at, closesAt: c.closes_at, recipients };
    if (c.status === 'closed') payload.results = await results(env);
    return json(payload);
  }
  if (path === '/api/activity' && method === 'GET') {
    const c = await campaign(env), page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1)), size = 10;
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM votes WHERE invalidated_at IS NULL').first();
    const { results: rows } = await env.DB.prepare('SELECT v.id,v.created_at,v.amount,r.name_it,r.name_en FROM votes v JOIN recipients r ON r.id=v.recipient_id WHERE v.invalidated_at IS NULL ORDER BY v.created_at DESC,v.id DESC LIMIT ? OFFSET ?').bind(size, (page - 1) * size).all();
    const items = rows.map(r => c.status === 'closed' ? { id: r.id, createdAt: r.created_at, recipient: { it: r.name_it, en: r.name_en }, amount: r.amount } : { id: r.id, createdAt: r.created_at, recipient: { it: r.name_it, en: r.name_en } });
    return json({ status: c.status, page, pageSize: size, totalPages: Math.max(1, Math.ceil(count.count / size)), items });
  }
  if (path === '/api/votes' && method === 'POST') {
    const data = await body(request), amount = Number(data.amount), recipientId = String(data.recipientId || '');
    if (!Number.isInteger(amount) || amount < 1 || amount > 200) return fail(400, 'Preferenza o importo non valido.');
    const c = await campaign(env); if (c.status !== 'active') return fail(409, 'La campagna non è attiva.');
    let visitor = null; try { visitor = await trackVisitor(request, env); } catch (error) { console.error('Visitor analytics unavailable:', error?.message || 'database error'); }
    const recipient = await env.DB.prepare('SELECT id,name_it FROM recipients WHERE id=? AND active=1').bind(recipientId).first();
    if (!recipient) return fail(400, 'Destinatario non disponibile.');
    const vote = await env.DB.prepare('INSERT INTO votes (recipient_id,amount) VALUES (?,?)').bind(recipientId, amount).run();
    if (visitor) try { await env.DB.prepare("INSERT OR IGNORE INTO analytics_conversions (visitor_id,conversion_type,created_at) VALUES (?,'participation',?)").bind(visitor.visitorId, nowIso()).run(); } catch (error) { console.error('Conversion analytics unavailable:', error?.message || 'database error'); }
    ctx.waitUntil(notifyAdmin(env, { subject: 'Nuova partecipazione registrata', text: `È stata registrata una partecipazione.\n\nDestinatario: ${recipient.name_it}\nImporto virtuale: € ${amount}\n\nI totali restano nascosti fino alla chiusura della campagna.`, idempotencyKey: `vote-${vote.meta.last_row_id}` }));
    return json({ accepted: true }, 201, visitor ? { 'Set-Cookie': visitor.setCookie } : {});
  }
  if (path === '/api/proposals' && method === 'POST') {
    const data = await body(request), name = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g, ' ') : '', amount = Number(data.amount);
    if (name.length < 2 || name.length > 100) return fail(400, 'Il nome deve contenere da 2 a 100 caratteri.');
    if (!Number.isInteger(amount) || amount < 1 || amount > 200) return fail(400, 'Importo non valido.');
    if ((await campaign(env)).status !== 'active') return fail(409, 'Le proposte sono chiuse.');
    let visitor = null; try { visitor = await trackVisitor(request, env); } catch (error) { console.error('Visitor analytics unavailable:', error?.message || 'database error'); }
    const proposalId = id(); await env.DB.prepare('INSERT INTO recipient_proposals (id,name,amount) VALUES (?,?,?)').bind(proposalId, name, amount).run();
    if (visitor) try { await env.DB.prepare("INSERT OR IGNORE INTO analytics_conversions (visitor_id,conversion_type,created_at) VALUES (?,'proposal',?)").bind(visitor.visitorId, nowIso()).run(); } catch (error) { console.error('Conversion analytics unavailable:', error?.message || 'database error'); }
    ctx.waitUntil(notifyAdmin(env, { subject: 'Nuova proposta di destinatario', text: `È stata inviata una proposta di destinatario.\n\nDestinatario: ${name}\nImporto virtuale proposto: € ${amount}\n\nPuoi esaminarla nel pannello amministratore: ${url.origin}/admin/`, idempotencyKey: `proposal-${proposalId}` }));
    return json({ accepted: true, proposalId }, 201, visitor ? { 'Set-Cookie': visitor.setCookie } : {});
  }
  if (path === '/api/admin/csrf' && method === 'GET') {
    const token = cookie(request, 'sim_csrf') || b64(crypto.getRandomValues(new Uint8Array(24)));
    return json({ token }, 200, { 'Set-Cookie': csrfCookie(token) });
  }
  if (path === '/api/admin/login' && method === 'POST') {
    if (env.LOGIN_LIMITER) {
      const limited = await env.LOGIN_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
      if (!limited.success) return fail(429, 'Troppi tentativi. Riprova più tardi.');
    }
    const csrf = cookie(request, 'sim_csrf');
    if (!csrf || !safeEqual(csrf, request.headers.get('X-CSRF-Token') || '')) return fail(403, 'Ricarica la pagina e riprova.');
    const data = await body(request), email = String(data.email || '').trim().toLowerCase(), password = String(data.password || '');
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !safeEqual(email, env.ADMIN_EMAIL.toLowerCase()) || !safeEqual(password, env.ADMIN_PASSWORD)) return fail(401, 'Credenziali non valide.');
    const expiry = String(Date.now() + 8 * 60 * 60 * 1000), session = `${expiry}.${csrf}.${await sign(`${expiry}.${csrf}`, env.SESSION_SECRET)}`;
    return json({ authenticated: true, csrfToken: csrf }, 200, { 'Set-Cookie': cookieHeader('sim_admin', session, 28800) });
  }
  if (path.startsWith('/api/admin/')) {
    if (path === '/api/admin/logout' && method === 'POST') {
      const auth = await requireAdmin(request, env, true); if (auth.response) return auth.response;
      return new Response(null, { status: 204, headers: { 'Set-Cookie': cookieHeader('sim_admin', '', 0) } });
    }
    const auth = await requireAdmin(request, env, method !== 'GET'); if (auth.response) return auth.response;
    if (path === '/api/admin/me' && method === 'GET') return json({ email: auth.admin.email });
    if (path === '/api/admin/overview' && method === 'GET') {
      const c = await campaign(env), proposals = await env.DB.prepare("SELECT id,name,amount,created_at FROM recipient_proposals WHERE status='pending' AND invalidated_at IS NULL ORDER BY created_at ASC").all(), count = await env.DB.prepare('SELECT COUNT(*) AS count FROM votes WHERE invalidated_at IS NULL').first();
      const { results: summaries } = await env.DB.prepare(`SELECT r.id,r.name_it,COUNT(v.id) AS count,COALESCE(SUM(v.amount),0) AS total FROM recipients r LEFT JOIN votes v ON v.recipient_id=r.id AND v.invalidated_at IS NULL GROUP BY r.id HAVING COUNT(v.id)>0 ORDER BY total DESC,r.name_it`).all();
      const proposalsSummary = await env.DB.prepare(`SELECT status,COUNT(*) AS count,COALESCE(SUM(amount),0) AS total FROM recipient_proposals WHERE invalidated_at IS NULL GROUP BY status`).all();
      return json({ campaign: { ...c, status: c.status }, proposals: proposals.results, results: await results(env), participationCount: count.count, analytics: await analyticsSummary(env), donationSummary: summaries, proposalSummary: proposalsSummary.results });
    }
    const voteList = path.match(/^\/api\/admin\/votes$/);
    if (voteList && method === 'GET') {
      const page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1)), size = 20;
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM votes').first();
      const { results: rows } = await env.DB.prepare(`SELECT v.id,v.recipient_id,v.amount,v.created_at,v.invalidated_at,v.invalidated_by,r.name_it FROM votes v JOIN recipients r ON r.id=v.recipient_id ORDER BY v.created_at DESC,v.id DESC LIMIT ? OFFSET ?`).bind(size,(page-1)*size).all();
      const { results: recipients } = await env.DB.prepare('SELECT id,name_it FROM recipients ORDER BY name_it').all();
      return json({ items: rows, recipients, page, pageSize: size, total: Number(count.count), totalPages: Math.max(1,Math.ceil(count.count/size)) });
    }
    const proposalList = path.match(/^\/api\/admin\/proposals$/);
    if (proposalList && method === 'GET') {
      const page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1)), size = 20;
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM recipient_proposals').first();
      const { results: rows } = await env.DB.prepare('SELECT id,name,amount,status,created_at,reviewed_at,reviewed_by,invalidated_at,invalidated_by FROM recipient_proposals ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').bind(size,(page-1)*size).all();
      return json({ items: rows, page, pageSize: size, total: Number(count.count), totalPages: Math.max(1,Math.ceil(count.count/size)) });
    }
    const votePath = path.match(/^\/api\/admin\/votes\/(\d+)$/);
    if (votePath && method === 'PATCH') {
      const voteId = Number(votePath[1]), data = await body(request), amount = Number(data.amount), recipientId = String(data.recipientId || '');
      if (!Number.isInteger(amount) || amount < 1 || amount > 200) return fail(400,'Importo non valido.');
      const vote = await env.DB.prepare('SELECT id FROM votes WHERE id=? AND invalidated_at IS NULL').bind(voteId).first();
      if (!vote) return fail(404,'Partecipazione non trovata o già annullata.');
      const recipient = await env.DB.prepare('SELECT id FROM recipients WHERE id=?').bind(recipientId).first();
      if (!recipient) return fail(400,'Destinatario non valido.');
      await env.DB.prepare('UPDATE votes SET recipient_id=?,amount=? WHERE id=? AND invalidated_at IS NULL').bind(recipientId,amount,voteId).run();
      await audit(env,auth.admin.email,'edit_vote','vote',String(voteId)); return json({ updated:true });
    }
    if (votePath && method === 'DELETE') {
      const voteId = Number(votePath[1]), stamp = nowIso();
      const update = await env.DB.prepare('UPDATE votes SET invalidated_at=?,invalidated_by=? WHERE id=? AND invalidated_at IS NULL').bind(stamp,auth.admin.email,voteId).run();
      if (!update.meta.changes) return fail(404,'Partecipazione non trovata o già annullata.');
      await audit(env,auth.admin.email,'invalidate_vote','vote',String(voteId)); return json({ invalidated:true });
    }
    const proposalRecordPath = path.match(/^\/api\/admin\/proposals\/([\w-]+)$/);
    if (proposalRecordPath && method === 'PATCH') {
      const proposalId = proposalRecordPath[1], data = await body(request), name = typeof data.name==='string'?data.name.trim().replace(/\s+/g,' '):'', amount = data.amount === null || data.amount === '' ? null : Number(data.amount);
      if (name.length<2 || name.length>100) return fail(400,'Il nome deve contenere da 2 a 100 caratteri.');
      if (amount !== null && (!Number.isInteger(amount)||amount<1||amount>200)) return fail(400,'Importo non valido.');
      const proposal = await env.DB.prepare('SELECT id,status FROM recipient_proposals WHERE id=? AND invalidated_at IS NULL').bind(proposalId).first();
      if (!proposal) return fail(404,'Proposta non trovata o già annullata.');
      const statements = [env.DB.prepare('UPDATE recipient_proposals SET name=?,amount=? WHERE id=? AND invalidated_at IS NULL').bind(name,amount,proposalId)];
      if (proposal.status==='approved') {
        statements.push(env.DB.prepare('UPDATE recipients SET name_it=?,name_en=? WHERE proposal_id=?').bind(name,name,proposalId));
        if (amount === null) statements.push(env.DB.prepare('UPDATE votes SET invalidated_at=?,invalidated_by=? WHERE source_proposal_id=? AND invalidated_at IS NULL').bind(nowIso(),auth.admin.email,proposalId));
        else statements.push(env.DB.prepare('UPDATE votes SET amount=? WHERE source_proposal_id=? AND invalidated_at IS NULL').bind(amount,proposalId));
      }
      await env.DB.batch(statements); await audit(env,auth.admin.email,'edit_proposal','recipient_proposal',proposalId); return json({ updated:true });
    }
    if (proposalRecordPath && method === 'DELETE') {
      const proposalId=proposalRecordPath[1], stamp=nowIso();
      const proposal=await env.DB.prepare('SELECT id,status FROM recipient_proposals WHERE id=? AND invalidated_at IS NULL').bind(proposalId).first();
      if (!proposal) return fail(404,'Proposta non trovata o già annullata.');
      const statements=[env.DB.prepare('UPDATE recipient_proposals SET invalidated_at=?,invalidated_by=? WHERE id=? AND invalidated_at IS NULL').bind(stamp,auth.admin.email,proposalId)];
      if (proposal.status==='approved') statements.push(env.DB.prepare('UPDATE votes SET invalidated_at=?,invalidated_by=? WHERE source_proposal_id=? AND invalidated_at IS NULL').bind(stamp,auth.admin.email,proposalId));
      if (proposal.status==='approved') statements.push(env.DB.prepare('UPDATE recipients SET active=0 WHERE proposal_id=?').bind(proposalId));
      await env.DB.batch(statements); await audit(env,auth.admin.email,'invalidate_proposal','recipient_proposal',proposalId); return json({ invalidated:true });
    }
    if (path === '/api/admin/campaign/start' && method === 'POST') {
      const days = Number((await body(request)).durationDays || env.CAMPAIGN_DURATION_DAYS || 30);
      if (!Number.isInteger(days) || days < 1 || days > 365) return fail(400, 'Durata non valida.');
      const start = nowIso(), close = new Date(Date.now() + days * 86400000).toISOString();
      const update = await env.DB.prepare("UPDATE campaigns SET status='active',duration_days=?,starts_at=?,closes_at=?,closed_at=NULL WHERE id=1 AND status='draft'").bind(days, start, close).run();
      if (!update.meta.changes) return fail(409, 'La campagna è già stata avviata o chiusa.');
      await audit(env, auth.admin.email, 'start_campaign', 'campaign', '1'); return json({ campaign: await campaign(env) });
    }
    if (path === '/api/admin/campaign/close' && method === 'POST') {
      const update = await env.DB.prepare("UPDATE campaigns SET status='closed',closed_at=? WHERE id=1 AND status='active'").bind(nowIso()).run();
      if (!update.meta.changes) return fail(409, 'La campagna non è attiva.');
      await audit(env, auth.admin.email, 'close_campaign', 'campaign', '1'); return json({ closed: true });
    }
    const proposalPath = path.match(/^\/api\/admin\/proposals\/([\w-]+)\/(approve|reject)$/);
    if (proposalPath && method === 'POST') {
      const [, proposalId, decision] = proposalPath, proposal = await env.DB.prepare("SELECT id,name,amount,created_at FROM recipient_proposals WHERE id=? AND status='pending' AND invalidated_at IS NULL").bind(proposalId).first();
      if (!proposal) return fail(404, 'Proposta non trovata o già gestita.');
      if (decision === 'approve' && (await campaign(env)).status !== 'active') return fail(409, 'La campagna è chiusa: la proposta non può essere approvata con la partecipazione.');
      const stamp = nowIso(), status = decision === 'approve' ? 'approved' : 'rejected';
      const statements = [];
      if (decision === 'approve') {
        const recipientId = id();
        statements.push(env.DB.prepare('INSERT INTO recipients (id,name_it,name_en,kind,proposal_id) SELECT ?,name,name,\'approved\',id FROM recipient_proposals WHERE id=? AND status=\'pending\'').bind(recipientId, proposalId));
        if (proposal.amount != null) statements.push(env.DB.prepare('INSERT INTO votes (recipient_id,amount,created_at,source_proposal_id) SELECT ?,amount,created_at,id FROM recipient_proposals WHERE id=? AND status=\'pending\' AND amount IS NOT NULL AND invalidated_at IS NULL').bind(recipientId, proposalId));
      }
      statements.push(env.DB.prepare('UPDATE recipient_proposals SET status=?,reviewed_at=?,reviewed_by=? WHERE id=? AND status=\'pending\'').bind(status, stamp, auth.admin.email, proposalId));
      await env.DB.batch(statements); await audit(env, auth.admin.email, `${decision}_proposal`, 'recipient_proposal', proposalId); return json({ updated: true });
    }
  }
  return fail(404, 'Percorso non trovato.');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, env, url, ctx);
      if (url.pathname.startsWith('/admin-assets/')) return env.ASSETS.fetch(new Request(new URL(`/admin/${url.pathname.slice('/admin-assets/'.length)}`, url), request));
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff'); headers.set('Referrer-Policy', 'strict-origin-when-cross-origin'); headers.set('X-Frame-Options', 'DENY');
      if (url.pathname.startsWith('/api/')) headers.set('Cache-Control', 'no-store');
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      console.error(error); return fail(500, 'Errore interno. Riprova più tardi.');
    }
  }
};

