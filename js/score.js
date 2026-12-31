/* Scoring engine and questions. Team 0 is her side. Pure logic on a plain state object S (JSON-safe).
   Singles: player index = team. Doubles: players 0 her, 1 partner, 2 and 3 opponents. */
(function (root) {
  'use strict';
  const N = ['Love', '15', '30', '40'];
  const PRESETS = {
    atl12: { setTo: 4, noAd: false, dec: 'tb', tbBy: 2, third: 'tb10' },
    atl12po: { setTo: 4, noAd: true, dec: 'tb', tbBy: 2, third: 'tb10' },
    atl10: { setTo: 4, noAd: true, dec: 'game', tbBy: 1, third: 'tb7' },
    std: { setTo: 6, noAd: false, dec: 'tb', tbBy: 2, third: 'set' }
  };
  const shuffle = (a, rng) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pair = (a, b) => (a === b ? a + '–all' : a + '–' + b);
  const other = s => (s === 'deuce' ? 'ad' : 'deuce');
  const teamOf = (S, i) => (S.dbl ? (i < 2 ? 0 : 1) : i);

  function newMatch(cfg, rng) {
    rng = rng || Math.random;
    const dbl = !!cfg.doubles;
    const S = {
      dbl, rules: Object.assign({}, cfg.rules), names: cfg.names.slice(0, dbl ? 4 : 2),
      sets: [], setsWon: [0, 0], games: [0, 0], pts: [0, 0], gs: 0, mode: 'game', tbFirst: 0, tbRot: 0, decider: false, over: false,
      rot: 0, ord: [0, 1], recv: null, qs: [], q: null, lastQs: []
    };
    const firstTeam = rng() < 0.5 ? 0 : 1;
    S.gs = firstTeam;
    if (dbl) {
      const a = firstTeam === 0 ? [0, 1] : [2, 3], b = firstTeam === 0 ? [2, 3] : [0, 1];
      if (rng() < 0.5) a.reverse();
      if (rng() < 0.5) b.reverse();
      S.ord = [a[0], b[0], a[1], b[1]];
      const herSide = cfg.herSide === 'ad' ? 'ad' : 'deuce';
      S.recv = [herSide === 'deuce' ? { deuce: 0, ad: 1 } : { deuce: 1, ad: 0 }, rng() < 0.5 ? { deuce: 2, ad: 3 } : { deuce: 3, ad: 2 }];
    } else S.ord = firstTeam === 0 ? [0, 1] : [1, 0];
    return S;
  }

  function api(S, rng) {
    rng = rng || Math.random;
    const R = S.rules;
    const nm = i => (S.names[i] || '').trim() || (i ? 'Opponent' : 'You');
    const you = i => /^you$/i.test(nm(i));
    const team = t => (S.dbl ? (t === 0 ? nm(0) + ' & ' + nm(1) : nm(2) + ' & ' + nm(3)) : nm(t));
    const teamYou = t => !S.dbl && you(t);
    const is = i => nm(i) + (you(i) ? ' are' : ' is');
    const serves = i => nm(i) + (you(i) ? ' serve' : ' serves');
    const has = i => nm(i) + (you(i) ? ' have' : ' has');
    const tWins = t => team(t) + (teamYou(t) || S.dbl ? ' win' : ' wins');
    const tHas = t => team(t) + (teamYou(t) || S.dbl ? ' have' : ' has');
    const poss = i => (you(i) ? 'your' : nm(i) + "'s");
    const tieAt = () => (R.setTo === 4 ? 3 : 6);
    const tbTo = () => (S.mode === 'tb' ? 7 : (R.third === 'tb10' ? 10 : 7));
    const opts = (ans, c) => { const d = shuffle([...new Set(c.filter(x => x && x !== ans))], rng); return shuffle([ans, ...d.slice(0, 2)], rng); };

    // Serving team for the next point; serving player; which court the serve comes from.
    function serverTeam() { if (S.mode === 'game') return S.gs; const n = S.pts[0] + S.pts[1], f = S.tbFirst; return n === 0 ? f : (Math.floor((n - 1) / 2) % 2 === 0 ? 1 - f : f); }
    function serverPlayer() {
      if (!S.dbl) return serverTeam();
      if (S.mode === 'game') return S.ord[S.rot % 4];
      const n = S.pts[0] + S.pts[1], turn = n === 0 ? 0 : Math.floor((n + 1) / 2);
      return S.ord[(S.tbRot + turn) % 4];
    }
    const sideNow = () => ((S.pts[0] + S.pts[1]) % 2 ? 'ad' : 'deuce');

    function gCall(a, b) { if (a === b) return a >= 3 ? 'Deuce' : N[a] + '–all'; if (a >= 3 && b >= 3) return a > b ? 'Ad in' : 'Ad out'; return N[Math.min(a, 3)] + '–' + N[Math.min(b, 3)]; }
    const callWhat = i => (you(i) ? 'What do you call?' : `What does ${nm(i)} call?`);

    const GS = 'Game · server', GR = 'Game · receiver';
    // The call after a point. s: team that served the point just played; w: point winner; prev: server-first points before it.
    // Every call offers the score choices plus "Game · server" and "Game · receiver", so a won game is never given away.
    function qCall(o) {
      const s = o.s, r = 1 - s, w = o.w;
      const pA = o.prev[0], pB = o.prev[1];
      let ans, c, ex, prompt;
      if (!o.tb) {
        const a = S.pts[s], b = S.pts[r];
        prompt = `What's the score now? (${is(o.sp)} serving.)`;
        if (o.decided) {
          ans = w === s ? GS : GR;
          c = [gCall(pA, pB), gCall(pB, pA), 'Deuce', w === s ? 'Ad in' : 'Ad out', '40–30', '30–40', '40–15'];
          ex = `The score was ${gCall(pA, pB)} and ${team(w)} won the point, so the game is over: ${w === s ? 'the server' : 'the receiver'} (${team(w)}) wins it.` +
            (R.noAd && pA === 3 && pB === 3 ? ' With no-ad scoring the point at deuce decides the game.' : ' A game is won by winning a point at 40 while ahead.');
        } else {
          ans = gCall(a, b);
          c = [[b, a], [a + 1, b], [a, b + 1], [a - 1, b], [a, b - 1], [a + 1, b + 1]].filter(([x, y]) => x >= 0 && y >= 0 && x <= 3 && y <= 3 && (x || y)).map(([x, y]) => gCall(x, y));
          if (a >= 3 && b >= 3) c.push('Ad in', 'Ad out', '40–30', 'Deuce');
          if (ans === 'Deuce') ex = R.noAd ? "Both sides have 40. That's deuce. With no-ad scoring the next point wins the game, and the receiver picks which side to receive." : "The score is tied at 40 or more. That's deuce. Now someone has to win two points in a row.";
          else if (ans === 'Ad in') ex = `After deuce the serving side is one point ahead. That's "Ad in". The game isn't over yet.`;
          else if (ans === 'Ad out') ex = `After deuce the receiving side is one point ahead. That's "Ad out". The game isn't over yet.`;
          else ex = `${is(o.sp)} serving, so the serving side's score goes first: ${N[a]} for ${team(s)}, ${N[b]} for ${team(r)}.${a === b ? ' Same score means "all".' : ''}${(a === 0 || b === 0) ? ' Zero is called "love".' : ''}`;
        }
      } else {
        const ns = serverTeam(), nsp = serverPlayer();
        const a = S.pts[ns], b = S.pts[1 - ns];
        prompt = `Tiebreak: what's the score now? (${serves(nsp)} next.)`;
        if (o.decided) {
          ans = w === s ? GS : GR;
          const x = S.pts[w], y = S.pts[1 - w];
          c = [pair(a, b), pair(b, a), pair(Math.max(0, x - 1), y), pair(y, x)];
          ex = `${team(w)} reached ${x} points and ${x - y >= R.tbBy ? 'is far enough ahead' : 'is ahead'} (${x}–${y}), so the tiebreak is over. ${w === s ? 'The side that served that point' : 'The side that received that point'} won it. A tiebreak counts as one game.`;
        } else {
          ans = pair(a, b);
          c = [[b, a], [a + 1, b], [a, b + 1], [a - 1, b], [a, b - 1]].filter(([x, y]) => x >= 0 && y >= 0).map(([x, y]) => pair(x, y));
          ex = `In a tiebreak you count 1, 2, 3 instead of 15, 30, 40. The side about to serve says its points first: ${team(ns)} ${a}, ${team(1 - ns)} ${b}. Nobody has reached ${tbTo()} with a ${R.tbBy}-point lead yet, so the tiebreak goes on.`;
        }
      }
      const d = shuffle([...new Set(c.filter(x => x && x !== ans && x !== GS && x !== GR))], rng).slice(0, ans === GS || ans === GR ? 3 : 2);
      const scoreOpts = ans === GS || ans === GR ? shuffle(d, rng) : shuffle([ans, ...d], rng);
      return { kind: o.tb ? 'tb' : 'point', prompt, ans, o: [...scoreOpts, GS, GR], split: scoreOpts.length, ex, say: ans === GS || ans === GR ? 'Game' : ans };
    }
    function qGames(pre) {
      const s = S.gs, r = 1 - s, a = S.games[s], b = S.games[r], ans = pair(a, b), sp = serverPlayer();
      const c = [[b, a], [a + 1, b], [a, b + 1], [a - 1, b], [a, b - 1]].filter(([x, y]) => x >= 0 && y >= 0).map(([x, y]) => pair(x, y));
      return { kind: 'games', prompt: `${pre}New game: ${serves(sp)}. Before serving, call the games score.`, ans, o: opts(ans, c),
        ex: `Before the first point of a game, the server says the games score with the serving side's games first. ${tHas(s)} ${a}, ${tHas(r)} ${b}.`, say: ans.replace('–all', ' all') + (a === b ? '' : '') };
    }
    function qServe() {
      const sp = serverPlayer(), all = S.dbl ? [0, 1, 2, 3].map(nm) : [nm(0), nm(1)];
      return { kind: 'serve', prompt: 'Tiebreak serve check: who serves the next point?', ans: nm(sp), o: all, grid: S.dbl,
        ex: S.dbl ? `Tiebreak serving goes 1, then 2, 2, 2… in the same order as the games: one player from each team in turn. Next up: ${nm(sp)}.`
          : `Tiebreak serving goes 1, then 2, 2, 2… The first server serves one point, then players take turns serving two each. Next up: ${nm(sp)}.` };
    }
    // Do the players change ends now? why: 'game' (games played this set), 'set' (games in the finished set), 'tb' (tiebreak points)
    function qEnds(sw, why, n) {
      let ex;
      if (why === 'game') ex = `Players switch ends after the 1st, 3rd, 5th… game of each set (odd numbers). ${n} game${n === 1 ? ' has' : 's have'} been played in this set, ${sw ? 'an odd number, so switch' : 'an even number, so stay'}.`;
      else if (why === 'set') ex = `At the end of a set, switch ends if the set had an odd number of games. That set had ${n} games, so ${sw ? 'switch' : 'stay'}. Then count again from the first game of the next set.`;
      else ex = `In a tiebreak, players switch ends every 6 points (after 6, 12, 18…). ${n} point${n === 1 ? ' has' : 's have'} been played, so ${sw ? 'switch' : 'stay'}.`;
      return { kind: 'ends', prompt: 'Do the players switch ends now?', ans: sw ? 'Switch ends' : 'Stay on this end', o: ['Switch ends', 'Stay on this end'], ex };
    }
    function qSet(w, a, b, kind) {
      const ans = a + '–' + b;
      return { kind: 'set', prompt: `Call the final ${kind} score. Say the winner's score first.`, ans, o: opts(ans, [b + '–' + a, a + '–' + (b + 1), (a + 1) + '–' + b, b > 0 ? a + '–' + (b - 1) : '']),
        ex: `When a ${kind} is over, the winner's score goes first: ${ans} to ${team(w)}.`, say: ans };
    }

    // Where she stands for the next point. Returns the correct spot and the choices.
    function myPosition() {
      const side = sideNow(), st = serverTeam(), sp = serverPlayer();
      if (!S.dbl) return { role: st === 0 ? 'serve' : 'return', side };
      if (st === 0) return sp === 0 ? { role: 'serve', side } : { role: 'net', side: other(side) };
      const rc = S.recv[0][side];
      return rc === 0 ? { role: 'return', side } : { role: 'net', side: other(side) };
    }
    const posLabel = p => (!S.dbl ? (p.side === 'deuce' ? 'Deuce side' : 'Ad side') : (p.role === 'net' ? 'Net' : 'Baseline') + ' · ' + p.side);
    function qPos() {
      const me = myPosition(), side = sideNow(), st = serverTeam(), sp = serverPlayer();
      const n = S.pts[0] + S.pts[1];
      let o;
      if (!S.dbl) o = ['Ad side', 'Deuce side'];
      else o = ['Net · ad', 'Net · deuce', 'Baseline · ad', 'Baseline · deuce'];
      const count = S.mode === 'game' ? (n === 0 ? 'No points have been played in this game yet' : `${n} point${n === 1 ? ' has' : 's have'} been played in this game`)
        : (n === 0 ? 'This is the first point of the tiebreak' : `${n} tiebreak point${n === 1 ? ' has' : 's have'} been played`);
      const rule = `${count}, so the serve comes from the ${side} side (${side === 'deuce' ? 'even number: right-hand side' : 'odd number: left-hand side'}).`;
      let ex;
      if (me.role === 'serve') ex = `You serve next. ${rule}`;
      else if (me.role === 'return' && !S.dbl) ex = `${nm(1)} serves next, so you return. ${rule} You stand across from the server on the ${side} side.`;
      else if (me.role === 'return') ex = `${rule} You return from the ${side} court; in doubles each player keeps the same returning side for the whole set.`;
      else if (st === 0) ex = `${nm(sp)} serves from the ${side} side, so you stand at the net on the other side: ${me.side}.`;
      else ex = `${nm(S.recv[0][side])} returns from the ${side} court, so you stand at the net on the ${me.side} side.`;
      return { kind: 'pos', prompt: me.role === 'serve' ? 'Where do you stand for the next point?' : 'Where do you stand for the next point?', ans: posLabel(me), o, zones: true, ex, pos: me };
    }

    function setWon(w, msg, tb) {
      const l = 1 - w, g = S.games.slice();
      S.sets.push({ g, tb: tb || null });
      S.setsWon[w]++; S.games = [0, 0]; S.pts = [0, 0]; S.decider = false; S.mode = 'game';
      S.qs = [qSet(w, g[w], g[l], 'set')];
      if (S.setsWon[w] === 2) { S.over = true; return `${msg} ${tWins(w)} the match!`; }
      if (S.setsWon[0] === 1 && S.setsWon[1] === 1 && R.third !== 'set') {
        S.mode = 'mtb'; S.tbFirst = S.gs; S.tbRot = S.rot;
        return `${msg} Set to ${team(w)}. One set each, so the third set is a ${tbTo()}-point tiebreak!`;
      }
      S.qs.push(qGames(''));
      return `${msg} Set to ${team(w)}!`;
    }

    // Records a point won by team w. Fills S.qs with the questions to ask. Returns a message.
    function addPoint(w) {
      const l = 1 - w, s = serverTeam(), sp = serverPlayer(), prev = [S.pts[s], S.pts[1 - s]];
      S.pts[w]++;
      if (S.mode === 'game') {
        const a = S.pts[w], b = S.pts[l], won = R.noAd ? a >= 4 : (a >= 4 && a - b >= 2);
        const call = qCall({ tb: false, s, w, sp, prev, decided: won });
        if (!won) { S.qs = [call]; return `Point to ${team(w)}.`; }
        S.games[w]++; S.pts = [0, 0]; S.gs = 1 - S.gs; S.rot++;
        const g = S.games, t = tieAt(), tot = g[0] + g[1], gm = `Game, ${team(w)}!`;
        let m, ends;
        if (S.decider || (g[w] >= R.setTo && g[w] - g[l] >= 2)) { m = setWon(w, gm); ends = qEnds(tot % 2 === 1, 'set', tot); }
        else if (g[0] === t && g[1] === t) {
          if (R.dec === 'tb') { S.qs = [qGames(`${t}–all! `)]; S.mode = 'tb'; S.tbFirst = S.gs; S.tbRot = S.rot; m = `${gm} It's ${t}–all, so it's tiebreak time (first to 7).`; }
          else { S.decider = true; S.qs = [qGames(`${t}–all! `)]; m = `${gm} It's ${t}–all. Whoever wins the next game wins the set!`; }
          ends = qEnds(tot % 2 === 1, 'game', tot);
        } else { S.qs = [qGames('')]; m = gm; ends = qEnds(tot % 2 === 1, 'game', tot); }
        S.qs.unshift(call);
        if (!S.over) S.qs.push(ends);
        return m;
      }
      const a = S.pts[w], b = S.pts[l], decided = a >= tbTo() && a - b >= R.tbBy;
      const call = qCall({ tb: true, s, w, sp, prev, decided });
      if (decided) {
        let m;
        if (S.mode === 'tb') {
          const tb = S.pts.slice(); S.games[w]++; S.gs = 1 - S.tbFirst; S.rot = S.tbRot + 1;
          const tot = S.games[0] + S.games[1];
          m = setWon(w, `${tWins(w)} the tiebreak ${a}–${b}!`, tb);
          if (!S.over) S.qs.push(qEnds(tot % 2 === 1, 'set', tot));
        } else {
          S.sets.push({ g: S.pts.slice(), mtb: 1 }); S.setsWon[w]++; S.over = true; S.qs = [qSet(w, a, b, 'tiebreak')];
          m = `${tWins(w)} the tiebreak ${a}–${b} and the match!`;
        }
        S.qs.unshift(call);
        return m;
      }
      const n = a + b; S.qs = [call]; if (n % 2 === 1) S.qs.push(qServe());
      S.qs.push(qEnds(n % 6 === 0, 'tb', n));
      return `Point to ${team(w)}.`;
    }

    // Puts the match at a chosen situation. sc: { sets:'0-0'|'1-0'|'0-1'|'1-1', mode:'game'|'tb'|'mtb', games:[her, opp],
    // pts:[her, opp] (labels 0/15/30/40/AD in a game, numbers in a tiebreak), server: player index }. Returns an error or null.
    function applyScenario(sc) {
      const t = tieAt(), lab = { '0': 0, '15': 1, '30': 2, '40': 3, 'AD': 4 };
      const mode = sc.mode || 'game';
      if (mode === 'mtb' && R.third === 'set') return 'These rules play a full third set, so there is no match tiebreak.';
      if (mode === 'tb' && R.dec !== 'tb') return 'These rules decide the set with one game at ' + t + '–all, not a tiebreak.';
      const sw = mode === 'mtb' ? '1-1' : (sc.sets || '0-0');
      const won = { '0-0': [0, 0], '1-0': [1, 0], '0-1': [0, 1], '1-1': [1, 1] }[sw];
      if (!won) return 'Pick the sets.';
      S.sets = []; S.setsWon = [0, 0];
      if (won[0]) { S.sets.push({ g: [R.setTo, R.setTo - 2] }); S.setsWon[0]++; }
      if (won[1]) { S.sets.push({ g: [R.setTo - 2, R.setTo] }); S.setsWon[1]++; }
      if (mode === 'mtb' && R.third !== 'set' && won[0] + won[1] === 2) { /* fine */ }
      else if (won[0] + won[1] === 2 && R.third !== 'set') return 'At one set each these rules play a match tiebreak: choose "Match tiebreak".';
      S.over = false; S.decider = false;
      let pts;
      if (mode === 'game') {
        const g = sc.games.map(Number);
        if (g.some(x => !(x >= 0 && x <= R.setTo + 1))) return 'Games are out of range.';
        for (let i = 0; i < 2; i++) if ((g[i] >= R.setTo && g[i] - g[1 - i] >= 2) || g[i] > Math.max(R.setTo, g[1 - i] + 1)) return 'That games score would already have ended the set.';
        if (g[0] === t && g[1] === t && R.dec === 'tb') return `At ${t}–all these rules play a tiebreak: choose "Tiebreak".`;
        if (g[0] > t && g[1] > t) return 'That games score would already have ended the set.';
        pts = sc.pts.map(x => lab[String(x)]);
        if (pts.some(x => x === undefined)) return 'Pick the points.';
        if (pts.includes(4)) { if (R.noAd) return 'There is no "Ad" with no-ad scoring.'; if (pts[0] + pts[1] !== 7) return '"AD" only goes with 40 for the other side.'; }
        S.mode = 'game'; S.games = g; S.pts = pts;
        S.decider = g[0] === t && g[1] === t && R.dec === 'game';
        const st = S.dbl ? (sc.server < 2 ? 0 : 1) : sc.server;
        S.gs = st;
        if (S.dbl) S.rot = S.ord.indexOf(sc.server);
        else S.rot = S.ord.indexOf(sc.server);
        if (S.rot < 0) return 'Pick who serves.';
      } else {
        pts = sc.pts.map(Number);
        const to = mode === 'tb' ? 7 : (R.third === 'tb10' ? 10 : 7);
        if (pts.some(x => !(x >= 0 && x <= 30))) return 'Tiebreak points are out of range.';
        for (let i = 0; i < 2; i++) if (pts[i] >= to && pts[i] - pts[1 - i] >= R.tbBy) return 'That tiebreak score would already be over.';
        if (Math.abs(pts[0] - pts[1]) > R.tbBy + 1 && Math.max(...pts) > to) return 'That tiebreak score is not possible.';
        S.mode = mode; S.games = mode === 'tb' ? [t, t] : [0, 0]; S.pts = pts;
        const n = pts[0] + pts[1], turn = n === 0 ? 0 : Math.floor((n + 1) / 2);
        const team = S.dbl ? (sc.server < 2 ? 0 : 1) : sc.server;
        const L = S.ord.length, idx = S.ord.indexOf(sc.server);
        if (idx < 0) return 'Pick who serves.';
        S.tbFirst = turn % 2 === 0 ? team : 1 - team;
        S.tbRot = ((idx - turn) % L + L) % L; S.rot = S.tbRot; S.gs = S.tbFirst;
      }
      return null;
    }

    return { addPoint, applyScenario, GS, GR, qPos, qGames, serverTeam, serverPlayer, sideNow, myPosition, posLabel, gCall, team, nm, tbTo, tieAt, N };
  }

  function rulesText(r, dbl) {
    const t = r.setTo === 4 ? 3 : 6, by = r.tbBy === 1 ? 'win by 1' : 'win by 2';
    const out = [
      `Sets: first to ${r.setTo} games. Win by 2 games until it's ${t}–all.`,
      r.noAd ? 'No-ad: at deuce (40–40) the next point wins the game. The receiver chooses which side to receive.' : 'Ad scoring: after deuce, win two points in a row ("Ad in" when the server leads, "Ad out" when the receiver leads).',
      r.dec === 'game' ? `At ${t}–all: one deciding game, and its winner takes the set ${t + 1}–${t}.` : `At ${t}–all: a 7-point tiebreak (${by}). The set goes down as ${t + 1}–${t}.`,
      r.third === 'set' ? 'Match: best of 3 sets; the third set is a full set.' : `Match: best of 3. At one set each, play a ${r.third === 'tb10' ? 10 : 7}-point tiebreak (${by}) instead of a third set.`,
      'Before each game, the server calls the games score, their own games first. Before each point, the server calls the score, their own score first.',
      'Serve from the deuce (right) side after an even number of points in the game, the ad (left) side after an odd number. Tiebreaks work the same way.',
      'Switch ends after games 1, 3, 5… of each set, after a set with an odd number of games, and every 6 points in a tiebreak.'
    ];
    if (dbl) out.push('Doubles: partners take turns serving whole games (A, B, A partner, B partner). Each player keeps one returning side for the set. The server\'s partner and the receiver\'s partner stand at the net on the other side.');
    return out;
  }

  const lib = { newMatch, api, rulesText, PRESETS, teamOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = lib; else root.Score = lib;
})(typeof self !== 'undefined' ? self : this);
