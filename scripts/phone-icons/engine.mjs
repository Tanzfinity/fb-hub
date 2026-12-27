/**
 * A small geometry-to-SVG engine for the phone's 3D symbols (scripts/phone-icons/icons.mjs).
 * Solids (flat outlines with thickness, turned shapes, tubes) are lit once, here, and come out as
 * shaded SVG polygons and gradient-filled faces, so every symbol shares one metal, light and angle.
 * No packages and no network. To make the files: node scripts/phone-icons/render.mjs
 */
const { sin, cos, PI, hypot, max, min, exp, abs, round, ceil } = Math;
const D = PI / 180,
  cl = (x, a = 0, b = 1) => max(a, min(b, x)),
  lerp = (a, b, t) => a + (b - a) * t,
  ss = (a, b, x) => {
    x = cl((x - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)),
  hex = (c) => "#" + c.map((v) => cl(round(v), 0, 255).toString(16).padStart(2, "0")).join("");
const rot = ([x, y, z], rx, ry, rz) => {
  let c = cos(rz * D),
    s = sin(rz * D);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = cos(rx * D);
  s = sin(rx * D);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = cos(ry * D);
  s = sin(ry * D);
  [x, z] = [x * c + z * s, -x * s + z * c];
  return [x, y, z];
};
// Silver, relit with Sunrise: peach #f2b79a/#ffd3b6/#ffe4d1, mauve #d8bfd8/#f3e6f3, plum #7b3f66/#63304f/#b0668f, bronze #8a5a48.
let ramps, hardR;
const theme = (t) => {
  const lt = t === "light";
  ramps = {
    silver: lt
      ? [
          [62, 54, 62],
          [172, 164, 172],
          [253, 250, 253],
        ]
      : [
          [50, 44, 52],
          [170, 163, 171],
          [255, 253, 255],
        ],
    violet: lt
      ? [
          [63, 36, 52],
          [142, 82, 120],
          [216, 191, 216],
        ]
      : [
          [74, 38, 62],
          [176, 102, 143],
          [243, 214, 236],
        ],
    amber: [
      [138, 90, 72],
      [242, 183, 154],
      [255, 232, 216],
    ],
    gold: lt
      ? [
          [112, 66, 50],
          [222, 150, 120],
          [255, 222, 202],
        ]
      : [
          [126, 78, 60],
          [238, 172, 142],
          [255, 232, 216],
        ],
    mauve: lt
      ? [
          [80, 52, 74],
          [178, 150, 178],
          [243, 230, 243],
        ]
      : [
          [88, 60, 84],
          [190, 164, 190],
          [248, 238, 248],
        ],
    plum: [
      [63, 28, 50],
      [123, 63, 102],
      [230, 169, 206],
    ],
    dark: [
      [36, 20, 30],
      [70, 46, 62],
      [190, 160, 178],
    ],
  };
  hardR = {
    silver: [
      [44, 36, 44],
      [160, 152, 160],
      [255, 255, 255],
    ],
    violet: [
      [63, 28, 50],
      [123, 63, 102],
      [230, 190, 216],
    ],
    amber: [
      [112, 62, 46],
      [232, 160, 128],
      [255, 228, 209],
    ],
    gold: [
      [112, 62, 46],
      [232, 160, 128],
      [255, 232, 216],
    ],
    mauve: [
      [72, 44, 66],
      [176, 142, 174],
      [250, 240, 250],
    ],
    plum: [
      [50, 22, 40],
      [123, 63, 102],
      [230, 169, 206],
    ],
    dark: [
      [30, 17, 25],
      [63, 36, 52],
      [176, 150, 166],
    ],
  };
};
theme("light");
const ramp = (r, L) => (L < 0.5 ? mix(r[0], r[1], L * 2) : mix(r[1], r[2], L * 2 - 1));
const g2 = (p, c, w) => exp(-((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2) / (w * w));
let uid = 0;
class Icon {
  constructor(o = {}) {
    this.v = [o.rx ?? 22, o.ry ?? -28];
    this.hard = o.hard;
    this.R = o.hard ? hardR : ramps;
    this.vio = o.vio ?? [0.8, 0.45, 0.62, 1];
    this.amb = o.amb ?? [0.45, -0.9, 0.6, 0.9];
    this.amb2 = o.amb2 ?? [-0.95, -0.35, 0.45, 0.7];
    this.out = [];
    this.defs = [];
    this.S = o.scale ?? 1;
    this.c = o.at ?? [0, 0];
    this.id = "i" + uid++;
    this.b = [1e9, 1e9, -1e9, -1e9];
  }
  see(p) {
    const b = this.b;
    b[0] = min(b[0], p[0]);
    b[1] = min(b[1], -p[1]);
    b[2] = max(b[2], p[0]);
    b[3] = max(b[3], -p[1]);
  }
  xf(o) {
    const [vx, vy] = this.v,
      t = o.t ?? [0, 0, 0];
    const n = (v) => rot(rot(v, o.rx ?? 0, o.ry ?? 0, o.rz ?? 0), 0, vy, 0),
      w = (v) => rot(n(v), vx, 0, 0);
    const T = rot(rot(t, 0, vy, 0), vx, 0, 0);
    return {
      n: w,
      p: (v) => {
        const q = w(v);
        return [
          (q[0] + T[0]) * this.S + this.c[0],
          (q[1] + T[1]) * this.S + this.c[1],
          (q[2] + T[2]) * this.S,
        ];
      },
    };
  }
  L(n) {
    const rx = 2 * n[2] * n[0],
      ry = 2 * n[2] * n[1];
    if (this.hard)
      return cl(
        0.42 +
          0.3 * ry +
          0.75 * exp(-((rx + 0.45) ** 2) / 0.05 - (ry - 0.35) ** 2 / 0.5) -
          0.35 * exp(-((ry + 0.45) ** 2) / 0.05) +
          0.35 * exp(-((rx - 0.8) ** 2) / 0.03) +
          0.25 * ss(0.5, 0.9, ry),
      );
    return cl(
      0.56 +
        0.2 * ry +
        0.36 * exp(-((rx + 0.4) ** 2) / 0.1 - (ry - 0.35) ** 2 / 0.6) -
        0.3 * exp(-((rx + 0.02) ** 2) / 0.05 - (ry + 0.35) ** 2 / 0.3) -
        0.2 * exp(-((rx - 0.45) ** 2) / 0.04) +
        0.26 * exp(-((rx - 0.85) ** 2) / 0.03) +
        0.16 * ss(0.45, 0.85, ry),
    );
  }
  wt(n, q) {
    const p = [q[0] / 50, q[1] / 50],
      v = this.vio,
      a = this.amb,
      b = this.amb2;
    return [
      cl(v[3] * (0.95 * g2(p, v, v[2]) + 0.55 * max(0, n[0]) * ss(-0.4, 0.6, p[0]) - 0.12)),
      cl(a[3] * (0.95 * g2(p, a, a[2]) - 0.08) + b[3] * 0.8 * g2(p, b, b[2]) + 0.1 * max(0, -n[1])),
    ];
  }
  col(n, q, m = {}) {
    let L = cl(this.L(n) * (m.gain ?? 1) + (m.lift ?? 0));
    if (m.ao) L *= m.ao(q);
    if (m.k_) L = cl(L * m.k_);
    const t = m.tone ?? "silver";
    let c = ramp(this.R[t], L);
    if (t === "silver" || t === "dark") {
      const [k, a] = this.wt(n, q),
        f = m.tint ?? 1;
      c = mix(c, ramp(this.R.amber, cl(L + 0.05)), cl(a * f));
      c = mix(c, ramp(this.R.violet, L), cl(k * f) * (t == "dark" ? 0.6 : 0.92));
    }
    return c;
  }
  poly(F) {
    F.sort((a, b) => a.z - b.z);
    let s = "",
      last = "";
    const f = (x) => +x.toFixed(2);
    for (const q of F) {
      q.p.forEach((p) => this.see(p));
      const d = "M" + q.p.map((p) => f(p[0]) + " " + f(-p[1])).join("L") + "Z";
      if (q.c === last) s += d;
      else {
        if (last) s += '"/>';
        s += `<path fill="${q.c}" stroke="${q.c}" d="${d}`;
        last = q.c;
      }
    }
    if (last) s += '"/>';
    this.out.push(`<g stroke-width=".75" stroke-linejoin="round">${s}</g>`);
  }
  quad(F, x, P, n, m) {
    const N = x.n(n);
    if (N[2] <= 0.003) return;
    const p = P.map(x.p);
    const c = [0, 1, 2].map((k) => p.reduce((s, v) => s + v[k], 0) / p.length);
    F.push({ p, z: c[2], c: hex(this.col(N, [c[0] - this.c[0], c[1] - this.c[1]], m)) });
  }
  // rounded solid from a flat outline (outer anticlockwise, holes clockwise)
  extrude(rings, d, b, o = {}) {
    if (typeof rings[0][0] === "number") rings = [rings];
    const x = this.xf(o),
      F = [],
      K = o.k ?? 7,
      h = d / 2;
    const caps = [];
    for (const r0 of rings) {
      let r = [];
      const st = o.seg ?? 1.8;
      r0.forEach((p, i) => {
        const q = r0[(i + 1) % r0.length],
          l = hypot(q[0] - p[0], q[1] - p[1]);
        if (l < 1e-6) return;
        const k = max(1, ceil(l / st));
        for (let j = 0; j < k; j++) r.push([lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]);
      });
      const n = r.length,
        en = r.map((p, i) => {
          const q = r[(i + 1) % n],
            l = hypot(q[0] - p[0], q[1] - p[1]);
          return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
        });
      const vn = r.map((_, i) => {
        const a = en[(i + n - 1) % n],
          c = en[i];
        let s = [a[0] + c[0], a[1] + c[1]];
        const l = hypot(...s) || 1;
        return [(s[0] / l) * min(1.6, 2 / l), (s[1] / l) * min(1.6, 2 / l)];
      });
      const ring = [];
      for (let k = 0; k <= K; k++) {
        const a = (k / K) * 90 * D;
        ring.push([b * (1 - sin(a)), h - b * (1 - cos(a)), 0]);
      }
      const lv = ring.concat(ring.map(([i, z]) => [i, -z]).reverse()); // inset,z
      for (let k = 0; k < lv.length - 1; k++) {
        const A = lv[k],
          B = lv[k + 1];
        if (abs(A[1] - B[1]) < 1e-6 && abs(A[0] - B[0]) < 1e-6) continue;
        const dz = A[1] - B[1],
          di = A[0] - B[0];
        const l = hypot(dz, di) || 1;
        const nr = dz / l,
          nz = di / l;
        const zN = nz;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const P = (I, L) => [r[I][0] - vn[I][0] * L[0], r[I][1] - vn[I][1] * L[0], L[1]];
          this.quad(
            F,
            x,
            [P(i, A), P(j, A), P(j, B), P(i, B)],
            [en[i][0] * nr, en[i][1] * nr, zN],
            {
              ...o,
              ...(o.side ?? {}),
              lift: ((o.side ?? o).lift ?? 0) + (k < K || k >= lv.length - 1 - K ? 0.1 : 0),
            },
          );
        }
      }
      caps.push(r.map((p, i) => [p[0] - vn[i][0] * b, p[1] - vn[i][1] * b]));
    }
    this.poly(F);
    const N = x.n([0, 0, 1]);
    const s = N[2] >= 0 ? 1 : -1;
    const NN = N.map((v) => v * s);
    const P = caps.map((c) => c.map((p) => x.p([p[0], p[1], s * h])));
    this.cap(P, NN, o);
    return (this.face = (z, svg) => {
      const O = x.p([0, 0, z ?? h]),
        X = x.p([1, 0, z ?? h]),
        Y = x.p([0, -1, z ?? h]);
      const f = (v) => +v.toFixed(4);
      this.out.push(
        `<g transform="matrix(${f(X[0] - O[0])} ${f(O[1] - X[1])} ${f(Y[0] - O[0])} ${f(O[1] - Y[1])} ${f(O[0])} ${f(-O[1])})">${svg}</g>`,
      );
      return this;
    });
  }
  cap(P, N, o = {}) {
    P[0].forEach((p) => this.see(p));
    const f = (x) => +x.toFixed(2),
      d = P.map((c) => "M" + c.map((p) => f(p[0]) + " " + f(-p[1])).join("L") + "Z").join("");
    const xs = P[0].map((p) => p[0]),
      ys = P[0].map((p) => -p[1]);
    const x0 = min(...xs),
      x1 = max(...xs),
      y0 = min(...ys),
      y1 = max(...ys);
    const L = cl(this.L(N) * (o.gain ?? 1) + (o.lift ?? 0)),
      t = o.tone ?? "silver",
      R = this.R[t],
      k = o.sheen ?? (this.hard ? 0.26 : 0.2);
    const id = this.id + "g" + this.defs.length;
    this.defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}"><stop offset="0" stop-color="${hex(ramp(R, cl(L + k * 0.6)))}"/><stop offset=".32" stop-color="${hex(ramp(R, cl(L + k)))}"/><stop offset=".62" stop-color="${hex(ramp(R, cl(L - k * 0.55)))}"/><stop offset="1" stop-color="${hex(ramp(R, cl(L - k * 0.1)))}"/></linearGradient>`,
    );
    let s = `<path fill-rule="evenodd" fill="url(#${id})" d="${d}"/>`;
    if (t === "silver" || t === "dark")
      for (const [q, rr, m] of [
        [this.amb, "amber", 1],
        [this.amb2, "amber", 0.75],
        [this.vio, "violet", 1],
      ]) {
        const i = this.id + "g" + this.defs.length,
          c = hex(ramp(this.R[rr], cl(L + (rr == "amber" ? 0.08 : 0.0)))),
          op = cl(q[3] * m * (o.tint ?? 1));
        this.defs.push(
          `<radialGradient id="${i}" gradientUnits="userSpaceOnUse" cx="${f(q[0] * 50 + this.c[0])}" cy="${f(-q[1] * 50 - this.c[1])}" r="${f(q[2] * 82)}"><stop offset="0" stop-color="${c}" stop-opacity="${f(op)}"/><stop offset=".45" stop-color="${c}" stop-opacity="${f(op * 0.55)}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`,
        );
        s += `<path fill-rule="evenodd" fill="url(#${i})" d="${d}"/>`;
      }
    this.out.push(s);
  }
  // turned solid round the local y axis: profile [r,y] from bottom to top
  lathe(pr, o = {}) {
    const x = this.xf(o),
      F = [],
      n = (o.n ?? 64) * 2;
    const [a0, a1] = o.arc ?? [0, 360];
    for (let k = 0; k < pr.length - 1; k++) {
      const A = pr[k],
        B = pr[k + 1],
        l = hypot(B[0] - A[0], B[1] - A[1]);
      if (l < 1e-6) continue;
      const nr = (B[1] - A[1]) / l,
        ny = -(B[0] - A[0]) / l;
      for (let i = 0; i < n; i++) {
        const u = (a0 + ((a1 - a0) * i) / n) * D,
          v = (a0 + ((a1 - a0) * (i + 1)) / n) * D,
          m = (u + v) / 2;
        const P = (r, a, y) => [r * cos(a) * (o.sx ?? 1), y, r * sin(a) * (o.sz ?? 1)];
        let nn = [(nr * cos(m)) / (o.sx ?? 1), ny, (nr * sin(m)) / (o.sz ?? 1)];
        const q = hypot(...nn);
        nn = nn.map((v) => (v / q) * (o.flip ? -1 : 1));
        this.quad(
          F,
          x,
          [P(A[0], u, A[1]), P(A[0], v, A[1]), P(B[0], v, B[1]), P(B[0], u, B[1])],
          nn,
          o.reed && abs(ny) < 0.3 ? { ...o, k_: (i >> 1) % 2 ? 0.8 : 1.06 } : o,
        );
      }
    }
    this.poly(F);
    return this;
  }
  ball(r, o = {}) {
    const h = o.h ?? r,
      pr = [];
    for (let i = 0; i <= 60; i++) {
      const a = (-90 + (180 * i) / 60) * D;
      pr.push([r * cos(a), h * sin(a)]);
    }
    return this.lathe(pr, o);
  }
  disc(r, h, o = {}) {
    const b = o.b ?? min(h / 3, 1.6),
      pr = [];
    for (let i = 0; i <= 4; i++) {
      const a = (-90 + (90 * i) / 4) * D;
      pr.push([r - b + b * cos(a), -h / 2 + b + b * sin(a)]);
    }
    for (let i = 0; i <= 4; i++) {
      const a = ((90 * i) / 4) * D;
      pr.push([r - b + b * cos(a), h / 2 - b + b * sin(a)]);
    }
    this.lathe(pr, o);
    const x = this.xf(o),
      s = x.n([0, 1, 0])[2] >= 0 ? 1 : -1,
      c = [];
    for (let i = 0; i < 72; i++) {
      const a = i * 5 * D;
      c.push(x.p([(r - b) * cos(a), (s * h) / 2, (r - b) * sin(a)]));
    }
    this.cap([c], x.n([0, s, 0]), o);
    return (this.face = (y, svg) => {
      const O = x.p([0, y ?? h / 2, 0]),
        X = x.p([1, y ?? h / 2, 0]),
        Y = x.p([0, y ?? h / 2, 1]);
      this.out.push(
        `<g transform="matrix(${X[0] - O[0]} ${O[1] - X[1]} ${Y[0] - O[0]} ${O[1] - Y[1]} ${O[0]} ${-O[1]})">${svg}</g>`,
      );
      return this;
    });
  }
  tube(pts, r, o = {}) {
    const x = this.xf(o),
      F = [],
      n = o.n ?? 28;
    const sub = (a, b) => a.map((v, i) => v - b[i]),
      nm = (a) => {
        const l = hypot(...a) || 1;
        return a.map((v) => v / l);
      },
      cr = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
    const fr = pts.map((p, i) => {
      const t = nm(sub(pts[min(i + 1, pts.length - 1)], pts[max(i - 1, 0)]));
      let u = cr(t, abs(t[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]);
      u = nm(u);
      return [u, cr(t, u)];
    });
    const rr = (i) => (typeof r === "function" ? r(i / (pts.length - 1)) : r);
    const N = (i, a) => fr[i][0].map((v, k) => v * cos(a) + fr[i][1][k] * sin(a)),
      P = (i, a) => N(i, a).map((v, k) => pts[i][k] + v * rr(i));
    for (let i = 0; i < pts.length - 1; i++)
      for (let j = 0; j < n; j++) {
        const a = (j / n) * 2 * PI,
          b = ((j + 1) / n) * 2 * PI;
        this.quad(F, x, [P(i, a), P(i, b), P(i + 1, b), P(i + 1, a)], N(i, (a + b) / 2), o);
      }
    if (o.ends !== false)
      for (const e of [0, pts.length - 1])
        for (let u = 0; u < 6; u++)
          for (let v = 0; v < 10; v++) {
            const S = (a, b) => [cos(a) * cos(b), sin(a), cos(a) * sin(b)],
              q = (a, b) => S(a, b).map((k, z) => pts[e][z] + k * rr(e));
            const a = (-90 + u * 30) * D,
              a2 = a + 30 * D,
              b = v * 36 * D,
              b2 = b + 36 * D;
            this.quad(
              F,
              x,
              [q(a, b), q(a, b2), q(a2, b2), q(a2, b)],
              S((a + a2) / 2, (b + b2) / 2),
              o,
            );
          }
    this.poly(F);
    return this;
  }
  shadow(cx, cy, rx, ry, op = 0.5) {
    const i = this.id + "g" + this.defs.length;
    this.defs.push(
      `<radialGradient id="${i}"><stop offset="0" stop-color="#000" stop-opacity="${op}"/><stop offset=".55" stop-color="#000" stop-opacity="${op * 0.6}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`,
    );
    this.out.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${i})"/>`);
    return this;
  }
  add(ic) {
    this.see([ic.b[0], -ic.b[1]]);
    this.see([ic.b[2], -ic.b[3]]);
    this.defs.push(...ic.defs);
    this.out.push(...ic.out);
    return this;
  }
  fit(w, maxW = 1) {
    const b = this.b,
      W = b[2] - b[0],
      H = b[3] - b[1],
      s = max(W / maxW, H) + 1;
    return this.svg(w, `${(b[0] + b[2]) / 2 - s / 2} ${(b[1] + b[3]) / 2 - s / 2} ${s} ${s}`);
  }
  svg(w = 48, vb = "-50 -50 100 100", cls = "") {
    return `<svg class="${cls}" width="${w}" height="${w}" viewBox="${vb}" aria-hidden="true"><defs>${this.defs.join("")}</defs>${this.out.join("")}</svg>`;
  }
}
const arc = (cx, cy, r, a0, a1, n = 14, ry = r) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / n) * D;
    return [cx + r * cos(a), cy + ry * sin(a)];
  });
const rr = (w, h, r, cx = 0, cy = 0) => {
  const x = w / 2,
    y = h / 2;
  return [
    ...arc(cx + x - r, cy - y + r, r, -90, 0),
    ...arc(cx + x - r, cy + y - r, r, 0, 90),
    ...arc(cx - x + r, cy + y - r, r, 90, 180),
    ...arc(cx - x + r, cy - y + r, r, 180, 270),
  ];
};
const circ = (cx, cy, r, n = 64) => arc(cx, cy, r, 0, 360, n).slice(0, -1),
  hole = (p) => [...p].reverse();
const bez = (P, n = 14) => {
  let o = [];
  for (const [a, b, c, d] of P)
    for (let i = 0; i < n; i++) {
      const t = i / n,
        u = 1 - t;
      o.push(
        [0, 1].map(
          (k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k],
        ),
      );
    }
  return o;
};
// round the corners of a polygon
const soft = (P, r) =>
  P.flatMap((p, i) => {
    const n = P.length,
      a = P[(i + n - 1) % n],
      b = P[(i + 1) % n],
      R = p[2] ?? r;
    const u = [a[0] - p[0], a[1] - p[1]],
      v = [b[0] - p[0], b[1] - p[1]],
      lu = hypot(...u),
      lv = hypot(...v),
      k = min(R, lu / 2, lv / 2),
      A = [p[0] + (u[0] / lu) * k, p[1] + (u[1] / lu) * k],
      B = [p[0] + (v[0] / lv) * k, p[1] + (v[1] / lv) * k];
    return Array.from({ length: 7 }, (_, j) => {
      const t = j / 6,
        s = 1 - t;
      return [0, 1].map((q) => s * s * A[q] + 2 * s * t * p[q] + t * t * B[q]);
    });
  });
export { theme, Icon, arc, rr, circ, hole, bez, soft, D };
