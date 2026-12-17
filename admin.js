(function () {
  'use strict';

  // The site runs on GitHub Pages at https://<owner>.github.io/<repo>/
  const FALLBACK_REPO = 'MaaaTTrss/undercrown-bros';
  const REPO = (() => {
    const h = location.hostname;
    if (h.endsWith('.github.io')) {
      const seg = location.pathname.split('/').filter(Boolean)[0];
      if (seg) return h.split('.')[0] + '/' + seg;
    }
    return FALLBACK_REPO;
  })();
  const BRANCH = 'main';
  const GH = 'https://api.github.com/repos/' + REPO + '/contents/';
  const ITER = 250000;

  const $ = (id) => document.getElementById(id);
  const df = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const nf = new Intl.NumberFormat('de-DE');

  let token = sessionStorage.getItem('ucb-token');
  let settings = null;
  let settingsSha = null;
  let state = null;
  let keyFileSha = null;

  function el(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) k === 'class' ? (n.className = v) : n.setAttribute(k, v);
    for (const c of children.flat()) if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  function show(id, on) { $(id).hidden = !on; }
  function msg(text) { $('msg').textContent = text || ''; show('msg', !!text); }
  function toast(t) {
    const n = $('toast'); n.textContent = t; n.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (n.hidden = true), 3000);
  }

  // --- crypto: PBKDF2 + AES-GCM, all in the browser ---
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function deriveKey(pw, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptToken(tok, pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pw, salt);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(tok));
    return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
  }
  async function decryptToken(file, pw) {
    const key = await deriveKey(pw, unb64(file.salt));
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data));
    return new TextDecoder().decode(out);
  }

  // --- GitHub contents API ---
  const utf8b64 = (s) => b64(new TextEncoder().encode(s));
  const fromb64 = (s) => new TextDecoder().decode(unb64(s.replace(/\n/g, '')));
  async function gh(path, opts = {}, tok = token) {
    const res = await fetch(GH + path + (opts.method ? '' : '?ref=' + BRANCH + '&t=' + Date.now()), {
      ...opts,
      headers: { Accept: 'application/vnd.github+json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(opts.headers || {}) },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('GitHub ' + res.status + ': ' + (await res.text()).slice(0, 200));
    return res.json();
  }
  async function putFile(path, content, sha, message, tok = token) {
    return gh(path, { method: 'PUT', body: JSON.stringify({ message, content: utf8b64(content), sha: sha || undefined, branch: BRANCH }) }, tok);
  }

  // --- flow ---
  async function start() {
    if (token) return openPanel();
    const keyFile = await fetch('admin-key.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (keyFile) show('login', true);
    else show('setup', true);
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    msg('');
    try {
      const keyFile = await fetch('admin-key.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
      token = await decryptToken(keyFile, $('pw').value);
      sessionStorage.setItem('ucb-token', token);
      show('login', false);
      await openPanel();
    } catch (err) {
      msg('Falsches Passwort.');
    }
  });

  $('setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    msg('');
    const tok = token || $('token').value.trim();
    const p1 = $('pw1').value, p2 = $('pw2').value;
    if (p1 !== p2) return msg('Die Passwörter stimmen nicht überein.');
    try {
      const existing = await gh('admin-key.json', {}, tok);
      const enc = await encryptToken(tok, p1);
      await putFile('admin-key.json', JSON.stringify(enc, null, 2) + '\n', existing && existing.sha, 'Admin-Passwort gesetzt', tok);
      token = tok;
      sessionStorage.setItem('ucb-token', token);
      show('setup', false);
      toast('Gespeichert! Das neue Passwort gilt in 1–2 Minuten.');
      await openPanel();
    } catch (err) {
      msg('Das hat nicht geklappt. Ist der Token richtig und hat er Schreibrecht? (' + err.message + ')');
    }
  });

  async function openPanel() {
    try {
      const f = await gh('settings.json');
      if (!f) throw new Error('settings.json fehlt');
      settings = JSON.parse(fromb64(f.content));
      settingsSha = f.sha;
    } catch (err) {
      sessionStorage.removeItem('ucb-token');
      token = null;
      msg('Anmeldung abgelaufen oder Zugang ungültig. Bitte neu anmelden. (' + err.message + ')');
      return start();
    }
    state = await fetch('data/state.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    settings.removedWarnings = settings.removedWarnings || [];
    settings.manualWarnings = settings.manualWarnings || [];
    $('minFame').value = settings.minFame;
    $('windowWeeks').value = Math.round(settings.windowDays / 7);
    $('countFrom').value = settings.countFrom || '';
    show('panel', true);
    renderLists();
  }

  function renderLists() {
    const removed = new Set(settings.removedWarnings);
    const auto = ((state && state.warnings) || []).filter((w) => !w.manual);
    $('warn-admin').replaceChildren(...(auto.length ? auto.map((w) => el('li', {},
      el('div', {}, el('strong', {}, w.name), el('div', { class: 'date' }, `Woche bis ${df.format(new Date(w.date))} · ${nf.format(w.fame)}/${nf.format(w.threshold)} Punkte`)),
      el('button', { class: 'btn red', type: 'button', 'data-remove': w.id }, removed.has(w.id) ? 'Wird gelöscht' : 'Löschen'))) : [el('li', { class: 'empty' }, 'Keine Mahnungen.')]));

    $('removed-admin').replaceChildren(...(settings.removedWarnings.length ? settings.removedWarnings.map((id) => el('li', {},
      el('div', { class: 'date' }, id),
      el('button', { class: 'btn', type: 'button', 'data-restore': id }, 'Wiederherstellen'))) : [el('li', { class: 'empty' }, 'Keine.')]));

    $('manual-admin').replaceChildren(...settings.manualWarnings.map((m, i) => el('li', {},
      el('div', {}, el('strong', {}, m.name || m.tag), el('div', { class: 'date' }, df.format(new Date(m.date)) + (m.note ? ' · ' + m.note : ''))),
      el('button', { class: 'btn red', type: 'button', 'data-manual': i }, 'Entfernen'))));

    const members = ((state && state.members) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    $('manual-member').replaceChildren(...members.map((m) => el('option', { value: m.tag }, m.name)));
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    if (t.dataset.remove) {
      if (!settings.removedWarnings.includes(t.dataset.remove)) settings.removedWarnings.push(t.dataset.remove);
      renderLists();
    } else if (t.dataset.restore) {
      settings.removedWarnings = settings.removedWarnings.filter((x) => x !== t.dataset.restore);
      renderLists();
    } else if (t.dataset.manual) {
      settings.manualWarnings.splice(+t.dataset.manual, 1);
      renderLists();
    }
  });

  $('manual-add').addEventListener('click', () => {
    const sel = $('manual-member');
    if (!sel.value) return;
    const name = sel.options[sel.selectedIndex].textContent;
    const date = new Date().toISOString().slice(0, 10);
    settings.manualWarnings.push({ id: `manual:${sel.value}:${Date.now()}`, tag: sel.value, name, date, note: $('manual-note').value.trim() });
    $('manual-note').value = '';
    renderLists();
  });

  $('save').addEventListener('click', async () => {
    msg('');
    const minFame = parseInt($('minFame').value, 10);
    const weeks = parseInt($('windowWeeks').value, 10);
    if (!(minFame >= 0) || !(weeks >= 1)) return msg('Bitte gültige Zahlen eintragen.');
    settings.minFame = minFame;
    settings.windowDays = weeks * 7;
    settings.countFrom = $('countFrom').value || settings.countFrom;
    try {
      const res = await putFile('settings.json', JSON.stringify(settings, null, 2) + '\n', settingsSha, 'Einstellungen im Admin-Bereich geändert');
      settingsSha = res.content.sha;
      toast('Gespeichert! Die Seite zeigt die Änderung in 2–3 Minuten.');
    } catch (err) {
      msg('Speichern fehlgeschlagen. Hat jemand anderes gerade auch gespeichert? Seite neu laden und nochmal versuchen. (' + err.message + ')');
    }
  });

  $('logout').addEventListener('click', () => { sessionStorage.removeItem('ucb-token'); location.reload(); });
  $('reset').addEventListener('click', () => {
    show('panel', false); show('setup', true);
    $('token').closest('.field').hidden = true; $('token').required = false;
  });

  start();
})();
