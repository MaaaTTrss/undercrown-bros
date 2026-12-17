(function () {
  'use strict';

  const ROLES = { leader: 'Anführer', coLeader: 'Vize-Anführer', elder: 'Ältester', member: 'Mitglied' };
  const STATUS = { ok: 'Sicher', warned: '1 Mahnung', out: 'Raus' };
  const STATUS_ORDER = { out: 0, warned: 1, ok: 2 };
  const DECKS_PER_WEEK = 16;
  const nf = new Intl.NumberFormat('de-DE');
  const df = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const dtf = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  let state = null;
  let query = '';

  // Small DOM helper: text is always set with textContent, never as HTML.
  function el(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style') n.setAttribute('style', v);
      else n.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return n;
  }
  const $ = (id) => document.getElementById(id);

  function matches(m) {
    return !query || m.name.toLowerCase().includes(query) || m.tag.toLowerCase().includes(query);
  }

  function renderStats() {
    const s = state;
    const counts = { ok: 0, warned: 0, out: 0 };
    s.members.forEach((m) => counts[m.status]++);
    const items = [
      ['Mitglieder', `${s.clan.members}/50`],
      ['Kriegstrophäen', nf.format(s.clan.clanWarTrophies || 0), true],
      ['Ziel pro Woche', nf.format(s.settings.minFame), true],
      ['Mit Mahnung', counts.warned],
      ['Raus', counts.out],
    ];
    $('stats').replaceChildren(...items.map(([l, v, gold]) =>
      el('div', { class: 'stat' }, el('div', { class: 'label' }, l), el('div', { class: 'value' + (gold ? ' gold' : '') }, v))));
  }

  function renderWeek() {
    const min = state.settings.minFame;
    const cur = state.current;
    let hint = 'Punkte (Ruhm) der laufenden Kriegswoche. Ziel: ' + nf.format(min) + ' Punkte.';
    if (cur && cur.periodType === 'training') hint = 'Gerade sind Trainingstage. Die Kriegstage starten am Donnerstag.';
    if (cur && cur.ranking && cur.ranking.length) {
      const pos = cur.ranking.findIndex((c) => c.tag === state.clan.tag) + 1;
      if (pos > 0) hint += ` Clan-Platz im Rennen: ${pos} von ${cur.ranking.length}.`;
    }
    $('week-hint').textContent = hint;

    const list = state.members.slice().sort((a, b) => b.current.fame - a.current.fame || b.current.decksUsed - a.current.decksUsed);
    const rows = [];
    list.forEach((m, i) => {
      if (!matches(m)) return;
      const pct = Math.min(100, (m.current.fame / min) * 100);
      const done = m.current.fame >= min;
      rows.push(el('li', { class: 'row ' + (m.status !== 'ok' ? m.status : '') },
        el('div', { class: 'rank' + (i < 3 ? ' r' + (i + 1) : '') }, i + 1),
        el('div', { class: 'who' },
          el('div', { class: 'name' }, m.name, el('span', { class: 'role' }, ROLES[m.role] || '')),
          el('div', { class: 'bar' + (done ? ' done' : '') }, el('i', { style: `width:${pct.toFixed(1)}%` })),
          el('div', { class: 'sub' }, `${m.current.decksUsed}/${DECKS_PER_WEEK} Decks · heute ${m.current.decksUsedToday}/4`,
            m.status !== 'ok' ? ' · ' : '', m.status !== 'ok' ? el('span', { class: 'pill ' + m.status }, STATUS[m.status]) : '')),
        el('div', { class: 'fame' }, nf.format(m.current.fame), el('small', {}, done ? '✓ Ziel erreicht' : `noch ${nf.format(min - m.current.fame)}`))
      ));
    });
    $('week-board').replaceChildren(...(rows.length ? rows : [el('li', { class: 'empty' }, 'Keine Spieler gefunden.')]));
  }

  function renderStatus() {
    const weeks = state.weeks.slice(-4);
    const offset = state.weeks.length - weeks.length;
    const head = el('tr', {}, el('th', {}, 'Spieler'), el('th', {}, 'Status'),
      ...weeks.map((w) => el('th', { title: 'Woche bis ' + df.format(new Date(w.endedAt)) }, 'KW bis ' + df.format(new Date(w.endedAt)).slice(0, 5))),
      el('th', {}, 'Mahnungen'));
    const list = state.members.slice().sort((a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.warnings.length - a.warnings.length || a.name.localeCompare(b.name));
    const rows = list.filter(matches).map((m) => {
      const cells = weeks.map((w, i) => {
        const x = m.weeks[offset + i];
        if (!x) return el('td', { class: 'num cell-na', title: 'nicht dabei' }, '–');
        return el('td', { class: 'num ' + (x.ok ? 'cell-ok' : 'cell-bad'), title: `${x.decksUsed} Decks` }, nf.format(x.fame));
      });
      let st = STATUS[m.status];
      if (m.status === 'warned' && m.warnedUntil) st += ' bis ' + df.format(new Date(m.warnedUntil));
      return el('tr', { class: m.status },
        el('td', {}, el('strong', {}, m.name), el('span', { class: 'role' }, ROLES[m.role] || '')),
        el('td', {}, el('span', { class: 'pill ' + m.status }, st)),
        ...cells,
        el('td', { class: 'num' }, m.warnings.length));
    });
    $('status-table').replaceChildren(el('thead', {}, head), el('tbody', {}, rows));
  }

  function renderWarnings() {
    const byTag = new Map(state.members.map((m) => [m.tag, m]));
    const items = state.warnings.filter((w) => matches({ name: w.name, tag: w.tag })).map((w) => {
      const m = byTag.get(w.tag);
      const detail = w.manual ? (w.note || 'Von Hand vergeben') : `${nf.format(w.fame)} / ${nf.format(w.threshold)} Punkte · ${w.decksUsed}/${DECKS_PER_WEEK} Decks`;
      return el('li', {},
        el('div', {}, el('strong', {}, '⚠️ ', w.name), el('div', { class: 'date' }, 'Kriegswoche bis ' + df.format(new Date(w.date)) + ' · ' + detail)),
        m ? el('span', { class: 'pill ' + m.status }, STATUS[m.status]) : '');
    });
    $('warnlog').replaceChildren(...(items.length ? items : [el('li', { class: 'empty' }, 'Keine Mahnungen. Stark, Brüder! 💪')]));
  }

  function renderRules() {
    const s = state ? state.settings : { minFame: 1500, windowDays: 21 };
    $('rules').replaceChildren(
      el('h2', {}, 'So funktioniert’s'),
      el('ol', {},
        el('li', {}, `Jedes Mitglied holt pro Kriegswoche mindestens `, el('strong', {}, nf.format(s.minFame) + ' Punkte'), ' (Ruhm).'),
        el('li', {}, 'Wer nach Ende der Kriegswoche darunter liegt, bekommt automatisch eine ', el('strong', {}, 'Mahnung'), '.'),
        el('li', {}, `Kommt innerhalb von ${Math.round(s.windowDays / 7)} Wochen eine zweite Mahnung dazu, ist man `, el('strong', {}, 'raus'), '.'),
        el('li', {}, `Eine Mahnung verfällt nach ${Math.round(s.windowDays / 7)} Wochen ohne neue Mahnung.`),
        el('li', {}, 'Keine Ausnahmen. Die Daten kommen direkt aus Clash Royale und werden alle paar Stunden aktualisiert.')));
  }

  function chatText() {
    const out = state.members.filter((m) => m.status === 'out');
    const warned = state.members.filter((m) => m.status === 'warned');
    const lines = [];
    if (!out.length && !warned.length) return `✅ UndercrownBros: Alle haben das Ziel von ${nf.format(state.settings.minFame)} Punkten erreicht. Stark!`;
    if (warned.length) lines.push(`⚠️ Mahnung (Ziel ${nf.format(state.settings.minFame)}): ` + warned.map((m) => {
      const w = m.warnings[m.warnings.length - 1];
      return w && w.fame != null ? `${m.name} (${nf.format(w.fame)})` : m.name;
    }).join(', '));
    if (out.length) lines.push('❌ 2. Mahnung, raus: ' + out.map((m) => m.name).join(', '));
    return lines.join(' | ');
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 2500);
  }

  async function copyChat() {
    if (!state) return;
    const text = chatText();
    try { await navigator.clipboard.writeText(text); toast('Kopiert! Jetzt im Clan-Chat einfügen.'); }
    catch { window.prompt('Text kopieren:', text); }
  }

  function renderAll() {
    renderStats(); renderWeek(); renderStatus(); renderWarnings(); renderRules();
    $('updated').textContent = 'Zuletzt aktualisiert: ' + dtf.format(new Date(state.updatedAt)) + ' Uhr';
  }

  async function load() {
    try {
      const data = window.__DEMO_STATE__ || await fetch('data/state.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      });
      state = data;
      $('notice').hidden = !data.demo;
      if (data.demo) $('notice').textContent = 'Vorschau mit Beispieldaten. Die echten Clandaten erscheinen, sobald der Clash-Royale-Schlüssel hinterlegt ist.';
      renderAll();
    } catch (e) {
      if (!state) {
        $('notice').hidden = false;
        $('notice').textContent = 'Noch keine Clandaten vorhanden. Sobald der Clash-Royale-Schlüssel hinterlegt ist, erscheinen hier die Punkte.';
        $('updated').textContent = '';
        renderRules();
      }
    }
  }

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + b.dataset.tab));
  }));
  $('search').addEventListener('input', (e) => {
    query = e.target.value.trim().toLowerCase();
    if (state) { renderWeek(); renderStatus(); renderWarnings(); }
  });
  $('copy-chat').addEventListener('click', copyChat);

  load();
  setInterval(load, 5 * 60 * 1000);
})();
