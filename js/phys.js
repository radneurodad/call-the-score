/* Ball physics and automatic point simulation (singles and doubles). Pure functions, no rendering.
   Units: metres, seconds, radians. Court: x across, y up, z along the court.
   Team 0 (near side; the first-person player is player 0) owns z > 0; team 1 (far) owns z < 0. Net at z = 0.
   Player indexes: singles [t0, t1]; doubles [t0 her, t0 partner, t1 a, t1 b]. */
(function (root) {
  'use strict';
  const G = 9.81, R = 0.0335, M = 0.057, A = Math.PI * R * R, RHO = 1.21, CD = 0.55;
  const KD = 0.5 * RHO * CD * A / M;     // drag: a = -KD |v| v
  const KM = 0.5 * RHO * A * R / M;      // Magnus: a = KM (w x v); lift coefficient about r|w|/|v|
  const CL_MAX = 0.35;
  const HL = 11.885, HW = 4.115, DW = 5.485, SVC = 6.40;
  const NET_C = 0.914, NET_P = 1.07, POST_S = 5.03, POST_D = 6.40;
  const DT = 1 / 240, REC_EVERY = 2, FPS = 120;
  const VMAX = 3.3, REACT = 0.38, REACH = 1.0, LINE_TOL = 0.01;
  // Surface: vertical restitution e, sliding friction mu. Clay grips (slow, high), grass skids (fast, low).
  const SURF = {
    hard: { e: 0.78, mu: 0.62 },
    clay: { e: 0.84, mu: 0.80 },
    grass: { e: 0.68, mu: 0.42 },
    indoor: { e: 0.75, mu: 0.55 }
  };
  const netH = x => NET_C + (NET_P - NET_C) * Math.min(Math.abs(x), POST_D) / POST_D;
  const clone = b => ({ p: b.p.slice(), v: b.v.slice(), w: b.w.slice() });

  function step(b, dt) {
    const vx = b.v[0], vy = b.v[1], vz = b.v[2], sp = Math.hypot(vx, vy, vz);
    const wx = b.w[0], wy = b.w[1], wz = b.w[2];
    const mx = wy * vz - wz * vy, my = wz * vx - wx * vz, mz = wx * vy - wy * vx;
    let km = KM;
    const mag = Math.hypot(mx, my, mz) * KM, cap = CL_MAX * 0.5 * RHO * A * sp * sp / M;
    if (mag > cap && mag > 0) km = KM * cap / mag;
    b.v[0] = vx + (-KD * sp * vx + km * mx) * dt;
    b.v[1] = vy + (-G - KD * sp * vy + km * my) * dt;
    b.v[2] = vz + (-KD * sp * vz + km * mz) * dt;
    b.p[0] += b.v[0] * dt; b.p[1] += b.v[1] * dt; b.p[2] += b.v[2] * dt;
    const k = 1 - 0.03 * dt; b.w[0] = wx * k; b.w[1] = wy * k; b.w[2] = wz * k;
  }

  // Ball-ground impact: restitution on the normal, friction impulse at the contact point,
  // capped where the ball starts rolling (hollow ball, I = 2/3 m r^2).
  function bounce(b, s) {
    const vy = b.v[1];
    if (vy >= 0) return;
    const w = b.w;
    const cx = b.v[0] - w[2] * R, cz = b.v[2] + w[0] * R;     // v + w x (0,-R,0)
    const c = Math.hypot(cx, cz);
    let dvx = 0, dvz = 0;
    if (c > 1e-6) {
      const j = Math.min(s.mu * (1 + s.e) * Math.abs(vy), 0.4 * c);
      dvx = -cx / c * j; dvz = -cz / c * j;
    }
    b.v[0] += dvx; b.v[1] = -s.e * vy; b.v[2] += dvz;
    const f = 1.5 / (R * R);
    b.w[0] += -R * dvz * f; b.w[2] += R * dvx * f;
    b.p[1] = R;
  }

  // First ground contact of a ball in free flight (ignoring the net). Used to aim shots.
  function flight(b0) {
    const b = clone(b0);
    let netY = null, t = 0;
    for (let i = 0; i < 2400; i++) {
      const z0 = b.p[2], y0 = b.p[1], x0 = b.p[0];
      step(b, DT); t += DT;
      if (netY === null && (z0 > 0) !== (b.p[2] > 0)) {
        const a = z0 / (z0 - b.p[2]);
        netY = y0 + (b.p[1] - y0) * a - netH(x0 + (b.p[0] - x0) * a);
      }
      if (b.p[1] <= R && b.v[1] < 0) return { x: b.p[0], z: b.p[2], t, netClear: netY };
    }
    return { x: b.p[0], z: b.p[2], t, netClear: netY };
  }

  function launch(P, head, el, V, s) {
    const c = Math.cos(el);
    return { p: P.slice(), v: [V * c * head[0], V * Math.sin(el), V * c * head[1]], w: [s * head[1], 0, -s * head[0]] };
  }

  // Launch angle that lands the ball at T for a given speed and spin (bisection on carry distance).
  function solve(P, T, V, s) {
    const dx = T[0] - P[0], dz = T[1] - P[2], D = Math.hypot(dx, dz);
    const head = [dx / D, dz / D];
    const distAt = el => { const f = flight(launch(P, head, el, V, s)); return { d: (f.x - P[0]) * head[0] + (f.z - P[2]) * head[1], f }; };
    let lo = -0.30, hi = 0.55;
    const flo = distAt(lo), fhi = distAt(hi);
    if (flo.d > D) return { el: lo, head, f: flo.f };
    if (fhi.d < D) return { el: hi, head, f: fhi.f };
    let mid = 0, fm = flo;
    for (let i = 0; i < 26; i++) { mid = (lo + hi) / 2; fm = distAt(mid); if (fm.d < D) lo = mid; else hi = mid; }
    return { el: mid, head, f: fm.f };
  }

  function gauss(rng) { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

  // Shot choice for a player of team `team`. Returns the launched ball with aim noise applied.
  function planShot(team, P, oppXs, kind, rng, skill, halfW) {
    const sgn = team === 0 ? -1 : 1;           // toward the opponents' side
    let T, V, s, sdEl, sdAz, sdV, tries = 0;
    if (kind.serve) {
      const sx = P[0];
      const tx = -Math.sign(sx || 1) * (0.45 + rng() * (HW - 1.0));
      T = [tx, sgn * (SVC - 0.55 - rng() * 1.6)];
      if (kind.n === 1) { V = 24 + rng() * 5; s = 60 + rng() * 80; sdEl = 0.032; sdAz = 0.040; sdV = 0.035; }
      else { V = 17.5 + rng() * 3; s = 240 + rng() * 110; sdEl = 0.021; sdAz = 0.028; sdV = 0.03; }
    } else if (kind.volley) {
      let tx = gauss(rng) * 2.2 - mean(oppXs) * 0.5;
      tx = Math.max(-(halfW - 0.7), Math.min(halfW - 0.7, tx));
      T = [tx, sgn * (HL - 2.5 - rng() * 4.5)];
      V = 14 + rng() * 6; s = 20 + rng() * 60;
      sdEl = 0.040 / skill; sdAz = 0.075 / skill; sdV = 0.07;
    } else {
      let tx = gauss(rng) * 2.4 - mean(oppXs) * 0.5;
      tx = Math.max(-(halfW - 0.8), Math.min(halfW - 0.8, tx));
      T = [tx, sgn * (HL - 1.0 - rng() * 3.0)];
      if (rng() < 0.16) { V = 14 + rng() * 5; s = -(80 + rng() * 90); }
      else { V = 17 + rng() * 8; s = 170 + rng() * 200; }
      sdEl = 0.056 / skill; sdAz = 0.085 / skill; sdV = 0.07;
    }
    let sol = solve(P, T, V, s);
    while (!kind.serve && sol.f.netClear !== null && sol.f.netClear < 0.16 && tries < 6) { V *= 0.9; tries++; sol = solve(P, T, V, s); }
    const el = sol.el + gauss(rng) * sdEl - (kind.serve ? 0 : 0.012);
    const az = Math.atan2(sol.head[1], sol.head[0]) + gauss(rng) * sdAz;
    const Vn = V * (1 + gauss(rng) * sdV);
    return { ball: launch(P, [Math.cos(az), Math.sin(az)], el, Vn, s), target: T, speed: Vn, spin: s };
  }

  // Line call for a ball hit by `team`, landing at (x, z). serveX: the server's x for a serve, else null.
  function judge(x, z, team, serveX, halfW) {
    const own = team === 0 ? z > 0 : z < 0;
    if (own) return { in: false, why: 'net' };
    const az = Math.abs(z);
    if (serveX !== null && serveX !== undefined) {
      const inX = serveX > 0 ? (x <= LINE_TOL && x >= -HW - LINE_TOL) : (x >= -LINE_TOL && x <= HW + LINE_TOL);
      const inZ = az <= SVC + LINE_TOL;
      if (inX && inZ) return { in: true };
      return { in: false, why: !inZ ? 'long' : 'wide' };
    }
    if (Math.abs(x) > halfW + LINE_TOL) return { in: false, why: 'wide' };
    if (az > HL + LINE_TOL) return { in: false, why: 'long' };
    return { in: true };
  }

  // World x sign of a team's deuce (right-hand) half: near team faces -z so right is +x; far team's right is -x.
  const halfSign = (team, side) => (side === 'deuce' ? 1 : -1) * (team === 0 ? 1 : -1);
  const teamOfFn = dbl => i => (dbl ? (i < 2 ? 0 : 1) : i);
  const partnerOf = i => (i < 2 ? 1 - i : (i === 2 ? 3 : 2));

  /* Starting spots for a point. opts: { doubles, server: player index, side: 'deuce'|'ad', recv: [{deuce, ad}, {deuce, ad}] }
     recv gives, per team, which player receives in each court (doubles only). */
  function formation(opts) {
    const d = !!opts.doubles, n = d ? 4 : 2, teamOf = teamOfFn(d);
    const zs = t => (t === 0 ? 1 : -1);
    const srv = opts.server, st = teamOf(srv), rt = 1 - st;
    const sx = halfSign(st, opts.side);
    const pos = [], role = [];
    for (let i = 0; i < n; i++) { pos.push([0, 0]); role.push(''); }
    pos[srv] = [sx * 0.9, zs(st) * (HL + 0.25)]; role[srv] = 'serve';
    let rcv;
    if (d) {
      rcv = opts.recv[rt][opts.side];
      const sp = partnerOf(srv), rp = partnerOf(rcv);
      pos[sp] = [-sx * 2.4, zs(st) * 3.6]; role[sp] = 'net';
      pos[rcv] = [-sx * 2.7, zs(rt) * (HL + 0.9)]; role[rcv] = 'return';
      pos[rp] = [sx * 2.4, zs(rt) * (SVC + 0.3)]; role[rp] = 'net';
    } else {
      rcv = 1 - srv;
      pos[rcv] = [-sx * 2.6, zs(rt) * (HL + 0.9)]; role[rcv] = 'return';
    }
    return { pos, role, receiver: rcv, teamOf };
  }

  /* Simulates one whole point and records it for playback.
     opts: { doubles, server, side, recv, surface, rng, skill } */
  function simulatePoint(opts) {
    const rng = opts.rng || Math.random, surf = SURF[opts.surface] || SURF.hard, skill = opts.skill || 1;
    const dbl = !!opts.doubles, halfW = dbl ? DW : HW, POST = dbl ? POST_D : POST_S;
    const F = formation(opts), teamOf = F.teamOf, n = F.pos.length;
    const zs = t => (t === 0 ? 1 : -1);
    const srv = opts.server, sTeam = teamOf(srv);
    const pos = F.pos.map(p => p.slice()), vel = pos.map(() => [0, 0]);
    const home = F.pos.map(p => p.slice());
    const tgt = pos.map(() => null), moveFrom = pos.map(() => 0);
    const frames = [], events = [], landings = [];
    let t = 0, sub = 0, ball = null, ballVisible = true, shots = 0, result = null;

    const rec = () => {
      frames.push({
        b: ball ? [ball.p[0], Math.max(R, ball.p[1]), ball.p[2]] : [0, -5, 0], show: ballVisible && !!ball,
        p: pos.map(p => [p[0], p[1]]), m: vel.map(v => Math.hypot(v[0], v[1]))
      });
    };
    const ev = (type, extra) => events.push(Object.assign({ f: frames.length, type }, extra || {}));
    const movePlayers = () => {
      for (let i = 0; i < n; i++) {
        vel[i][0] = 0; vel[i][1] = 0;
        if (!tgt[i] || t < moveFrom[i]) continue;
        const dx = tgt[i][0] - pos[i][0], dz = tgt[i][1] - pos[i][1], d = Math.hypot(dx, dz);
        if (d < 0.02) continue;
        const m = Math.min(d, VMAX * DT);
        pos[i][0] += dx / d * m; pos[i][1] += dz / d * m;
        vel[i][0] = dx / d * m / DT; vel[i][1] = dz / d * m / DT;
      }
    };

    // One physics step of the ball with net and ground contact. The look-ahead and the real run share it,
    // so the plan and what is shown follow exactly the same path.
    function ballStep(b, st, log) {
      const z0 = b.p[2], y0 = b.p[1], x0 = b.p[0];
      step(b, DT);
      if (st.netSide && b.p[2] * st.netSide < R + 0.005) { b.p[2] = st.netSide * (R + 0.005); b.v[2] = st.netSide * Math.abs(b.v[2]) * 0.2; }
      if (!st.crossed && (z0 > 0) !== (b.p[2] > 0)) {
        st.crossed = true;
        const a = z0 / (z0 - b.p[2]);
        const yc = y0 + (b.p[1] - y0) * a, xc = x0 + (b.p[0] - x0) * a;
        if (Math.abs(xc) < POST && yc - R < netH(xc)) {
          st.netSide = teamOf(st.hitter) === 0 ? 1 : -1;
          b.p[0] = xc; b.p[1] = Math.max(R, yc); b.p[2] = st.netSide * (R + 0.01);
          b.v[2] = -0.12 * b.v[2]; b.v[0] *= 0.3; b.v[1] = Math.min(b.v[1], 0) * 0.3;
          b.w = [b.w[0] * 0.1, b.w[1] * 0.1, b.w[2] * 0.1];
          st.netHit = true;
          if (log) log('net', { who: st.hitter, x: xc, y: yc });
        }
      }
      if (b.p[1] <= R && b.v[1] < 0) {
        st.bounces++;
        if (st.bounces === 1 && !st.netHit) {
          const j = judge(b.p[0], b.p[2], teamOf(st.hitter), st.serveX, halfW);
          st.first = { x: b.p[0], z: b.p[2], in: j.in, why: j.why || null };
          if (log) {
            landings.push({ x: b.p[0], z: b.p[2], team: teamOf(st.hitter), serve: st.serveX !== null, serveX: st.serveX, in: j.in, why: j.why || null });
            log('bounce', { x: b.p[0], z: b.p[2], in: j.in, why: j.why || null, first: true, vy: -b.v[1] });
          }
        } else if (log) log('bounce', { x: b.p[0], z: b.p[2], first: false, vy: -b.v[1] });
        bounce(b, surf);
        if (st.bounces > 1) { b.v[0] *= 0.98; b.v[2] *= 0.98; }
      }
    }
    const tick = (st) => {
      if (st && ball) ballStep(ball, st, ev);
      movePlayers();
      t += DT;
      if (++sub % REC_EVERY === 0) rec();
    };

    // Looks ahead along the ball's path: net, first bounce, and the earliest ball any receiving player can reach.
    function predict(st0, isServe) {
      const b = clone(ball), st = Object.assign({}, st0, { first: null });
      const rTeam = 1 - teamOf(st0.hitter);
      const cands = [];
      for (let k = 0; k < 2400; k++) {
        ballStep(b, st, null);
        if (st.netHit) return { net: true };
        if (st.bounces >= 2) break;
        if (Math.abs(b.p[2]) > HL + 7 || Math.abs(b.p[0]) > 10) break;
        if (k % 2) continue;
        const onRecvSide = rTeam === 0 ? b.p[2] > 0.3 : b.p[2] < -0.3;
        if (!onRecvSide) continue;
        if (st.bounces === 0 && !isServe && b.p[1] >= 0.5 && b.p[1] <= 1.9) cands.push({ k: k + 1, p: b.p.slice(), volley: true });
        if (st.bounces === 1 && b.p[1] >= 0.35 && b.p[1] <= 1.45) cands.push({ k: k + 1, p: b.p.slice(), volley: false });
      }
      if (!st.first || !st.first.in) return { first: st.first, out: true };
      const players = [];
      for (let i = 0; i < n; i++) if (teamOf(i) === rTeam && (!isServe || i === F.receiver)) players.push(i);
      let best = null;
      for (const c of cands) {
        for (const i of players) {
          if (c.volley && (Math.abs(pos[i][1]) > 8 || Math.abs(c.p[0] - pos[i][0]) > 1.8)) continue;   // net players volley balls near them
          const fh = c.p[0] > pos[i][0] ? 1 : -1;
          const stand = [c.p[0] - fh * 0.6, c.p[2] + zs(rTeam) * 0.25];
          const d = Math.hypot(stand[0] - pos[i][0], stand[1] - pos[i][1]);
          const need = REACT + Math.max(0, d - REACH + 0.6) / VMAX;
          if (need <= c.k * DT - 0.05 && (!best || c.k < best.k)) best = { k: c.k, who: i, stand, volley: c.volley, p: c.p };
        }
        if (best) break;
      }
      return { first: st.first, plan: best };
    }

    const others = team => { const xs = []; for (let i = 0; i < n; i++) if (teamOf(i) !== team) xs.push(pos[i][0]); return xs; };
    const recover = i => { const h = home[i]; const back = Math.abs(h[1]) > 8; tgt[i] = back ? [h[0] * 0.55, zs(teamOf(i)) * (HL + 0.6)] : [h[0], h[1]]; };
    const holdFly = (sec, st) => { const k = Math.round(sec / DT); for (let i = 0; i < k; i++) tick(st); };

    let firstFault = false;
    for (let nServe = 1; nServe <= 2 && !result; nServe++) {
      for (let i = 0; i < n; i++) { pos[i] = F.pos[i].slice(); tgt[i] = null; }
      ballVisible = true;
      const sp = pos[srv];
      ball = { p: [sp[0] + (sTeam === 0 ? 0.1 : -0.1), 1.35, sp[1] - zs(sTeam) * 0.25], v: [0, 0, 0], w: [0, 0, 0] };
      ev('serveStart', { n: nServe, who: srv });
      for (let i = 0; i < 50; i++) tick(null);
      ev('toss', { who: srv });
      ball.v = [0, 5.3, 0];
      let tossT = 0;
      while (!(ball.v[1] < 0 && ball.p[1] <= 2.38) && tossT < 2) { ball.v[1] -= G * DT; ball.p[1] += ball.v[1] * DT; tossT += DT; movePlayers(); t += DT; if (++sub % REC_EVERY === 0) rec(); }
      const sh = planShot(sTeam, ball.p.slice(), others(sTeam), { serve: true, n: nServe }, rng, skill, halfW);
      ball = sh.ball; shots = 1;
      ev('hit', { who: srv, serve: nServe, speed: sh.speed, spin: sh.spin });
      for (let i = 0; i < n; i++) if (i !== srv) moveFrom[i] = t + REACT;
      tgt[srv] = [pos[srv][0] * 0.3, zs(sTeam) * (HL + 0.7)]; moveFrom[srv] = t + 0.25;
      let st = { crossed: false, netHit: false, bounces: 0, hitter: srv, serveX: pos[srv][0], netSide: 0 };
      let pr = predict(st, true);
      if (pr.net || pr.out) {
        while (!st.netHit && st.bounces < 1) tick(st);
        ev('fault', { n: nServe, why: st.netHit ? 'net' : (st.first && st.first.why) || 'long' });
        holdFly(0.9, st);
        if (nServe === 2) result = { winTeam: 1 - sTeam, reason: 'double', loser: srv };
        else { firstFault = true; ballVisible = false; holdFly(0.5, null); }
        continue;
      }
      let hitter = srv;
      for (let k = 0; k < 10 && !result; k++) {
        const hTeam = teamOf(hitter), rTeam = 1 - hTeam;
        if (!pr.plan) {
          let ci = -1, cd = 1e9;
          for (let i = 0; i < n; i++) if (teamOf(i) === rTeam) { const dd = Math.abs(pos[i][0] - pr.first.x); if (dd < cd) { cd = dd; ci = i; } }
          if (ci >= 0) tgt[ci] = [pr.first.x, pos[ci][1]];
          while (st.bounces < 1) tick(st);
          holdFly(0.9, st);
          result = { winTeam: hTeam, reason: shots === 1 ? 'ace' : 'winner', loser: ci };
          break;
        }
        const pl = pr.plan;
        tgt[pl.who] = pl.stand;
        for (let i = 0; i < n; i++) if (teamOf(i) === rTeam && i !== pl.who) { const h = home[i]; tgt[i] = [h[0] * 0.8 + ball.p[0] * 0.15, h[1]]; }
        for (let i = 0; i < pl.k; i++) tick(st);
        const P2 = ball.p.slice();
        const sh2 = planShot(rTeam, P2, others(rTeam), { volley: pl.volley }, rng, skill, halfW);
        ball = sh2.ball; shots++;
        ev('hit', { who: pl.who, side: P2[0] > pos[pl.who][0] ? 'fh' : 'bh', volley: pl.volley, speed: sh2.speed, spin: sh2.spin });
        for (let i = 0; i < n; i++) if (teamOf(i) === hTeam) moveFrom[i] = t + REACT;
        recover(pl.who); moveFrom[pl.who] = t + 0.3;
        hitter = pl.who;
        st = { crossed: false, netHit: false, bounces: 0, hitter, serveX: null, netSide: 0 };
        pr = predict(st, false);
        if (pr.net) { while (!st.netHit) tick(st); holdFly(0.8, st); result = { winTeam: 1 - teamOf(hitter), reason: 'net', loser: hitter }; }
        else if (pr.out) { while (st.bounces < 1) tick(st); holdFly(0.8, st); result = { winTeam: 1 - teamOf(hitter), reason: (pr.first && pr.first.why) || 'long', loser: hitter }; }
      }
      if (!result) result = { winTeam: 1 - teamOf(hitter), reason: 'net', loser: hitter };
    }
    ev('end');
    return {
      frames, events, landings, winTeam: result.winTeam, reason: result.reason, loser: result.loser,
      shots, firstServeFault: firstFault, fps: FPS, roles: F.role, receiver: F.receiver, doubles: dbl, start: F.pos
    };
  }

  const api = {
    simulatePoint, formation, halfSign, partnerOf, step, bounce, flight, solve, launch, judge, netH, SURF,
    consts: { G, R, HL, HW, DW, SVC, NET_C, NET_P, POST_S, POST_D, FPS }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PHYS = api;
})(typeof self !== 'undefined' ? self : this);
