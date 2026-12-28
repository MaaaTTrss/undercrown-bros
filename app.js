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
  let filter = 'all';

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
  const SVGNS = 'http://www.w3.org/2000/svg';
  function icon(id, cls) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'ico ' + (cls || ''));
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVGNS, 'use');
    use.setAttribute('href', '#' + id);
    svg.append(use);
    return svg;
  }
  const short = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit' });

  function matches(m) {
    return !query || m.name.toLowerCase().includes(query) || m.tag.toLowerCase().includes(query);
  }

  const DAYS = ['Do', 'Fr', 'Sa', 'So'];

  function renderHero() {
    const c = state.clan;
    $('clan-name').textContent = c.name || 'UndercrownBros.';
    $('clan-tag').textContent = c.tag;
    const tr = $('clan-trophies');
    tr.hidden = !c.clanWarTrophies;
    tr.textContent = '🏆 ' + nf.format(c.clanWarTrophies || 0);
    const mem = $('clan-members');
    mem.hidden = false;
    mem.textContent = '👥 ' + c.members + '/50';
  }

  function renderRace() {
    const cur = state.current;
    const box = $('race');
    if (!cur || !cur.ranking || !cur.ranking.length) { box.hidden = true; return; }
    box.hidden = false;
    const training = cur.periodType === 'training';
    $('day-badge').textContent = training ? 'Trainingstage' : (cur.periodType === 'colosseum' ? 'Kolosseum · ' : '') + 'Kriegstag ' + cur.warDay + ' von 4';
    $('day-track').replaceChildren(...DAYS.map((d, i) => el('span', {
      class: 'day' + (!training && i + 1 < cur.warDay ? ' past' : '') + (!training && i + 1 === cur.warDay ? ' now' : ''),
    }, d)));
    // Before any boat has moved (war day 1) the order comes from today's medals.
    const byProgress = cur.ranking.some((c) => c.fame > 0);
    const val = (c) => (byProgress ? c.fame : c.today || 0);
    const max = Math.max(1, ...cur.ranking.map(val));
    $('race-list').replaceChildren(...cur.ranking.map((c, i) => {
      const us = c.tag === state.clan.tag;
      // Boats sit on a river lane, the leader right before the finish flag.
      const pos = 4 + (val(c) / max) * 84;
      const boat = el('span', { class: 'lane-boat', style: `left:${pos.toFixed(1)}%` }, icon(us ? 'i-boat' : 'i-boat-blue'));
      return el('li', { class: 'race-row' + (us ? ' us' : '') },
        el('span', { class: 'medal m' + (i + 1) }, i + 1),
        el('span', { class: 'race-name' }, c.name),
        el('span', { class: 'lane' }, boat, el('span', { class: 'lane-finish' }, icon('i-finish'))),
        el('span', { class: 'race-pts' }, nf.format(val(c)),
          byProgress && !training ? el('small', {}, 'heute ' + nf.format(c.today || 0)) : ''));
    }));
  }

  function renderStats() {
    const s = state;
    const min = s.settings.minFame;
    const counts = { ok: 0, warned: 0, out: 0 };
    s.members.forEach((m) => counts[m.status]++);
    const training = !s.current || s.current.periodType === 'training';
    const decksToday = s.members.reduce((a, m) => a + (m.current.decksUsedToday || 0), 0);
    const reached = s.members.filter((m) => m.current.fame >= min).length;
    const items = [
      ['i-crown', 'Ziel pro Woche', nf.format(min), 'Punkte pro Spieler', 'gold'],
      ['i-cards', 'Decks heute', training ? '–' : `${decksToday}/${s.members.length * 4}`, training ? 'Trainingstage' : 'im ganzen Clan', ''],
      ['i-shield', 'Ziel geschafft', `${reached}/${s.members.length}`, 'diese Woche', 'green'],
      ['i-scroll', 'Mahnungen', counts.warned + counts.out, counts.out ? `${counts.out} davon raus` : 'aktiv', counts.warned + counts.out ? 'amber' : ''],
    ];
    $('stats').replaceChildren(...items.map(([ic, l, v, sub, cls]) =>
      el('div', { class: 'stat frame' }, icon(ic, 'stat-ico'),
        el('div', { class: 'stat-body' }, el('div', { class: 'label' }, l), el('div', { class: 'value ' + cls }, v), el('div', { class: 'stat-sub' }, sub)))));
  }

  function sortedByWeek() {
    return state.members.slice().sort((a, b) => b.current.fame - a.current.fame || b.current.decksUsed - a.current.decksUsed || a.name.localeCompare(b.name));
  }

  function renderPodium() {
    const box = $('podium');
    const top = sortedByWeek().slice(0, 3);
    if (top.length < 3 || !top[0].current.fame) { box.hidden = true; return; }
    box.hidden = false;
    const place = (m, n) => el('div', { class: 'pod p' + n },
      n === 1 ? icon('i-crown', 'pod-crown') : null,
      el('div', { class: 'pod-name' }, m.name),
      el('div', { class: 'pod-fame' }, nf.format(m.current.fame)),
      el('div', { class: 'pod-sub' }, `${m.current.decksUsed} Decks`),
      el('div', { class: 'pod-block' }, el('span', {}, n)));
    box.replaceChildren(
      el('h2', { class: 'ribbon small' }, el('span', {}, 'Beste der Woche')),
      el('div', { class: 'pod-row' }, place(top[1], 2), place(top[0], 1), place(top[2], 3)));
  }

  function renderHistory() {
    const weeks = state.weeks.slice(-6).reverse();
    $('history').replaceChildren(...weeks.map((w) => {
      const colo = w.clanFame > 10000;
      const tc = w.trophyChange || 0;
      return el('div', { class: 'hist frame' + (w.rank === 1 ? ' win' : '') },
        el('div', { class: 'hist-date' }, 'bis ' + short.format(new Date(w.endedAt))),
        el('span', { class: 'medal big m' + w.rank }, w.rank),
        el('div', { class: 'hist-place' }, colo ? 'Kolosseum' : 'Platz ' + w.rank),
        el('div', { class: 'hist-tc ' + (tc >= 0 ? 'up' : 'down') }, icon('i-trophy', 'tiny'), (tc > 0 ? '+' : '') + tc));
    }));
  }

  function pips(used) {
    return el('span', { class: 'pips', title: `heute ${used}/4 Decks` },
      [0, 1, 2, 3].map((i) => el('i', { class: i < used ? 'on' : '' })));
  }

  function renderWeek() {
    const min = state.settings.minFame;
    const cur = state.current;
    const training = !cur || cur.periodType === 'training';
    let hint = `Punkte der laufenden Kriegswoche. Bewertet wird erst, wenn der Krieg vorbei ist. Die Kästchen zeigen die Decks von heute.`;
    if (training) hint = 'Gerade sind Trainingstage. Die Kriegstage starten am Donnerstag.';
    $('week-hint').textContent = hint;

    const list = sortedByWeek();
    const rows = [];
    // Split the list into groups. "On course" = enough points for the war days so far (goal ÷ 4 per day).
    const expected = training ? 0 : Math.round(min * cur.warDay / 4);
    const groupOf = (m) => (m.current.fame >= min ? 'done' : training ? 'all' : m.current.fame >= expected ? 'course' : 'behind');
    const GROUPS = {
      done: ['Ziel geschafft', 'i-shield', 'Diese Woche sicher.'],
      course: ['Auf Kurs', 'i-boat', `Mindestens ${nf.format(expected)} Punkte nach Kriegstag ${training ? 0 : cur.warDay}.`],
      behind: ['Muss aufholen', 'i-scroll', `Unter ${nf.format(expected)} Punkten nach Kriegstag ${training ? 0 : cur.warDay}.`],
    };
    const counts = {};
    list.forEach((m) => { if (matches(m)) { const g = groupOf(m); counts[g] = (counts[g] || 0) + 1; } });
    let lastGroup = null;
    list.forEach((m, i) => {
      if (!matches(m)) return;
      if (filter === 'open' && (training || m.current.decksUsedToday >= 4)) return;
      if (filter === 'below' && m.current.fame >= min) return;
      const g = groupOf(m);
      if (g !== lastGroup && GROUPS[g]) {
        const [title, ic, sub] = GROUPS[g];
        rows.push(el('li', { class: 'group g-' + g }, icon(ic, 'group-ico'),
          el('span', { class: 'group-title' }, title), el('span', { class: 'group-count' }, counts[g]),
          el('span', { class: 'group-sub' }, sub)));
      }
      lastGroup = g;
      const pct = Math.min(100, (m.current.fame / min) * 100);
      const done = m.current.fame >= min;
      rows.push(el('li', { class: 'row ' + (m.status !== 'ok' ? m.status : '') + (done ? ' done' : '') + (g === 'behind' ? ' behind' : '') + (i < 3 && m.current.fame ? ' top' + (i + 1) : '') },
        el('div', { class: 'rank' + (i < 3 ? ' r' + (i + 1) : '') }, el('span', {}, i + 1)),
        el('div', { class: 'who' },
          el('div', { class: 'name' }, i === 0 && m.current.fame ? icon('i-crown', 'row-crown') : null, el('span', { class: 'nm' }, m.name), el('span', { class: 'role role-' + m.role }, ROLES[m.role] || ''),
            m.status !== 'ok' ? el('span', { class: 'pill ' + m.status }, STATUS[m.status]) : ''),
          el('div', { class: 'bar' + (done ? ' done' : '') }, el('i', { style: `width:${pct.toFixed(1)}%` })),
          el('div', { class: 'sub' },
            training ? '' : pips(m.current.decksUsedToday || 0),
            el('span', {}, `${m.current.decksUsed}/${DECKS_PER_WEEK} Decks`, el('span', { class: 'long' }, ' diese Woche')))),
        el('div', { class: 'fame' }, nf.format(m.current.fame), el('small', {}, done ? '✓ geschafft' : `noch ${nf.format(min - m.current.fame)}`))
      ));
    });
    // The river with its two bridges runs through the middle of the field, like in the game.
    const cards = rows.filter((r) => r.classList.contains('row'));
    if (cards.length > 3) {
      // keep pairs together in the two-column layout: split after an even number of cards
      const half = Math.ceil(cards.length / 4) * 2;
      const at = rows.indexOf(cards[Math.min(half, cards.length - 1)]);
      // if a group header sits right before that card, put the river above the header
      const pos = at > 0 && rows[at - 1].classList.contains('group') ? at - 1 : at;
      rows.splice(pos, 0, el('li', { class: 'river', 'aria-hidden': 'true' },
        el('img', { class: 'bridge l', src: 'assets/bridge.svg', alt: '' }),
        el('img', { class: 'bridge r', src: 'assets/bridge.svg', alt: '' })));
    }
    $('week-board').replaceChildren(...(rows.length ? rows : [el('li', { class: 'empty frame' }, filter === 'open' ? 'Alle haben heute schon gespielt. 💪' : 'Keine Spieler gefunden.')]));
  }

  function renderStatus() {
    const weeks = state.weeks.slice(-4);
    const offset = state.weeks.length - weeks.length;
    const head = el('tr', {}, el('th', {}, 'Spieler'), el('th', {}, 'Status'),
      ...weeks.map((w) => el('th', { class: 'num', title: 'Kriegswoche bis ' + df.format(new Date(w.endedAt)) }, 'bis ' + short.format(new Date(w.endedAt)))),
      el('th', { class: 'num' }, 'Mahn.'));
    const list = state.members.slice().sort((a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.warnings.length - a.warnings.length || a.name.localeCompare(b.name));
    const rows = list.filter(matches).map((m) => {
      const cells = weeks.map((w, i) => {
        const x = m.weeks[offset + i];
        if (!x) return el('td', { class: 'num cell-na', title: 'nicht dabei' }, '–');
        return el('td', { class: 'num ' + (x.ok ? 'cell-ok' : 'cell-bad'), title: `${x.decksUsed} Decks` }, nf.format(x.fame));
      });
      let st = STATUS[m.status];
      if (m.status === 'warned' && m.warnedUntil) st += ' bis ' + short.format(new Date(m.warnedUntil));
      return el('tr', { class: m.status },
        el('td', {}, el('strong', {}, m.name), el('span', { class: 'role role-' + m.role }, ROLES[m.role] || '')),
        el('td', {}, el('span', { class: 'pill ' + m.status }, st)),
        ...cells,
        el('td', { class: 'num' }, m.warnings.length));
    });
    $('status-table').replaceChildren(el('thead', {}, head), el('tbody', {}, rows));
  }

  function renderWarnings() {
    const byTag = new Map(state.members.map((m) => [m.tag, m]));
    const items = state.warnings.map((w) => {
      const m = byTag.get(w.tag);
      const detail = w.manual ? (w.note || 'Von Hand vergeben') : `${nf.format(w.fame)} / ${nf.format(w.threshold)} Punkte · ${w.decksUsed}/${DECKS_PER_WEEK} Decks`;
      return el('li', { class: 'frame' },
        el('div', {}, el('strong', {}, (m && m.status === 'out' ? '❌ ' : '⚠️ '), w.name), el('div', { class: 'date' }, 'Kriegswoche bis ' + df.format(new Date(w.date)) + ' · ' + detail)),
        m ? el('span', { class: 'pill ' + m.status }, STATUS[m.status]) : '');
    });
    $('warnlog').replaceChildren(...(items.length ? items : [el('li', { class: 'empty frame' }, 'Keine Mahnungen. Stark, Brüder! 💪')]));
  }

  function renderRules() {
    const s = state ? state.settings : { minFame: 1500, windowDays: 21 };
    const wk = Math.round(s.windowDays / 7);
    const rule = (ic, title, ...text) => el('li', { class: 'rule' }, icon(ic, 'rule-ico'),
      el('div', {}, el('h3', {}, title), el('p', {}, ...text)));
    $('rules').replaceChildren(
      el('h2', { class: 'ribbon small' }, el('span', {}, 'So funktioniert’s')),
      el('ol', { class: 'rule-list' },
        rule('i-crown', 'Das Ziel', 'Jedes Mitglied holt pro Kriegswoche mindestens ', el('strong', {}, nf.format(s.minFame) + ' Punkte'), ' (Ruhm). Am sichersten: an jedem Kriegstag alle 4 Decks spielen.'),
        rule('i-scroll', 'Mahnung', 'Wer nach dem Ende der Kriegswoche (Montag) darunter liegt, bekommt automatisch eine ', el('strong', {}, 'Mahnung'), '. Der laufende Krieg wird erst bewertet, wenn er vorbei ist.'),
        rule('i-swords', 'Raus', `Kommt innerhalb von ${wk} Wochen eine zweite Mahnung dazu, ist man `, el('strong', {}, 'raus'), '. Keine Ausnahmen.'),
        rule('i-shield', 'Neustart', `Eine Mahnung verfällt nach ${wk} Wochen ohne neue Mahnung.`)),
      el('p', { class: 'rules-note' }, 'Die Daten kommen direkt aus Clash Royale und werden jede halbe Stunde aktualisiert.',
        s.countFrom ? ` Mahnungen zählen für Kriege ab dem ${df.format(new Date(s.countFrom))}.` : ''));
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
    renderHero(); renderRace(); renderStats(); renderPodium(); renderHistory(); renderWeek(); renderStatus(); renderWarnings(); renderRules();
    $('updated').textContent = (state.live ? 'Live · Stand: ' : 'Zuletzt aktualisiert: ') + dtf.format(new Date(state.updatedAt)) + ' Uhr'
      + (state.stale ? ' · Neuer Kriegstag hat begonnen, die neuen Punkte kommen mit dem nächsten Update.' : '');
  }

  // A new war day starts around 10:00 UTC (11:00 German winter time). If the data was
  // fetched before that and the next update hasn't run yet, move the day forward here so
  // the page never shows yesterday. Today's decks are then 0 for everyone (new day).
  const RESET_UTC_HOUR = 10;
  function resetsSince(fromIso, now) {
    const from = new Date(fromIso);
    let next = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), RESET_UTC_HOUR);
    if (next <= from.getTime()) next += 864e5;
    let n = 0;
    while (next <= now) { n++; next += 864e5; }
    return n;
  }
  function rollOver(data) {
    const cur = data.current;
    data.stale = false;
    if (!cur || cur.periodType === 'training' || !data.updatedAt) return data;
    const n = resetsSince(data.updatedAt, Date.now());
    if (!n) return data;
    data.stale = true;
    if (cur.warDay + n > 4) {
      cur.periodType = 'training'; cur.warDay = 0;
    } else {
      cur.warDay += n;
    }
    cur.today = 0;
    (cur.ranking || []).forEach((c) => { c.today = 0; });
    data.members.forEach((m) => { m.current.decksUsedToday = 0; });
    return data;
  }

  // Live-Daten: Die Adresse des Cloudflare-Helfers (Ordner worker/). Ist sie gesetzt, holt die
  // Seite die Punkte bei jedem Öffnen frisch von Clash Royale und rechnet sie hier im Browser
  // mit derselben Logik aus wie das stündliche Update (scripts/compute.mjs). Klappt das nicht,
  // nimmt sie wie bisher die gespeicherte Datei data/state.json.
  const LIVE_URL = 'https://undercrown-live.meinchart.workers.dev/';
  let compute = null;
  const getJson = (url) => fetch(url, { cache: 'no-store' }).then((r) => {
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  });
  async function loadLive() {
    compute = compute || await import('./scripts/compute.mjs');
    const t = '?t=' + Date.now();
    const [raw, settings, history] = await Promise.all([
      fetch(LIVE_URL).then((r) => r.json()),
      getJson('settings.json' + t),
      getJson('data/history.json' + t).catch(() => ({ weeks: {} })),
    ]);
    if (raw.error || !raw.clan) throw new Error(raw.error || 'keine Live-Daten');
    // Ein gerade beendeter Krieg zählt sofort, auch wenn das stündliche Update ihn noch nicht gespeichert hat.
    const merged = compute.mergeLog(history, raw.log, settings.clanTag, settings).history;
    const data = compute.buildState({
      clan: raw.clan, members: raw.members, current: raw.current, history: merged, settings,
      now: Date.parse(raw.fetchedAt) || Date.now(),
    });
    data.live = true;
    return data;
  }

  async function load() {
    try {
      let data = window.__DEMO_STATE__;
      if (!data && LIVE_URL) {
        try { data = await loadLive(); } catch (e) { console.warn('Live-Daten nicht verfügbar:', e); }
      }
      data = data || await getJson('data/state.json?t=' + Date.now());
      state = rollOver(data);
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

  function showTab(name) {
    const btn = document.querySelector(`.tab[data-tab="${name}"]`);
    if (!btn) return;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === btn));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + name));
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    showTab(b.dataset.tab);
    history.replaceState(null, '', b.dataset.tab === 'week' ? location.pathname : '#' + b.dataset.tab);
  }));
  if (location.hash) showTab(location.hash.slice(1));
  ['search', 'search2'].forEach((id) => $(id).addEventListener('input', (e) => {
    query = e.target.value.trim().toLowerCase();
    $('search').value = $('search2').value = e.target.value;
    if (state) { renderWeek(); renderStatus(); }
  }));
  document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.filter;
    document.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
    if (state) renderWeek();
  }));
  $('copy-chat').addEventListener('click', copyChat);

  load();
  // Mit Live-Daten jede Minute neu laden, sonst alle 5 Minuten. Nur wenn die Seite sichtbar ist.
  setInterval(() => { if (!document.hidden) load(); }, (LIVE_URL ? 1 : 5) * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state && Date.now() - Date.parse(state.updatedAt) > 60 * 1000) load(); });
})();
