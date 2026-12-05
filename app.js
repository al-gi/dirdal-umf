(() => {
'use strict';

const cfg = window.DUMF_CONFIG || {};
// ?demo i adressa viser eksempeldata utan å røre databasen
const DEMO = new URLSearchParams(location.search).has('demo') || !(cfg.supabaseUrl && cfg.supabaseAnonKey);
const BOOKS = window.BIBLE;
const BY = Object.fromEntries(BOOKS.map(b => [b.id, b]));
const TOTAL_CH = BOOKS.reduce((s, b) => s + b.ch, 0);
const DEFAULT_NAME = 'Dirdal Unge Mannsforening';

const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

/* =====================================================================
   Lagring: Supabase når config.js er fylt ut, elles demo i nettlesaren
   ===================================================================== */
function supabaseStore() {
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const here = location.origin + location.pathname;
  const now = () => new Date().toISOString();
  return {
    async session() { return ok(await sb.auth.getSession()).session; },
    onAuth(fn) { sb.auth.onAuthStateChange((ev, s) => fn(ev, s)); },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    // Fornamn + eige passord for dei som har e-postbrukar (Supabase-funksjonen namn-login)
    async signInByName(name, password) {
      let d = {};
      try {
        const res = await fetch(`${cfg.supabaseUrl}/functions/v1/namn-login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey },
          body: JSON.stringify({ name, password }),
        });
        d = await res.json();
      } catch { d = {}; }
      if (d.session) ok(await sb.auth.setSession(d.session));
      return d;
    },
    async signUp(email, password, name, code) {
      return ok(await sb.auth.signUp({ email, password, options: { data: { name, invite_code: code }, emailRedirectTo: here } }));
    },
    async reset(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: here })); },
    async setPassword(password) { ok(await sb.auth.updateUser({ password })); },
    async signOut() { await sb.auth.signOut(); },
    async loadAll() {
      const [m, t, p, i, mb, r, w, at, cm, pv, vs, pc, po, pvt, mp, mpo, mpv] = await Promise.all([
        sb.from('meetings').select('*'),
        sb.from('threads').select('*').order('last_at', { ascending: false }),
        sb.from('profiles').select('id,name').order('name'),
        sb.from('group_info').select('*').eq('id', 1).maybeSingle(),
        sb.from('members').select('*').order('sort').order('name'),
        sb.from('readings').select('*'),
        sb.from('wiki').select('*').order('updated_at', { ascending: false }),
        sb.from('attendance').select('*'),
        sb.from('meeting_comments').select('*').order('created_at'),
        sb.from('proposal_votes').select('*'),
        sb.from('verses').select('*').order('created_at'),
        sb.from('podcasts').select('*').order('created_at'),
        sb.from('poll_options').select('*').order('sort'),
        sb.from('poll_votes').select('*'),
        sb.from('meeting_polls').select('*').order('created_at'),
        sb.from('meeting_poll_options').select('*').order('sort'),
        sb.from('meeting_poll_votes').select('*'),
      ]);
      // Tabellar frå oppdatering-2/3.sql: manglar dei, går resten likevel
      const soft = x => (x.error ? [] : x.data);
      return { meetings: ok(m), threads: ok(t), profiles: ok(p), info: ok(i), members: ok(mb), readings: soft(r), wiki: soft(w),
        attendance: soft(at), comments: soft(cm), votes: soft(pv), verses: soft(vs), podcasts: soft(pc), pollOptions: soft(po), pollVotes: soft(pvt),
        mPolls: soft(mp), mPollOptions: soft(mpo), mPollVotes: soft(mpv),
        needsUpdate: [r, w].some(x => x.error) ? 'oppdatering-2.sql' : [at, cm, pv].some(x => x.error) ? 'oppdatering-3.sql' : vs.error ? 'oppdatering-4.sql'
          : (m.data && m.data.length && !('status' in m.data[0])) ? 'oppdatering-5.sql' : pc.error ? 'oppdatering-9.sql' : (po.error || pvt.error) ? 'oppdatering-10.sql'
          : (m.data && m.data.length && !('kind' in m.data[0])) ? 'oppdatering-11.sql' : (mp.error || mpo.error || mpv.error) ? 'oppdatering-12.sql' : null };
    },
    // Avstemming på samlingar (oppdatering-12.sql)
    async addMeetingPoll(poll, options) {
      const created = ok(await sb.from('meeting_polls').insert(poll).select().single());
      if (options.length) ok(await sb.from('meeting_poll_options').insert(options.map((o, i) => ({ ...o, poll_id: created.id, sort: i }))));
    },
    async addMeetingPollOption(row) { ok(await sb.from('meeting_poll_options').insert(row)); },
    async deleteMeetingPollOption(id) { ok(await sb.from('meeting_poll_options').delete().eq('id', id)); },
    async meetingPollVote(optionId, on) { ok(await sb.rpc('meeting_poll_vote', { p_option: optionId, p_on: !!on })); },
    async updateMeetingPoll(id, fields) { ok(await sb.from('meeting_polls').update(fields).eq('id', id)); },
    async deleteMeetingPoll(id) { ok(await sb.from('meeting_polls').delete().eq('id', id)); },
    // Besøksteljing (oppdatering-7.sql). Feil her skal aldri stoppe sida.
    async logVisit() { await sb.rpc('log_visit'); },
    async addVerse(row) { ok(await sb.from('verses').insert(row)); },
    async deleteVerse(id) { ok(await sb.from('verses').delete().eq('id', id)); },
    async addPodcast(row) { ok(await sb.from('podcasts').insert(row)); },
    async deletePodcast(id) { ok(await sb.from('podcasts').delete().eq('id', id)); },
    async setAttendance(meetingId, status) {
      const uid = (await this.session()).user.id;
      if (!status) ok(await sb.from('attendance').delete().eq('meeting_id', meetingId).eq('user_id', uid));
      else ok(await sb.from('attendance').upsert({ meeting_id: meetingId, user_id: uid, status, updated_at: now() }, { onConflict: 'meeting_id,user_id' }));
    },
    async addComment(row) { ok(await sb.from('meeting_comments').insert(row)); },
    async deleteComment(id) { ok(await sb.from('meeting_comments').delete().eq('id', id)); },
    async vote(commentId, on) {
      const uid = (await this.session()).user.id;
      if (on) ok(await sb.from('proposal_votes').insert({ comment_id: commentId, user_id: uid }));
      else ok(await sb.from('proposal_votes').delete().eq('comment_id', commentId).eq('user_id', uid));
    },
    async addReading(row) { ok(await sb.from('readings').insert(row)); },
    async deleteReading(id) { ok(await sb.from('readings').delete().eq('id', id)); },
    async saveWiki(p) {
      const { id, ...row } = p; row.updated_at = now(); row.updated_by = (await this.session())?.user.id;
      if (id) ok(await sb.from('wiki').update(row).eq('id', id));
      else ok(await sb.from('wiki').insert(row));
    },
    async deleteWiki(id) { ok(await sb.from('wiki').delete().eq('id', id)); },
    async saveMember(m) {
      const { id, ...row } = m;
      if (id) ok(await sb.from('members').update(row).eq('id', id));
      else ok(await sb.from('members').insert(row));
    },
    async deleteMember(id) { ok(await sb.from('members').delete().eq('id', id)); },
    async saveMeeting(m) {
      const { id, ...row } = m; row.updated_at = now();
      if (id) { ok(await sb.from('meetings').update(row).eq('id', id)); return id; }
      return ok(await sb.from('meetings').insert(row).select('id').single()).id;
    },
    async deleteMeeting(id) { ok(await sb.from('meetings').delete().eq('id', id)); },
    async saveInfo(info) { ok(await sb.from('group_info').update({ ...info, updated_at: now() }).eq('id', 1)); },
    async saveName(id, name) { ok(await sb.from('profiles').update({ name }).eq('id', id)); },
    async addThread(title, body, poll) {
      const row = { title, body };
      if (poll) row.poll_multi = !!poll.multi;
      const t = ok(await sb.from('threads').insert(row).select('id').single());
      if (poll) ok(await sb.from('poll_options').insert(poll.options.map((label, i) => ({ thread_id: t.id, label, sort: i }))));
    },
    async pollVote(optionId, on) { ok(await sb.rpc('poll_vote', { p_option: optionId, p_on: !!on })); },
    async closePoll(threadId, closed) { ok(await sb.from('threads').update({ poll_closed: !!closed }).eq('id', threadId)); },
    async deleteThread(id) { ok(await sb.from('threads').delete().eq('id', id)); },
    async replies(threadId) { return ok(await sb.from('replies').select('*').eq('thread_id', threadId).order('created_at')); },
    async addReply(threadId, body) { ok(await sb.from('replies').insert({ thread_id: threadId, body })); },
    async deleteReply(id) { ok(await sb.from('replies').delete().eq('id', id)); },
    async pushSettings() { return ok(await sb.rpc('my_push_settings')); },
    async savePushPrefs(p) {
      ok(await sb.rpc('save_push_prefs', {
        p_enabled: !!p.enabled, p_meeting: !!p.meeting, p_wiki: !!p.wiki, p_forum: !!p.forum, p_site: !!p.site,
      }));
    },
    async savePushSubscription(sub, label) {
      const keys = sub.keys || {};
      return ok(await sb.rpc('save_push_subscription', {
        p_endpoint: sub.endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_label: label || '',
      }));
    },
    async deletePushSubscription(endpoint) { ok(await sb.rpc('delete_push_subscription', { p_endpoint: endpoint })); },
    async deleteAllPushSubscriptions() { ok(await sb.rpc('delete_all_push_subscriptions')); },
    live(fn) { sb.channel('endringar').on('postgres_changes', { event: '*', schema: 'public' }, p => fn(p.table)).subscribe(); },
  };
}

function demoStore() {
  const KEY = 'dumf-demo-v1';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  const iso = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return localDate(d); };
  const seed = () => ({
    info: { name: DEFAULT_NAME, when_text: 'Annakvar torsdag kl. 19.30 (eksempel)', about: 'Dette er eksempeltekst i demomodus. Her skriv de kort om gruppa.' },
    profiles: [{ id: 'demo', name: 'Deg (demo)' }, { id: 'demo2', name: 'Eksempel-medlem' }],
    members: [
      { id: uid(), sort: 1, name: 'Eksempel A', role: 'Formann (eksempel)', address: 'Dirdalsvegen 1', postcode: '4335', place: 'Dirdal', phone: '000 00 000', email: null },
      { id: uid(), sort: 2, name: 'Eksempel B', role: 'Nest formann (eksempel)', address: 'Kyrkjevegen 2', postcode: '4335', place: 'Dirdal', phone: null, email: 'eksempel@example.com' },
    ],
    meetings: [
      { id: uid(), date: iso(-42), time: '19:30', book: 'MRK', ch_from: 1, ch_to: 1, verses: '', topic: '', host: 'Eksempel A', note: '' },
      { id: uid(), date: iso(-28), time: '19:30', book: 'MRK', ch_from: 2, ch_to: 3, verses: '', topic: '', host: 'Eksempel B', note: 'Eksempelnotat.' },
      { id: uid(), date: iso(-14), time: '19:30', book: 'MRK', ch_from: 4, ch_to: 4, verses: '1–34', topic: 'Likningane', host: 'Eksempel A', note: '' },
      { id: uid(), date: iso(7), time: '19:30', book: 'MRK', ch_from: 5, ch_to: 5, verses: '', topic: '', host: 'Eksempel C', note: 'Eksempel: ta med kaffi.' },
    ],
    readings: [{ id: uid(), book: 'JON', ch_from: 1, ch_to: 4, read_on: null, note: 'Eksempel: lese før sida fanst' }],
    wiki: [{ id: uid(), title: 'Eksempel: Bibelleseplanar', body: 'Eksempelside i demomodus.\nTips: https://www.bibel.no', tags: ['tips', 'lesing'], author: 'demo2', updated_by: 'demo2', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }],
    threads: [{ id: uid(), title: 'Eksempel: Kvifor talar Jesus i likningar?', body: 'Dette er eit eksempelinnlegg i demomodus.', author: 'demo2', created_at: new Date(Date.now() - 864e5 * 3).toISOString(), last_at: new Date(Date.now() - 864e5 * 3).toISOString() }],
    replies: [],
  });
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { db = seed(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
  const ts = () => new Date().toISOString();
  return {
    async session() { return { user: { id: 'demo' } }; },
    onAuth() {},
    async signIn() {}, async signUp() {}, async signInByName() { return { match: false }; }, async reset() {}, async setPassword() {},
    async signOut() { try { localStorage.removeItem(KEY); } catch {} location.reload(); },
    async loadAll() { return JSON.parse(JSON.stringify({ meetings: db.meetings, threads: [...db.threads].sort((a, b) => b.last_at.localeCompare(a.last_at)), profiles: db.profiles, info: db.info, members: [...(db.members || [])].sort((a, b) => a.sort - b.sort), readings: db.readings || [], wiki: [...(db.wiki || [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
      attendance: db.attendance || [], comments: db.comments || [], votes: db.votes || [], verses: db.verses || [], podcasts: db.podcasts || [], pollOptions: db.pollOptions || [], pollVotes: db.pollVotes || [],
      mPolls: db.mPolls || [], mPollOptions: db.mPollOptions || [], mPollVotes: db.mPollVotes || [] })); },
    async addMeetingPoll(poll, options) {
      const id = uid();
      (db.mPolls ||= []).push({ multi: true, closed: false, ...poll, id, created_by: 'demo', created_at: ts() });
      (db.mPollOptions ||= []).push(...options.map((o, i) => ({ label: '', ...o, id: uid(), poll_id: id, sort: i, added_by: 'demo' })));
      save();
    },
    async addMeetingPollOption(row) { (db.mPollOptions ||= []).push({ label: '', ...row, id: uid(), sort: 99, added_by: 'demo' }); save(); },
    async deleteMeetingPollOption(id) { db.mPollOptions = (db.mPollOptions || []).filter(o => o.id !== id); db.mPollVotes = (db.mPollVotes || []).filter(v => v.option_id !== id); save(); },
    async meetingPollVote(optionId, on) {
      const o = (db.mPollOptions || []).find(x => x.id === optionId); if (!o) return;
      const p = (db.mPolls || []).find(x => x.id === o.poll_id); if (!p || p.closed) return;
      db.mPollVotes = (db.mPollVotes || []).filter(v => !(v.user_id === 'demo' && (v.option_id === optionId || (!p.multi && v.poll_id === p.id))));
      if (on) db.mPollVotes.push({ option_id: optionId, poll_id: p.id, user_id: 'demo' });
      save();
    },
    async updateMeetingPoll(id, fields) { db.mPolls = (db.mPolls || []).map(x => x.id === id ? { ...x, ...fields } : x); save(); },
    async deleteMeetingPoll(id) {
      db.mPolls = (db.mPolls || []).filter(x => x.id !== id);
      db.mPollOptions = (db.mPollOptions || []).filter(o => o.poll_id !== id);
      db.mPollVotes = (db.mPollVotes || []).filter(v => v.poll_id !== id); save();
    },
    async logVisit() {},
    async addVerse(row) { (db.verses ||= []).push({ ...row, id: uid(), added_by: 'demo', created_at: ts() }); save(); },
    async deleteVerse(id) { db.verses = (db.verses || []).filter(v => v.id !== id); save(); },
    async addPodcast(row) { (db.podcasts ||= []).push({ ...row, id: uid(), added_by: 'demo', created_at: ts() }); save(); },
    async deletePodcast(id) { db.podcasts = (db.podcasts || []).filter(p => p.id !== id); save(); },
    async setAttendance(meetingId, status) {
      db.attendance = (db.attendance || []).filter(a => !(a.meeting_id === meetingId && a.user_id === 'demo'));
      if (status) db.attendance.push({ meeting_id: meetingId, user_id: 'demo', status });
      save();
    },
    async addComment(row) { (db.comments ||= []).push({ ...row, id: uid(), author: 'demo', created_at: ts() }); save(); },
    async deleteComment(id) { db.comments = (db.comments || []).filter(c => c.id !== id); db.votes = (db.votes || []).filter(v => v.comment_id !== id); save(); },
    async vote(commentId, on) {
      db.votes = (db.votes || []).filter(v => !(v.comment_id === commentId && v.user_id === 'demo'));
      if (on) db.votes.push({ comment_id: commentId, user_id: 'demo' });
      save();
    },
    async addReading(row) { (db.readings ||= []).push({ ...row, id: uid(), created_at: ts() }); save(); },
    async deleteReading(id) { db.readings = (db.readings || []).filter(r => r.id !== id); save(); },
    async saveWiki(p) {
      db.wiki ||= [];
      const t = ts();
      if (p.id) db.wiki = db.wiki.map(x => x.id === p.id ? { ...x, ...p, updated_at: t, updated_by: 'demo' } : x);
      else db.wiki.push({ ...p, id: uid(), author: 'demo', updated_by: 'demo', created_at: t, updated_at: t });
      save();
    },
    async deleteWiki(id) { db.wiki = (db.wiki || []).filter(x => x.id !== id); save(); },
    async saveMember(m) {
      db.members ||= [];
      if (m.id) db.members = db.members.map(x => x.id === m.id ? { ...x, ...m } : x);
      else db.members.push({ ...m, id: uid() });
      save();
    },
    async deleteMember(id) { db.members = (db.members || []).filter(x => x.id !== id); save(); },
    async saveMeeting(m) {
      const id = m.id || uid();
      if (m.id) db.meetings = db.meetings.map(x => x.id === m.id ? { ...x, ...m } : x);
      else db.meetings.push({ ...m, id });
      save(); return id;
    },
    async deleteMeeting(id) { db.meetings = db.meetings.filter(x => x.id !== id); save(); },
    async saveInfo(info) { db.info = { ...db.info, ...info }; save(); },
    async saveName(id, name) { db.profiles = db.profiles.map(p => p.id === id ? { ...p, name } : p); save(); },
    async addThread(title, body, poll) {
      const t = ts(), id = uid();
      db.threads.push({ id, title, body, author: 'demo', created_at: t, last_at: t, poll_multi: !!(poll && poll.multi), poll_closed: false });
      if (poll) (db.pollOptions ||= []).push(...poll.options.map((label, i) => ({ id: uid(), thread_id: id, label, sort: i })));
      save();
    },
    async pollVote(optionId, on) {
      const o = (db.pollOptions || []).find(x => x.id === optionId); if (!o) return;
      const t = db.threads.find(x => x.id === o.thread_id); if (!t || t.poll_closed) return;
      db.pollVotes = (db.pollVotes || []).filter(v => v.user_id !== 'demo' || (v.option_id !== optionId && (t.poll_multi || !on || v.thread_id !== t.id)));
      if (on) db.pollVotes.push({ option_id: optionId, thread_id: t.id, user_id: 'demo' });
      save();
    },
    async closePoll(threadId, closed) { db.threads = db.threads.map(x => x.id === threadId ? { ...x, poll_closed: !!closed } : x); save(); },
    async deleteThread(id) {
      db.threads = db.threads.filter(x => x.id !== id); db.replies = db.replies.filter(r => r.thread_id !== id);
      db.pollOptions = (db.pollOptions || []).filter(o => o.thread_id !== id); db.pollVotes = (db.pollVotes || []).filter(v => v.thread_id !== id);
      save();
    },
    async replies(threadId) { return db.replies.filter(r => r.thread_id === threadId); },
    async addReply(threadId, body) {
      const t = ts(); db.replies.push({ id: uid(), thread_id: threadId, body, author: 'demo', created_at: t });
      db.threads = db.threads.map(x => x.id === threadId ? { ...x, last_at: t } : x); save();
    },
    async deleteReply(id) { db.replies = db.replies.filter(r => r.id !== id); save(); },
    async pushSettings() { return { demo: true, prefs: { enabled: false, meeting: true, wiki: true, forum: true, site: true }, devices: [] }; },
    async savePushPrefs() {},
    async savePushSubscription() {},
    async deletePushSubscription() {},
    async deleteAllPushSubscriptions() {},
    live() {},
  };
}

const store = DEMO ? demoStore() : supabaseStore();

/* =====================================================================
   Tilstand og hjelparar
   ===================================================================== */
const S = { session: null, meetings: [], threads: [], profiles: [], members: [], readings: [], wiki: [], attendance: [], comments: [], votes: [], verses: [], podcasts: [], pollOptions: [], pollVotes: [], mPolls: [], mPollOptions: [], mPollVotes: [], info: null, replies: [], openThread: null, loaded: false, selBook: null,
  wikiQuery: '', wikiTag: null, openWiki: null };
const meId = () => S.session && S.session.user.id;

function localDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const today = () => localDate(new Date());
const asDate = s => new Date(s + 'T12:00:00');
// Nettlesarar gir ofte bokmålsnamn på vekedagar sjølv med nn-NO
const nnDays = s => s.replace(/mandag/gi, m => m[0] === 'M' ? 'Måndag' : 'måndag').replace(/tirsdag/gi, m => m[0] === 'T' ? 'Tysdag' : 'tysdag')
  .replace(/lørdag/gi, m => m[0] === 'L' ? 'Laurdag' : 'laurdag');
const fmt = (s, o) => { try { return nnDays(new Intl.DateTimeFormat('nn-NO', o).format(asDate(s))); } catch { return s; } };
const fmtLong = s => fmt(s, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = s => fmt(s, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtStamp = t => { try { return new Intl.DateTimeFormat('nn-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); } catch { return ''; } };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
function relDays(s) {
  const n = Math.round((asDate(s) - asDate(today())) / 864e5);
  if (n === 0) return 'I dag';
  if (n === 1) return 'I morgon';
  if (n < 7) return `Om ${n} dagar`;
  if (n < 14) return 'Neste veke';
  return `Om ${Math.round(n / 7)} veker`;
}
const pname = id => (S.profiles.find(p => p.id === id) || {}).name || 'Tidlegare medlem';

function chapters(m) {
  if (!m.ch_from) return '';
  return (!m.ch_to || m.ch_to === m.ch_from) ? String(m.ch_from) : `${m.ch_from}–${m.ch_to}`;
}
function ref(m, long) {
  const b = BY[m.book];
  if (!b) return '';
  let s = (long ? b.name : b.abbr) + (m.ch_from ? ' ' + chapters(m) : '');
  if (m.verses) s += ',' + m.verses;
  return s;
}

/* Nettbibelen hos Bibelselskapet (bibel.no) brukar same bokkodar som bible.js */
const BIBLE_VERSIONS = { 'nn-2011': 'Nynorsk 2011', 'nb-2024': 'Bokmål 2024' };
function bibleVersion() {
  try { const v = localStorage.getItem('dumf-bibel'); return BIBLE_VERSIONS[v] ? v : 'nn-2011'; } catch { return 'nn-2011'; }
}
const bibleUrl = (book, ch) => `https://bibel.no/nettbibelen/les/${bibleVersion()}/${book}/${book}.${ch || 1}`;
function chapterLinks(m) {
  const b = BY[m.book];
  if (!b || !m.ch_from) return [];
  const to = Math.min(b.ch, Math.max(m.ch_from, m.ch_to || m.ch_from));
  const out = [];
  for (let c = m.ch_from; c <= to; c++) out.push(h('a', { class: 'biblelink', href: bibleUrl(b.id, c), target: '_blank', rel: 'noopener' }, `Les ${b.abbr} ${c} ↗`));
  return out;
}

/* Status på samlingar: planned (vanleg), postponed (utsett, ny dato ikkje bestemt), cancelled (avlyst) */
const isActive = m => !m.status || m.status === 'planned';
/** Arrangement (julemøte, tur, fest …) i staden for vanleg bibelgruppe. */
const isEvent = m => m && m.kind === 'event';
const eventName = m => (m.title || '').trim() || 'Arrangement';
/* Dato ikkje bestemt enno: lagra med ein dato langt fram, så samlinga ligg sist blant dei komande */
const OPEN_DATE = '2999-12-31';
const isDateOpen = m => !!m && (m.date_open || m.date >= '2999');
const meetingWhenLong = m => isDateOpen(m) ? 'Dato ikkje bestemt' : cap(fmtLong(m.date));
const STATUS_LABEL = { postponed: 'Utsett', cancelled: 'Avlyst' };

/** future: planlagde frå i dag; past: alt før i dag utanom utsette (avlyste med, for historikken); postponed: utsette */
function split() {
  const t = today();
  const sorted = [...S.meetings].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return {
    future: sorted.filter(m => isActive(m) && m.date >= t),
    past: sorted.filter(m => m.date < t && m.status !== 'postponed').reverse(),
    postponed: sorted.filter(m => m.status === 'postponed'),
  };
}
/** Den samlinga som står øvst: ei utsett samling går føre, sidan ho ventar på ny dato. */
function nextMeeting() { const s = split(); return s.postponed[0] || s.future[0]; }
/** Alle komande samlingar (utsette først), som ein kan bla mellom på oversikta. */
function upcomingMeetings() { const s = split(); return [...s.postponed, ...s.future]; }
/** Samlinga som er vald øvst på oversikta; elles den neste. */
function viewedMeeting() { const list = upcomingMeetings(); return list.find(m => m.id === S.viewMeetingId) || list[0]; }

/** Per bok: kapittel → {state: 'read'|'plan', date} */
function readingMap() {
  const t = today(), map = {};
  const fromReadings = S.readings.map(r => ({ book: r.book, ch_from: r.ch_from, ch_to: r.ch_to, date: r.read_on || '0000-00-00', reading: true }));
  for (const m of [...S.meetings.filter(x => x.status !== 'cancelled'), ...fromReadings]) {
    const b = BY[m.book];
    if (!b || !m.ch_from) continue;
    const to = Math.min(b.ch, Math.max(m.ch_from, m.ch_to || m.ch_from));
    const state = m.reading || (m.date < t && isActive(m)) ? 'read' : 'plan';
    for (let c = m.ch_from; c <= to; c++) {
      const book = (map[m.book] ||= {});
      const cur = book[c];
      if (!cur || (cur.state === 'plan' && state === 'read') || (cur.state === state && m.date > cur.date)) book[c] = { state, date: m.date };
    }
  }
  return map;
}

/** Neste kapittel etter den siste samlinga som har ein bibeltekst, med same tal kapittel (1 eller 2) som sist. */
function suggestNext() {
  const fromReadings = S.readings.map(r => ({ book: r.book, ch_from: r.ch_from, ch_to: r.ch_to, date: r.read_on || (r.created_at || '').slice(0, 10) }));
  const withBook = [...S.meetings.filter(m => m.status !== 'cancelled'), ...fromReadings].filter(m => BY[m.book] && m.ch_from).sort((a, b) => b.date.localeCompare(a.date));
  const last = withBook[0];
  if (!last) return null;
  const b = BY[last.book];
  const end = Math.max(last.ch_from, last.ch_to || last.ch_from);
  const span = Math.min(2, end - last.ch_from + 1);
  if (end < b.ch) return { book: b.id, ch: end + 1, span, after: last };
  const idx = BOOKS.indexOf(b);
  const nb = BOOKS[(idx + 1) % BOOKS.length];
  return { book: nb.id, ch: 1, span, after: last };
}

/* Google Maps */
const fullAddress = m => [m.address, [m.postcode, m.place].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const mapsUrl = m => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(fullAddress(m) + ', Norge');
function mapsAllUrl(list) {
  const stops = list.filter(m => m.address).map(m => fullAddress(m) + ', Norge');
  if (stops.length < 2) return stops.length ? mapsUrl(list.find(m => m.address)) : null;
  const pts = stops.slice(0, 10);
  const q = new URLSearchParams({ api: '1', origin: pts[0], destination: pts[pts.length - 1] });
  if (pts.length > 2) q.set('waypoints', pts.slice(1, -1).join('|'));
  return 'https://www.google.com/maps/dir/?' + q.toString();
}

/* =====================================================================
   Teikning
   ===================================================================== */
function setStatus(msg) { const el = $('#status'); el.hidden = !msg; el.textContent = msg || ''; }

function render() {
  const signedIn = !!S.session;
  $('#auth').hidden = signedIn;
  $('#app').hidden = !signedIn;
  $('#userBox').hidden = !signedIn;
  $('#demoBanner').hidden = !DEMO;
  const info = S.info || {};
  const name = info.name || DEFAULT_NAME;
  $('#groupName').textContent = name;
  document.title = name;
  $('#groupWhen').textContent = info.when_text || '';
  if (!signedIn) return;
  const myName = pname(meId());
  $('#profileBtn').textContent = (myName.match(/\p{L}+/gu) || []).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
  $('#profileBtn').title = myName + ' – profil og kalender';
  renderOverview(); renderReading(); renderForum(); renderMembers(); renderWiki();
  renderDaily(); renderVerseBank(); renderSoon(); renderVoteBanner();
  if (S.loaded && pendingVoteLink) { const id = pendingVoteLink; pendingVoteLink = null; goToVote(id); }
}

/* ---------- Varsel øvst: opne avstemmingar du ikkje har stemt i ---------- */
/** Lenkjer: #stem-<id> for avstemming på samling, #stem-f-<id> for avstemming i forumet. Kan delast. */
let pendingVoteLink = /^#stem-/.test(location.hash) ? location.hash.slice(6) : null;
if (pendingVoteLink) history.replaceState(null, '', location.pathname + location.search);
window.addEventListener('hashchange', () => {
  if (!/^#stem-/.test(location.hash)) return;
  const id = location.hash.slice(6);
  history.replaceState(null, '', location.pathname + location.search);
  if (S.loaded) goToVote(id); else pendingVoteLink = id;
});
function openVotes() {
  const me = meId(); if (!me) return [];
  const upcoming = upcomingMeetings();
  const meeting = S.mPolls.filter(p => !p.closed && !S.mPollVotes.some(v => v.poll_id === p.id && v.user_id === me))
    .map(p => ({ p, m: upcoming.find(m => m.id === p.meeting_id) })).filter(x => x.m)
    .map(({ p, m }) => ({ id: p.id, q: p.question, what: isEvent(m) ? eventName(m) : 'samlinga ' + (isDateOpen(m) ? '(dato ikkje bestemt)' : fmtShort(m.date)) }));
  const forum = S.threads.filter(t => !t.poll_closed && S.pollOptions.some(o => o.thread_id === t.id) && !S.pollVotes.some(v => v.thread_id === t.id && v.user_id === me))
    .map(t => ({ id: 'f-' + t.id, q: t.title, what: 'forumet' }));
  return [...meeting, ...forum];
}
function renderVoteBanner() {
  const el = $('#voteBanner');
  const list = S.loaded ? openVotes() : [];
  el.hidden = !list.length;
  if (!list.length) return;
  el.replaceChildren(
    h('b', { text: list.length === 1 ? 'Du har ikkje stemt enno:' : `Du har ikkje stemt i ${list.length} avstemmingar:` }),
    h('span', { class: 'vote-links' }, ...list.map(v => h('a', { href: '#stem-' + v.id, class: 'vote-link',
      onclick: e => { e.preventDefault(); goToVote(v.id); } }, h('span', { text: v.q }), h('span', { class: 'vote-what', text: ' · ' + v.what }), ' →'))));
}
function goToVote(id) {
  if (id.startsWith('f-')) {
    const t = S.threads.find(x => x.id === id.slice(2)); if (!t) return;
    showTab('forum'); openThread(t.id); return;
  }
  const p = S.mPolls.find(x => x.id === id); if (!p) return;
  S.viewMeetingId = p.meeting_id;
  showTab('oversikt'); render();
  setTimeout(() => {
    const el = document.querySelector(`.mpoll[data-poll="${p.id}"]`) || $('#pollBlock');
    el.scrollIntoView({ block: 'center' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }, 50);
}

/** Tekst med klikkbare lenkjer, utan å tolke HTML. */
function linkify(text) {
  const frag = document.createDocumentFragment();
  const re = /(?:https?:\/\/|www\.)[^\s<>()]+[^\s<>().,;:!?'"»)]/gi;
  let last = 0, m;
  text = String(text ?? '');
  while ((m = re.exec(text))) {
    const href = /^www\./i.test(m[0]) ? 'https://' + m[0] : m[0];
    frag.append(text.slice(last, m.index), h('a', { href, target: '_blank', rel: 'noopener noreferrer', text: m[0] }));
    last = m.index + m[0].length;
  }
  frag.append(text.slice(last));
  return frag;
}

/* ---------- Wiki ---------- */
const normTags = s => [...new Set(String(s || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
function allWikiTags() {
  const n = {};
  for (const p of S.wiki) for (const t of p.tags || []) n[t] = (n[t] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
function renderWiki() {
  const q = S.wikiQuery.trim().toLowerCase();
  const tags = allWikiTags();
  $('#wikiTags').replaceChildren(...tags.map(([t, n]) => h('button', {
    type: 'button', class: 'chip tag' + (S.wikiTag === t ? ' on' : ''), 'aria-pressed': String(S.wikiTag === t),
    onclick: () => { S.wikiTag = S.wikiTag === t ? null : t; renderWiki(); },
  }, '#' + t, h('b', { text: n }))));
  const pages = S.wiki.filter(p =>
    (!S.wikiTag || (p.tags || []).includes(S.wikiTag)) &&
    (!q || p.title.toLowerCase().includes(q) || (p.body || '').toLowerCase().includes(q) || (p.tags || []).some(t => t.includes(q))));
  const list = $('#wikiList');
  if (!S.wiki.length) list.replaceChildren(h('p', { class: 'muted', text: S.loaded ? 'Ingen wikisider enno. Lag ei side for songar, oppskrifter, turplanar, gode bøker, eller det de vil hugse.' : 'Hentar …' }));
  else if (!pages.length) list.replaceChildren(h('p', { class: 'muted', text: 'Ingen sider passar til søket.' }));
  else list.replaceChildren(...pages.map(p => h('button', { class: 'thread', onclick: () => openWikiPage(p.id) },
    h('h3', { text: p.title }),
    h('div', { class: 'meta' },
      (p.tags || []).map(t => h('span', { class: 'tagtxt', text: '#' + t })),
      h('span', { text: '· endra ' + fmtStamp(p.updated_at) + ' av ' + pname(p.updated_by || p.author) })))));

  if (!S.openWiki) return;
  const p = S.wiki.find(x => x.id === S.openWiki);
  if (!p) { if (S.loaded) closeWikiPage(); return; }
  $('#wikiArticle').replaceChildren(
    h('h2', { text: p.title }),
    h('div', { class: 'meta' },
      (p.tags || []).map(t => h('button', { type: 'button', class: 'chip tag', onclick: () => { S.wikiTag = t; closeWikiPage(); } }, '#' + t)),
      h('span', { text: 'Skriven av ' + pname(p.author) + ', sist endra ' + fmtStamp(p.updated_at) + ' av ' + pname(p.updated_by || p.author) })),
    h('div', { class: 'body' }, linkify(p.body || '')));
}
function openWikiPage(id) {
  S.openWiki = id;
  $('#wikiIndex').hidden = true; $('#wikiView').hidden = false;
  renderWiki(); window.scrollTo(0, 0);
}
function closeWikiPage() {
  S.openWiki = null;
  $('#wikiIndex').hidden = false; $('#wikiView').hidden = true;
  renderWiki();
}
$('#wikiBack').addEventListener('click', closeWikiPage);
$('#wikiSearch').addEventListener('input', e => { S.wikiQuery = e.target.value; renderWiki(); });

let editingWiki = null;
function openWikiEditor(p) {
  editingWiki = p;
  $('#wikiTitle').textContent = p ? 'Endre wikiside' : 'Ny wikiside';
  $('#wTitle').value = p ? p.title : '';
  $('#wTags').value = p ? (p.tags || []).join(', ') : (S.wikiTag || '');
  $('#wBody').value = p ? (p.body || '') : '';
  $('#wTagSuggest').replaceChildren(...allWikiTags().map(([t]) => h('button', {
    type: 'button', class: 'chip tag',
    onclick: () => { $('#wTags').value = normTags($('#wTags').value + ',' + t).join(', '); },
  }, '#' + t)));
  const del = $('#wDelete'); del.hidden = !p; del.classList.remove('armed'); del.textContent = 'Slett';
  $('#wikiDlg').showModal();
}
$('#newWiki').addEventListener('click', () => openWikiEditor(null));
$('#wikiEdit').addEventListener('click', () => openWikiEditor(S.wiki.find(x => x.id === S.openWiki)));
$('#wCancel').addEventListener('click', () => $('#wikiDlg').close());
$('#wDelete').addEventListener('click', async e => {
  const b = e.currentTarget;
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Trykk igjen for å slette'; return; }
  if (await run(store.deleteWiki(editingWiki.id))) { $('#wikiDlg').close(); closeWikiPage(); reload(); }
});
$('#wikiForm').addEventListener('submit', async e => {
  e.preventDefault();
  const row = { title: $('#wTitle').value.trim(), tags: normTags($('#wTags').value), body: $('#wBody').value };
  if (editingWiki) row.id = editingWiki.id;
  if (await run(store.saveWiki(row))) { $('#wikiDlg').close(); reload(); }
});

/* ---------- Kart over stader i teksten (data: places.js, kart: Leaflet + Esri terrengkart utan påskrift) ---------- */
let placeMap = null, placeLayer = null;
/** Stader i leksa, kvar med versa dei er nemnde i. Eit versområde («1–21») gjeld når leksa er eitt kapittel. */
function meetingPlaces(m) {
  const P = window.BIBLE_PLACES, b = BY[m.book];
  if (!P || !b || !m.ch_from) return [];
  const to = Math.min(b.ch, Math.max(m.ch_from, m.ch_to || m.ch_from));
  const range = to === m.ch_from && m.verses && String(m.verses).match(/^\s*(\d+)\s*(?:[–-]\s*(\d+))?\s*$/);
  const found = new Map();
  for (let c = m.ch_from; c <= to; c++) {
    for (const [pi, v] of P.c[`${m.book}.${c}`] || []) {
      if (range && (v < +range[1] || v > +(range[2] || range[1]))) continue;
      const [name, lat, lon] = P.p[pi];
      const key = name + lat + lon;
      const e = found.get(key) || { name, lat, lon, refs: [] };
      e.refs.push([c, v]); found.set(key, e);
    }
  }
  return [...found.values()];
}
function renderMap(nextMeetingArg) {
  // Kortet øvst under Lesing: teksten med lenkjer til bibel.no, og kartet når teksten har stader.
  // Har ikkje neste samling ein bibeltekst, blir neste samling med tekst brukt, elles den siste de las.
  const hasText = m => !!(m && BY[m.book] && m.ch_from);
  const { future, past, postponed } = split();
  // Alle planlagde samlingar med bibeltekst (utsette først), så ein kan lese om dei som kjem seinare òg
  const planned = [...postponed, ...future].filter(hasText);
  let next = planned.find(m => m.id === S.textMeetingId)
    || (hasText(nextMeetingArg) ? nextMeetingArg : planned[0]);
  let label = next === planned[0] ? 'Til neste samling' : 'Seinare samling';
  if (!next) { next = past.filter(isActive).find(hasText); label = 'Sist lese'; }
  const card = $('#textBlock');
  card.hidden = !S.loaded || !next;
  if (card.hidden) return;
  $('#textEyebrow').textContent = label;
  const picker = $('#textPicker');
  picker.hidden = planned.length < 2;
  picker.replaceChildren(...planned.map((m, i) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': String(m.id === next.id),
    onclick: () => { S.textMeetingId = m.id; renderMap(nextMeetingArg); fitPlaceMap(); },
  }, h('span', { class: 'pk-when', text: m.status === 'postponed' ? 'Utsett' : (i === 0 ? 'Neste' : fmt(m.date, { day: 'numeric', month: 'short' })) }),
     h('span', { class: 'pk-ref', text: ref(m) }))));
  $('#textWhen').textContent = next.status === 'postponed' ? 'Utsett, ny dato ikkje bestemt' : meetingWhenLong(next);
  $('#textTitle').replaceChildren(h('div', { class: 'texthead' }, readingBlock(next)));
  renderNotes(next);
  const block = $('#mapWrap');
  const list = window.L ? meetingPlaces(next) : [];
  block.hidden = !list.length;
  if (!list.length) return;
  const key = [next.id, next.book, next.ch_from, next.ch_to, next.verses].join('|');
  if (block.dataset.key === key) return;
  block.dataset.key = key;
  if (!placeMap) {
    placeMap = L.map('placeMap', { scrollWheelZoom: false, attributionControl: false });
    // Terrengkart utan stadnamn (OSM har lokale namn på arabisk/hebraisk); namna våre kjem som etikettar på punkta
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 13 }).addTo(placeMap);
    placeMap.on('zoomend moveend', hideOverlappingLabels);
    placeLayer = L.layerGroup().addTo(placeMap);
  }
  placeLayer.clearLayers();
  const b = BY[next.book];
  const fmtRefs = refs => refs.map(([c, v]) => `${b.abbr} ${c},${v}`).join(' · ');
  list.sort((a, b) => b.refs.length - a.refs.length); // dei mest nemnde får namnelapp først
  const markers = list.map(e => {
    const popup = h('div', { class: 'mappop' }, h('b', { text: e.name }), h('div', { text: fmtRefs(e.refs) }));
    // Tydeleg kartnål: spissen peikar på staden, namnet står til høgre
    const pin = L.divIcon({ className: 'pin', iconSize: [26, 34], iconAnchor: [13, 33], popupAnchor: [0, -30], tooltipAnchor: [10, -20],
      html: '<svg viewBox="0 0 26 34" aria-hidden="true"><path d="M13 33s11-11.2 11-19.5A11 11 0 0 0 2 13.5C2 21.8 13 33 13 33z"/><circle cx="13" cy="13.5" r="4.2"/></svg>' });
    return L.marker([e.lat, e.lon], { icon: pin, title: e.name, keyboard: true })
      .bindPopup(popup).bindTooltip(e.name, { permanent: true, direction: 'right', className: 'placelabel' }).addTo(placeLayer);
  });
  $('#mapCount').textContent = `${list.length} ${list.length === 1 ? 'stad' : 'stader'} i ${ref(next)}`;
  $('#placeChips').replaceChildren(...list.map((e, i) => h('button', {
    type: 'button', class: 'chip', title: fmtRefs(e.refs),
    onclick: () => { placeMap.setView([e.lat, e.lon], Math.max(placeMap.getZoom(), 8)); markers[i].openPopup(); },
  }, e.name)));
  fitPlaceMap();
}
/** «Om teksten»: studienotat per kapittel frå notes.js, med kryssreferansar som lenkjer til bibel.no. */
const NOTE_PARTS = [['stad', 'Stad og tid'], ['bakgrunn', 'Bakgrunn og arkeologi'], ['kristus', 'Kristus i teksten'], ['bodskap', 'Kva vil teksten seie oss?']];
function renderNotes(m) {
  const N = window.STUDY_NOTES || {}, b = BY[m.book];
  const to = Math.min(b.ch, Math.max(m.ch_from, m.ch_to || m.ch_from));
  const chapters = [];
  for (let c = m.ch_from; c <= to; c++) if (N[`${m.book}.${c}`]) chapters.push([c, N[`${m.book}.${c}`]]);
  $('#notesWrap').hidden = !chapters.length;
  $('#notesList').replaceChildren(...chapters.map(([c, n], i) => h('details', { class: 'note-ch', open: i === 0 || null },
    h('summary', {}, h('span', { text: `${b.name} ${c}` }), h('span', { class: 'hint', text: 'Stad · bakgrunn · Kristus · bodskap · spørsmål' })),
    h('div', { class: 'note-body' },
      NOTE_PARTS.filter(([k]) => n[k]).map(([k, t]) => h('section', { class: 'note-part' }, h('h4', { text: t }), h('p', { text: n[k] }),
        k === 'bakgrunn' ? noteImages(`${m.book}.${c}`) : null)),
      n.sporsmal && n.sporsmal.length ? h('section', { class: 'note-part' }, h('h4', { text: 'Samtalespørsmål' }),
        h('ol', {}, n.sporsmal.map(q => h('li', { text: q })))) : null,
      n.les && n.les.length ? h('section', { class: 'note-part' }, h('h4', { text: 'Les òg' }),
        h('div', { class: 'chips' }, n.les.map(([bk, ch, vv]) => BY[bk] ? h('a', { class: 'chip', href: bibleUrl(bk, ch), target: '_blank', rel: 'noopener',
          text: `${BY[bk].abbr} ${ch}${vv ? ',' + vv : ''}` }) : null))) : null))));
}

/** Bilete frå Wikimedia Commons, med fotograf og lisens. */
function noteImages(key) {
  const list = (window.STUDY_IMAGES || {})[key] || [];
  if (!list.length) return null;
  return h('div', { class: 'finds' }, list.map(img => h('figure', { class: 'find' },
    h('a', { href: img.page, target: '_blank', rel: 'noopener', title: 'Opne på Wikimedia Commons' },
      h('img', { src: img.src, alt: img.tekst, loading: 'lazy', decoding: 'async' })),
    h('figcaption', {}, h('span', { text: img.tekst }),
      h('span', { class: 'credit' }, 'Foto: ', img.av || 'ukjend', ' · ', img.lisens || 'fri lisens', ' · ',
        h('a', { href: img.page, target: '_blank', rel: 'noopener', text: 'Wikimedia Commons' }))))));
}

/** Skjul namnelappar som overlappar ein lapp som allereie er vist (dei mest nemnde stadene vinn). */
function hideOverlappingLabels() {
  const shown = [];
  for (const layer of placeLayer.getLayers()) {
    const el = layer.getTooltip() && layer.getTooltip().getElement();
    if (!el) continue;
    el.style.visibility = '';
    const r = el.getBoundingClientRect();
    const hit = shown.some(o => r.left < o.right + 2 && r.right > o.left - 2 && r.top < o.bottom + 2 && r.bottom > o.top - 2);
    if (hit) el.style.visibility = 'hidden'; else shown.push(r);
  }
}
function fitPlaceMap() {
  if (!placeMap || $('#mapWrap').hidden || $('#pane-lesing').hidden) return;
  placeMap.invalidateSize();
  const pts = placeLayer.getLayers().map(l => l.getLatLng());
  if (pts.length) placeMap.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 9 });
  setTimeout(hideOverlappingLabels, 300);
}

/* ---------- Påmelding ---------- */
const RSVP = { yes: 'Kjem', maybe: 'Usikker', no: 'Kjem ikkje' };
function renderRsvp(next) {
  $('#rsvpBlock').hidden = !next || !isActive(next);
  if (!next || !isActive(next)) return;
  const rows = S.attendance.filter(a => a.meeting_id === next.id);
  const mine = (rows.find(a => a.user_id === meId()) || {}).status;
  document.querySelectorAll('[data-rsvp]').forEach(b => {
    b.classList.toggle('on', b.dataset.rsvp === mine);
    b.setAttribute('aria-pressed', String(b.dataset.rsvp === mine));
  });
  const groups = Object.keys(RSVP).map(st => {
    const ids = rows.filter(a => a.status === st).map(a => a.user_id);
    return ids.length ? h('div', { class: 'rsvp-row ' + st },
      h('span', { class: 'rsvp-k', text: `${RSVP[st]} (${ids.length})` }),
      h('span', { text: ids.map(id => pname(id) + (id === meId() ? ' (deg)' : '')).join(', ') })) : null;
  }).filter(Boolean);
  const answered = new Set(rows.map(a => a.user_id));
  const silent = S.profiles.filter(p => !answered.has(p.id));
  if (silent.length) groups.push(h('div', { class: 'rsvp-row none' },
    h('span', { class: 'rsvp-k', text: `Ikkje svart (${silent.length})` }),
    h('span', { text: silent.map(p => p.name || 'Utan namn').join(', ') })));
  $('#rsvpList').replaceChildren(...groups);
}
document.querySelectorAll('[data-rsvp]').forEach(b => b.addEventListener('click', async () => {
  const next = viewedMeeting();
  if (!next || !isActive(next)) return;
  const mine = (S.attendance.find(a => a.meeting_id === next.id && a.user_id === meId()) || {}).status;
  if (await run(store.setAttendance(next.id, mine === b.dataset.rsvp ? null : b.dataset.rsvp))) reload();
}));

/* ---------- Samtale og forslag om ny dag ---------- */
function renderTalk(next) {
  $('#talkBlock').hidden = !next;
  if (!next) return;
  const items = S.comments.filter(c => c.meeting_id === next.id);
  if (!items.length) {
    $('#talkList').replaceChildren(h('p', { class: 'muted', text: 'Ingen kommentarar enno. Må de byte dag, kan de foreslå ein ny her.' }));
    return;
  }
  $('#talkList').replaceChildren(...items.map(c => {
    const voters = S.votes.filter(v => v.comment_id === c.id).map(v => v.user_id);
    const iVoted = voters.includes(meId());
    const isCurrent = isActive(next) && c.proposed_date === next.date && (c.proposed_time || '') === (next.time || '').slice(0, 5);
    return h('div', { class: 'post talk' },
      byline(c.author, c.created_at, c.author === meId() ? delBtn(() => run(store.deleteComment(c.id)).then(reload)) : null),
      c.body ? h('div', { class: 'body' }, linkify(c.body)) : null,
      c.proposed_date ? h('div', { class: 'proposal' + (isCurrent ? ' chosen' : '') },
        h('div', {},
          h('span', { class: 'label', text: isCurrent ? 'Valt dato' : 'Forslag til ny dag' }),
          h('div', { class: 'pdate', text: cap(fmtLong(c.proposed_date)) + (c.proposed_time ? ' kl. ' + c.proposed_time.replace(':', '.') : '') }),
          h('div', { class: 'hint', text: voters.length ? `Passar for ${voters.length}: ` + voters.map(pname).join(', ') : 'Ingen har svart enno' })),
        h('div', { class: 'btns' },
          h('button', { type: 'button', class: 'btn small' + (iVoted ? ' on' : ''), onclick: () => run(store.vote(c.id, !iVoted)).then(reload) }, iVoted ? '✓ Passar for meg' : 'Passar for meg'),
          isCurrent ? null : moveBtn(next, c))) : null);
  }));
}
function moveBtn(next, c) {
  const b = h('button', { type: 'button', class: 'btn small' }, 'Flytt samlinga hit');
  b.addEventListener('click', async () => {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Trykk igjen for å flytte'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Flytt samlinga hit'; }, 4000); return; }
    const { id, date, time } = next;
    const wasPostponed = next.status === 'postponed';
    const row = { ...next, date: c.proposed_date, time: c.proposed_time || time || null, status: 'planned', status_note: null };
    delete row.created_by; delete row.updated_at;
    if (await run(store.saveMeeting(row))) {
      await run(store.addComment({ meeting_id: id, body: wasPostponed
        ? `Ny dato for den utsette samlinga: ${fmtLong(c.proposed_date)}.`
        : `Flytta samlinga frå ${fmtLong(date)} til ${fmtLong(c.proposed_date)}.` }));
      reload();
    }
  });
  return b;
}
$('#talkForm').addEventListener('submit', async e => {
  e.preventDefault();
  const next = viewedMeeting();
  const body = $('#talkBody').value.trim(), date = $('#talkDate').value, time = $('#talkTime').value;
  if (!next || (!body && !date)) return;
  if (await run(store.addComment({ meeting_id: next.id, body, proposed_date: date || null, proposed_time: date ? (time || null) : null }))) {
    e.target.reset(); $('#proposeBox').open = false; reload();
  }
});

/* ---------- Podkastar til samlinga ---------- */
const PODCAST_SOURCES = [
  [/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)podcasts\.apple\.com$/, 'Apple Podcasts'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)nrk\.no$/, 'NRK'], [/(^|\.)podbean\.com$/, 'Podbean'],
  [/(^|\.)soundcloud\.com$/, 'SoundCloud'], [/(^|\.)pod\.space$/, 'Pod.space'], [/(^|\.)castbox\.fm$/, 'Castbox'],
];
function podcastSource(url) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
  const hit = PODCAST_SOURCES.find(([re]) => re.test(host));
  return hit ? hit[1] : host;
}
/* Bla mellom komande samlingar i overskrifta «Neste samling» */
function renderPager(current) {
  const list = S.loaded ? upcomingMeetings() : [];
  const pager = $('#meetingPager');
  pager.hidden = list.length < 2;
  const i = Math.max(0, list.indexOf(current));
  $('#nextHeading').textContent = i === 0 ? 'Neste samling' : 'Seinare samling';
  if (pager.hidden) return;
  const go = m => { S.viewMeetingId = m.id; render(); };
  pager.replaceChildren(
    h('button', { type: 'button', class: 'pg-arrow', 'aria-label': 'Førre samling', disabled: i === 0 || null, onclick: () => go(list[i - 1]) }, '‹'),
    h('div', { class: 'pg-list', role: 'tablist' }, list.map((m, k) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(k === i), class: 'pg-item',
      title: (m.status === 'postponed' ? 'Utsett' : meetingWhenLong(m)) + (isEvent(m) ? ' · ' + eventName(m) : ref(m) ? ' · ' + ref(m) : ''),
      'data-kind': isEvent(m) ? 'event' : null,
      onclick: () => go(m),
    }, k === 0 ? 'Neste' : m.status === 'postponed' ? 'Utsett' : isDateOpen(m) ? 'Dato?' : fmt(m.date, { day: 'numeric', month: 'short' })))),
    h('button', { type: 'button', class: 'pg-arrow', 'aria-label': 'Neste samling', disabled: i === list.length - 1 || null, onclick: () => go(list[i + 1]) }, '›'));
  const sel = pager.querySelector('[aria-selected="true"]');
  if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/* ---------- Avstemming på samlinga (dato, stad eller anna) ---------- */
const POLL_KIND = { date: 'Dato', place: 'Stad', other: 'Avstemming' };
const optLabel = (poll, o) => poll.kind === 'date' && o.opt_date
  ? cap(fmtLong(o.opt_date)) + (o.opt_time ? ' kl. ' + o.opt_time.slice(0, 5).replace(':', '.') : '')
  : o.label;
/** Leiande alternativ i ei datoavstemming: flest stemmer; likt → den førstkomande datoen. */
function pollLeader(p) {
  let best = null, bestN = 0, bestK = '';
  for (const o of S.mPollOptions.filter(o => o.poll_id === p.id && o.opt_date)) {
    const n = S.mPollVotes.filter(v => v.option_id === o.id).length;
    const k = o.opt_date + (o.opt_time || '');
    if (n > bestN || (n > 0 && n === bestN && k < bestK)) { best = o; bestN = n; bestK = k; }
  }
  return best;
}
/** Opne datoavstemming styrer datoen på samlinga (til nokon vel ein dato sjølv eller avsluttar ho). */
const autoDatePoll = m => S.mPolls.find(p => p.meeting_id === m.id && p.kind === 'date' && !p.closed);
/** Set datoen på samlingane etter leiande alternativ. Gir true når noko vart endra. */
async function syncPollDates() {
  let changed = false;
  for (const m of S.meetings) {
    const p = autoDatePoll(m); if (!p) continue;
    const o = pollLeader(p); if (!o) continue;
    const time = o.opt_time ? o.opt_time.slice(0, 5) : (m.time ? m.time.slice(0, 5) : null);
    if (m.date === o.opt_date && (m.time || '').slice(0, 5) === (time || '') && !isDateOpen(m)) continue;
    const row = { ...m, date: o.opt_date, time }; delete row.created_by; delete row.updated_at;
    if ('date_open' in m) row.date_open = false;
    try { await store.saveMeeting(row); changed = true; } catch (err) { console.error(err); }
  }
  return changed;
}
function renderMeetingPolls(m) {
  // Fana syner berre når samlinga har avstemmingar; nye blir laga via «Endre»
  const polls = m ? S.mPolls.filter(p => p.meeting_id === m.id) : [];
  $('#pollBlock').hidden = !polls.length;
  $('#pollList').replaceChildren(...polls.map(p => meetingPollView(p, m)));
}
function meetingPollView(p, m) {
  let opts = S.mPollOptions.filter(o => o.poll_id === p.id);
  opts = p.kind === 'date'
    ? opts.sort((a, b) => ((a.opt_date || '') + (a.opt_time || '')).localeCompare((b.opt_date || '') + (b.opt_time || '')))
    : opts.sort((a, b) => a.sort - b.sort);
  const votes = S.mPollVotes.filter(v => v.poll_id === p.id);
  const voters = new Set(votes.map(v => v.user_id));
  const max = Math.max(0, ...opts.map(o => votes.filter(v => v.option_id === o.id).length));
  const mineAny = votes.some(v => v.user_id === meId());
  const auto = p.kind === 'date' && !p.closed ? pollLeader(p) : null;
  const own = p.created_by === meId();
  const rows = opts.map(o => {
    const ids = votes.filter(v => v.option_id === o.id).map(v => v.user_id);
    const mine = ids.includes(meId());
    const pct = voters.size ? Math.round(ids.length / voters.size * 100) : 0;
    const lead = max > 0 && ids.length === max;
    return h('div', { class: 'mpoll-opt' },
      h('button', { type: 'button', class: 'poll-opt' + (mine ? ' on' : '') + (lead ? ' lead' : ''), disabled: p.closed || null, 'aria-pressed': String(mine),
        onclick: () => run(store.meetingPollVote(o.id, !mine)).then(reload) },
        h('span', { class: 'poll-bar', style: `width:${pct}%` }),
        h('span', { class: 'poll-row' },
          h('span', { class: 'poll-label', text: (mine ? '✓ ' : '') + optLabel(p, o) }),
          h('span', { class: 'poll-n', text: ids.length + (voters.size ? ` · ${pct} %` : '') })),
        ids.length ? h('span', { class: 'poll-who', text: ids.map(id => pname(id) + (id === meId() ? ' (deg)' : '')).join(', ') }) : null),
      own && !p.closed && (p.kind === 'date' || p.kind === 'place') ? chooseBtn(p, o, m) : null,
      !p.closed && (o.added_by === meId() || own) && !ids.length ? h('button', { type: 'button', class: 'btn link small mpoll-del', title: 'Fjern alternativet',
        onclick: () => run(store.deleteMeetingPollOption(o.id)).then(reload) }, '✕') : null);
  });
  return h('div', { class: 'mpoll poll' + (p.closed ? ' closed' : ''), 'data-poll': p.id },
    h('div', { class: 'poll-head' },
      h('span', { class: 'mpoll-q' }, h('span', { class: 'badge poll', text: POLL_KIND[p.kind] || 'Avstemming' }), h('b', { text: p.question })),
      h('span', { class: 'hint', text: p.closed ? 'Avslutta' : (p.multi ? 'Kryss av for alt som passar' : 'Vel eitt alternativ') + (mineAny ? '' : ' · du har ikkje stemt') })),
    p.kind === 'date' && !p.closed ? h('p', { class: 'hint', text: auto
      ? `Datoen følgjer avstemminga: no står ${optLabel(p, auto).toLowerCase()} (flest stemmer, ved likt den første datoen).` + (own ? ' Trykk «Vel denne datoen» for å låse ein dato sjølv.' : '')
      : 'Datoen på samlinga følgjer alternativet med flest stemmer. Ved likt tel den første datoen.' }) : null,
    rows,
    p.closed ? null : addOptionForm(p),
    h('div', { class: 'mpoll-foot' },
      h('span', { class: 'hint', text: `${voters.size} har stemt · laga av ${pname(p.created_by)}` }),
      h('span', { class: 'btns' },
        h('button', { type: 'button', class: 'btn link small', onclick: () => run(store.updateMeetingPoll(p.id, { closed: !p.closed })).then(reload) }, p.closed ? 'Opne att' : 'Avslutt'),
        own ? delBtn(() => run(store.deleteMeetingPoll(p.id)).then(reload)) : null)));
}
/** «Vel denne»: set datoen eller staden inn i samlinga og avsluttar avstemminga (to trykk). */
function chooseBtn(p, o, m) {
  const b = h('button', { type: 'button', class: 'btn small mpoll-choose' }, p.kind === 'date' ? 'Vel denne datoen' : 'Vel denne staden');
  b.addEventListener('click', async () => {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.classList.add('armed'); b.textContent = 'Trykk igjen for å velje'; setTimeout(() => { delete b.dataset.armed; b.classList.remove('armed'); b.textContent = p.kind === 'date' ? 'Vel denne datoen' : 'Vel denne staden'; }, 4000); return; }
    const row = { ...m }; delete row.created_by; delete row.updated_at;
    let msg;
    if (p.kind === 'date') {
      if (!o.opt_date) return;
      row.date = o.opt_date; if (o.opt_time) row.time = o.opt_time;
      if ('date_open' in m || isDateOpen(m)) row.date_open = false;
      if (row.status === 'postponed') { row.status = 'planned'; row.status_note = null; }
      msg = `Datoen er bestemt: ${optLabel(p, o)}.`;
    } else {
      row.host = o.label;
      msg = `Staden er bestemt: ${o.label}.`;
    }
    if (await run(store.saveMeeting(row))) {
      await run(store.updateMeetingPoll(p.id, { closed: true }));
      await run(store.addComment({ meeting_id: m.id, body: msg }));
      reload();
    }
  });
  return b;
}
/** Alle kan foreslå fleire alternativ så lenge avstemminga er open. */
function addOptionForm(p) {
  const isDate = p.kind === 'date';
  const inp = isDate ? h('input', { type: 'date', 'aria-label': 'Ny dato' }) : h('input', { maxlength: 200, placeholder: p.kind === 'place' ? 'Foreslå ein stad' : 'Foreslå eit alternativ', 'aria-label': 'Nytt alternativ' });
  const time = isDate ? h('input', { type: 'time', 'aria-label': 'Klokka (valfritt)' }) : null;
  return h('form', { class: 'mpoll-add' + (isDate ? ' date' : ''), onsubmit: async e => {
    e.preventDefault();
    const v = inp.value.trim(); if (!v) return;
    const row = isDate ? { poll_id: p.id, opt_date: v, opt_time: time.value || null, label: '' } : { poll_id: p.id, label: v };
    if (await run(store.addMeetingPollOption(row))) reload();
  } }, inp, time, h('button', { class: 'btn small' }, '+ Legg til'));
}

/* Skjema for ny avstemming */
let mpKind = 'date';
function mpOptionRow(value = {}) {
  const row = mpKind === 'date'
    ? h('div', { class: 'mp-opt date' }, h('input', { type: 'date', class: 'mp-d', 'aria-label': 'Dato', value: value.date || null }), h('input', { type: 'time', class: 'mp-t', 'aria-label': 'Klokka (valfritt)' }))
    : h('div', { class: 'mp-opt' }, h('input', { class: 'mp-l', maxlength: 200, 'aria-label': 'Alternativ', placeholder: mpKind === 'place' ? 'Til dømes ein restaurant' : 'Alternativ' }));
  $('#mpOptions').append(row);
}
function setMpKind(kind) {
  mpKind = kind;
  document.querySelectorAll('[data-mpkind]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mpkind === kind)));
  const q = $('#mpQuestion');
  const defaults = { date: 'Kva dag passar?', place: 'Kvar skal vi vere?', other: '' };
  if (!q.dataset.touched) q.value = defaults[kind];
  $('#mpOptions').replaceChildren(); mpOptionRow(); mpOptionRow();
  $('#mpMulti').checked = kind !== 'other';
}
document.querySelectorAll('[data-mpkind]').forEach(b => b.addEventListener('click', () => setMpKind(b.dataset.mpkind)));
$('#mpQuestion').addEventListener('input', e => { e.target.dataset.touched = '1'; });
$('#mpAddOpt').addEventListener('click', () => mpOptionRow());
/** Avstemminga i «Endre»-skjemaet: null når ho ikkje er fylt ut. */
function mpDraft() {
  if (!$('#mpNew').open) return null;
  const question = $('#mpQuestion').value.trim();
  const options = mpKind === 'date'
    ? [...document.querySelectorAll('#mpOptions .mp-opt')].map(r => ({ opt_date: r.querySelector('.mp-d').value, opt_time: r.querySelector('.mp-t').value || null, label: '' })).filter(o => o.opt_date)
    : [...document.querySelectorAll('#mpOptions .mp-l')].map(i => ({ label: i.value.trim() })).filter(o => o.label);
  if (!question || !options.length) return null;
  return { poll: { kind: mpKind, question, multi: $('#mpMulti').checked }, options };
}
function resetMpForm(open, kind = 'date') {
  delete $('#mpQuestion').dataset.touched; setMpKind(kind); $('#mpNew').open = open;
}
setMpKind('date');

/* Samtale og podkastar til neste samling deler eitt kort med faner */
function renderDiscuss() {
  const card = $('#discussCard');
  card.hidden = $('#talkBlock').hidden && $('#podBlock').hidden;
  const tab = card.dataset.tab || 'talk';
  document.querySelectorAll('[data-dtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.dtab === tab)));
  const n = sel => document.querySelectorAll(sel).length;
  $('#talkCount').textContent = n('#talkList .post.talk') || '';
  $('#podCount').textContent = n('#podList .post.pod') || '';
}
document.querySelectorAll('[data-dtab]').forEach(b => b.addEventListener('click', () => {
  $('#discussCard').dataset.tab = b.dataset.dtab;
  try { localStorage.setItem('dumf-dtab', b.dataset.dtab); } catch {}
  renderDiscuss();
}));
try { const t = localStorage.getItem('dumf-dtab'); if (t === 'pod' || t === 'talk') $('#discussCard').dataset.tab = t; } catch {}

function renderPodcasts(next) {
  $('#podBlock').hidden = !next;
  if (!next) return;
  $('#podFor').textContent = next.status === 'postponed' ? 'Til den utsette samlinga' : 'Til ' + fmtLong(next.date);
  const items = S.podcasts.filter(p => p.meeting_id === next.id);
  if (!items.length) {
    $('#podList').replaceChildren(h('p', { class: 'muted', text: 'Ingen har delt noko enno. Har du høyrt ein podkast som passar til teksten eller temaet, legg han inn her.' }));
    return;
  }
  $('#podList').replaceChildren(...items.map(p => {
    const src = podcastSource(p.url);
    return h('div', { class: 'post pod' },
      h('a', { class: 'pod-link', href: p.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'pod-icon', 'aria-hidden': 'true', text: '🎧' }),
        h('span', { class: 'pod-text' },
          h('span', { class: 'pod-title', text: p.title || src || p.url }),
          src && p.title ? h('span', { class: 'pod-src', text: src + ' ↗' }) : null)),
      p.note ? h('div', { class: 'body' }, linkify(p.note)) : null,
      byline(p.added_by, p.created_at, p.added_by === meId() ? delBtn(() => run(store.deletePodcast(p.id)).then(reload)) : null));
  }));
}
$('#podForm').addEventListener('submit', async e => {
  e.preventDefault();
  const next = viewedMeeting();
  // Kopierte lenkjer kan ha linjeskift i seg og sporingsparametrar på slutten
  let url = $('#podUrl').value.replace(/\s+/g, '');
  if (!next || !url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(si|sci|igsh|fbclid|gclid|utm_.*)$/i.test(k)) u.searchParams.delete(k);
    url = u.href;
  } catch { setStatus('Lenkja ser ikkje rett ut. Kopier ho frå podkastappen og prøv igjen.'); return; }
  const row = { meeting_id: next.id, url, title: $('#podTitle').value.trim(), note: $('#podNote').value.trim() };
  if (await run(store.addPodcast(row))) { e.target.reset(); reload(); }
});

/* ---------- Kalender (.ics) ---------- */
const ICS_TZ = ['BEGIN:VTIMEZONE', 'TZID:Europe/Oslo',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
const icsText = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function icsFold(line) {
  const out = [];
  while (line.length > 72) { out.push(line.slice(0, 72)); line = ' ' + line.slice(72); }
  out.push(line);
  return out.join('\r\n');
}
const pad = n => String(n).padStart(2, '0');
const icsLocal = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
function icsEvent(m) {
  const groupName = (S.info && S.info.name) || DEFAULT_NAME;
  const r = ref(m, true);
  const member = S.members.find(x => m.host && x.name.toLowerCase() === m.host.trim().toLowerCase());
  const lines = ['BEGIN:VEVENT', `UID:${m.id}@dirdal-umf`, 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'];
  if (m.time) {
    const [hh, mm] = m.time.slice(0, 5).split(':').map(Number);
    const start = new Date(m.date + 'T00:00:00'); start.setHours(hh, mm);
    const end = new Date(start.getTime() + 2 * 36e5);
    lines.push(`DTSTART;TZID=Europe/Oslo:${icsLocal(start)}`, `DTEND;TZID=Europe/Oslo:${icsLocal(end)}`);
  } else {
    const d = new Date(m.date + 'T12:00:00'), e = new Date(d.getTime() + 864e5);
    lines.push(`DTSTART;VALUE=DATE:${icsLocal(d).slice(0, 8)}`, `DTEND;VALUE=DATE:${icsLocal(e).slice(0, 8)}`);
  }
  const off = STATUS_LABEL[m.status];
  if (off) lines.push('STATUS:CANCELLED');
  lines.push('SUMMARY:' + icsText((off ? off.toUpperCase() + ': ' : '') + (isEvent(m) ? eventName(m) + ' – ' + groupName : groupName + (r ? ': ' + r : ''))));
  const desc = [r && 'Les: ' + r, r && 'På nett: ' + bibleUrl(m.book, m.ch_from), m.topic, m.host && (isEvent(m) ? 'Stad: ' : 'Hos ') + m.host, m.note].filter(Boolean).join('\n');
  if (desc) lines.push('DESCRIPTION:' + icsText(desc));
  if (m.host) lines.push('LOCATION:' + icsText(member && member.address ? `${m.host}, ${fullAddress(member)}` : m.host));
  // Påminning dagen før (kl. 18 dagen før for samlingar utan klokkeslett)
  if (!off) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText('I morgon: bibelgruppe' + (m.host ? ' hos ' + m.host : '') + (r ? '. Les ' + r : '')),
    'TRIGGER:' + (m.time ? '-P1D' : '-PT6H'), 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}
function buildIcs(meetings) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dirdal Unge Mannsforening//Bibelgruppe//NN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsText((S.info && S.info.name) || DEFAULT_NAME), 'X-WR-TIMEZONE:Europe/Oslo', ...ICS_TZ, ...meetings.flatMap(icsEvent), 'END:VCALENDAR'];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
function downloadIcs(meetings, filename) {
  const blob = new Blob([buildIcs(meetings)], { type: 'text/calendar;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function calendarUrl() {
  const token = S.info && S.info.calendar_token;
  return token && !DEMO ? `${cfg.supabaseUrl}/functions/v1/kalender?token=${token}` : null;
}
function renderCalendar() {
  const url = calendarUrl();
  const sub = $('#calSubscribe');
  sub.hidden = !url; $('#calCopy').hidden = !url;
  if (url) sub.href = url.replace(/^https:/, 'webcal:');
  $('#calMsg').textContent = url ? '' : DEMO ? 'Kalenderabonnement fungerer berre på den ekte sida.' : 'Kalenderabonnementet er ikkje sett opp enno (oppdatering-3.sql og kalenderfunksjonen i Supabase).';
}
$('#calCopy').addEventListener('click', async () => {
  const url = calendarUrl(); if (!url) return;
  try { await navigator.clipboard.writeText(url); $('#calMsg').textContent = 'Lenkja er kopiert.'; }
  catch { $('#calMsg').textContent = url; }
});

/* ---------- Dagens vers og versbanken ---------- */
const bankVerse = v => ({ ...v, ch_from: v.chapter, ch_to: v.chapter });
function dailyVerse() {
  const bank = S.verses.map(bankVerse);
  const pool = bank.length >= 10 ? bank : [...bank, ...window.DAILY_VERSES];
  const day = Math.floor(asDate(today()).getTime() / 864e5);
  return pool[day % pool.length];
}
function renderDaily() {
  const v = dailyVerse();
  const box = $('#dailyVerse');
  if (!v) { box.replaceChildren(); return; }
  const r = ref(v, true);
  box.replaceChildren(h('figure', { class: 'daily' },
    v.body ? h('blockquote', { text: '«' + v.body.trim() + '»' }) : null,
    h('figcaption', {},
      h('a', { class: 'reading', href: bibleUrl(v.book, v.ch_from), target: '_blank', rel: 'noopener', text: r }),
      v.body ? null : h('span', { class: 'hint', text: 'Trykk for å lese verset på bibel.no.' }),
      v.added_by ? h('span', { class: 'hint', text: 'Frå versbanken, lagt inn av ' + pname(v.added_by) + (v.comment ? ': ' + v.comment : '') }) : null)));
}
function renderVerseBank() {
  $('#verseBankLabel').textContent = `Versbanken (${S.verses.length})`;
  const list = $('#verseList');
  if (!S.verses.length) { list.replaceChildren(h('p', { class: 'muted', text: 'Ingen vers enno. Legg inn eit vers du likar, så dukkar det opp som dagens vers ein dag.' })); return; }
  list.replaceChildren(...[...S.verses].reverse().map(v => {
    const bv = bankVerse(v);
    return h('div', { class: 'item' },
      h('span', { class: 'd', text: pname(v.added_by) }),
      h('div', { class: 'main' },
        h('a', { class: 'verse', href: bibleUrl(v.book, v.chapter), target: '_blank', rel: 'noopener', text: ref(bv) }),
        v.body ? h('span', {}, linkify(v.body)) : null,
        v.comment ? h('span', { class: 'note' }, linkify(v.comment)) : null),
      v.added_by === meId() ? delBtn(() => run(store.deleteVerse(v.id)).then(reload)) : h('span'));
  }));
}
const vBook = $('#vBook'), vChapter = $('#vChapter');
for (const [t, label] of [['GT', 'Det gamle testamentet'], ['NT', 'Det nye testamentet']]) {
  vBook.append(h('optgroup', { label }, BOOKS.filter(b => b.t === t).map(b => h('option', { value: b.id, text: b.name }))));
}
function syncVerseForm() {
  const b = BY[vBook.value];
  const keep = +vChapter.value || 1;
  vChapter.replaceChildren(...Array.from({ length: b.ch }, (_, i) => h('option', { value: i + 1, text: i + 1 })));
  vChapter.value = String(Math.min(keep, b.ch));
  const v = { book: b.id, ch_from: +vChapter.value, ch_to: +vChapter.value, verses: $('#vVerses').value.trim() };
  $('#vPreview').textContent = ref(v, true);
  $('#vOpen').href = bibleUrl(b.id, v.ch_from);
}
[vBook, vChapter].forEach(el => el.addEventListener('change', syncVerseForm));
$('#vVerses').addEventListener('input', syncVerseForm);
function openVerse() {
  $('#verseForm').reset(); vBook.value = 'JHN'; vChapter.replaceChildren(); syncVerseForm();
  $('#verseDlg').showModal();
}
$('#addVerse').addEventListener('click', openVerse);
$('#addVerseTop').addEventListener('click', openVerse);
$('#vCancel').addEventListener('click', () => $('#verseDlg').close());
$('#verseForm').addEventListener('submit', async e => {
  e.preventDefault();
  const row = { book: vBook.value, chapter: +vChapter.value, verses: $('#vVerses').value.trim(), body: $('#vBody').value.trim(), comment: $('#vComment').value.trim() || null };
  if (await run(store.addVerse(row))) { $('#verseDlg').close(); reload(); }
});

/* ---------- Påminning på sida når samlinga er i dag eller i morgon ---------- */
function renderSoon() {
  const next = S.loaded && split().future[0];
  const el = $('#soonBanner');
  const n = next ? Math.round((asDate(next.date) - asDate(today())) / 864e5) : 99;
  el.hidden = n > 1;
  if (n > 1) return;
  const when = (n === 0 ? 'I dag' : 'I morgon') + (next.time ? ' kl. ' + next.time.slice(0, 5).replace(':', '.') : '');
  const r = ref(next, true);
  const mine = S.attendance.find(a => a.meeting_id === next.id && a.user_id === meId());
  el.replaceChildren(
    h('b', { text: when + ': ' + (isEvent(next) ? eventName(next) + (next.host ? ', ' + next.host : '') : 'samling' + (next.host ? ' hos ' + next.host : '')) + '.' }),
    ...[r ? h('span', {}, 'Vi les ', h('a', { href: bibleUrl(next.book, next.ch_from), target: '_blank', rel: 'noopener', text: r }), '.') : null,
      mine ? null : h('button', { type: 'button', class: 'btn small', onclick: () => { showTab('oversikt'); $('#rsvpBlock').scrollIntoView({ block: 'center' }); } }, 'Svar om du kjem'),
    ].filter(Boolean));
}

/* ---------- Anna info ---------- */
$('#editNotice').addEventListener('click', () => { $('#nText').value = (S.info && S.info.notice) || ''; $('#noticeDlg').showModal(); });
$('#nCancel').addEventListener('click', () => $('#noticeDlg').close());
$('#noticeForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (await run(store.saveInfo({ notice: $('#nText').value.trim() || null }))) { $('#noticeDlg').close(); reload(); }
});

function renderMembers() {
  $('#memberCount').textContent = `Medlemer (${S.members.length})`;
  const all = mapsAllUrl(S.members);
  const a = $('#mapAll'); a.hidden = !all; if (all) a.href = all;
  const list = $('#memberList');
  if (!S.members.length) {
    list.replaceChildren(h('p', { class: 'muted', text: S.loaded ? 'Ingen medlemer lagt inn enno.' : 'Hentar medlemslista …' }));
    return;
  }
  list.replaceChildren(...S.members.map(m => h('div', { class: 'member' },
    h('div', { class: 'who' },
      h('b', { text: m.name }),
      m.role ? h('span', { class: 'role', text: m.role }) : null,
      h('div', { class: 'contact' },
        m.address ? h('a', { href: mapsUrl(m), target: '_blank', rel: 'noopener', text: fullAddress(m) + ' ↗' }) : null,
        m.phone ? h('a', { href: 'tel:' + m.phone.replace(/\s/g, ''), text: m.phone }) : null,
        m.email ? h('a', { href: 'mailto:' + m.email, text: m.email }) : null),
      m.bio ? h('p', { class: 'bio' }, linkify(m.bio)) : null),
    h('button', { class: 'btn link', onclick: () => openMember(m) }, 'Endre'))));
}

/** Knapp som utset eller avlyser ei samling (to trykk), og skriv ein beskjed i samtalen. */
function statusBtn(m, status, label) {
  const b = h('button', { type: 'button', class: 'btn' + (status === 'cancelled' ? ' danger' : '') }, label);
  b.addEventListener('click', async () => {
    if (!b.dataset.armed) {
      b.dataset.armed = '1'; b.classList.add('armed'); b.textContent = 'Trykk igjen for å ' + (status === 'cancelled' ? 'avlyse' : 'utsetje');
      setTimeout(() => { delete b.dataset.armed; b.classList.remove('armed'); b.textContent = label; }, 4000);
      return;
    }
    const row = { ...m, status };
    delete row.created_by; delete row.updated_at;
    if (await run(store.saveMeeting(row))) {
      await run(store.addComment({ meeting_id: m.id, body: status === 'cancelled'
        ? `Samlinga ${fmtLong(m.date)} er avlyst.`
        : `Samlinga ${fmtLong(m.date)} er utsett. Ny dato er ikkje bestemt enno, så foreslå gjerne ein dag her.` }));
      if (status === 'postponed') { $('#proposeBox').open = true; $('#discussCard').dataset.tab = 'talk'; }
      reload();
      if (status === 'cancelled') openShift(m);
    }
  });
  return b;
}

/* ---------- Skyv lesinga når ei samling blir avlyst ---------- */
const passageOf = x => ({ book: x.book || null, ch_from: x.ch_from || null, ch_to: x.ch_to || null, verses: x.verses || null, topic: x.topic || null });
const hasPassage = ps => !!(BY[ps.book] && ps.ch_from);
const passageText = ps => hasPassage(ps) ? ref(ps) + (ps.topic ? ' (' + ps.topic + ')' : '') : (ps.topic || 'ingen tekst');
/** Teksten til den avlyste samlinga går til neste, og kvar tekst vidare eitt steg fram.
    Stoppar ved første samling utan tekst (ho får teksten, og kjeda sluttar). Hoppar over arrangement og samlingar utan dato. */
function shiftChain(m) {
  if (!hasPassage(passageOf(m))) return { changes: [], leftover: null };
  const key = x => x.date + (x.time || '');
  const later = S.meetings
    .filter(x => x.id !== m.id && isActive(x) && !isEvent(x) && !isDateOpen(x) && key(x) > key(m))
    .sort((a, b) => key(a).localeCompare(key(b)));
  const changes = [];
  let carry = passageOf(m);
  for (const x of later) {
    const had = passageOf(x);
    changes.push({ meeting: x, from: had, to: carry });
    if (!hasPassage(had) && !had.topic) return { changes, leftover: null };
    carry = had;
  }
  return { changes, leftover: changes.length ? carry : passageOf(m) };
}
let shiftPlan = null;
function openShift(m) {
  const plan = shiftChain(m);
  if (!hasPassage(passageOf(m))) return;
  shiftPlan = { meeting: m, ...plan };
  $('#shiftIntro').textContent = `Samlinga ${fmtLong(m.date)} skulle lese ${passageText(passageOf(m))}.`;
  $('#shiftList').replaceChildren(...plan.changes.map(c => h('div', { class: 'item' },
    h('span', { class: 'd', text: fmtShort(c.meeting.date) }),
    h('div', { class: 'main' }, h('span', {}, h('s', { class: 'muted', text: passageText(c.from) }), ' → ', h('b', { class: 'verse', text: passageText(c.to) }))),
    h('span'))));
  $('#shiftYes').hidden = !plan.changes.length;
  $('#shiftNote').textContent = !plan.changes.length
    ? 'Det er ingen planlagde samlingar etter denne. Neste gong de planlegg ei samling, blir denne teksten foreslått.'
    : plan.leftover ? `${passageText(plan.leftover)} blir då til overs, og blir foreslått neste gong de planlegg ei samling.` : '';
  $('#shiftNo').textContent = plan.changes.length ? 'Behald som det er' : 'OK';
  $('#shiftDlg').showModal();
}
$('#shiftNo').addEventListener('click', () => { shiftPlan = null; $('#shiftDlg').close(); });
$('#shiftYes').addEventListener('click', async () => {
  if (!shiftPlan) return;
  const btn = $('#shiftYes'); btn.disabled = true;
  let ok = true;
  for (const c of shiftPlan.changes) {
    const row = { ...c.meeting, ...c.to }; delete row.created_by; delete row.updated_at;
    if (!await run(store.saveMeeting(row))) { ok = false; break; }
  }
  if (ok && shiftPlan.changes.length) {
    const first = shiftPlan.changes[0].meeting;
    await run(store.addComment({ meeting_id: first.id,
      body: `Lesinga er skuva fordi samlinga ${fmtLong(shiftPlan.meeting.date)} vart avlyst. Vi les ${passageText(shiftPlan.changes[0].to)} denne gongen.` }));
  }
  btn.disabled = false; shiftPlan = null; $('#shiftDlg').close(); reload();
});

function stat(n, label) { return h('div', { class: 'stat' }, h('span', { class: 'n', text: S.loaded ? n : '–' }), h('span', { class: 'muted', text: label })); }

function readingBlock(m) {
  const r = ref(m, true);
  const links = chapterLinks(m);
  return [
    r ? h('a', { class: 'reading', href: bibleUrl(m.book, m.ch_from), target: '_blank', rel: 'noopener', title: 'Les på bibel.no', text: r }) : null,
    links.length ? h('span', { class: 'biblelinks' }, links) : null,
    m.topic ? h('span', { class: r ? 'sub' : 'reading', text: m.topic }) : null,
    !r && !m.topic ? h('span', { class: 'muted', text: 'Ikkje bestemt enno' }) : null,
  ];
}

function renderOverview() {
  const { future, past, postponed } = split();
  const next = viewedMeeting();
  const first = nextMeeting();
  renderPager(next);
  const box = $('#nextBox'); box.replaceChildren();
  $('#nextActions').replaceChildren(next ? h('button', { class: 'btn link', onclick: () => openMeeting(null) }, 'Planlegg ei til') : '');
  if (!S.loaded) {
    box.append(h('div', { class: 'empty' }, h('span', { class: 'muted', text: 'Hentar planen …' })));
  } else if (!next) {
    box.append(h('div', { class: 'empty' },
      h('h3', { text: 'Ingen samling er sett opp enno' }),
      h('span', { class: 'muted', text: 'Legg inn dato, tekst og kven de skal vere hos, så ser alle det her.' }),
      h('button', { class: 'btn primary', onclick: () => openMeeting(null) }, 'Planlegg neste samling')));
  } else if (next.status === 'postponed') {
    box.append(h('article', { class: 'next postponed' },
      h('div', { class: 'row' }, h('span', { class: 'rel warn', text: 'Utsett' }),
        h('span', { class: 'btns' },
          h('button', { class: 'btn primary', onclick: () => openMeeting(next, { reschedule: true }) }, 'Set ny dato'),
          statusBtn(next, 'cancelled', 'Avlys heilt'))),
      h('div', { class: 'when', text: 'Ny dato er ikkje bestemt' }),
      h('span', { class: 'muted', text: 'Var sett til ' + fmtLong(next.date) + '. Foreslå ein ny dag i samtalen under, eller trykk «Set ny dato».' }),
      h('dl', {},
        next.status_note ? [h('dt', { class: 'label', text: 'Grunn' }), h('dd', {}, linkify(next.status_note))] : null,
        h('dt', { class: 'label', text: 'Les til då' }), h('dd', {}, readingBlock(next)),
        next.host ? [h('dt', { class: 'label', text: 'Hos' }), h('dd', { text: next.host })] : null)));
  } else {
    // Hovudkortet: berre det praktiske – når, kvar, kva vi les
    const hostMember = next.host && S.members.find(x => x.name.toLowerCase() === next.host.trim().toLowerCase() && x.address);
    const r = ref(next, true);
    const ev = isEvent(next);
    box.append(h('article', { class: 'next hero' + (ev ? ' event' : '') },
      h('div', { class: 'hero-top' },
        h('span', { class: 'hero-badges' }, h('span', { class: 'rel', text: isDateOpen(next) ? 'Dato kjem' : relDays(next.date) }), ev ? h('span', { class: 'rel kind', text: 'Arrangement' }) : null),
        h('button', { class: 'btn ghost small', onclick: () => openMeeting(next) }, 'Endre')),
      ev ? h('div', { class: 'event-title', text: eventName(next) }) : null,
      h('div', { class: 'when', text: meetingWhenLong(next) }),
      next.time ? h('div', { class: 'time', text: 'kl. ' + next.time.slice(0, 5).replace(':', '.') }) : null,
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('span', { class: 'fact-k', text: ev ? 'Kvar' : 'Hos' }),
          h('span', { class: 'fact-v' }, next.host || 'Ikkje bestemt enno',
            hostMember ? h('a', { class: 'fact-link', href: mapsUrl(hostMember), target: '_blank', rel: 'noopener', text: fullAddress(hostMember) + ' ↗' }) : null)),
        !ev || r || next.topic ? h('div', { class: 'fact' }, h('span', { class: 'fact-k', text: 'Les' }),
          h('span', { class: 'fact-v' }, r || next.topic || 'Ikkje bestemt enno', r && next.topic ? h('span', { class: 'fact-sub', text: next.topic }) : null)) : null,
        next.note ? h('div', { class: 'fact' }, h('span', { class: 'fact-k', text: 'Notat' }), h('span', { class: 'fact-v prose' }, linkify(next.note))) : null),
      h('div', { class: 'hero-actions' },
        r ? h('button', { class: 'btn light', onclick: () => { S.textMeetingId = next.id; showTab('lesing'); renderMap(first); } }, 'Les teksten og sjå kartet') : null,
        isDateOpen(next) ? (S.mPolls.some(p => p.meeting_id === next.id)
          ? h('button', { class: 'btn ghost', onclick: () => $('#pollBlock').scrollIntoView({ block: 'start', behavior: 'smooth' }) }, 'Stem over dato')
          : h('button', { class: 'btn ghost', onclick: () => openMeeting(next, { poll: true }) }, 'Lag avstemming om dato')) :
        h('button', { class: 'btn ghost', onclick: () => downloadIcs([next], 'samling-' + next.date + '.ics') }, 'Legg i kalender'))),
      h('div', { class: 'statusrow' },
        h('span', { class: 'hint', text: 'Kan de ikkje møtast denne dagen?' }),
        h('span', { class: 'btns' }, statusBtn(next, 'postponed', 'Utsett'), statusBtn(next, 'cancelled', 'Avlys'))));
  }
  renderMap(S.loaded ? first : null);
  renderRsvp(S.loaded ? next : null);
  renderTalk(S.loaded ? next : null);
  renderPodcasts(S.loaded ? next : null);
  renderMeetingPolls(S.loaded ? next : null);
  renderDiscuss();
  renderCalendar();
  const cancelledAhead = S.meetings.filter(m => m.status === 'cancelled' && m.date >= today());
  const later = [...postponed.slice(1), ...[...future, ...cancelledAhead].sort((a, b) => a.date.localeCompare(b.date))].filter(m => m !== first);
  $('#laterBlock').hidden = !later.length;
  $('#laterList').replaceChildren(...later.map(meetingRow));

  const held = past.filter(m => isActive(m) && !isEvent(m));
  const map = readingMap();
  const read = Object.values(map).reduce((s, b) => s + Object.values(b).filter(c => c.state === 'read').length, 0);
  const hosts = new Set(held.map(m => (m.host || '').trim().toLowerCase()).filter(Boolean)).size;
  const firstHeld = held.length ? held[held.length - 1].date : null;
  $('#stats').replaceChildren(
    stat(held.length, 'samlingar' + (firstHeld ? ' sidan ' + fmtShort(firstHeld) : '')),
    stat(read, 'kapittel lese'),
    stat(hosts, 'ulike vertar'));

  const info = S.info || {};
  $('#noticeBox').replaceChildren(info.notice
    ? h('div', { class: 'notice prose' }, linkify(info.notice))
    : h('p', { class: 'muted', text: 'Her kan de leggje beskjedar og praktisk info, til dømes om turar, fest eller dugnad.' }));
  $('#infoBox').replaceChildren(info.about
    ? h('p', { class: 'prose' }, linkify(info.about))
    : h('p', { class: 'muted', text: 'Skriv kort om gruppa, så nye medlemer finn fram.' }));

}

function meetingRow(m) {
  const r = ref(m);
  const label = STATUS_LABEL[m.status];
  return h('div', { class: 'item' + (label ? ' off ' + m.status : '') },
    h('span', { class: 'd', text: isDateOpen(m) ? 'Dato ikkje bestemt' : fmtShort(m.date) }),
    h('div', { class: 'main' },
      label ? h('span', { class: 'badge ' + m.status, text: label + (m.status === 'postponed' ? ', ny dato ikkje bestemt' : '') + (m.status_note ? ': ' + m.status_note : '') }) : null,
      isEvent(m) ? h('span', { class: 'event-row' }, h('span', { class: 'badge event', text: 'Arrangement' }), h('b', { text: eventName(m) })) : null,
      r ? h('a', { class: 'verse', href: bibleUrl(m.book, m.ch_from), target: '_blank', rel: 'noopener', title: 'Les på bibel.no', text: r }) : null,
      m.topic ? h('span', { class: r ? '' : 'verse', text: m.topic }) : null,
      !r && !m.topic && !isEvent(m) ? h('span', { class: 'muted', text: 'Ingen tekst registrert' }) : null,
      m.host ? h('span', { class: 'muted', text: (isEvent(m) ? 'Stad: ' : 'Hos ') + m.host }) : null,
      m.note ? h('span', { class: 'note' }, linkify(m.note)) : null,
      BY[m.book] && m.ch_from && m.date >= today() && m.status !== 'cancelled'
        ? h('button', { type: 'button', class: 'btn link textlink', onclick: () => { S.textMeetingId = m.id; showTab('lesing'); renderMap(nextMeeting()); } }, 'Om teksten, kart og bilete →')
        : null),
    h('button', { class: 'btn link', onclick: () => openMeeting(m) }, 'Endre'));
}

function renderReading() {
  const map = readingMap();
  let read = 0;
  for (const b of Object.values(map)) for (const c of Object.values(b)) if (c.state === 'read') read++;
  $('#bibleProgress').style.width = (read / TOTAL_CH * 100).toFixed(2) + '%';
  $('#bibleProgressText').textContent = `${read} av ${TOTAL_CH} kapittel`;

  // Alle 66 bøkene som fliser; dei vi har lese i er merka
  const stats = id => {
    const chs = map[id] || {};
    const vals = Object.values(chs);
    return { chs, read: vals.filter(c => c.state === 'read').length, planned: vals.filter(c => c.state === 'plan').length };
  };
  if (!S.selBook && !S.selBookManual) {
    const latest = [...S.meetings].filter(m => BY[m.book]).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (latest) S.selBook = latest.book;
  }
  const grid = [];
  for (const [t, label] of [['GT', 'Det gamle testamentet'], ['NT', 'Det nye testamentet']]) {
    grid.push(h('h3', { text: label }));
    grid.push(h('div', { class: 'tiles' }, BOOKS.filter(b => b.t === t).map(b => {
      const s = stats(b.id);
      const state = s.read === b.ch ? 'done' : s.read ? 'started' : s.planned ? 'planned' : '';
      return h('button', {
        type: 'button', class: 'tile ' + state, 'aria-pressed': String(S.selBook === b.id),
        title: `${b.name}: ${s.read} av ${b.ch} kapittel lese`,
        onclick: () => { S.selBook = S.selBook === b.id ? null : b.id; S.selBookManual = true; renderReading(); },
      },
        h('span', { class: 'tn', text: b.name }),
        h('span', { class: 'tc', text: state === 'done' ? '✓ ferdig' : `${s.read}/${b.ch}` }),
        s.read && state !== 'done' ? h('span', { class: 'tb', style: `width:${(s.read / b.ch * 100).toFixed(1)}%` }) : null);
    })));
  }
  $('#bookGrid').replaceChildren(...grid);

  const detail = $('#bookDetail');
  const sel = BY[S.selBook];
  detail.hidden = !sel;
  if (sel) {
    const s = stats(sel.id);
    const bookReadings = S.readings.filter(r => r.book === sel.id).sort((a, b) => a.ch_from - b.ch_from);
    const cells = [];
    for (let c = 1; c <= sel.ch; c++) {
      const st = s.chs[c];
      const single = bookReadings.find(r => r.ch_from === c && r.ch_to === c);
      const when = st && st.date && !st.date.startsWith('0000') ? ' ' + fmtShort(st.date) : '';
      let title = `${sel.name} ${c}`;
      if (single) title += ' – registrert som lese. Trykk for å fjerne.';
      else if (st) title += (st.state === 'read' ? ' – lese' : ' – planlagt') + when;
      else title += ' – trykk for å merkje som lese';
      cells.push(h('button', {
        type: 'button', class: 'cell' + (st ? ' ' + st.state : ''), title, text: c,
        onclick: () => {
          if (single) run(store.deleteReading(single.id)).then(reload);
          else if (!st || st.state === 'plan') run(store.addReading({ book: sel.id, ch_from: c, ch_to: c, read_on: null })).then(reload);
        },
      }));
    }
    const meetings = S.meetings.filter(m => m.book === sel.id).sort((a, b) => a.date.localeCompare(b.date));
    const rangeRows = bookReadings.filter(r => r.ch_from !== r.ch_to);

    // Registrer fleire kapittel på ein gong
    const rf = h('select', { 'aria-label': 'Frå kapittel' }), rt = h('select', { 'aria-label': 'Til kapittel' });
    const fill = (sel2, from, val) => { sel2.replaceChildren(...Array.from({ length: sel.ch - from + 1 }, (_, i) => h('option', { value: from + i, text: from + i }))); sel2.value = String(Math.max(val, from)); };
    const firstUnread = Array.from({ length: sel.ch }, (_, i) => i + 1).find(c => !s.chs[c] || s.chs[c].state !== 'read') || 1;
    fill(rf, 1, firstUnread); fill(rt, firstUnread, firstUnread);
    rf.addEventListener('change', () => fill(rt, +rf.value, +rt.value));
    const rd = h('input', { type: 'date', 'aria-label': 'Dato (valfritt)' });
    const register = h('form', { class: 'regform', onsubmit: e => {
      e.preventDefault();
      run(store.addReading({ book: sel.id, ch_from: +rf.value, ch_to: +rt.value, read_on: rd.value || null })).then(reload);
    } },
      h('span', { class: 'label', text: 'Registrer det de har lese' }),
      h('div', { class: 'regrow' },
        h('label', { class: 'f' }, 'Frå', rf), h('label', { class: 'f' }, 'Til', rt),
        h('label', { class: 'f' }, 'Dato (valfritt)', rd),
        h('button', { class: 'btn primary' }, 'Lagre')),
      s.read < sel.ch ? h('button', { type: 'button', class: 'btn link', onclick: () => run(store.addReading({ book: sel.id, ch_from: 1, ch_to: sel.ch, read_on: null })).then(reload) }, `Merk heile ${sel.name} som lese`) : null);

    detail.replaceChildren(...[
      h('div', { class: 'row' }, h('h2', { text: sel.name }), h('span', { class: 'muted', text: `${s.read} av ${sel.ch} kapittel lese` })),
      h('div', { class: 'cells' }, cells),
      h('a', { class: 'biblelink', href: bibleUrl(sel.id, firstUnread), target: '_blank', rel: 'noopener' }, `Les ${sel.name} ${firstUnread} på bibel.no ↗`),
      h('span', { class: 'hint', text: 'Trykk på eit kapittel for å merkje det som lese, eller trykk igjen for å fjerne merket.' }),
      register,
      rangeRows.length ? h('div', { class: 'block' }, h('span', { class: 'label', text: 'Registrert utan samling' }),
        h('div', { class: 'list' }, rangeRows.map(r => h('div', { class: 'item' },
          h('span', { class: 'd', text: r.read_on ? fmtShort(r.read_on) : 'Utan dato' }),
          h('div', { class: 'main' }, h('span', { class: 'verse', text: `${sel.abbr} ${r.ch_from}–${r.ch_to}` }), r.note ? h('span', { class: 'note' }, linkify(r.note)) : null),
          delBtn(() => run(store.deleteReading(r.id)).then(reload)))))) : null,
      meetings.length ? h('div', { class: 'block' }, h('span', { class: 'label', text: 'Samlingar' }), h('div', { class: 'list' }, meetings.map(meetingRow))) : null,
    ].filter(Boolean));
  }

  const { past } = split();
  const tally = {};
  for (const m of past.filter(m => isActive(m) && !isEvent(m))) {
    const k = (m.host || '').trim(); if (!k) continue;
    (tally[k.toLowerCase()] ||= { name: k, n: 0, last: m.date }).n++;
  }
  const chips = Object.values(tally).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last));
  $('#hostChips').replaceChildren(...(chips.length
    ? chips.map(c => h('span', { class: 'chip', title: 'Sist ' + fmtShort(c.last) }, c.name, h('b', { text: '×' + c.n })))
    : [h('span', { class: 'muted', text: 'Når ei samling er over, kjem verten her.' })]));
  $('#pastList').replaceChildren(...(past.length ? past.map(meetingRow)
    : [h('p', { class: 'muted', text: 'Ingen tidlegare samlingar enno. Legg inn dei de har hatt, så får de historikken med.' })]));
  const hostNames = [...new Set([...S.members.map(m => m.name), ...chips.map(c => c.name)])];
  $('#hostOptions').replaceChildren(...hostNames.map(n => h('option', { value: n })));
}

function byline(id, t, extra) {
  return h('div', { class: 'meta' },
    h('span', { text: pname(id) + (id === meId() ? ' (deg)' : '') }),
    t ? h('span', { text: '· ' + fmtStamp(t) }) : null, extra || null);
}
function delBtn(fn) {
  const b = h('button', { class: 'btn link danger', type: 'button' }, 'Slett');
  b.addEventListener('click', e => {
    e.stopPropagation();
    if (b.dataset.armed) { fn(); return; }
    b.dataset.armed = '1'; b.textContent = 'Trykk igjen for å slette';
    setTimeout(() => { delete b.dataset.armed; b.textContent = 'Slett'; }, 4000);
  });
  return b;
}

function renderForum() {
  const list = $('#threadList');
  list.replaceChildren(...S.threads.map(t => h('button', { class: 'thread', onclick: () => openThread(t.id) },
    h('h3', { text: t.title || '(utan tittel)' }),
    S.pollOptions.some(o => o.thread_id === t.id) ? h('span', { class: 'badge poll', text: t.poll_closed ? 'Avstemming · avslutta' : 'Avstemming' }) : null,
    byline(t.author, t.created_at, t.last_at !== t.created_at ? h('span', { text: '· siste svar ' + fmtStamp(t.last_at) }) : null))));
  if (S.loaded && !S.threads.length) list.append(h('p', { class: 'muted', text: 'Ingen samtalar enno. Start ein om noko frå teksten de les, eller noko praktisk.' }));

  if (!S.openThread) return;
  const t = S.threads.find(x => x.id === S.openThread);
  if (!t) { if (S.loaded) closeThread(); return; }
  $('#threadHead').replaceChildren(h('article', { class: 'post op' },
    h('h2', { text: t.title }),
    byline(t.author, t.created_at, t.author === meId() ? delBtn(() => run(store.deleteThread(t.id)).then(okd => okd && closeThread())) : null),
    t.body ? h('div', { class: 'body' }, linkify(t.body)) : null,
    renderPoll(t)));
  $('#replyList').replaceChildren(...S.replies.map(r => h('div', { class: 'post' },
    byline(r.author, r.created_at, r.author === meId() ? delBtn(() => run(store.deleteReply(r.id)).then(loadReplies)) : null),
    h('div', { class: 'body' }, linkify(r.body)))));
}

/* ---------- Avstemming i forumet ---------- */
function renderPoll(t) {
  const opts = S.pollOptions.filter(o => o.thread_id === t.id).sort((a, b) => a.sort - b.sort);
  if (!opts.length) return null;
  const votes = S.pollVotes.filter(v => v.thread_id === t.id);
  const voters = new Set(votes.map(v => v.user_id));
  const closed = !!t.poll_closed;
  return h('div', { class: 'poll' + (closed ? ' closed' : '') },
    h('div', { class: 'poll-head' },
      h('span', { class: 'label', text: closed ? 'Avstemminga er avslutta' : 'Avstemming' }),
      closed ? null : h('span', { class: 'hint', text: t.poll_multi ? 'Du kan velje fleire. Trykk igjen for å angre.' : 'Vel eitt alternativ. Trykk igjen for å angre.' })),
    opts.map(o => {
      const ids = votes.filter(v => v.option_id === o.id).map(v => v.user_id);
      const mine = ids.includes(meId());
      const pct = voters.size ? Math.round(ids.length / voters.size * 100) : 0;
      return h('button', { type: 'button', class: 'poll-opt' + (mine ? ' on' : ''), disabled: closed, 'aria-pressed': String(mine),
        onclick: () => run(store.pollVote(o.id, !mine)).then(reload) },
        h('span', { class: 'poll-bar', style: `width:${pct}%` }),
        h('span', { class: 'poll-row' },
          h('span', { class: 'poll-label', text: (mine ? '✓ ' : '') + o.label }),
          h('span', { class: 'poll-n', text: ids.length + (voters.size ? ` · ${pct} %` : '') })),
        ids.length ? h('span', { class: 'poll-who', text: ids.map(id => pname(id) + (id === meId() ? ' (deg)' : '')).join(', ') }) : null);
    }),
    h('div', { class: 'row' },
      h('span', { class: 'hint', text: `${voters.size} av ${S.profiles.length} har stemt` }),
      t.author === meId() ? h('button', { type: 'button', class: 'btn small', onclick: () => run(store.closePoll(t.id, !closed)).then(reload) },
        closed ? 'Opne att' : 'Avslutt avstemminga') : null));
}

/* =====================================================================
   Lasting
   ===================================================================== */
async function run(p) {
  try { await p; setStatus(''); return true; }
  catch (err) {
    console.error(err);
    setStatus('Fekk ikkje lagra: ' + (err && err.message ? err.message : 'ukjend feil') + '. Sjekk nettet og prøv igjen.');
    return false;
  }
}
let visitDone = false;
async function afterLogin() {
  if (visitDone || !S.session) return;
  visitDone = true;
  // Eitt besøk per fane per dag; ny lasting i same fane tel ikkje
  const key = 'dumf-visit-' + today();
  let seen = false;
  try { seen = sessionStorage.getItem(key) === '1'; sessionStorage.setItem(key, '1'); } catch {}
  if (!seen) store.logVisit().catch(() => {});
}

async function reload() {
  try {
    const d = await store.loadAll();
    Object.assign(S, { meetings: d.meetings || [], threads: d.threads || [], profiles: d.profiles || [], members: d.members || [], readings: d.readings || [], wiki: d.wiki || [],
      attendance: d.attendance || [], comments: d.comments || [], votes: d.votes || [], verses: d.verses || [], podcasts: d.podcasts || [], pollOptions: d.pollOptions || [], pollVotes: d.pollVotes || [],
      mPolls: d.mPolls || [], mPollOptions: d.mPollOptions || [], mPollVotes: d.mPollVotes || [], info: d.info, loaded: true });
    if (!reload.syncing && S.session && await syncPollDates()) {
      reload.syncing = true; try { await reload(); } finally { reload.syncing = false; } return;
    }
    setStatus(d.needsUpdate ? `Databasen manglar ei oppdatering, så nokre funksjonar kan ikkje lagre noko enno. Den som styrer Supabase må køyre ${d.needsUpdate} i SQL Editor.` : '');
  } catch (err) {
    console.error(err);
    setStatus('Fekk ikkje henta data. Last sida på nytt.');
  }
  render();
}
async function loadReplies() {
  if (!S.openThread) return;
  try { S.replies = await store.replies(S.openThread); } catch (err) { console.error(err); }
  renderForum();
}
let reloadTimer;
function scheduleReload(table) {
  if (table === 'replies') { loadReplies(); return; }
  clearTimeout(reloadTimer); reloadTimer = setTimeout(reload, 250);
}

/* =====================================================================
   Faner
   ===================================================================== */
const TABS = ['oversikt', 'lesing', 'wiki', 'forum', 'medlemer'];
function showTab(name) {
  document.querySelectorAll('#app nav.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  TABS.forEach(n => $('#pane-' + n).hidden = n !== name);
  try { localStorage.setItem('dumf-tab', name); } catch {}
  if (name === 'lesing') setTimeout(fitPlaceMap, 0);
  window.scrollTo(0, 0);
}
document.querySelectorAll('#app nav.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

/* =====================================================================
   Samling-dialog med bok- og kapittelval
   ===================================================================== */
const mBook = $('#mBook'), mFrom = $('#mFrom'), mTo = $('#mTo');
for (const [t, label] of [['GT', 'Det gamle testamentet'], ['NT', 'Det nye testamentet']]) {
  mBook.append(h('optgroup', { label }, BOOKS.filter(b => b.t === t).map(b => h('option', { value: b.id, text: b.name }))));
}
function fillChapters(sel, from, max, value) {
  sel.replaceChildren(...Array.from({ length: max - from + 1 }, (_, i) => h('option', { value: from + i, text: from + i })));
  sel.value = String(Math.min(Math.max(value || from, from), max));
}
function syncPassage(fromVal, toVal) {
  const b = BY[mBook.value];
  mFrom.disabled = mTo.disabled = $('#mVerses').disabled = !b;
  if (!b) { mFrom.replaceChildren(); mTo.replaceChildren(); updatePreview(); return; }
  fillChapters(mFrom, 1, b.ch, fromVal ?? (+mFrom.value || 1));
  fillChapters(mTo, +mFrom.value, b.ch, toVal ?? Math.max(+mTo.value || 0, +mFrom.value));
  updatePreview();
}
function updatePreview() {
  const m = { book: mBook.value, ch_from: +mFrom.value || null, ch_to: +mTo.value || null, verses: $('#mVerses').value.trim() };
  $('#mPreview').textContent = ref(m, true);
}
mBook.addEventListener('change', () => syncPassage(1, 1));
mFrom.addEventListener('change', () => syncPassage(+mFrom.value, Math.max(+mTo.value, +mFrom.value)));
mTo.addEventListener('change', updatePreview);
$('#mVerses').addEventListener('input', updatePreview);

function setSpan(n) {
  const b = BY[mBook.value];
  if (!b) return;
  const from = +mFrom.value || 1;
  syncPassage(from, Math.min(b.ch, from + n - 1));
}
function markSpan() {
  const n = BY[mBook.value] ? (+mTo.value - +mFrom.value + 1) : 0;
  document.querySelectorAll('[data-span]').forEach(b => { b.classList.toggle('on', +b.dataset.span === n); b.disabled = !BY[mBook.value]; });
}
document.querySelectorAll('[data-span]').forEach(b => b.addEventListener('click', () => { setSpan(+b.dataset.span); markSpan(); }));
[mBook, mFrom, mTo].forEach(el => el.addEventListener('change', markSpan));

function applySuggestion() {
  const s = suggestNext();
  if (!s) return;
  mBook.value = s.book;
  syncPassage(s.ch, Math.min(BY[s.book].ch, s.ch + s.span - 1));
  $('#mVerses').value = '';
  updatePreview(); markSpan();
}
$('#suggestBtn').addEventListener('click', applySuggestion);

/* ---------- Medlemer ---------- */
let editingMember = null;
function openMember(m) {
  editingMember = m;
  $('#memberTitle').textContent = m ? 'Endre medlem' : 'Nytt medlem';
  $('#mbName').value = m ? m.name : '';
  $('#mbRole').value = m ? (m.role || '') : '';
  $('#mbAddress').value = m ? (m.address || '') : '';
  $('#mbPostcode').value = m ? (m.postcode || '') : '4335';
  $('#mbPlace').value = m ? (m.place || '') : 'Dirdal';
  $('#mbPhone').value = m ? (m.phone || '') : '';
  $('#mbEmail').value = m ? (m.email || '') : '';
  $('#mbBio').value = m ? (m.bio || '') : '';
  const del = $('#mbDelete'); del.hidden = !m; del.classList.remove('armed'); del.textContent = 'Slett';
  $('#memberDlg').showModal();
}
$('#addMember').addEventListener('click', () => openMember(null));
$('#mbCancel').addEventListener('click', () => $('#memberDlg').close());
$('#mbDelete').addEventListener('click', async e => {
  const b = e.currentTarget;
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Trykk igjen for å slette'; return; }
  if (await run(store.deleteMember(editingMember.id))) { $('#memberDlg').close(); reload(); }
});
$('#memberForm').addEventListener('submit', async e => {
  e.preventDefault();
  const v = id => $(id).value.trim() || null;
  const row = { name: v('#mbName'), role: v('#mbRole'), address: v('#mbAddress'), postcode: v('#mbPostcode'), place: v('#mbPlace'), phone: v('#mbPhone'), email: v('#mbEmail'), bio: v('#mbBio') };
  if (editingMember) row.id = editingMember.id;
  else row.sort = S.members.reduce((mx, m) => Math.max(mx, m.sort || 0), 0) + 1;
  if (await run(store.saveMember(row))) { $('#memberDlg').close(); reload(); }
});

let editing = null;
function syncDateOpen() {
  const open = $('#mDateOpen').checked;
  $('#mDate').disabled = open; $('#mDate').required = !open;
}
$('#mDateOpen').addEventListener('change', () => { syncDateOpen(); if ($('#mDateOpen').checked && !$('#mpNew').open) resetMpForm(true, 'date'); });

/* Samling eller arrangement i skjemaet */
let meetingKind = 'meeting';
function setKind(kind) {
  meetingKind = kind;
  const ev = kind === 'event';
  document.querySelectorAll('[data-kind-pick]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kindPick === kind)));
  $('#mEventTitleWrap').hidden = !ev;
  $('#mEventTitle').required = ev;
  $('#mHostLabel').firstChild.textContent = ev ? 'Stad' : 'Hos kven';
  $('#mHost').placeholder = ev ? 't.d. bedehuset, hjå Trygve, Dirdalsstranda' : 'Namn eller familie';
  $('#passageLegend').textContent = ev ? 'Bibeltekst (valfritt)' : 'Tekst vi les';
  $('#suggestRow').hidden = ev;
  const title = $('#meetingTitle').textContent;
  if (/^(Ny|Nytt|Endre) /.test(title)) $('#meetingTitle').textContent = title.startsWith('Endre') ? (ev ? 'Endre arrangement' : 'Endre samling') : (ev ? 'Nytt arrangement' : 'Ny samling');
}
document.querySelectorAll('[data-kind-pick]').forEach(b => b.addEventListener('click', () => {
  const was = meetingKind;
  setKind(b.dataset.kindPick);
  // Byter ein til arrangement på ei ny samling, fjernar vi den foreslegne bibelteksten
  if (!editing && was === 'meeting' && meetingKind === 'event') { mBook.value = ''; syncPassage(1, 1); updatePreview(); markSpan(); }
  if (!editing && was === 'event' && meetingKind === 'meeting' && !mBook.value) applySuggestion();
}));

function openMeeting(m, opts = {}) {
  editing = m;
  $('#meetingTitle').textContent = opts.reschedule ? 'Set ny dato' : m ? 'Endre samling' : 'Ny samling';
  $('#mDate').value = m && !opts.reschedule ? m.date : '';
  $('#mStatus').value = opts.reschedule ? 'planned' : (m && m.status) || 'planned';
  $('#mStatusNote').value = m && !opts.reschedule ? (m.status_note || '') : '';
  syncStatusNote();
  $('#mTime').value = m && m.time ? m.time.slice(0, 5) : '';
  mBook.value = m && BY[m.book] ? m.book : '';
  syncPassage(m ? m.ch_from : 1, m ? (m.ch_to || m.ch_from) : 1);
  $('#mVerses').value = m ? (m.verses || '') : '';
  $('#mTopic').value = m ? (m.topic || '') : '';
  $('#mHost').value = m ? (m.host || '') : '';
  $('#mNote').value = m ? (m.note || '') : '';
  $('#mEventTitle').value = m ? (m.title || '') : '';
  $('#mDateOpen').checked = !opts.reschedule && !!m && isDateOpen(m);
  if ($('#mDateOpen').checked) $('#mDate').value = '';
  syncDateOpen();
  setKind(m && isEvent(m) ? 'event' : 'meeting');
  const s = suggestNext();
  $('#suggestBtn').hidden = !s;
  $('#suggestHint').textContent = s ? `Sist: ${ref(s.after)}. Neste: ${BY[s.book].abbr} ${s.ch}` : '';
  if (!m && s && meetingKind === 'meeting') applySuggestion();
  updatePreview(); markSpan();
  const del = $('#mDelete'); del.hidden = !m; del.classList.remove('armed'); del.textContent = 'Slett';
  // Avstemming: opna når datoen er open og samlinga ikkje har ei datoavstemming
  const hasDatePoll = !!m && S.mPolls.some(p => p.meeting_id === m.id && p.kind === 'date');
  resetMpForm(!!opts.poll || ($('#mDateOpen').checked && !hasDatePoll), 'date');
  const ap = m && !opts.reschedule ? autoDatePoll(m) : null;
  $('#mDateAuto').hidden = !ap;
  $('#mDateAuto').textContent = ap ? 'Datoen følgjer datoavstemminga (flest stemmer). Endrar du datoen her, blir avstemminga avslutta og datoen står fast.' : '';
  $('#meetingDlg').showModal();
}
$('#addPast').addEventListener('click', () => openMeeting(null));
$('#mCancel').addEventListener('click', () => $('#meetingDlg').close());
$('#mDelete').addEventListener('click', async e => {
  const b = e.currentTarget;
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Trykk igjen for å slette'; return; }
  if (await run(store.deleteMeeting(editing.id))) { $('#meetingDlg').close(); reload(); }
});
$('#meetingForm').addEventListener('submit', async e => {
  e.preventDefault();
  const hasBook = !!BY[mBook.value];
  const row = {
    date: $('#mDate').value, time: $('#mTime').value || null,
    book: hasBook ? mBook.value : null,
    ch_from: hasBook ? +mFrom.value : null, ch_to: hasBook ? +mTo.value : null,
    verses: hasBook ? ($('#mVerses').value.trim() || null) : null,
    topic: $('#mTopic').value.trim() || null, host: $('#mHost').value.trim() || null, note: $('#mNote').value.trim() || null,
  };
  // Dato ikkje bestemt (oppdatering-12.sql)
  const open = $('#mDateOpen').checked;
  if (open) row.date = OPEN_DATE;
  if (open || S.meetings.some(x => 'date_open' in x)) row.date_open = open;
  // Type (oppdatering-11.sql); send berre når det trengst eller kolonnen finst
  if (meetingKind === 'event' || S.meetings.some(x => 'kind' in x)) {
    row.kind = meetingKind;
    row.title = meetingKind === 'event' ? ($('#mEventTitle').value.trim() || null) : null;
  }
  const status = $('#mStatus').value;
  // Statusfelta finst først etter oppdatering-5.sql; send dei berre når dei trengst eller finst
  if (status !== 'planned' || S.meetings.some(x => 'status' in x)) {
    row.status = status;
    row.status_note = status === 'planned' ? null : ($('#mStatusNote').value.trim() || null);
  }
  if (editing) row.id = editing.id;
  const wasPostponed = editing && editing.status === 'postponed' && status === 'planned';
  const nowCancelled = editing && editing.status !== 'cancelled' && status === 'cancelled';
  const draft = mpDraft();
  // Overstyring: ny dato sett for hand avsluttar datoavstemminga, så ho ikkje flyttar datoen att
  const ap = editing ? autoDatePoll(editing) : null;
  const manualDate = ap && !open && (row.date !== editing.date || (row.time || '') !== (editing.time || '').slice(0, 5));
  let savedId = null;
  if (await run(store.saveMeeting(row).then(id => { savedId = id; }))) {
    if (wasPostponed) await run(store.addComment({ meeting_id: editing.id, body: `Ny dato for den utsette samlinga: ${fmtLong(row.date)}.` }));
    if (manualDate) {
      await run(store.updateMeetingPoll(ap.id, { closed: true }));
      await run(store.addComment({ meeting_id: editing.id, body: `Datoen er bestemt: ${cap(fmtLong(row.date))}${row.time ? ' kl. ' + row.time.replace(':', '.') : ''}.` }));
    }
    if (draft && savedId) {
      await run(store.addMeetingPoll({ ...draft.poll, meeting_id: savedId }, draft.options));
      S.viewMeetingId = savedId;
    }
    $('#meetingDlg').close(); reload();
    if (nowCancelled) openShift({ ...editing, ...row });
  }
});
function syncStatusNote() { $('#mStatusNoteWrap').hidden = $('#mStatus').value === 'planned'; }
$('#mStatus').addEventListener('change', syncStatusNote);

/* ---------- Om gruppa ---------- */
$('#editInfo').addEventListener('click', () => {
  const i = S.info || {};
  $('#iName').value = i.name || DEFAULT_NAME; $('#iWhen').value = i.when_text || ''; $('#iAbout').value = i.about || '';
  $('#infoDlg').showModal();
});
$('#iCancel').addEventListener('click', () => $('#infoDlg').close());
$('#infoForm').addEventListener('submit', async e => {
  e.preventDefault();
  const info = { name: $('#iName').value.trim() || DEFAULT_NAME, when_text: $('#iWhen').value.trim() || null, about: $('#iAbout').value.trim() || null };
  if (await run(store.saveInfo(info))) { $('#infoDlg').close(); reload(); }
});

/* ---------- Profil ---------- */
$('#profileBtn').addEventListener('click', () => { $('#pName').value = pname(meId()); $('#pBible').value = bibleVersion(); $('#profileDlg').showModal(); });
$('#pBible').addEventListener('change', e => { try { localStorage.setItem('dumf-bibel', e.target.value); } catch {} render(); });
$('#pCancel').addEventListener('click', () => $('#profileDlg').close());
$('#logoutBtn').addEventListener('click', async () => {
  $('#profileDlg').close();
  if (window.dumfPushLogout) await window.dumfPushLogout();
  await store.signOut();
  S.session = null; visitDone = false; render();
});
$('#profileForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (await run(store.saveName(meId(), $('#pName').value.trim()))) { $('#profileDlg').close(); reload(); }
});

/* ---------- Forum ---------- */
const POLL_MAX = 10;
function addPollOption(value) {
  const box = $('#ntOptions');
  if (box.children.length >= POLL_MAX) return;
  const n = box.children.length + 1;
  box.append(h('input', { class: 'poll-input', maxlength: 200, placeholder: 'Alternativ ' + n, 'aria-label': 'Alternativ ' + n, value: value || null }));
  $('#ntAddOpt').hidden = box.children.length >= POLL_MAX;
}
function resetPollForm() {
  $('#ntOptions').replaceChildren(); addPollOption(); addPollOption();
  $('#ntPollBox').open = false;
}
resetPollForm();
$('#ntAddOpt').addEventListener('click', () => { addPollOption(); $('#ntOptions').lastChild.focus(); });
$('#newThreadBtn').addEventListener('click', () => { $('#newThreadForm').hidden = false; $('#ntTitle').focus(); });
$('#ntCancel').addEventListener('click', () => { $('#newThreadForm').hidden = true; $('#newThreadForm').reset(); resetPollForm(); });
$('#newThreadForm').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('#ntTitle').value.trim(), body = $('#ntBody').value.trim();
  let poll = null;
  if ($('#ntPollBox').open) {
    const options = [...$('#ntOptions').querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean);
    if (options.length < 2) { setStatus('Ei avstemming treng minst to alternativ.'); return; }
    poll = { options, multi: $('#ntMulti').checked };
  }
  if (!title || (!body && !poll)) { setStatus('Skriv eit innlegg, eller legg til ei avstemming.'); return; }
  if (await run(store.addThread(title, body, poll))) { e.target.reset(); resetPollForm(); e.target.hidden = true; reload(); }
});
function openThread(id) {
  S.openThread = id; S.replies = [];
  $('#forumIndex').hidden = true; $('#threadView').hidden = false;
  renderForum(); loadReplies(); window.scrollTo(0, 0);
}
function closeThread() {
  S.openThread = null; S.replies = [];
  $('#forumIndex').hidden = false; $('#threadView').hidden = true;
  renderForum();
}
$('#backToForum').addEventListener('click', closeThread);
$('#replyForm').addEventListener('submit', async e => {
  e.preventDefault();
  const body = $('#replyBody').value.trim(); if (!S.openThread || !body) return;
  if (await run(store.addReply(S.openThread, body))) { e.target.reset(); loadReplies(); reload(); }
});

/* =====================================================================
   Innlogging
   ===================================================================== */
function authView(name) {
  ['name', 'login', 'forgot', 'newPass'].forEach(n => $('#' + n + 'Form').hidden = n !== name);
  document.querySelectorAll('[data-auth]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.auth === name || (name === 'forgot' && b.dataset.auth === 'login'))));
  $('#authMsg').textContent = '';
}
document.querySelectorAll('[data-auth]').forEach(b => b.addEventListener('click', () => authView(b.dataset.auth)));
$('#forgotBtn').addEventListener('click', () => authView('forgot'));
$('#forgotBack').addEventListener('click', () => authView('login'));

function authError(err) {
  const m = (err && err.message) || '';
  if (/invalid login/i.test(m)) return 'Feil e-post eller passord.';
  if (/not confirmed/i.test(m)) return 'Du må stadfeste e-posten din først. Sjå etter ein e-post frå oss.';
  if (/password/i.test(m)) return 'Passordet er for kort.';
  return m || 'Noko gjekk gale. Prøv igjen.';
}
async function authTry(form, fn) {
  const btn = form.querySelector('.primary'); btn.disabled = true;
  try { await fn(); } catch (err) { $('#authMsg').textContent = authError(err); }
  btn.disabled = false;
}
$('#loginForm').addEventListener('submit', e => { e.preventDefault(); authTry(e.target, () => store.signIn($('#liEmail').value.trim(), $('#liPass').value)); });

/* Innlogging med fornamn og felles passord.
   Fornamnet blir ei intern innloggingsadresse (det blir aldri sendt e-post til ho, e-poststadfesting er av i Supabase).
   Første gong eit namn loggar inn, blir brukaren oppretta; det felles passordet er då òg gruppekoden (sjå schema.sql). */
function nameToEmail(name) {
  const slug = name.trim().toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug ? `${slug}@${cfg.loginDomain || 'al-gi.github.io'}` : '';
}
const displayName = n => n.trim().replace(/\s+/g, ' ').replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#nmName').value, pass = $('#nmPass').value;
  const email = nameToEmail(name);
  if (!email) { $('#authMsg').textContent = 'Skriv fornamnet ditt.'; return; }
  authTry(e.target, async () => {
    try { await store.signIn(email, pass); return; }
    catch (err) { if (!/invalid login/i.test((err && err.message) || '')) throw err; }
    // Har personen brukar med e-post? Då loggar dei inn med fornamnet og sitt eige passord.
    const byName = await store.signInByName(name, pass);
    if (byName.session) return;
    if (byName.match) throw new Error(byName.error === 'ambiguous'
      ? 'Fleire passar til det namnet. Skriv heile namnet, eller logg inn med e-post.'
      : 'Feil passord. Du har brukar med e-post, så bruk ditt eige passord (eller logg inn med e-post).');
    // Ukjent namn: opprett brukaren med det felles passordet
    try {
      const d = await store.signUp(email, pass, displayName(name), pass);
      if (d && !d.session) $('#authMsg').textContent = 'Brukaren vart laga, men må stadfestast. Be den som styrer sida slå av e-poststadfesting i Supabase.';
    } catch (err) {
      const m = (err && err.message) || '';
      if (/already registered|database error|gruppekode|password/i.test(m)) throw new Error('Feil passord. Sjekk at du har skrive det felles passordet rett.');
      throw err;
    }
  });
});
$('#forgotForm').addEventListener('submit', e => {
  e.preventDefault();
  authTry(e.target, async () => { await store.reset($('#fgEmail').value.trim()); $('#authMsg').textContent = 'Sjekk e-posten din for ei lenkje.'; });
});
$('#newPassForm').addEventListener('submit', e => {
  e.preventDefault();
  authTry(e.target, async () => { await store.setPassword($('#npPass').value); S.session = await store.session(); render(); reload(); });
});

/* =====================================================================
   Oppstart
   ===================================================================== */
window.dumfPush = {
  get demo() { return DEMO; },
  async token() {
    const session = await store.session();
    return session && session.access_token;
  },
  settings: () => store.pushSettings(),
  savePrefs: (p) => store.savePushPrefs(p),
  saveSub: (sub, label) => store.savePushSubscription(sub, label),
  forget: (endpoint) => store.deletePushSubscription(endpoint),
  forgetAll: () => store.deleteAllPushSubscriptions(),
};

async function start() {
  let tab = 'oversikt';
  try { tab = localStorage.getItem('dumf-tab') || tab; } catch {}
  if (TABS.includes(location.hash.slice(1))) tab = location.hash.slice(1);
  showTab(tab);
  render();
  store.onAuth((event, session) => {
    if (event === 'PASSWORD_RECOVERY') { S.session = null; render(); authView('newPass'); return; }
    const was = !!S.session;
    S.session = session;
    if (session && !was) { reload(); afterLogin(); } else render();
  });
  try { S.session = await store.session(); } catch (err) { console.error(err); }
  render();
  if (S.session) { reload(); afterLogin(); }
  store.live(scheduleReload);
}
start();
})();
