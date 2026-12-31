/* Game flow: plays simulated points in 3D, keeps the scoreboard, asks the calls and the position question. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const LS = 'cts3d-v1';
  const CAP = !!window.__CTS_CAPTURE, FAST = !!window.__CTS_FAST;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEF = { match: 'singles', names: ['You', 'Mia', 'Sam', 'Leo'], herSide: 'deuce', preset: 'atl12', theme: 'network', surface: 'hard', racket: '#e8f53b', cam: 'fp', speed: 1, quality: 'high', sfx: true, crowd: true, voice: true, easy: false };
  let set = Object.assign({}, DEF), stats = { stars: 0, streak: 0, best: 0 };
  let S = null, A = null;
  let phase = 'title', sim = null, playT = 0, evIdx = 0, endHold = 0, disp = null, maskGames = false, banner = null;
  let camOverride = null, zoneIds = [], clock = 0, walk = null, idle = null, curFrame = null, rotDismissed = false, pendingBanner = null;

  // ---------- storage ----------
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(LS) || 'null');
      if (d) { set = Object.assign({}, DEF, d.set || {}); if (d.set && d.set.easy === undefined && d.set.hide === false) set.easy = true; stats = Object.assign(stats, d.stats || {}); if (d.S && !d.S.over) { S = d.S; disp = d.disp || null; maskGames = !!d.maskGames; } }
    } catch (e) {}
  }
  function save() { try { localStorage.setItem(LS, JSON.stringify({ set, stats, S, disp, maskGames })); } catch (e) {} }

  // ---------- world ----------
  const world = window.THREE && window.World ? World.create($('gl')) : null;
  if (!world) { if (!window.THREE) $('noglMsg').textContent = "The 3D engine didn't load. Check the connection and reload the page."; $('nogl').classList.remove('hidden'); $('title').classList.add('hidden'); return; }
  const C = PHYS.consts;
  function worldCfg() { world.setConfig({ surface: set.surface, racket: set.racket, quality: set.quality, cam: set.cam, doubles: S ? S.dbl : set.match === 'doubles' }); }

  // ---------- match ----------
  function namesFor(dbl) {
    const n = set.names, list = dbl ? [n[0], n[1], n[2], n[3]] : [n[0], n[2]], seen = {};
    return list.map(x => { const k = x.toLowerCase(); seen[k] = (seen[k] || 0) + 1; return seen[k] > 1 ? x + ' ' + seen[k] : x; });
  }
  // A new match, optionally started from a practice situation. Returns an error message, or null.
  function newMatch(sc) {
    const dbl = set.match === 'doubles';
    const M = Score.newMatch({ doubles: dbl, rules: Score.PRESETS[set.preset] || Score.PRESETS.atl12, names: namesFor(dbl), herSide: set.herSide });
    const api = Score.api(M);
    if (sc) { const err = api.applyScenario(sc); if (err) return err; }
    S = M; A = api;
    worldCfg(); world.clearMarks();
    disp = null; maskGames = false; sim = null;
    idle = neutralFrame(); curFrame = idle;
    const sv = A.nm(A.serverPlayer()), svs = sv + (/^you$/i.test(sv) ? ' serve' : ' serve' + 's');
    S.qs = [A.qPos()]; S.lastMsg = sc ? `Practice: ${sc.label}. ${svs} next.` : `New match. ${svs} first.`; S.fullMsg = null;
    nextQuestion();
    save();
    return null;
  }

  // ---------- practice situations ----------
  function scRules() { return Score.PRESETS[set.preset] || Score.PRESETS.atl12; }
  function scPaint() {
    const R = scRules(), mode = $('scMode').value;
    const fill = (id, vals) => { const el = $(id), v = el.value; el.innerHTML = vals.map(x => `<option>${x}</option>`).join(''); if (vals.map(String).includes(v)) el.value = v; };
    const g = []; for (let i = 0; i <= R.setTo + 1; i++) g.push(i);
    fill('scG0', g); fill('scG1', g);
    const p = mode === 'game' ? ['0', '15', '30', '40'].concat(R.noAd ? [] : ['AD']) : Array.from({ length: 15 }, (_, i) => i);
    fill('scP0', p); fill('scP1', p);
    document.querySelectorAll('.scG').forEach(el => el.classList.toggle('hidden', mode !== 'game'));
    const dbl = set.match === 'doubles', nms = namesFor(dbl), v = $('scSrv').value;
    $('scSrv').innerHTML = nms.map((n, i) => `<option value="${i}">${esc(n)}</option>`).join('');
    if (v && +v < nms.length) $('scSrv').value = v;
    $('scCustom').classList.toggle('hidden', $('scPreset').value !== 'custom');
  }
  function scBuild(key) {
    const R = scRules(), to = R.third === 'tb10' ? 10 : 7;
    const lab = $('scPreset').selectedOptions[0] ? $('scPreset').selectedOptions[0].textContent : key;
    const base = { sets: '0-0', mode: 'game', games: [1, 1], pts: ['0', '0'], server: 0, label: lab };
    const P = {
      deuce: { games: [1, 1], pts: ['40', '40'] }, gp: { games: [2, 1], pts: ['40', '30'] }, bp: { games: [1, 2], pts: ['30', '40'] },
      adv: { games: [2, 2], pts: ['40', 'AD'] }, setpt: { games: [R.setTo - 1, R.setTo - 2], pts: ['40', '15'] },
      tb: { mode: 'tb', pts: [0, 0] }, tb55: { mode: 'tb', pts: [5, 5] }, tb66: { mode: 'tb', pts: [6, 6] },
      mtb: { sets: '1-1', mode: 'mtb', pts: [0, 0] }, mp: { sets: '1-1', mode: 'mtb', pts: [to - 1, to - 3] }
    };
    if (key !== 'custom') return Object.assign(base, P[key] || {});
    const mode = $('scMode').value;
    return Object.assign(base, { sets: $('scSets').value, mode, games: [+$('scG0').value, +$('scG1').value], pts: [$('scP0').value, $('scP1').value], server: +$('scSrv').value, label: 'custom situation' });
  }
  function startScenario() {
    const err = newMatch(scBuild($('scPreset').value));
    $('scErr').textContent = err || '';
    if (!err) { closeDrawer(); renderRules(); }
  }
  function resume() { A = Score.api(S); worldCfg(); idle = neutralFrame(); curFrame = idle; if (!S.q && !S.qs.length) S.qs = [A.qPos()]; if (S.q) { S.q.pick = undefined; S.qs.unshift(S.q); } nextQuestion(); }

  // positions: the coming point's formation, but she waits behind the middle of the baseline until she picks her spot
  function formationFrame() {
    const f = PHYS.formation({ doubles: S.dbl, server: A.serverPlayer(), side: A.sideNow(), recv: S.recv });
    return { b: [0, -5, 0], show: false, p: f.pos.map(p => p.slice()), m: f.pos.map(() => 0) };
  }
  function neutralFrame() {
    const fr = formationFrame();
    fr.p[0] = [0.6, C.HL + 1.6];
    if (S.dbl) fr.p[1] = [-1.5, C.HL + 1.4];
    return fr;
  }

  // ---------- scoreboard ----------
  function snap(st) { return JSON.parse(JSON.stringify({ sets: st.sets, setsWon: st.setsWon, games: st.games, pts: st.pts, gs: st.gs, mode: st.mode, tbFirst: st.tbFirst, over: st.over, rules: st.rules })); }
  function srvTeamOf(st) { if (st.mode === 'game') return st.gs; const n = st.pts[0] + st.pts[1], f = st.tbFirst; return n === 0 ? f : (Math.floor((n - 1) / 2) % 2 === 0 ? 1 - f : f); }
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function teamName(t) { const n = S.names; return S.dbl ? (t === 0 ? n[0] + ' / ' + n[1] : n[2] + ' / ' + n[3]) : n[t]; }
  function renderBug() {
    if (!S) { $('bug').innerHTML = ''; return; }
    const st = disp || S, masked = !!disp && !set.easy, over = st.over;
    const srv = over ? -1 : srvTeamOf(st);
    const ptsLabel = t => {
      if (over) return '';
      if (masked) return '<span class="q">?</span>';
      if (st.mode !== 'game') return st.pts[t];
      const a = st.pts[t], b = st.pts[1 - t];
      if (a >= 3 && b >= 3) return a > b ? 'AD' : '40';
      return ['0', '15', '30', '40'][Math.min(a, 3)];
    };
    const gm = t => (over || st.mode === 'mtb' ? '' : (masked && maskGames ? '<span class="q">?</span>' : st.games[t]));
    const winner = over ? (st.setsWon[0] > st.setsWon[1] ? 0 : 1) : -1;
    const cap = over ? 'Final' : st.mode === 'tb' ? 'Tiebreak' : st.mode === 'mtb' ? 'Match tiebreak' : 'Set ' + (st.sets.length + 1);
    const label = { network: 'LIVE', grass: 'Court 1', clay: 'Court 2', prime: 'MATCH' }[set.theme] || 'LIVE';
    let h = `<div class="cap"><span>${label}</span><span>${esc(cap)}</span></div>`;
    for (let t = 0; t < 2; t++) {
      h += `<div class="row"><span class="sv">${srv === t ? '<i></i>' : ''}</span><span class="nm" style="${winner === t ? 'font-weight:700' : ''}">${esc(teamName(t))}${winner === t ? ' ✓' : ''}</span>`;
      st.sets.forEach(s => { h += `<span class="st">${s.g[t]}${s.tb && !s.mtb ? `<sup>${s.tb[t]}</sup>` : ''}</span>`; });
      if (!over) h += `<span class="gm">${gm(t)}</span><span class="pt">${ptsLabel(t)}</span>`;
      h += '</div>';
    }
    $('bug').innerHTML = h; $('bug').dataset.theme = set.theme;
    const b = $('bug').getBoundingClientRect();
    $('chip').style.top = (b.bottom + 6) + 'px';
    $('chip').textContent = `★ ${stats.stars}   streak ${stats.streak}${set.easy ? '   · Easy mode' : ''}`;
  }
  function setBanner(big, small, color, ms) {
    banner = { big, small, color, until: ms ? clock + ms / 1000 : 0 };
    const el = $('banner');
    el.className = 'banner' + (big ? '' : ' small');
    el.style.setProperty('--bb', color || '#d6262f');
    el.innerHTML = (big ? `<b>${esc(big)}</b>` : '') + (small ? `<span>${esc(small)}</span>` : '');
  }
  function clearBanner() { banner = null; $('banner').innerHTML = ''; }

  // ---------- questions ----------
  function nextQuestion() {
    S.q = S.qs.shift() || null;
    phase = S.q ? 'ask' : 'ready';
    renderPanel(); renderBug();
  }
  // the four (doubles) or two (singles) spots on her half of the court, named like the answers
  function zoneList() {
    const HL = C.HL;
    if (!S.dbl) return [{ id: 'Ad side', x: -1.9, z: HL + 1.0, w: 3.3, d: 2.4 }, { id: 'Deuce side', x: 1.9, z: HL + 1.0, w: 3.3, d: 2.4 }];
    return [{ id: 'Net · ad', x: -2.5, z: 4.9, w: 4.2, d: 3.4 }, { id: 'Net · deuce', x: 2.5, z: 4.9, w: 4.2, d: 3.4 },
      { id: 'Baseline · ad', x: -2.5, z: HL + 1.0, w: 4.2, d: 2.4 }, { id: 'Baseline · deuce', x: 2.5, z: HL + 1.0, w: 4.2, d: 2.4 }];
  }
  function renderPosCard(q) {
    const answered = phase === 'answered', card = $('poscard');
    card.classList.remove('hidden');
    $('posmsg').textContent = S.lastMsg || '';
    $('posq').textContent = q.prompt;
    if (answered) {
      const ok = q.o[q.pick] === q.ans;
      $('posfb').innerHTML = `<div class="fb ${ok ? 'ok' : 'no'}"><b>${ok ? 'Yes! ' + esc(q.ans) : 'The answer is ' + esc(q.ans)}</b>${esc(q.ex)}</div>`;
    } else $('posfb').innerHTML = '<span class="hint">Tap a highlighted spot on the court.</span>';
    $('posgo').classList.toggle('hidden', !answered);
    $('zbtns').innerHTML = q.o.map((o, k) => `<button class="zb${answered ? (o === q.ans ? ' ok' : k === q.pick ? ' no' : ' dim') : ''}" data-k="${k}"${answered ? ' disabled' : ''}>${esc(o)}</button>`).join('');
    $('zbtns').classList.remove('hidden');
    if (zoneIds.join() !== q.o.join()) { world.setZones(zoneList()); zoneIds = q.o.slice(); }
    if (answered) q.o.forEach((o, k) => world.zoneState(o, o === q.ans ? 'ok' : k === q.pick ? 'no' : 'dim'));
    camOverride = 'drone';
  }
  function hidePos() { $('poscard').classList.add('hidden'); $('zbtns').classList.add('hidden'); $('zbtns').innerHTML = ''; }
  function placeZoneButtons() {
    if ($('zbtns').classList.contains('hidden')) return;
    $('zbtns').querySelectorAll('button').forEach(b => {
      const o = S.q && S.q.o[+b.dataset.k], p = o && world.zoneScreen(o);
      if (!p || !p.on) { b.style.visibility = 'hidden'; return; }
      b.style.visibility = ''; b.style.left = p.x + 'px'; b.style.top = p.y + 'px';
    });
  }
  function renderPanel() {
    const P = $('panel'), q = S && S.q;
    if (phase === 'play' || phase === 'walk' || phase === 'title' || !S) { P.classList.add('hidden'); hidePos(); return; }
    if (q && q.zones) { P.classList.add('hidden'); renderPosCard(q); return; }
    hidePos();
    P.classList.remove('hidden');
    $('pmsg').textContent = S.lastMsg || '';
    $('pq').textContent = q ? q.prompt : (S.over ? 'Match over!' : '');
    const answered = phase === 'answered';
    let h = '';
    if (q) {
      const btn = (o, k) => {
        let c = 'opt' + (q.kind === 'serve' ? ' nm' : '');
        if (answered) { if (o === q.ans) c += ' ok'; else if (k === q.pick) c += ' no'; }
        return `<button class="${c}" data-k="${k}"${answered ? ' disabled' : ''}>${esc(o)}</button>`;
      };
      if (q.map) {
        // court diagram from her side: net at the top, deuce court on her right
        const order = q.o.map((o, k) => ({ o, k }));
        const rowA = S.dbl ? order.filter(x => /^Net/.test(x.o)) : order.filter(x => /^Serve/.test(x.o));
        const rowB = S.dbl ? order.filter(x => !/^Net/.test(x.o)) : order.filter(x => /^Return/.test(x.o));
        const sortLR = a => a.sort((x, y) => (/ad$/.test(x.o) ? 0 : 1) - (/ad$/.test(y.o) ? 0 : 1));
        h = `<div class="map" style="--mapbg:${{ hard: '#2f62a8', clay: '#b75a31', grass: '#4f8a39', indoor: '#2a6b56' }[set.surface]}"><div class="net"></div>` + sortLR(rowA).map(x => btn(x.o, x.k)).join('') + sortLR(rowB).map(x => btn(x.o, x.k)).join('') + '</div>';
      } else if (q.split) {
        const cls = q.split === 2 ? ' two' : '';
        h = `<div class="opts${cls}">` + q.o.slice(0, q.split).map((o, k) => btn(o, k)).join('') + '</div>' +
          '<div class="gamerow">' + q.o.slice(q.split).map((o, k) => btn(o, k + q.split).replace('class="opt', 'class="opt gm')).join('') + '</div>';
      } else {
        const cls = q.o.length === 2 ? ' two' : q.o.length === 4 ? ' four' : '';
        h = `<div class="opts${cls}">` + q.o.map(btn).join('') + '</div>';
      }
    }
    $('popts').innerHTML = h;
    if (answered && q) {
      const ok = q.o[q.pick] === q.ans;
      $('pfb').innerHTML = `<div class="fb ${ok ? 'ok' : 'no'}"><b>${ok ? 'Yes! ' + esc(q.ans) : 'The answer is ' + esc(q.ans)}</b>${esc(q.ex)}</div>`;
    } else $('pfb').innerHTML = '';
    const go = $('pgo');
    const show = answered || phase === 'ready';
    go.classList.toggle('hidden', !show);
    go.textContent = phase === 'ready' ? (S.over ? 'Play a new match' : 'Play point') : (S.qs.length ? 'Next' : (S.over ? 'Play a new match' : 'Play point'));
  }
  function answer(k) {
    if (phase !== 'ask' || !S.q) return;
    const q = S.q; q.pick = k;
    const ok = q.o[k] === q.ans;
    if (ok) { stats.stars++; stats.streak++; stats.best = Math.max(stats.best, stats.streak); if (q.say) SFX.speak(q.say); }
    else stats.streak = 0;
    if (!S.qs.some(x => x.kind !== 'pos') && q.kind !== 'pos') disp = null;       // last score question answered: show the real score
    if (S.fullMsg) { S.lastMsg = S.fullMsg; S.fullMsg = null; }                     // "Game, ..." only after the first answer
    phase = 'answered';
    renderPanel(); renderBug(); renderStats(); save();
    if (!CAP && !FAST) { const g = $('pgo'); if (g.scrollIntoView) g.scrollIntoView({ block: 'nearest' }); }
  }
  function go() {
    if (phase === 'answered' && S.qs.length) { nextQuestion(); return; }
    if (S.over) { newMatch(); return; }
    disp = null;
    camOverride = null; world.clearZones(); zoneIds = []; hidePos();
    startWalk();
  }

  // ---------- walking to position, then playing ----------
  function startWalk() {
    const to = formationFrame();
    const from = curFrame ? curFrame.p.map(p => p.slice()) : to.p.map(p => p.slice());
    const dist = Math.max(...to.p.map((p, i) => Math.hypot(p[0] - from[i][0], p[1] - from[i][1])));
    walk = { from, to: to.p, t: 0, dur: (FAST || reduce) ? 0 : Math.min(2.2, 0.5 + dist / 4.5) };
    phase = 'walk'; clearBanner();
    renderPanel();
  }
  function startPoint() {
    const dbl = S.dbl;
    sim = PHYS.simulatePoint({ doubles: dbl, server: A.serverPlayer(), side: A.sideNow(), recv: S.recv, surface: set.surface, rng: window.__CTS_RNG || Math.random });
    playT = 0; evIdx = 0; endHold = 0; world.clearMarks();
    phase = 'play';
    $('skip').classList.remove('hidden');
    renderPanel();
  }
  const reasonBig = { ace: 'ACE', double: 'DOUBLE FAULT', net: 'NET', long: 'OUT', wide: 'OUT', winner: 'WINNER' };
  function endPoint() {
    $('skip').classList.add('hidden');
    const w = sim.winTeam;
    if (window.__W) window.__W.push(w);
    disp = snap(S);
    const msg = A.addPoint(w);
    const qs = S.qs.slice();
    if (!S.over) qs.push(A.qPos());
    S.qs = qs;
    maskGames = true;
    const r = sim.reason, big = reasonBig[r] || 'POINT';
    const color = w === 0 ? '#1f9d55' : '#d6262f';
    const who = i => (i >= 0 && S.names[i]) || teamName(1 - w);
    const poss = i => { const n = who(i); return /^you$/i.test(n) ? 'Your' : n + "'s"; };
    const why = r === 'long' ? `${poss(sim.loser)} shot landed long` : r === 'wide' ? `${poss(sim.loser)} shot landed wide` : r === 'net' ? `${poss(sim.loser)} shot hit the net` : r === 'double' ? `Two faults in a row` : r === 'ace' ? 'Nobody touched the serve' : 'Too good to reach';
    setBanner(big, `Point, ${teamName(w)} · ${why}`, color, 0);
    S.lastMsg = `Point to ${teamName(w)}.`; S.fullMsg = msg;
    // crowd
    const close = sim.landings.length && (() => { const L = sim.landings[sim.landings.length - 1]; const hw = S.dbl ? C.DW : C.HW; return !L.in && (Math.abs(L.x) - hw < 0.3 && Math.abs(L.z) - C.HL < 0.4); })();
    if (r === 'winner' || r === 'ace') { if (sim.shots >= 7) { SFX.crowd.cheer(); world.cheer(1.6, 3); } else { SFX.crowd.applause(); world.cheer(1, 2.5); } }
    else if (close) { SFX.crowd.ooh(); setTimeout(() => SFX.crowd.polite(), 700); world.cheer(0.6, 2); }
    else if (sim.shots >= 9) { SFX.crowd.applause(); world.cheer(1.1, 2.5); }
    else if (r !== 'double') { SFX.crowd.polite(); world.cheer(0.5, 1.6); }
    if (S.over) { SFX.crowd.cheer(); world.cheer(1.8, 4); }
    curFrame = sim.frames[sim.frames.length - 1];
    idle = { b: curFrame.b, show: false, p: curFrame.p.map(p => p.slice()), m: curFrame.p.map(() => 0) };
    sim = null;
    nextQuestion();
    save();
  }
  function handleEvent(e) {
    const fr = sim.frames[Math.min(e.f, sim.frames.length - 1)];
    const me = fr.p[0];
    const dist = fr ? Math.hypot(fr.b[0] - me[0], fr.b[2] - me[1]) : 10;
    if (e.type === 'hit') { world.swing(e.who, e.serve ? 'serve' : e.volley ? 'volley' : e.side); SFX.hit(e.speed, fr.b[0], dist); }
    else if (e.type === 'bounce') { SFX.bounce(set.surface, e.vy, e.x, Math.hypot(e.x - me[0], e.z - me[1])); world.markBounce(e.x, e.z, 0, 1); if (e.first && e.in === false) { setBanner('OUT', null, '#d6262f', 1400); SFX.speak('Out'); } }
    else if (e.type === 'net') SFX.net(e.x || 0);
    else if (e.type === 'fault') { setBanner('FAULT', e.n === 1 ? 'Second serve' : null, '#d6262f', 1500); SFX.speak(e.n === 1 ? 'Fault' : 'Double fault'); }
    else if (e.type === 'serveStart') { const nm = S.names[e.who]; setBanner(null, `${e.n === 1 ? '1st' : '2nd'} serve · ${nm}`, null, 1800); }
  }

  // ---------- frame loop ----------
  function lerpFrame(a, b, u) {
    return { b: [a.b[0] + (b.b[0] - a.b[0]) * u, a.b[1] + (b.b[1] - a.b[1]) * u, a.b[2] + (b.b[2] - a.b[2]) * u], show: a.show && b.show,
      p: a.p.map((p, i) => [p[0] + (b.p[i][0] - p[0]) * u, p[1] + (b.p[i][1] - p[1]) * u]), m: a.m };
  }
  // While a ball is coming to land near her, the first-person view tips down toward the bounce.
  function focusFor(fi) {
    if (!sim) return null;
    let best = null;
    for (let k = evIdx; k < sim.events.length; k++) {
      const e = sim.events[k];
      if (e.type === 'hit' && e.f > fi) break;
      if (e.type === 'bounce' && e.first && e.z > 0) { best = e; break; }
    }
    let prevB = null;
    for (let k = evIdx - 1; k >= 0 && k >= evIdx - 6; k--) { const e = sim.events[k]; if (e.type === 'hit') break; if (e.type === 'bounce' && e.first && e.z > 0) { prevB = e; break; } }
    const me = (sim.frames[Math.min(Math.floor(fi), sim.frames.length - 1)] || {}).p;
    if (!me) return null;
    const near = e => Math.hypot(e.x - me[0][0], e.z - me[0][1]) < 5;
    if (best && near(best)) { const tb = (best.f - fi) / sim.fps; const w = tb > 1.0 ? 0 : tb < 0.2 ? 1 : (1.0 - tb) / 0.8; return { x: best.x, z: best.z, w: w * w * (3 - 2 * w) }; }
    if (prevB && near(prevB)) { const ta = (fi - prevB.f) / sim.fps; if (ta < 0.45) return { x: prevB.x, z: prevB.z, w: 1 - ta / 0.45 }; }
    return null;
  }
  function tick(dt, noRender) {
    let frame = null, focus = null;
    if (phase === 'play' && sim) {
      playT += dt * (FAST ? 40 : set.speed);
      const fi = playT * sim.fps, i = Math.floor(fi);
      while (evIdx < sim.events.length && sim.events[evIdx].f <= i) { if (!FAST) handleEvent(sim.events[evIdx]); evIdx++; }
      if (i >= sim.frames.length - 1) {
        frame = sim.frames[sim.frames.length - 1];
        endHold += dt;
        if (endHold > (FAST ? 0 : 0.5)) { curFrame = frame; endPoint(); frame = curFrame; }
      } else { frame = lerpFrame(sim.frames[i], sim.frames[i + 1], fi - i); focus = focusFor(fi); }
      if (frame) curFrame = frame;
    } else if (phase === 'walk' && walk) {
      walk.t += dt;
      const u = walk.dur ? Math.min(1, walk.t / walk.dur) : 1, e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      frame = { b: [0, -5, 0], show: false, p: walk.from.map((p, i) => [p[0] + (walk.to[i][0] - p[0]) * e, p[1] + (walk.to[i][1] - p[1]) * e]), m: walk.from.map((p, i) => (u < 1 ? Math.hypot(walk.to[i][0] - p[0], walk.to[i][1] - p[1]) / Math.max(0.3, walk.dur) * 1.4 : 0)) };
      curFrame = frame;
      if (u >= 1) { walk = null; startPoint(); }
    } else {
      frame = idle || curFrame;
    }
    clock += dt;
    if (banner && banner.until && clock > banner.until) clearBanner();
    world.update(frame, dt, { snap: false, noRender: !!noRender, cam: camOverride, focus });
    placeZoneButtons();
  }
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    tick(dt);
    requestAnimationFrame(loop);
  }

  // ---------- settings UI ----------
  function seg(id, key, cast, after) {
    const el = $(id);
    const paint = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(String(set[key]) === b.dataset.v)));
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set[key] = cast ? cast(b.dataset.v) : b.dataset.v; paint(); if (after) after(); save(); });
    paint(); return paint;
  }
  const painters = [];
  function renderStats() { $('sStars').textContent = stats.stars; $('sStreak').textContent = stats.streak; $('sBest').textContent = stats.best; }
  function renderRules() { $('rules').innerHTML = Score.rulesText(S ? S.rules : Score.PRESETS[set.preset], S ? S.dbl : set.match === 'doubles').map(t => `<li>${esc(t)}</li>`).join(''); }
  function dblFields() { document.querySelectorAll('.dbl').forEach(el => el.classList.toggle('hidden', set.match !== 'doubles')); }
  function initSettings() {
    painters.push(seg('segMatch', 'match', null, dblFields));
    painters.push(seg('segSide', 'herSide'));
    painters.push(seg('segTheme', 'theme', null, renderBug));
    painters.push(seg('swSurf', 'surface', null, () => { worldCfg(); renderPanel(); }));
    painters.push(seg('dotsRacket', 'racket', null, worldCfg));
    painters.push(seg('segCam', 'cam', null, worldCfg));
    painters.push(seg('segSpeed', 'speed', Number));
    painters.push(seg('segQ', 'quality', null, worldCfg));
    ['n0', 'n1', 'n2', 'n3'].forEach((id, i) => {
      $(id).value = set.names[i];
      $(id).addEventListener('input', () => {
        set.names[i] = $(id).value.trim() || DEF.names[i];
        if (S) { const idx = S.dbl ? i : (i === 0 ? 0 : i === 2 ? 1 : -1); if (idx >= 0) S.names[idx] = set.names[i]; }
        renderBug(); save();
      });
    });
    $('preset').value = set.preset;
    $('preset').addEventListener('change', () => { set.preset = $('preset').value; save(); });
    const tg = (id, key, fn) => { $(id).checked = !!set[key]; $(id).addEventListener('change', () => { set[key] = $(id).checked; if (fn) fn(); save(); }); };
    tg('tSfx', 'sfx', () => SFX.set('sfx', set.sfx));
    tg('tCrowd', 'crowd', () => SFX.set('crowd', set.crowd));
    tg('tVoice', 'voice', () => SFX.set('voice', set.voice));
    tg('tEasy', 'easy', renderBug);
    SFX.set('sfx', set.sfx); SFX.set('crowd', set.crowd); SFX.set('voice', set.voice);
    $('newMatch').addEventListener('click', () => { closeDrawer(); newMatch(); renderRules(); });
    ['scPreset', 'scMode'].forEach(id => $(id).addEventListener('change', scPaint));
    $('scGo').addEventListener('click', startScenario);
    $('preset').addEventListener('change', scPaint);
    $('segMatch').addEventListener('click', scPaint);
    scPaint();
    $('gear').addEventListener('click', () => { $('drawer').classList.remove('hidden'); renderRules(); renderStats(); scPaint(); });
    $('close').addEventListener('click', closeDrawer);
    dblFields();
  }
  function closeDrawer() { $('drawer').classList.add('hidden'); }

  // ---------- events ----------
  $('popts').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) answer(+b.dataset.k); });
  $('zbtns').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) answer(+b.dataset.k); });
  $('posgo').addEventListener('click', go);
  $('pgo').addEventListener('click', go);
  $('skip').addEventListener('click', () => { if (phase === 'play' && sim) { playT = sim.frames.length / sim.fps; evIdx = sim.events.length; } });
  $('start').addEventListener('click', () => {
    SFX.init(); SFX.set('sfx', set.sfx); SFX.set('crowd', set.crowd); SFX.set('voice', set.voice);
    $('title').classList.add('hidden');
    if (!standalone() && fsCan() && !fsOn() && matchMedia('(pointer: coarse)').matches) goFull();
    if (S) resume(); else newMatch();
    checkRotate();
  });
  // ---------- full screen ----------
  const standalone = () => matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches;
  const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const fsCan = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen) && (document.fullscreenEnabled !== false);
  function paintFs() { $('fs').classList.toggle('hidden', !fsCan() || fsOn() || standalone()); }
  function goFull() {
    try {
      const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
      const p = req && req.call(el, { navigationUI: 'hide' });
      const lock = () => { try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (e) {} };
      if (p && p.then) p.then(lock).catch(() => {}); else lock();
    } catch (e) {}
  }
  $('fs').addEventListener('click', goFull);
  document.addEventListener('fullscreenchange', () => { paintFs(); setTimeout(() => { world.resize(); renderBug(); }, 120); });
  function checkRotate() { const portrait = innerHeight > innerWidth * 1.05; $('rotate').classList.toggle('hidden', !portrait || rotDismissed || phase === 'title'); }
  $('rotOk').addEventListener('click', () => { rotDismissed = true; checkRotate(); });
  addEventListener('resize', () => { world.resize(); renderBug(); checkRotate(); });

  // ---------- boot ----------
  // offline support when the game runs from its own web address (not inside a viewer that blocks it)
  try { if ('serviceWorker' in navigator && location.protocol === 'https:' && !CAP) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
  load();
  initSettings();
  worldCfg();
  if (S) { A = Score.api(S); idle = neutralFrame(); $('start').textContent = 'Continue match'; $('tnote').textContent = 'Your match is saved on this device.'; }
  else { $('tnote').textContent = 'Turn on sound for the ball, crowd and umpire.'; }
  curFrame = idle || { b: [0, -5, 0], show: false, p: [[0.6, C.HL + 1.6], [-2.6, -C.HL - 0.9]], m: [0, 0] };
  renderBug(); renderStats(); paintFs();
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ set, stats, S, disp, maskGames }));
  if (CAP) {
    window.__CTS = { tick, newMatch, answer, go, startPoint, scBuild, startScenario, get phase() { return phase; }, get S() { return S; }, get sim() { return sim; }, set, world, setBanner, start: () => $('start').click() };
  } else {
    window.__CTS = { get phase() { return phase; }, get S() { return S; }, answer, go };
    requestAnimationFrame(loop);
  }
})();
