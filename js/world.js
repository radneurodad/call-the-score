/* The 3D world: court, stadium, crowd, players, ball, cameras. Uses three.js r128.
   World units are metres. Near team (team 0) is at z > 0 and faces -z. */
(function (root) {
  'use strict';
  const T = root.THREE;
  const C = root.PHYS.consts;
  const HL = C.HL, HW = C.HW, DW = C.DW, SVC = C.SVC;

  const SURF = {
    hard: { court: '#1d4a8c', apron: '#2c6447', line: '#ffffff', rough: 0.72, wall: '#123222', seats: ['#16365a', '#1c4068'] },
    clay: { court: '#b4532a', apron: '#aa4e27', line: '#f4ece0', rough: 0.95, wall: '#173b28', seats: ['#22472f', '#2a5238'] },
    grass: { court: '#3f7a2c', apron: '#386f27', line: '#ffffff', rough: 0.85, wall: '#153a22', seats: ['#22472f', '#3a2550'] },
    indoor: { court: '#1f5a47', apron: '#6a2229', line: '#ffffff', rough: 0.8, wall: '#17171d', seats: ['#24242e', '#331b23'] }
  };

  function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function canvasTex(w, h, draw, srgb, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c);
    if (srgb) t.encoding = T.sRGBEncoding;
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  }
  function speckle(ctx, w, h, base, n, amp, r, seed) {
    const R = rng(seed);
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      const v = (R() - 0.5) * amp;
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
      const s = R() * r + 0.5; ctx.fillRect(R() * w, R() * h, s, s);
    }
  }

  function create(canvas) {
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!root.__CTS_CAPTURE });
    } catch (e) { return null; }
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.8;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(46, 2, 0.05, 400);
    scene.add(camera);

    const cfg = { surface: 'hard', racket: '#e8f53b', quality: 'high', cam: 'fp', doubles: false };
    let courtGroup = null, stadium = null, sky = null, envRT = null;
    const disposables = [];

    // ---------- lights ----------
    const hemi = new T.HemisphereLight(0xcfe3ff, 0x3d4a2f, 0.55); scene.add(hemi);
    const sun = new T.DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(-16, 30, 10); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 24, bottom: -24, near: 5, far: 80 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025;
    scene.add(sun); scene.add(sun.target);
    const fill = new T.DirectionalLight(0xbcd2ff, 0.35); fill.position.set(14, 12, -20); scene.add(fill);

    // ---------- sky ----------
    function makeSky(indoor) {
      const geo = new T.SphereGeometry(300, 32, 16);
      const mat = new T.ShaderMaterial({
        side: T.BackSide, depthWrite: false,
        uniforms: { zen: { value: new T.Color(indoor ? '#14151b' : '#2c6fc4') }, hor: { value: new T.Color(indoor ? '#24252e' : '#cfe4f5') }, sunDir: { value: new T.Vector3(-16, 30, 10).normalize() }, sunAmt: { value: indoor ? 0 : 1 } },
        vertexShader: 'varying vec3 vW; void main(){ vW = normalize((modelMatrix*vec4(position,1.0)).xyz); gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 zen; uniform vec3 hor; uniform vec3 sunDir; uniform float sunAmt; varying vec3 vW;'+
          'float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}'+
          'float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}'+
          'float fbm(vec2 p){float v=0.0,a=0.5;for(int k=0;k<5;k++){v+=a*ns(p);p*=2.03;a*=0.5;}return v;}'+
          'void main(){ float h=max(vW.y,0.0); vec3 c=mix(hor,zen,pow(h,0.55)); float s=max(dot(vW,sunDir),0.0);'+
          'if(sunAmt>0.5&&vW.y>0.02){ vec2 uv=vW.xz/(vW.y+0.15)*1.6; float cl=smoothstep(0.52,0.78,fbm(uv+vec2(3.0,7.0))); c=mix(c,vec3(0.97,0.97,0.99)*(0.9+0.1*s),cl*0.85*smoothstep(0.02,0.25,vW.y)); }'+
          'c+=sunAmt*(vec3(1.0,0.86,0.6)*pow(s,350.0)*3.0+vec3(1.0,0.8,0.55)*pow(s,8.0)*0.25); if(vW.y<0.0) c=mix(hor,vec3(0.25,0.28,0.25),min(-vW.y*4.0,1.0)); gl_FragColor=vec4(c,1.0); }'
      });
      const m = new T.Mesh(geo, mat); m.renderOrder = -1; return m;
    }

    // ---------- materials helpers ----------
    const lin = c => new T.Color(c).convertSRGBToLinear();
    const std = (color, rough, metal, extra) => new T.MeshStandardMaterial(Object.assign({ color: lin(color), roughness: rough === undefined ? 0.8 : rough, metalness: metal || 0 }, extra || {}));

    // ---------- court ----------
    function buildCourt() {
      if (courtGroup) { scene.remove(courtGroup); courtGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); if (m.roughnessMap) m.roughnessMap.dispose(); m.dispose(); }); } }); }
      const s = SURF[cfg.surface] || SURF.hard, g = new T.Group();
      const isGrass = cfg.surface === 'grass', isClay = cfg.surface === 'clay';
      // apron
      const apronTex = canvasTex(512, 512, (c, w, h) => {
        speckle(c, w, h, s.apron, isClay ? 26000 : 14000, isClay ? 0.18 : 0.08, isClay ? 2.2 : 1.6, 3);
        if (isGrass) { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; c.fillRect(0, i * h / 8, w, h / 8); } }
      }, true, [10, 14]);
      apronTex.anisotropy = maxAniso;
      const apron = new T.Mesh(new T.PlaneGeometry(40, 60), std('#ffffff', s.rough, 0, { map: apronTex }));
      apron.rotation.x = -Math.PI / 2; apron.receiveShadow = true; g.add(apron);
      // playing surface inside the doubles lines (hard and indoor have a different colour inside)
      if (!isGrass && !isClay) {
        const ct = canvasTex(512, 512, (c, w, h) => speckle(c, w, h, s.court, 16000, 0.07, 1.4, 5), true, [3, 6]);
        ct.anisotropy = maxAniso;
        const court = new T.Mesh(new T.PlaneGeometry(DW * 2 + 0.2, HL * 2 + 0.2), std('#ffffff', s.rough - 0.08, 0, { map: ct }));
        court.rotation.x = -Math.PI / 2; court.position.y = 0.001; court.receiveShadow = true; g.add(court);
      } else {
        // worn patches behind the baselines on grass; darker brushed lanes on clay
        const wear = canvasTex(256, 256, (c, w, h) => { const gr = c.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2); gr.addColorStop(0, isGrass ? 'rgba(150,130,80,0.75)' : 'rgba(120,50,20,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }, true);
        [-1, 1].forEach(sd => {
          const m = new T.Mesh(new T.PlaneGeometry(isGrass ? 4.5 : 9, isGrass ? 3.2 : 5), new T.MeshStandardMaterial({ map: wear, transparent: true, roughness: 1, depthWrite: false }));
          m.rotation.x = -Math.PI / 2; m.position.set(0, 0.0015, sd * (HL + 0.6)); m.receiveShadow = true; g.add(m);
        });
        if (isGrass) {
          for (let i = 0; i < 12; i++) {
            const m = new T.Mesh(new T.PlaneGeometry(DW * 2 + 6, 2.4), new T.MeshStandardMaterial({ color: i % 2 ? 0xffffff : 0x000000, transparent: true, opacity: 0.045, depthWrite: false }));
            m.rotation.x = -Math.PI / 2; m.position.set(0, 0.0012, -HL - 2 + i * 2.4 + 1.2); g.add(m);
          }
        }
      }
      // lines
      const lineMat = std(s.line, 0.55, 0, { polygonOffset: true, polygonOffsetFactor: -2 });
      const line = (x, z, w, d) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), lineMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.003, z); m.receiveShadow = true; g.add(m); };
      const LW = 0.05;
      [-1, 1].forEach(sd => {
        line(sd * (DW - LW / 2), 0, LW, HL * 2);
        line(sd * (HW - LW / 2), 0, LW, HL * 2);
        line(0, sd * (HL - 0.05), DW * 2, 0.1);
        line(0, sd * (SVC - LW / 2), HW * 2, LW);
        line(0, sd * (HL - 0.15), LW, 0.2);
      });
      line(0, 0, LW, SVC * 2);
      // net
      const POST = cfg.doubles ? 6.4 : 6.4;
      const netTex = canvasTex(64, 64, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(12,14,16,1)'; c.lineWidth = 6; c.strokeRect(0, 0, w, h); }, false, [Math.round(POST * 2 / 0.045), Math.round(1.07 / 0.045)]);
      netTex.anisotropy = maxAniso;
      const ng = new T.BufferGeometry();
      const cols = 24, verts = [], uvs = [], idx = [];
      for (let i = 0; i <= cols; i++) {
        const x = -POST + 2 * POST * i / cols, top = C.NET_C + (C.NET_P - C.NET_C) * Math.abs(x) / POST;
        verts.push(x, 0.02, 0, x, top, 0); uvs.push(i / cols, 0, i / cols, top / 1.07);
        if (i < cols) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      ng.setAttribute('position', new T.Float32BufferAttribute(verts, 3)); ng.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); ng.setIndex(idx); ng.computeVertexNormals();
      const netMat = new T.MeshStandardMaterial({ map: netTex, alphaTest: 0.35, transparent: false, side: T.DoubleSide, roughness: 0.9, color: lin('#2a2d30') });
      const net = new T.Mesh(ng, netMat); net.castShadow = false;
      net.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: netTex, alphaTest: 0.35 });
      g.add(net);
      const tapeMat = std('#f6f7f9', 0.6);
      [-1, 1].forEach(sd => {
        const len = Math.hypot(POST, C.NET_P - C.NET_C);
        const tape = new T.Mesh(new T.BoxGeometry(len, 0.06, 0.02), tapeMat);
        tape.position.set(sd * POST / 2, (C.NET_P + C.NET_C) / 2 - 0.03, 0); tape.rotation.z = sd * Math.atan2(C.NET_P - C.NET_C, POST);
        tape.castShadow = true; g.add(tape);
        const post = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 1.1, 12), std('#1d3b2a', 0.4, 0.6));
        post.position.set(sd * (POST + 0.02), 0.55, 0); post.castShadow = true; g.add(post);
        if (!cfg.doubles) { const stick = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 1.07, 8), std('#f0f0f0', 0.5)); stick.position.set(sd * 5.03, 0.535, 0); stick.castShadow = true; g.add(stick); }
      });
      const strap = new T.Mesh(new T.BoxGeometry(0.05, C.NET_C, 0.015), tapeMat); strap.position.set(0, C.NET_C / 2, 0); g.add(strap);
      // umpire chair
      const chair = new T.Group();
      const metal = std('#2c3e34', 0.5, 0.5), wood = std('#4a3424', 0.7);
      [[-0.35, -0.3], [0.35, -0.3], [-0.35, 0.3], [0.35, 0.3]].forEach(([x, z]) => { const l = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 2.0, 8), metal); l.position.set(x, 1.0, z); l.castShadow = true; chair.add(l); });
      const seat = new T.Mesh(new T.BoxGeometry(0.9, 0.08, 0.8), wood); seat.position.y = 2.0; seat.castShadow = true; chair.add(seat);
      const back = new T.Mesh(new T.BoxGeometry(0.9, 0.7, 0.06), wood); back.position.set(0, 2.35, 0); back.rotation.y = Math.PI / 2; back.position.x = -0.42; chair.add(back);
      const ump = makePerson({ shirt: '#1e2a44', shorts: '#1e2a44', skin: '#c9a184', hair: '#4a3b2b', seated: true });
      ump.group.position.set(0, 2.04, 0); ump.group.rotation.y = Math.PI / 2; chair.add(ump.group);
      chair.position.set(-(DW + 1.5), 0, 0); g.add(chair);
      // player benches
      [-1, 1].forEach(sd => { const b = new T.Mesh(new T.BoxGeometry(0.5, 0.45, 2.2), std('#203a64', 0.6)); b.position.set(-(DW + 2.6), 0.225, sd * 2.4); b.castShadow = true; b.receiveShadow = true; g.add(b); });
      courtGroup = g; scene.add(g);
    }

    // ---------- stadium and crowd ----------
    const crowd = { bodies: null, heads: null, base: [], anim: 0, level: 0 };
    function buildStadium() {
      if (stadium) { scene.remove(stadium); stadium.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); }); }
      const s = SURF[cfg.surface] || SURF.hard, g = new T.Group(), indoor = cfg.surface === 'indoor';
      const low = cfg.quality === 'low';
      const wallMat = std(s.wall, 0.85);
      const wallTex = canvasTex(2048, 128, (c, w, h) => {
        c.fillStyle = s.wall; c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(0, h - 12, w, 3);
        c.font = '600 46px "Barlow Condensed", "Arial Narrow", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = 'rgba(255,255,255,0.82)';
        ['CALL THE SCORE', 'JUNIOR TEAM TENNIS', 'CALL THE SCORE', 'JUNIOR TEAM TENNIS'].forEach((tx, i) => c.fillText(tx, w * (i + 0.5) / 4, h / 2 - 2));
      }, true);
      wallTex.anisotropy = maxAniso;
      const wallTexMat = std('#ffffff', 0.85, 0, { map: wallTex });
      const ZW = HL + 6.8, XW = DW + 5.6, WH = 1.4;
      [-1, 1].forEach(sd => {
        const w = new T.Mesh(new T.BoxGeometry(XW * 2, WH, 0.2), [wallMat, wallMat, wallMat, wallMat, wallTexMat, wallTexMat]);
        w.position.set(0, WH / 2, sd * ZW); w.receiveShadow = true; g.add(w);
        const sw = new T.Mesh(new T.BoxGeometry(0.2, WH, ZW * 2), wallMat); sw.position.set(sd * XW, WH / 2, 0); sw.receiveShadow = true; g.add(sw);
      });
      // tiers of seats on all four sides
      const rows = low ? 7 : 12, rowH = 0.42, rowD = 0.85;
      const seatMats = s.seats.map(c => std(c, 0.7));
      const concrete = std(indoor ? '#24242a' : '#55595c', 0.95);
      const seats = [];
      const sides = [
        { axis: 'z', sign: -1, half: XW + 3, start: ZW + 0.6 },
        { axis: 'z', sign: 1, half: XW + 3, start: ZW + 0.6 },
        { axis: 'x', sign: -1, half: ZW + 0.4, start: XW + 0.6 },
        { axis: 'x', sign: 1, half: ZW + 0.4, start: XW + 0.6 }
      ];
      sides.forEach((sd, si) => {
        for (let r = 0; r < rows; r++) {
          const y = WH + 0.2 + r * rowH, off = sd.start + r * rowD, len = sd.half * 2 + r * rowD * 2;
          const step = new T.Mesh(sd.axis === 'z' ? new T.BoxGeometry(len, rowH, rowD) : new T.BoxGeometry(rowD, rowH, len), concrete);
          step.position.set(sd.axis === 'x' ? sd.sign * (off + rowD / 2) : 0, y - rowH / 2, sd.axis === 'z' ? sd.sign * (off + rowD / 2) : 0);
          step.receiveShadow = true; g.add(step);
          const band = new T.Mesh(sd.axis === 'z' ? new T.BoxGeometry(len, 0.12, rowD * 0.55) : new T.BoxGeometry(rowD * 0.55, 0.12, len), seatMats[(r + si) % 2]);
          band.position.copy(step.position); band.position.y = y + 0.06; band.receiveShadow = true; g.add(band);
          const n = Math.floor(len / 0.62);
          for (let k = 0; k < n; k++) {
            const u = -len / 2 + (k + 0.5) * (len / n);
            const p = sd.axis === 'z' ? [u, y, sd.sign * (off + rowD * 0.45)] : [sd.sign * (off + rowD * 0.45), y, u];
            seats.push({ p, face: sd.axis === 'z' ? (sd.sign > 0 ? Math.PI : 0) : (sd.sign > 0 ? -Math.PI / 2 : Math.PI / 2) });
          }
        }
        // roof canopy (not on the near end, behind the camera, so the TV view stays clear)
        if (!indoor && !(sd.axis === 'z' && sd.sign > 0)) {
          const top = WH + rows * rowH, off = sd.start + rows * rowD;
          const len = sd.half * 2 + rows * rowD * 2 + 2;
          const roof = new T.Mesh(sd.axis === 'z' ? new T.BoxGeometry(len, 0.25, rows * rowD * 0.9) : new T.BoxGeometry(rows * rowD * 0.9, 0.25, len), std('#3b4148', 0.55, 0.35));
          roof.position.set(sd.axis === 'x' ? sd.sign * (off - rows * rowD * 0.4) : 0, top + 3.4, sd.axis === 'z' ? sd.sign * (off - rows * rowD * 0.4) : 0);
          roof.castShadow = true; g.add(roof);
          const backW = new T.Mesh(sd.axis === 'z' ? new T.BoxGeometry(len, 3.6, 0.3) : new T.BoxGeometry(0.3, 3.6, len), std('#2a2f35', 0.85));
          backW.position.set(sd.axis === 'x' ? sd.sign * (off + 0.2) : 0, top + 1.6, sd.axis === 'z' ? sd.sign * (off + 0.2) : 0); g.add(backW);
        }
      });
      if (indoor) {
        const roof = new T.Mesh(new T.BoxGeometry(80, 0.5, 90), std('#18181e', 0.9)); roof.position.y = 16; g.add(roof);
        const lampMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 2.2 });
        for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) { const l = new T.Mesh(new T.BoxGeometry(2.4, 0.1, 0.8), lampMat); l.position.set(j * 7, 15.6, i * 8); g.add(l); }
        const outer = new T.Mesh(new T.BoxGeometry(80, 16, 90), std('#1a1a20', 1, 0, { side: T.BackSide })); outer.position.y = 8; g.add(outer);
      }
      // people
      const R = rng(11);
      const filled = seats.filter(() => R() < 0.82);
      const bodyGeo = new T.CylinderGeometry(0.15, 0.2, 0.55, 7), headGeo = new T.IcosahedronGeometry(0.12, 0);
      const bodies = new T.InstancedMesh(bodyGeo, std('#ffffff', 0.85), filled.length);
      const heads = new T.InstancedMesh(headGeo, std('#ffffff', 0.7), filled.length);
      const shirts = ['#e8e8e4', '#d9d9d2', '#1f3350', '#2a2d33', '#8a2f2f', '#c9a74a', '#2e5e45', '#b8692f', '#4a3c6e', '#5d6f86', '#9db8d6', '#c98aa0', '#3b3f45', '#f0eee6', '#6b4a35'];
      const skins = ['#f1c9a5', '#e0ac7e', '#c68a5e', '#8d5a3b', '#5c3a26', '#f6d7bd'];
      const col = new T.Color(), m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(1, 1, 1), v = new T.Vector3();
      crowd.base = [];
      filled.forEach((st, i) => {
        q.setFromAxisAngle(new T.Vector3(0, 1, 0), st.face + (R() - 0.5) * 0.4);
        const h = 0.9 + R() * 0.25;
        v.set(st.p[0], st.p[1] + 0.3 * h, st.p[2]); sc.set(1, h, 1); m4.compose(v, q, sc); bodies.setMatrixAt(i, m4);
        v.set(st.p[0], st.p[1] + 0.7 * h, st.p[2]); sc.set(1, 1, 1); m4.compose(v, q, sc); heads.setMatrixAt(i, m4);
        bodies.setColorAt(i, col.set(shirts[Math.floor(R() * shirts.length)]).convertSRGBToLinear());
        heads.setColorAt(i, col.set(skins[Math.floor(R() * skins.length)]).convertSRGBToLinear());
        crowd.base.push({ p: st.p, q: q.clone(), h, ph: R() * 6.28, amp: 0.5 + R() });
      });
      bodies.instanceMatrix.setUsage(T.DynamicDrawUsage); heads.instanceMatrix.setUsage(T.DynamicDrawUsage);
      bodies.receiveShadow = true; heads.receiveShadow = true;
      g.add(bodies); g.add(heads);
      crowd.bodies = bodies; crowd.heads = heads;
      stadium = g; scene.add(g);
    }
    function animateCrowd(dt) {
      if (crowd.anim <= 0 || !crowd.bodies) return;
      crowd.anim -= dt;
      const k = Math.max(0, crowd.anim), lvl = crowd.level * Math.min(1, k / 0.6);
      const m4 = new T.Matrix4(), v = new T.Vector3(), sc = new T.Vector3(), tt = performance.now() / 1000;
      crowd.base.forEach((b, i) => {
        const up = lvl > 0 ? Math.max(0, Math.sin(tt * (7 + b.amp * 3) + b.ph)) * 0.06 * lvl * b.amp + (crowd.level > 1.2 && b.amp > 1.1 ? 0.25 * lvl : 0) : 0;
        v.set(b.p[0], b.p[1] + 0.3 * b.h + up, b.p[2]); sc.set(1, b.h, 1); m4.compose(v, b.q, sc); crowd.bodies.setMatrixAt(i, m4);
        v.set(b.p[0], b.p[1] + 0.7 * b.h + up, b.p[2]); sc.set(1, 1, 1); m4.compose(v, b.q, sc); crowd.heads.setMatrixAt(i, m4);
      });
      crowd.bodies.instanceMatrix.needsUpdate = true; crowd.heads.instanceMatrix.needsUpdate = true;
    }

    // ---------- people ----------
    function makeRacket(color) {
      const g = new T.Group();
      const frameMat = std(color, 0.4, 0.1), gripMat = std('#1b1b1b', 0.9), capMat = std('#3a3a3a', 0.6);
      const HY = 0.5, RX = 0.125, RY = 0.1625;
      const head = new T.Mesh(new T.TorusGeometry(RX, 0.0085, 8, 48), frameMat); head.scale.set(1, RY / RX, 1.5); head.position.y = HY; g.add(head);
      const strTex = canvasTex(256, 256, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(236,236,230,0.85)'; c.lineWidth = 1.4; for (let i = 1; i < 16; i++) { c.beginPath(); c.moveTo(i * w / 16, 0); c.lineTo(i * w / 16, h); c.stroke(); } for (let i = 1; i < 19; i++) { c.beginPath(); c.moveTo(0, i * h / 19); c.lineTo(w, i * h / 19); c.stroke(); } }, false);
      const strings = new T.Mesh(new T.CircleGeometry(RX - 0.006, 36), new T.MeshStandardMaterial({ map: strTex, transparent: true, alphaTest: 0.15, side: T.DoubleSide, roughness: 0.6 }));
      strings.scale.set(1, RY / RX, 1); strings.position.y = HY; g.add(strings);
      // open throat: two arms from the bottom of the head down to the top of the handle
      const a = 0.45, top = [RX * Math.sin(a), HY - RY * Math.cos(a)], hand = 0.21;
      [-1, 1].forEach(sd => {
        const dx = top[0], dy = top[1] - hand, len = Math.hypot(dx, dy);
        const arm = new T.Mesh(new T.CylinderGeometry(0.0075, 0.0085, len, 8), frameMat);
        arm.position.set(sd * dx / 2, hand + dy / 2, 0); arm.rotation.z = -sd * Math.atan2(dx, dy); g.add(arm);
      });
      const shaft = new T.Mesh(new T.CylinderGeometry(0.011, 0.014, 0.03, 8), frameMat); shaft.position.y = hand - 0.005; g.add(shaft);
      const grip = new T.Mesh(new T.CylinderGeometry(0.0155, 0.0165, 0.19, 8), gripMat); grip.position.y = 0.1; g.add(grip);
      const cap = new T.Mesh(new T.CylinderGeometry(0.018, 0.017, 0.014, 8), capMat); cap.position.y = 0.0; g.add(cap);
      g.userData.frameMat = frameMat;
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      return g;
    }
    // A simple jointed figure. Facing +z. Returns joints for animation.
    function makePerson(o) {
      const g = new T.Group(), skin = std(o.skin, 0.65), shirt = std(o.shirt, 0.8), shorts = std(o.shorts, 0.8), shoe = std('#f3f3f3', 0.6), hair = std(o.hair, 0.9);
      const H = o.height || 1.5, k = H / 1.5;
      const hips = new T.Group(); hips.position.y = 0.78 * k; g.add(hips);
      const pelvis = new T.Mesh(new T.CylinderGeometry(0.14 * k, 0.15 * k, 0.2 * k, 12), shorts); hips.add(pelvis);
      const torso = new T.Group(); torso.position.y = 0.08 * k; hips.add(torso);
      const chest = new T.Mesh(new T.CylinderGeometry(0.17 * k, 0.14 * k, 0.46 * k, 12), shirt); chest.position.y = 0.25 * k; torso.add(chest);
      const head = new T.Mesh(new T.SphereGeometry(0.11 * k, 16, 12), skin); head.position.y = 0.6 * k; torso.add(head);
      const cap = new T.Mesh(new T.SphereGeometry(0.115 * k, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); cap.position.y = 0.61 * k; cap.rotation.x = -0.25; torso.add(cap);
      const limb = (len, r, mat) => { const p = new T.Group(); const m = new T.Mesh(new T.CylinderGeometry(r, r * 0.85, len, 8), mat); m.position.y = -len / 2; p.add(m); return p; };
      const arms = [], legs = [];
      [-1, 1].forEach(sd => {
        const sh = limb(0.27 * k, 0.045 * k, skin); sh.position.set(sd * 0.2 * k, 0.44 * k, 0); torso.add(sh);
        const el = limb(0.25 * k, 0.038 * k, skin); el.position.y = -0.27 * k; sh.add(el);
        arms.push({ sh, el });
        const th = limb(0.38 * k, 0.065 * k, sd ? shorts : shorts); th.position.set(sd * 0.08 * k, -0.04 * k, 0); hips.add(th);
        const kn = limb(0.38 * k, 0.05 * k, skin); kn.position.y = -0.38 * k; th.add(kn);
        const sf = new T.Mesh(new T.BoxGeometry(0.09 * k, 0.06 * k, 0.2 * k), shoe); sf.position.set(0, -0.38 * k, 0.04 * k); kn.add(sf);
        legs.push({ th, kn });
      });
      let racket = null;
      if (o.racket) { racket = makeRacket(o.racket); racket.position.set(0, -0.24 * k, 0.02); racket.rotation.x = Math.PI * 0.8; arms[1].el.add(racket); }
      if (o.seated) { legs.forEach(l => { l.th.rotation.x = -1.4; l.kn.rotation.x = 1.4; }); hips.position.y = 0.05; }
      g.traverse(m => { if (m.isMesh) { m.castShadow = true; } });
      return { group: g, hips, torso, arms, legs, racket, hipY: 0.78 * k, phase: Math.random() * 6, swing: null, mats: [skin, shirt, shorts, shoe, hair] };
    }

    // ---------- players ----------
    const KITS = [
      { shirt: '#f4f4f4', shorts: '#1f3b6e' },
      { shirt: '#e0473f', shorts: '#23262d' }
    ];
    const LOOKS = [
      { skin: '#e9bf98', hair: '#3b2a1c', h: 1.5 }, { skin: '#c98d62', hair: '#1c1410', h: 1.52 },
      { skin: '#f1cfb0', hair: '#c79a52', h: 1.47 }, { skin: '#8d5a3b', hair: '#0f0b08', h: 1.55 }
    ];
    let players = [];
    function buildPlayers() {
      players.forEach(p => scene.remove(p.group));
      const n = cfg.doubles ? 4 : 2;
      players = [];
      for (let i = 0; i < n; i++) {
        const team = cfg.doubles ? (i < 2 ? 0 : 1) : i;
        const look = LOOKS[i % LOOKS.length], kit = KITS[team];
        const racketColor = i === 0 ? cfg.racket : (team === 0 ? '#2f7cf6' : (cfg.racket === '#e0302f' ? '#2f7cf6' : '#e0302f'));
        const p = makePerson({ shirt: kit.shirt, shorts: kit.shorts, skin: look.skin, hair: look.hair, racket: racketColor, height: look.h });
        p.team = team; p.index = i;
        scene.add(p.group);
        players.push(p);
      }
      applyFirstPersonBody();
    }
    // Her own body casts a shadow but is not drawn in first person.
    function applyFirstPersonBody() {
      if (!players[0]) return;
      const hide = (typeof camMode === 'undefined' ? cfg.cam : camMode) === 'fp';
      players[0].group.traverse(m => { if (m.isMesh) { const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach(mt => { mt.colorWrite = !hide; mt.depthWrite = !hide; }); } });
      fpRacket.visible = hide;
    }

    // first-person racket in front of the camera
    const fpRacket = new T.Group();
    const fpR = makeRacket(cfg.racket); fpR.traverse(o => { if (o.isMesh) { o.castShadow = false; } });
    fpR.scale.setScalar(1);
    fpRacket.add(fpR); camera.add(fpRacket);
    const fpRest = { pos: new T.Vector3(0.40, -0.47, -0.85), rot: new T.Euler(-0.95, -0.45, -0.55) };
    fpRacket.position.copy(fpRest.pos); fpRacket.rotation.copy(fpRest.rot);
    let fpSwing = null;

    // ---------- ball ----------
    const ballTex = canvasTex(256, 128, (c, w, h) => {
      speckle(c, w, h, '#d9ef2e', 9000, 0.22, 1.6, 9);
      c.strokeStyle = '#f7f7f0'; c.lineWidth = 7; c.beginPath();
      for (let x = 0; x <= w; x += 2) { const y = h / 2 + Math.sin(x / w * Math.PI * 2) * h * 0.28; x ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }, true);
    const ball = new T.Mesh(new T.SphereGeometry(C.R, 24, 16), new T.MeshStandardMaterial({ map: ballTex, roughness: 0.95, emissive: new T.Color('#3b4a00'), emissiveIntensity: 0.35 }));
    ball.castShadow = true; scene.add(ball);
    const trail = [];
    for (let i = 0; i < 8; i++) {
      const m = new T.Mesh(new T.SphereGeometry(C.R, 10, 8), new T.MeshBasicMaterial({ color: lin('#e6ff3a'), transparent: true, opacity: 0.0, depthWrite: false }));
      scene.add(m); trail.push(m);
    }
    const trailPos = [];
    const blobTex = canvasTex(64, 64, (c, w, h) => { const gr = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }, false);
    const blob = new T.Mesh(new T.PlaneGeometry(0.22, 0.22), new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; scene.add(blob);
    const marks = [];
    const markTex = canvasTex(64, 64, (c, w, h) => { const gr = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(90,35,15,0.55)'); gr.addColorStop(0.7, 'rgba(90,35,15,0.35)'); gr.addColorStop(1, 'rgba(90,35,15,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }, false);
    function markBounce(x, z, vx, vz) {
      if (cfg.surface !== 'clay') return;
      const m = new T.Mesh(new T.PlaneGeometry(0.075, 0.16), new T.MeshBasicMaterial({ map: markTex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(vx || 0, vz || 1); m.position.set(x, 0.004, z); scene.add(m); marks.push(m);
      while (marks.length > 12) { const o = marks.shift(); scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
    }
    function clearMarks() { marks.forEach(o => { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }); marks.length = 0; }

    // ---------- environment map from the sky for reflections ----------
    function buildEnv() {
      if (sky) scene.remove(sky);
      sky = makeSky(cfg.surface === 'indoor'); scene.add(sky);
      if (envRT) envRT.dispose();
      const pm = new T.PMREMGenerator(renderer);
      const es = new T.Scene(); es.add(makeSky(cfg.surface === 'indoor'));
      envRT = pm.fromScene(es, 0.04); scene.environment = envRT.texture; pm.dispose();
      const indoor = cfg.surface === 'indoor';
      scene.fog = new T.Fog(indoor ? 0x18181e : 0xbfd6ea, 70, 260);
      sun.intensity = indoor ? 1.4 : 2.1; sun.position.set(indoor ? -2 : -16, indoor ? 34 : 30, indoor ? 4 : 10);
      sun.color.set(indoor ? 0xffffff : 0xfff1dc);
      hemi.intensity = indoor ? 0.35 : 0.4; hemi.color.set(indoor ? 0xfff6e8 : 0xcfe3ff); hemi.groundColor.set(indoor ? 0x302020 : 0x3d4a2f);
      fill.intensity = indoor ? 0.5 : 0.35;
      renderer.toneMappingExposure = indoor ? 0.9 : 0.8;
    }

    // ---------- camera ----------
    const camPos = new T.Vector3(0, 1.7, HL + 1), camLook = new T.Vector3(0, 0.6, -8), tmpV = new T.Vector3(), tmpL = new T.Vector3();
    let bob = 0, camMode = 'fp', camTrans = 0, fovNow = 48;
    function updateCamera(dt, me, ballP, moving, opts) {
      const mode = opts.cam || cfg.cam;
      if (mode !== camMode) { camMode = mode; camTrans = 1.3; applyFirstPersonBody(); }
      camTrans = Math.max(0, camTrans - dt);
      let p, l, fov;
      if (mode === 'fp') {
        bob += dt * (moving > 0.5 ? 9 : 0);
        const by = moving > 0.5 ? Math.sin(bob) * 0.025 : 0;
        p = tmpV.set(me[0], 1.68 + by, me[1] + 0.25);
        if (ballP && ballP.show) l = tmpL.set(ballP.b[0] * 0.35 + me[0] * 0.65, Math.min(1.6, 0.45 + ballP.b[1] * 0.25), -9);
        else l = tmpL.set(me[0] * 0.5, 0.45, -9);
        const f = opts.focus;
        if (f && f.w > 0) {
          // look down toward where an incoming ball will bounce near her feet
          const fz = Math.min(f.z, me[1] + 0.25 - 3.4), w = f.w * 0.85;
          l.set(l.x + (f.x - l.x) * w, l.y + (0.12 - l.y) * w, l.z + (fz - l.z) * w);
        }
        fov = 48;
      } else if (mode === 'behind') { p = tmpV.set(me[0] * 0.75, 3.1, me[1] + 4.6); l = tmpL.set(me[0] * 0.25, 0.6, -5); fov = 44; }
      else if (mode === 'drone') { p = tmpV.set(0, 9.8, HL + 10.2); l = tmpL.set(0, 0, HL * 0.5); fov = 46; }
      else { p = tmpV.set(0, 12.5, HL + 14); l = tmpL.set(0, 0, -1.2); fov = 38; }
      const fast = mode === 'fp' && camTrans <= 0;
      const k = opts.snap ? 1 : 1 - Math.exp(-dt * (fast ? 10 : 3.2));
      camPos.lerp(p, k); camLook.lerp(l, opts.snap ? 1 : 1 - Math.exp(-dt * (fast ? 6 : 3.2)));
      camera.position.copy(camPos); camera.lookAt(camLook);
      fovNow += (fov - fovNow) * Math.min(1, k * 1.5);
      camera.fov = fovNow; camera.updateProjectionMatrix();
    }

    // ---------- highlighted court zones for choosing a position ----------
    const zones = new Map();
    const zoneTex = canvasTex(256, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      const r = 36; c.beginPath(); c.moveTo(r + 8, 8); c.arcTo(w - 8, 8, w - 8, h - 8, r); c.arcTo(w - 8, h - 8, 8, h - 8, r); c.arcTo(8, h - 8, 8, 8, r); c.arcTo(8, 8, w - 8, 8, r); c.closePath();
      c.fillStyle = 'rgba(255,255,255,0.38)'; c.fill(); c.lineWidth = 12; c.strokeStyle = 'rgba(255,255,255,1)'; c.stroke();
    }, false);
    const ZC = { idle: '#ffd400', ok: '#3fdc7e', no: '#ff6060', dim: '#9aa4b2' };
    function setZones(list) {
      clearZones();
      list.forEach(z => {
        const m = new T.Mesh(new T.PlaneGeometry(z.w, z.d), new T.MeshBasicMaterial({ map: zoneTex, color: new T.Color(ZC.idle), transparent: true, opacity: 0.9, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set(z.x, 0.012, z.z); m.renderOrder = 2; scene.add(m);
        zones.set(z.id, { m, z, state: 'idle' });
      });
    }
    function zoneState(id, st) { const z = zones.get(id); if (z) { z.state = st; z.m.material.color.set(ZC[st] || ZC.idle); } }
    function clearZones() { zones.forEach(z => { scene.remove(z.m); z.m.geometry.dispose(); z.m.material.dispose(); }); zones.clear(); }
    const projV = new T.Vector3();
    function zoneScreen(id) {
      const z = zones.get(id); if (!z) return null;
      projV.set(z.z.x, 0.05, z.z.z).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (projV.x + 1) / 2 * r.width, y: r.top + (1 - projV.y) / 2 * r.height, on: projV.z < 1 };
    }
    function pulseZones(t) { zones.forEach(z => { if (z.state === 'idle') z.m.material.opacity = 0.65 + 0.3 * Math.sin(t * 4); else z.m.material.opacity = 0.95; }); }

    // ---------- animation of figures ----------
    function swing(i, kind) {
      const p = players[i]; if (!p) return;
      p.swing = { kind: kind || 'fh', t: 0 };
      if (i === 0) fpSwing = { kind: kind || 'fh', t: 0 };
    }
    function posePlayer(p, pos, speed, dt, faceX) {
      p.group.position.set(pos[0], 0, pos[1]);
      const face = p.team === 0 ? Math.PI : 0;
      p.group.rotation.y = face + (faceX || 0);
      p.phase += dt * speed * 3.2;
      const run = Math.min(1, speed / 3);
      p.legs.forEach((l, j) => { const s = Math.sin(p.phase + j * Math.PI); l.th.rotation.x = s * 0.75 * run - 0.15; l.kn.rotation.x = Math.max(0, -s) * 0.9 * run + 0.25; });
      p.hips.position.y = p.hipY * 0.97 - Math.abs(Math.sin(p.phase)) * 0.04 * run;
      p.torso.rotation.x = 0.12 + 0.12 * run;
      // arms: idle ready position, racket arm in front
      const L = p.arms[0], Rt = p.arms[1];
      L.sh.rotation.set(-0.5 - Math.sin(p.phase) * 0.5 * run, 0, 0.25); L.el.rotation.set(-0.9, 0, 0);
      Rt.sh.rotation.set(-0.7, 0, -0.2); Rt.el.rotation.set(-1.0, 0, 0);
      p.torso.rotation.y = 0;
      if (p.swing) {
        p.swing.t += dt;
        const u = Math.min(1, p.swing.t / (p.swing.kind === 'serve' ? 0.6 : 0.45)), e = Math.sin(u * Math.PI);
        if (p.swing.kind === 'serve') { Rt.sh.rotation.set(-2.9 + u * 3.4, 0, -0.2); Rt.el.rotation.set(-1.2 * (1 - u), 0, 0); L.sh.rotation.set(-2.6 * (1 - u), 0, 0.2); p.torso.rotation.x = -0.15 + 0.5 * u; }
        else if (p.swing.kind === 'bh') { p.torso.rotation.y = 0.9 - 1.6 * u; Rt.sh.rotation.set(-1.2, 0, -0.2 + (1.4 - 2.6 * u)); L.sh.rotation.set(-1.2, 0, 0.6 - 1.2 * u); }
        else if (p.swing.kind === 'volley') { Rt.sh.rotation.set(-1.4 + 0.4 * e, 0, -0.6 + 0.5 * e); Rt.el.rotation.set(-0.6, 0, 0); }
        else { p.torso.rotation.y = -0.9 + 1.7 * u; Rt.sh.rotation.set(-1.0 - 0.3 * e, 0, -1.4 + 2.6 * u); Rt.el.rotation.set(-0.4, 0, 0); }
        if (u >= 1) p.swing = null;
      }
    }
    function animateFpRacket(dt, moving) {
      const b = moving > 0.5 ? Math.sin(bob) * 0.02 : 0;
      fpRacket.position.set(fpRest.pos.x, fpRest.pos.y + b, fpRest.pos.z);
      fpRacket.rotation.copy(fpRest.rot);
      if (fpSwing) {
        fpSwing.t += dt;
        const dur = fpSwing.kind === 'serve' ? 0.55 : 0.42, u = Math.min(1, fpSwing.t / dur), e = Math.sin(u * Math.PI);
        if (fpSwing.kind === 'serve') { fpRacket.position.set(0.3 - 0.35 * u, -0.2 + 0.5 * e - 0.35 * u, -0.95); fpRacket.rotation.set(-0.3 - 2.0 * u, -0.3, -0.4); }
        else if (fpSwing.kind === 'bh') { fpRacket.position.set(-0.6 + 1.1 * u, -0.42 + 0.14 * e, -0.95 - 0.15 * e); fpRacket.rotation.set(-0.9, 0.5 - 1.2 * u, 0.9 - 1.6 * u); }
        else if (fpSwing.kind === 'volley') { fpRacket.position.set(0.3, -0.32 + 0.06 * e, -0.9 - 0.18 * e); fpRacket.rotation.set(-0.35, -0.3, -0.35); }
        else { fpRacket.position.set(0.7 - 1.1 * u, -0.45 + 0.16 * e, -0.95 - 0.2 * e); fpRacket.rotation.set(-0.95 + 0.4 * e, -0.9 + 1.6 * u, -1.0 + 1.4 * u); }
        if (u >= 1) fpSwing = null;
      }
    }

    // ---------- public ----------
    let lastBall = null;
    function setConfig(c) {
      const prev = Object.assign({}, cfg);
      Object.assign(cfg, c);
      const lowChanged = prev.quality !== cfg.quality;
      renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, cfg.quality === 'low' ? 1 : 2));
      renderer.shadowMap.enabled = cfg.quality !== 'low';
      sun.castShadow = cfg.quality !== 'low';
      if (lowChanged) scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
      if (!courtGroup || prev.surface !== cfg.surface || prev.doubles !== cfg.doubles) { buildCourt(); clearMarks(); }
      if (!stadium || prev.surface !== cfg.surface || lowChanged) buildStadium();
      if (!sky || prev.surface !== cfg.surface) buildEnv();
      if (!players.length || prev.doubles !== cfg.doubles) buildPlayers();
      if (prev.racket !== cfg.racket) { fpR.userData.frameMat.color.copy(lin(cfg.racket)); if (players[0] && players[0].racket) players[0].racket.userData.frameMat.color.set(cfg.racket); buildPlayers(); }
      applyFirstPersonBody();
      resize();
    }
    function resize() {
      const w = canvas.clientWidth || root.innerWidth, h = canvas.clientHeight || root.innerHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    // frame: { b:[x,y,z], show, p:[[x,z]...], m:[speed...] }
    function update(frame, dt, opts) {
      opts = opts || {};
      if (frame) {
        for (let i = 0; i < players.length; i++) {
          const p = players[i], pos = frame.p[i] || [0, 0];
          const toward = frame.show ? Math.atan2(frame.b[0] - pos[0], Math.abs(frame.b[2] - pos[1]) + 3) * 0.6 : 0;
          posePlayer(p, pos, frame.m ? frame.m[i] || 0 : 0, dt, p.team === 0 ? -toward : toward);
        }
        ball.visible = !!frame.show;
        if (frame.show) {
          ball.position.set(frame.b[0], frame.b[1], frame.b[2]);
          const d = camera.position.distanceTo(ball.position);
          const s = (camMode === 'tv' || camMode === 'drone') ? Math.max(1.6, d / 9) : Math.max(1.35, Math.min(3.2, d / 6.5));
          ball.scale.setScalar(s);
          if (lastBall) { const vx = frame.b[0] - lastBall[0], vz = frame.b[2] - lastBall[2]; ball.rotation.x += vz * 18; ball.rotation.z -= vx * 18; }
          lastBall = frame.b.slice();
          trailPos.unshift(frame.b.slice()); if (trailPos.length > 16) trailPos.pop();
          trail.forEach((m, i) => { const q = trailPos[(i + 1) * 2]; if (!q || opts.noTrail || d < 4) { m.visible = false; return; } m.visible = true; m.position.set(q[0], q[1], q[2]); m.scale.setScalar(s * (1 - i * 0.09)); m.material.opacity = 0.3 * (1 - i / trail.length); });
          blob.visible = true; blob.position.set(frame.b[0], 0.006, frame.b[2]);
          const hh = Math.max(0, frame.b[1]); blob.scale.setScalar(s * (1 + hh * 0.6)); blob.material.opacity = Math.max(0.15, 0.9 - hh * 0.25);
        } else { trail.forEach(m => { m.visible = false; }); blob.visible = false; trailPos.length = 0; lastBall = null; }
        updateCamera(dt, frame.p[0], frame, frame.m ? frame.m[0] : 0, opts);
        animateFpRacket(dt, frame.m ? frame.m[0] : 0);
      }
      animateCrowd(dt);
      pulseZones(performance.now() / 1000);
      if (!opts.noRender) renderer.render(scene, camera);
    }
    function cheer(level, dur) { crowd.level = level; crowd.anim = dur || 2.2; }

    return { setConfig, resize, update, swing, markBounce, clearMarks, cheer, setZones, zoneState, clearZones, zoneScreen, renderer, scene, camera, cfg };
  }

  root.World = { create };
})(typeof self !== 'undefined' ? self : this);
