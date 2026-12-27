/**
 * The phone's 3D symbols, one drawing function per key (owner approved the look, 27/12/2026).
 * Units run about -45 to 45 with y up; parts are painted in the order written, back to front.
 * Tones: G rose gold, V mauve silver, PL plum, DK dark plum; none is plain silver. Only Sunrise
 * colours, and no yellow. The engine lights them. To make the files:
 * node scripts/phone-icons/render.mjs
 */
import { Icon, arc, rr, circ, hole, bez, soft, D } from "./engine.mjs";
const G = { tone: "gold" },
  V = { tone: "mauve" },
  PL = { tone: "plum" },
  DK = { tone: "dark" };
const I = (o, f) => {
  return (hard, x = {}) => {
    const i = new Icon({ ...o, ...(hard ? { hard: true } : {}), ...x });
    f(i);
    return i;
  };
};
const ln = (x1, y1, x2, y2, w = 1.6, c = "#4a3642") =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#fff" stroke-opacity=".75" stroke-width="${w}" stroke-linecap="round" transform="translate(.5 .7)"/><path d="M${x1} ${y1}L${x2} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const ring = (r) =>
  `<circle r="${r}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1" transform="translate(.4 .6)"/><circle r="${r}" fill="none" stroke="#6c5663" stroke-opacity=".75" stroke-width=".8"/>`;
const tick = (s = 1) =>
  soft(
    [
      [-9 * s, 0],
      [-6 * s, 3.4 * s],
      [-2.4 * s, -0.4 * s],
      [7 * s, 9 * s],
      [10 * s, 5.8 * s],
      [-2.4 * s, -7.2 * s],
    ].reverse(),
    1.1 * s,
  );
const dome = (R, H, n = 60) =>
  Array.from({ length: n + 1 }, (_, i) => [
    R * Math.cos((i / n) * 90 * D),
    H * Math.sin((i / n) * 90 * D),
  ]);
const P = {};
P.operations = I({ rx: 12, ry: -28 }, (i) => {
  i.extrude(rr(56, 74, 8), 9, 2.4, { t: [0, -3, 0], gain: 0.86 });
  i.extrude(rr(47, 62, 4), 1.6, 0.6, { t: [0, -6, 5], lift: 0.12 });
  i.face(4.6, [-1, 0, 1].map((k) => ln(-2, k * 16 + 4, 17, k * 16 + 4, 3)).join(""));
  for (const k of [-1, 0, 1])
    i.extrude(rr(10, 10, 2.5), 4, 1.2, { ...G, t: [-15, -7 - k * 16, 5.5] });
  i.extrude(rr(30, 11, 4), 8, 2, { ...G, t: [0, 33, 4] });
  i.extrude([circ(0, 0, 7.5), hole(circ(0, 0, 3.4, 30))], 6, 1.6, { ...G, t: [0, 40, 4] });
});
P.fnb = I({ rx: 20, ry: -20 }, (i) => {
  i.disc(45, 5, { t: [0, -25, 0], b: 2 });
  i.disc(37, 3, { t: [0, -21.5, 0], lift: -0.12 });
  i.lathe(
    [
      [34.5, -20],
      [36, -19],
      [36, -16.5],
      [34, -15.5],
    ],
    { ...G },
  );
  i.lathe(
    dome(34, 40).map(([r, y]) => [r, y - 15.5]),
    { n: 80 },
  );
  i.lathe(
    [
      [33.4, -8.4],
      [34, -7.6],
      [33.2, -6.8],
    ],
    { gain: 0.8 },
  );
  i.lathe(
    [
      [8, 23.4],
      [8, 24.6],
      [6, 25.4],
    ],
    {},
  );
  i.lathe(
    [
      [4, 24],
      [3, 26],
      [3, 28],
    ],
    G,
  );
  i.ball(6.2, { ...G, t: [0, 32.5, 0] });
});
P.events = I({ rx: 14, ry: 26 }, (i) => {
  i.extrude(rr(68, 62, 9), 12, 2.6, { t: [0, -4, 0] });
  i.extrude([...rr(68, 20, 8)], 13, 2.6, { t: [0, 18, 0.6], lift: -0.16 });
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++) {
      const g = r == 1 && c == 2;
      i.extrude(rr(9, 8, 2), 3.4, 1, {
        ...(g ? G : { lift: 0.18 }),
        t: [-22.5 + c * 15, -1 - r * 11.5, 7],
      });
    }
  for (const x of [-18, 18])
    i.tube(
      arc(0, 0, 7.5, -60, 240, 22).map(([a, b]) => [x, 28 + b, 1.5 + a]),
      2.5,
      G,
    );
});
P.rooms = I({ rx: 26, ry: -38, vio: [0.75, 0.5, 0.6, 1] }, (i) => {
  for (const [x, z] of [
    [-22, -34],
    [22, -34],
  ])
    i.extrude(rr(5, 14, 1.5), 5, 1, { ...G, t: [x, -22, z] });
  i.extrude(rr(56, 44, 9), 7, 2.4, { t: [0, 0, -35] });
  for (const [x, z] of [
    [-23, 32],
    [23, 32],
  ])
    i.extrude(rr(5, 12, 1.5), 5, 1, { ...G, t: [x, -22, z] });
  i.extrude(rr(54, 68, 4), 8, 2, { rx: -90, t: [0, -13, 0], gain: 0.75 });
  i.extrude(rr(51, 64, 7), 13, 4, { rx: -90, t: [0, -3, 1], lift: 0.12 });
  for (const x of [-12.5, 12.5])
    i.extrude(rr(21, 14, 5.5), 8, 3.6, { rx: -68, t: [x, 7, -20], lift: 0.2 });
  i.extrude(rr(54, 38, 6), 11, 3.6, { rx: -90, t: [0, 0, 15], tone: "mauve", lift: 0.1 });
  i.extrude(rr(54.5, 8, 2.5), 12, 3, { rx: -90, t: [0, 0.4, -6], ...G });
});
P.spa = I({ rx: 16, ry: 0 }, (i) => {
  const s = (r, h, y, x, o) => i.ball(r, { h, t: [x, y, 0], n: 80, ...o });
  s(40, 13, -31, 0);
  i.shadow(1, 19, 25, 3.6, 0.6);
  s(30, 11, -9.5, 2);
  i.shadow(-1, 1, 17, 3, 0.6);
  s(20, 8.5, 8.5, -1);
  const petal = bez([
    [
      [0, -2],
      [11, 4],
      [10, 17],
      [0, 27],
    ],
    [
      [0, 27],
      [-10, 17],
      [-11, 4],
      [0, -2],
    ],
  ]);
  for (const [a, k, o] of [
    [-62, 0.84, V],
    [62, 0.84, V],
    [-34, 0.95, {}],
    [34, 0.95, {}],
    [0, 1, G],
  ])
    i.extrude(
      petal.map((p) => p.map((v) => v * k)),
      4,
      1.9,
      { rz: a, t: [-1, 16, Math.abs(a) > 50 ? -3 : a ? 0 : 3], ...o, lift: 0.1, seg: 9 },
    );
});
const person = (i, x, z, s, o = {}, y = 0) => {
  const B = [
    [15, -34],
    [17, -33],
    [17.6, -30],
    [17.4, -20],
    [16.6, -10],
    [15, -3],
    [11.5, 2.5],
    [6, 5.5],
    [0, 6.4],
  ].map(([a, b]) => [a * s, b * s + y]);
  const d = [];
  for (let k = 0; k < B.length - 1; k++)
    for (let t = 0; t < 9; t++)
      d.push(
        [0, 1].map((q) => {
          const p0 = B[Math.max(0, k - 1)],
            p1 = B[k],
            p2 = B[k + 1],
            p3 = B[Math.min(B.length - 1, k + 2)],
            u = t / 9;
          return (
            0.5 *
            (2 * p1[q] +
              (p2[q] - p0[q]) * u +
              (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * u * u +
              (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * u * u * u)
          );
        }),
      );
  d.push(B.at(-1));
  i.lathe(
    d.map(([a, b]) => [Math.max(0, a), b]),
    { t: [x, 0, z], sz: 0.72, ...o },
  );
  i.ball(11 * s, { t: [x, 17.5 * s + y, z], ...o });
};
P.people = I({ rx: 12, ry: -14 }, (i) => {
  person(i, 20, -12, 0.92, {}, 2);
  person(i, -23, -8, 0.9, {}, 0);
  person(i, -1, 10, 1.13, {}, -4);
  i.disc(12.5, 5, { rx: 90, t: [23, -26, 24], ...G, b: 1.6 });
  i.face(
    2.6,
    `<g>${ring(9)}</g><path d="M3.4 -3.6C2.4 -5.8 -2 -5.6 -2 -2.2C-2 0 -.6 1 -.6 3C-.6 4.6 -1.6 5.4 -3 5.6H4M-3.4 .8H2" fill="none" stroke="#63304f" stroke-width="1.7" stroke-linecap="round"/>`,
  );
});
const pound = (s, c = "#4a3642") => {
  const d =
    "M5 -5.6C3.6 -9 -3.2 -8.8 -3.2 -3.2C-3.2 .2 -1 1.8 -1 4.8C-1 7 -2.4 8.4 -4.8 8.8H6M-5.4 1.2H3";
  return `<g transform="scale(${s})" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fff" stroke-opacity=".85" stroke-width="2.3" transform="translate(.45 .6)"/><path d="${d}" stroke="${c}" stroke-width="2.2"/></g>`;
};
P.finance = I({ rx: 24, ry: -16 }, (i) => {
  for (let k = 0; k < 3; k++) {
    i.disc(31, 8, { reed: 1, t: [-7 + (k == 1 ? 2 : 0), -32 + k * 9.6, 0], n: 80 });
    if (k < 2) i.shadow(-7, 24 - k * 9, 28, 9, 0.55);
  }
  i.face(null, ring(26));
  i.disc(24, 7, { reed: 1, rx: 90, ry: 16, t: [12, 19, 8], b: 2, n: 80, ...G });
  i.face(3.6, `<g>${ring(19).replace(/#6c5663/, "#8a5a48")}${pound(1.35, "#63304f")}</g>`);
});
const shieldB = (k) => {
  const q = (a, b, c, d) => [a, b, c, d].map((p) => p.map((v) => v * k));
  return bez([
    q([0, -42], [20, -33], [31, -18], [31, 6]),
    q([31, 6], [31, 14], [31, 20], [31, 27]),
    q([31, 27], [20, 28], [9, 32], [0, 40]),
    q([0, 40], [-9, 32], [-20, 28], [-31, 27]),
    q([-31, 27], [-31, 20], [-31, 14], [-31, 6]),
    q([-31, 6], [-31, -18], [-20, -33], [0, -42]),
  ]);
};
P.safety = I({ rx: 10, ry: -28 }, (i) => {
  i.extrude(shieldB(1.02), 11, 3, {});
  i.extrude(shieldB(0.8), 6, 2.4, { t: [0, 0, 5.5], lift: -0.08 });
  for (const [x, y] of [
    [-25, 25],
    [25, 25],
    [0, -36],
  ])
    i.ball(1.8, { ...G, t: [x, y, 6.4] });
  i.extrude(
    tick(1.75).map(([x, y]) => [x, y - 2]),
    7,
    1.8,
    { ...G, t: [0, 0, 10] },
  );
});
P.reports = I({ rx: 20, ry: -32 }, (i) => {
  i.extrude(rr(86, 32, 6), 4, 1.4, { rx: -90, t: [0, -38.5, 0], gain: 0.8 });
  i.extrude(rr(80, 27, 5), 5, 1.6, { rx: -90, t: [0, -34, 0] });
  [
    [24, {}],
    [38, G],
    [52, {}],
    [68, V],
  ].forEach(([h, o], k) => {
    i.extrude(rr(15, h, 2.6), 15, 2.2, { ...o, t: [-28.5 + k * 19, -31 + h / 2, 0] });
    i.extrude(rr(8.5, h - 7, 1.6), 1, 0.4, {
      ...o,
      t: [-28.5 + k * 19, -31 + h / 2, 7.8],
      lift: -0.1,
    });
  });
});
P.departments = I({ rx: 18, ry: -36, vio: [0.75, 0.3, 0.7, 1] }, (i) => {
  i.extrude(rr(80, 56, 4), 5, 1.6, { rx: -90, t: [0, -37, 0] });
  i.extrude(rr(52, 68, 3), 34, 2.4, { t: [-3, -1, -2] });
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      i.extrude(rr(9, 10, 1.4), 2, 0.6, {
        ...G,
        lift: 0.12,
        t: [-19 + c * 16, 22 - r * 15.5, 15.6],
      });
  i.extrude(rr(58, 6, 2), 40, 1.8, { t: [-3, 35, -2] });
  i.extrude(rr(12, 17, 1.6), 2.4, 0.8, { ...DK, t: [-3, -26, 15.6] });
  i.extrude(rr(26, 4, 1.6), 12, 1.4, { ...G, t: [-3, -15, 20] });
});
const gearP = (R, r, n) => {
  const o = [];
  for (let k = 0; k < n; k++) {
    const a = (k * 360) / n,
      w = 360 / n;
    for (const [u, q] of [
      [-0.32, r],
      [-0.2, R],
      [0.2, R],
      [0.32, r],
    ]) {
      const t = (a + u * w) * D;
      o.push([q * Math.cos(t), q * Math.sin(t)]);
    }
  }
  return soft(o, 2.4);
};
P.settings = I({ rx: 16, ry: -30 }, (i) => {
  i.extrude([gearP(41, 31.5, 9), hole(circ(0, 0, 15))], 14, 2.6, { seg: 4 });
  i.extrude([circ(0, 0, 27.5), hole(circ(0, 0, 18))], 2, 0.8, { t: [0, 0, 7.4], lift: -0.12 });
  for (let k = 0; k < 6; k++)
    i.ball(1.9, { h: 1.9, ...G, t: [23 * Math.cos(k * 60 * D), 23 * Math.sin(k * 60 * D), 8.4] });
  i.extrude([circ(0, 0, 17), hole(circ(0, 0, 9.5, 40))], 17, 2.2, { ...G });
});
P.allpages = I({ rx: 24, ry: -32 }, (i) => {
  for (const [x, y, o] of [
    [-1, -1, {}],
    [1, -1, {}],
    [-1, 1, {}],
    [1, 1, G],
  ]) {
    i.extrude(rr(31, 31, 7), 22, 4, { ...o, t: [x * 18.5, y * 18.5, 0] });
    i.extrude(rr(19, 19, 4), 1.6, 0.7, { ...o, t: [x * 18.5, y * 18.5, 11.4], lift: -0.1 });
  }
});
// rows
P.restaurant = I({ rx: 48, ry: -12 }, (i) => {
  i.disc(34, 4, { t: [0, -6, 0], b: 2, n: 80 });
  i.face(null, ring(29));
  i.disc(21, 1.4, { t: [0, -3.6, 0], lift: -0.16 });
  i.tube(
    [
      [-37, -4, 26],
      [-37, -3, 4],
    ],
    2.2,
    G,
  );
  i.extrude(
    [
      ...soft(
        [
          [-5, -12],
          [5, -12],
          [5.6, 10],
          [3.6, 10],
          [3, -2],
          [1, -2],
          [1, 10],
          [-1, 10],
          [-1, -2],
          [-3, -2],
          [-3.6, 10],
          [-5.6, 10],
        ],
        1.2,
      ),
    ],
    3,
    0.8,
    { ...G, rx: -90, t: [-37, -2, -10] },
  );
  i.tube(
    [
      [37, -4, 26],
      [37, -3, 2],
    ],
    2.2,
    G,
  );
  i.extrude(
    bez([
      [
        [-2, -14],
        [4, -12],
        [5, 4],
        [2, 16],
      ],
      [
        [2, 16],
        [-3, 10],
        [-3, -4],
        [-2, -14],
      ],
    ]),
    2.6,
    0.8,
    { ...G, rx: -90, t: [37, -2, -10] },
  );
});
P.kitchen = I({ rx: 20, ry: -24 }, (i) => {
  i.lathe(
    [
      [27, -26],
      [30, -25],
      [31, -22],
      [31, 4],
      [32.5, 5],
      [32.5, 8],
      [30, 8.6],
    ],
    { n: 80 },
  );
  for (const s of [-1, 1])
    i.tube(
      arc(0, 0, 9, -90, 90, 12).map(([x, y]) => [s * (30 + x * 1.1), -2, y]),
      2.6,
      G,
    );
  const l = dome(31, 12).map(([r, y]) => [r, y + 8.6]);
  i.lathe(l, { n: 80, lift: 0.05 });
  i.lathe(
    [
      [3, 20],
      [3, 24],
    ],
    G,
  );
  i.ball(6, { h: 4, ...G, t: [0, 26, 0] });
  i.disc(34, 3, { t: [0, -28, 0], gain: 0.7 });
  i.out.unshift(i.out.pop(), i.out.pop());
});
P.bar = I({ rx: 18, ry: -15 }, (i) => {
  i.disc(19, 3.4, { t: [0, -38, 0] });
  i.lathe([
    [5, -36],
    [2.4, -32],
    [2.1, -20],
    [2.4, -8],
  ]);
  i.lathe(
    [
      [2, -9],
      [33, 27],
      [34, 28.5],
    ],
    { n: 80, lift: 0.02 },
  );
  i.disc(33.6, 1.4, { t: [0, 28.5, 0], b: 0.5, lift: 0.16 });
  i.disc(30.5, 1, { t: [0, 28.6, 0], b: 0.3, tone: "gold", lift: 0.12 });
  i.tube(
    [
      [-4, 20, 4],
      [24, 45, -6],
    ],
    1.4,
    {},
  );
  i.ball(6, { ...PL, t: [7, 31, 2], lift: 0.05 });
  i.ball(5.4, { ...G, t: [16, 38, -2] });
});
P.prep = I({ rx: 14, ry: 26 }, (i) => {
  i.extrude(rr(54, 72, 7), 8, 2.2, {});
  i.face(4, [0, 1, 2].map((k) => ln(-2, -16 + k * 17, 17, -16 + k * 17, 3)).join(""));
  for (const k of [0, 1, 2]) i.extrude(tick(0.72), 3.4, 1, { ...G, t: [-14, 16 - k * 17, 5.5] });
  i.extrude(rr(26, 10, 4), 8, 2, { ...V, t: [0, 35, 3] });
});
P.eightysix = I({ rx: 10, ry: -24 }, (i) => {
  i.tube(
    [
      [-20, 28, 0],
      [0, 46, 0],
      [20, 28, 0],
    ],
    1.7,
    G,
  );
  i.extrude(rr(76, 52, 8), 8, 2.4, { t: [0, 0, 0] });
  i.extrude(rr(66, 42, 5), 3, 1, { ...DK, t: [0, 0, 3.6], tint: 0.45 });
  i.face(
    1.6,
    `<text y="12.5" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="35" fill="#ffd3b6" letter-spacing="-1">86</text>`,
  );
});
const grain = bez([
  [
    [0, -9],
    [7, -5],
    [7, 5],
    [0, 10],
  ],
  [
    [0, 10],
    [-7, 5],
    [-7, -5],
    [0, -9],
  ],
]);
P.allergens = I({ rx: 8, ry: -20 }, (i) => {
  i.tube(
    Array.from({ length: 12 }, (_, k) => [-6 * Math.sin((k / 11) * 1.6) + 4, -46 + k * 5.4, 0]),
    1.8,
    G,
  );
  for (let k = 0; k < 4; k++)
    for (const s of [-1, 1])
      i.extrude(
        grain.map((p) => p.map((v) => v * 1.16)),
        7,
        3.2,
        {
          rz: -s * 42,
          t: [s * 11.5 - 1, -16 + k * 13, s * 1.5],
          ...(k == 1 && s == 1 ? V : k % 2 ? G : {}),
          lift: 0.06,
          seg: 9,
        },
      );
  i.extrude(
    grain.map((p) => p.map((v) => v * 1.2)),
    7,
    3.2,
    { t: [-1, 38, 0], ...G, lift: 0.08, seg: 9 },
  );
});
P.allergycheck = I({ rx: 14, ry: -22 }, (i) => {
  i.disc(24, 2.6, { rx: 90, t: [-6, 9, 0], lift: 0.12, tint: 1.2 });
  i.extrude(
    grain.map((p) => p.map((v) => v * 1.25)),
    5,
    2.4,
    { ...G, t: [-6, 9, 3], rz: -24, seg: 9 },
  );
  i.extrude([circ(-6, 9, 31), hole(circ(-6, 9, 24))], 9, 2.8, {});
  i.tube(
    [
      [17, -14, 0],
      [22, -19, 0],
    ],
    3.2,
    {},
  );
  i.tube(
    [
      [23, -20, 0],
      [40, -37, 0],
    ],
    5.4,
    { ...PL },
  );
});
P.staffmenus = I({ rx: 16, ry: 0 }, (i) => {
  i.extrude(rr(36, 60, 4), 5, 1.6, { ry: -28, t: [17, 0, -3] });
  i.face(2.6, [0, 1, 2, 3].map((k) => ln(-9, -15 + k * 10, 10, -15 + k * 10, 2.4)).join(""));
  i.extrude(rr(36, 60, 4), 5, 1.6, { ry: 28, t: [-17, 0, -3] });
  i.face(
    2.6,
    `<circle r="9" cy="-5" fill="none" stroke="#b85a2b" stroke-width="2.4"/>` +
      ln(-9, 15, 9, 15, 2.4),
  );
  i.tube(
    [
      [0, -30, -9],
      [0, 30, -9],
    ],
    2.6,
    G,
  );
});
P.profit = I({ rx: 20, ry: -30 }, (i) => {
  [
    [26, G],
    [40, {}],
    [56, V],
  ].forEach(([h, o], k) =>
    i.extrude(rr(18, h, 3), 18, 2.4, { ...o, t: [-24 + k * 24, -38 + h / 2, 0] }),
  );
  i.tube(
    [
      [-34, 2, 12],
      [-12, 14, 12],
      [4, 12, 12],
      [26, 34, 12],
    ],
    2.4,
    { ...G, lift: 0.1 },
  );
  i.extrude(
    soft(
      [
        [-8, -6],
        [8, -6],
        [0, 9],
      ],
      1.5,
    ),
    5,
    1.4,
    { ...G, rz: -46, t: [29, 37, 12] },
  );
});
const sector = (R, r, a, b) => soft([...arc(0, 0, R, a, b, 26), ...arc(0, 0, r, b, a, 18)], 1.2);
P.budgets = I({ rx: 34, ry: 0 }, (i) => {
  const o = { rx: -90, seg: 4 };
  i.extrude(sector(40, 17, 92, 268), 14, 2.4, o);
  i.extrude(sector(40, 17, 272, 358), 14, 2.4, { ...o, ...PL });
  i.extrude(sector(40, 17, 2, 88), 20, 2.4, { ...o, ...G, t: [4, 3, -4] });
});
P.cash = I({ rx: 12, ry: -26 }, (i) => {
  const z = [];
  for (let k = 0; k <= 8; k++) z.push([-24 + k * 6, k % 2 ? -38 : -31]);
  i.extrude([...z, [24, 38], [-24, 38]], 6, 1.4, { t: [-4, 3, 0] });
  i.face(
    3.1,
    ln(-14, -24, 14, -24, 3) +
      ln(-14, -13, 8, -13, 2.4) +
      ln(-14, -3, 12, -3, 2.4) +
      ln(-14, 7, 4, 7, 2.4),
  );
  for (let k = 0; k < 2; k++) i.disc(18, 6.5, { t: [24, -32 + k * 8, 18], ...(k ? G : {}) });
  i.face(null, ring(14));
});
P.capex = I({ rx: 18, ry: -34 }, (i) => {
  i.extrude(rr(50, 78, 5), 40, 3, { t: [0, 0, 0] });
  i.extrude(rr(44, 24, 3.5), 4, 1.4, { t: [0, 24, 21] });
  i.extrude(rr(44, 42, 3.5), 4, 1.4, { t: [0, -12, 21] });
  i.tube(
    [
      [-15, 17, 27],
      [-15, 29, 27],
    ],
    2,
    G,
  );
  i.tube(
    [
      [-15, -10, 27],
      [-15, 4, 27],
    ],
    2,
    G,
  );
  i.extrude(rr(12, 6, 2), 2, 0.6, { ...V, t: [10, 26, 23.4] });
});
P.key = I({ rx: 14, ry: -22 }, (i) => {
  i.disc(42, 10, { rx: 90, b: 3, n: 90 });
  i.extrude(sector(34, 25, -40, 60), 3.4, 1, { ...PL, t: [0, 0, 6] });
  i.extrude(sector(34, 25, 64, 130), 3.4, 1, { ...G, t: [0, 0, 6] });
  i.extrude(sector(34, 25, 134, 220), 3.4, 1, { t: [0, 0, 6], lift: 0.2 });
  i.extrude(
    soft(
      [
        [-3.4, -5],
        [3.4, -5],
        [0.9, 25],
        [-0.9, 25],
      ],
      0.7,
    ),
    3.4,
    1,
    { ...DK, rz: -32, t: [0, 0, 8] },
  );
  i.ball(6, { h: 6, ...G, t: [0, 0, 9] });
});
// staff
P.clock = I({ rx: 12, ry: -26 }, (i) => {
  i.disc(41, 13, { rx: 90, b: 3.6, n: 90 });
  i.disc(33, 3, { rx: 90, t: [0, 0, 6], lift: 0.18, b: 1 });
  for (let k = 0; k < 12; k++)
    i.extrude(rr(k % 3 ? 1.8 : 3, k % 3 ? 4 : 6, 0.8), 2, 0.5, {
      ...(k % 3 ? DK : G),
      rz: -30 * k,
      t: [26.5 * Math.sin(k * 30 * D), 26.5 * Math.cos(k * 30 * D), 8],
    });
  i.extrude(rr(4.4, 19, 2), 3, 1, { ...DK, rz: 60, t: [-7.4, 4.4, 9.6] });
  i.extrude(rr(3.6, 25, 1.7), 3, 1, { ...DK, rz: -2, t: [0.6, 11.5, 11] });
  i.ball(4, { ...G, t: [0, 0, 12] });
});
P.tasks = I({ rx: 16, ry: -30 }, (i) => {
  i.extrude(rr(68, 68, 14), 16, 4, {});
  i.extrude(rr(50, 50, 9), 3, 1, { t: [0, 0, 8], lift: -0.1 });
  i.extrude(tick(2.1), 9, 2.2, { ...G, t: [0, -1, 13] });
});
P.briefings = I({ rx: 10, ry: -34 }, (i) => {
  i.tube(
    [
      [-14, -10, 0],
      [-10, -36, 0],
    ],
    5,
    { ...G },
  );
  i.lathe(
    [
      [12, -20],
      [13, -19],
      [13, -2],
      [12, 0],
    ].map(([a, b]) => [a, b - 8]),
    { rz: -90, t: [-10, 2, 0], ...V },
  );
  const c = [];
  for (let k = 0; k <= 60; k++) {
    const t = k / 60;
    c.push([12 + 22 * t * t + 3 * t, t * 40]);
  }
  i.lathe(c, { rz: -90, t: [-18, 2, 0], n: 80 });
  i.lathe(
    [
      [34, 0],
      [37, 1],
      [37.6, 3],
      [36.5, 5],
    ].map(([a, b]) => [a, b + 40]),
    { rz: -90, t: [-18, 2, 0], ...G, n: 80 },
  );
  const j = [];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40;
    j.push([36 - 26 * t, 5 - 16 * t * (2 - t) * 0.7]);
  }
  i.lathe(
    j.map(([a, b]) => [a, b + 40]),
    { rz: -90, t: [-18, 2, 0], n: 80, gain: 0.72 },
  );
  i.ball(9, { t: [12, 2, 0], ...G });
});
P.handovers = I({ rx: 14, ry: -28 }, (i) => {
  i.extrude(rr(46, 58, 6), 6, 2, { t: [-10, 8, -8], ...V });
  i.extrude(rr(46, 58, 6), 6, 2, { t: [6, -6, 4] });
  i.face(
    3.1,
    [0, 1, 2].map((k) => ln(-13, -16 + k * 10, k == 2 ? 2 : 13, -16 + k * 10, 2.6)).join(""),
  );
  i.extrude(
    soft(
      [
        [-12, -3.4],
        [2, -3.4],
        [2, -9],
        [13, 0],
        [2, 9],
        [2, 3.4],
        [-12, 3.4],
      ],
      1.2,
    ),
    5,
    1.4,
    { ...G, t: [18, -24, 11] },
  );
});
P.requests = I({ rx: 18, ry: -28 }, (i) => {
  i.tube(
    [
      [-11, 18, 0],
      [-11, 28, 0],
      ...arc(-5, 28, 6, 180, 90, 10).map((p) => [...p, 0]),
      ...arc(5, 28, 6, 90, 0, 10).map((p) => [...p, 0]),
      [11, 18, 0],
    ],
    2.8,
    G,
  );
  i.extrude(rr(74, 50, 9), 24, 4, { t: [0, -6, 0] });
  for (const x of [-22, 22]) {
    i.extrude(rr(8, 49, 1.5), 1.2, 0.5, { ...G, t: [x, -6, 12.6] });
    i.extrude(rr(8, 20, 1.5), 1.2, 0.5, { ...G, rx: -90, t: [x, 19.4, 0] });
  }
  i.extrude(rr(15, 10, 2.4), 4, 1.2, { ...G, t: [0, 4, 13] });
});
P.sops = I({ rx: 24, ry: -32 }, (i) => {
  const B = (y, o, ry) => {
    i.extrude(rr(66, 48, 3.5), 2.6, 1, { rx: -90, ry, t: [0, y - 7, 0], ...o });
    i.extrude(rr(61, 44, 2), 12, 0.4, { rx: -90, ry, t: [0, y, 0], lift: 0.14, tint: 0.35 });
    i.extrude(rr(66, 48, 3.5), 2.6, 1, { rx: -90, ry, t: [0, y + 7, 0], ...o });
  };
  B(-24, V, 0);
  B(-6.5, {}, 14);
  B(11, G, -6);
  i.extrude(rr(30, 9, 2), 1.6, 0.5, { rx: -90, ry: -6, t: [-2, 13.4, -3], lift: 0.2 });
});
P.issues = I({ rx: 12, ry: -26 }, (i) => {
  i.extrude(
    soft(
      [
        [-43, -33],
        [43, -33],
        [0, 40],
      ],
      11,
    ),
    13,
    3.6,
    {},
  );
  i.extrude(
    soft(
      [
        [-31, -26.5],
        [31, -26.5],
        [0, 26],
      ],
      6,
    ),
    3,
    1,
    { t: [0, 0, 7], lift: -0.12 },
  );
  i.extrude(
    soft(
      [
        [-2.8, -8],
        [2.8, -8],
        [4.4, 12],
        [-4.4, 12],
      ],
      1.8,
    ),
    6,
    1.7,
    { ...G, t: [0, -2, 11] },
  );
  i.ball(4.4, { ...G, t: [0, -18, 11] });
});
const box = (i, w, h, d, x, y, z, o = {}) => {
  i.extrude(rr(w, h, 2.4), d, 1.8, { ...o, t: [x, y, z] });
  i.extrude(rr(w * 0.2, h - 1, 0.6), 1, 0.4, { ...G, t: [x, y, z + d / 2 + 0.4] });
  i.extrude(rr(w * 0.2, d - 1, 0.6), 1, 0.4, { ...G, rx: -90, t: [x, y + h / 2 + 0.4, z] });
};
P.costing = I({ rx: 14, ry: -28 }, (i) => {
  i.extrude(rr(56, 78, 8), 11, 2.8, {});
  i.extrude(rr(44, 17, 3), 2, 0.7, { ...DK, t: [0, 24, 5.6] });
  i.face(
    1.1,
    '<text x="17" y="4.6" text-anchor="end" font-family="Inter, sans-serif" font-weight="600" font-size="13" fill="#ffd3b6">£</text>',
  );
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      i.extrude(rr(11, 10, 2.6), 4, 1.4, {
        ...(c == 2 ? G : { lift: 0.14 }),
        t: [-16 + c * 16, 4 - r * 14.5, 7],
      });
});
P.stock = I({ rx: 22, ry: -34 }, (i) => {
  box(i, 36, 32, 34, -20, -20, 0);
  box(i, 36, 32, 34, 20, -20, 0);
  box(i, 38, 32, 34, 0, 14.5, 0);
});
P.deliveries = I({ rx: 16, ry: -34 }, (i) => {
  for (const x of [-24, 28]) i.disc(9.5, 6, { rx: 90, t: [x, -23, -15], ...DK });
  i.extrude(rr(56, 44, 4), 36, 2.6, { t: [-14, 5, 0] });
  i.extrude(
    soft(
      [
        [15, -17],
        [42, -17],
        [42, -2],
        [35, 14],
        [15, 14],
      ],
      4,
    ),
    34,
    2.6,
    {},
  );
  i.extrude(
    soft(
      [
        [21, 0],
        [37.5, 0],
        [33, 10.5],
        [21, 10.5],
      ],
      1.6,
    ),
    1.4,
    0.5,
    { ...DK, t: [0, 0, 17.4] },
  );
  i.extrude(rr(34, 2.6, 0.9), 1.4, 0.5, { ...G, rx: 0, ry: 90, t: [41.6, -12.5, 0] });
  i.extrude(rr(56, 4, 1.4), 1.4, 0.5, { ...G, t: [-14, -8, 18.4] });
  for (const x of [-24, 28]) {
    i.disc(10, 7, { rx: 90, t: [x, -20, 17], ...DK });
    i.disc(5.4, 2, { rx: 90, t: [x, -20, 21] });
  }
});
P.stocktakes = I({ rx: 14, ry: -28 }, (i) => {
  i.extrude(rr(50, 68, 7), 8, 2.2, { t: [-10, 6, -10], gain: 0.86 });
  i.extrude(rr(41, 56, 4), 1.4, 0.5, { t: [-10, 3, -5.4], lift: 0.12 });
  i.face(0.8, ln(-3, -14, 14, -14, 2.6) + ln(-3, -3, 14, -3, 2.6) + ln(-14, 8, 14, 8, 2.6));
  for (const k of [0, 1]) i.extrude(tick(0.6), 3, 0.9, { ...G, t: [-23, 17 - k * 11, -3.4] });
  i.extrude(rr(24, 9, 3.4), 7, 1.8, { ...G, t: [-10, 39, -6] });
  box(i, 34, 30, 28, 18, -23, 12);
});
P.waste = I({ rx: 20, ry: -20 }, (i) => {
  i.lathe(
    [
      [21, -40],
      [23, -39],
      [24, -37],
      [30, 20],
      [30, 22],
    ],
    { n: 90 },
  );
  for (let k = 0; k < 9; k++) {
    const a = (20 + k * 20) * D;
    i.tube(
      [
        [23.4 * Math.cos(a), -31, 23.4 * Math.sin(a)],
        [28.6 * Math.cos(a), 13, 28.6 * Math.sin(a)],
      ],
      1.3,
      { lift: -0.05, n: 12 },
    );
  }
  i.disc(34, 6, { t: [0, 25, 0], b: 2.4, n: 90 });
  i.lathe(
    [
      [29, 28],
      [24, 31.5],
      [12, 33.6],
      [0.1, 34],
    ],
    { n: 90 },
  );
  i.tube(
    arc(0, 0, 9, 0, 180, 24).map(([x, y]) => [x, 33 + y * 0.8, 0]),
    2.4,
    G,
  );
});
P.suppliers = I({ rx: 16, ry: -30 }, (i) => {
  i.extrude(rr(82, 48, 4), 4, 1.4, { rx: -90, t: [0, -38, 2], gain: 0.86 });
  i.extrude(rr(68, 56, 3), 32, 2.2, { t: [0, -8, 0] });
  i.extrude(rr(27, 24, 2), 2, 0.7, { ...G, t: [-14, -10, 16.4] });
  i.extrude(rr(17, 33, 2), 2, 0.7, { ...DK, t: [18, -19, 16.4] });
  i.ball(1.5, { ...G, t: [12.6, -20, 18.4] });
  for (let k = 0; k < 6; k++)
    i.extrude([...rr(12.6, 22, 2.4)], 3.4, 1.2, {
      ...(k % 2 ? G : { lift: 0.12 }),
      rx: -48,
      t: [-31.5 + k * 12.6, 15.5, 22],
    });
  i.extrude(rr(78, 7, 2.4), 34, 1.8, { t: [0, 24, 0] });
});
// scenes for the large cards
const S = {};
S.shift = () => {
  const o = {
    rx: 16,
    ry: -24,
    vio: [0.55, 0.75, 0.55, 1],
    amb: [0.6, -0.75, 0.55, 1],
    amb2: [-0.9, -0.9, 0.4, 0.6],
  };
  const a = new Icon({ ...o, hard: true });
  const cal = new Icon({ ...o, rx: 14, ry: 26, hard: true, scale: 1.5, at: [-6, -34] });
  cal.extrude(rr(68, 62, 8), 13, 2.6, { t: [0, -4, 0] });
  cal.extrude(rr(68, 18, 7), 14, 2.6, { t: [0, 19, 0.6], ...DK });
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++)
      cal.extrude(rr(10, 8.5, 2), 3.4, 1, {
        ...(r == 1 && c == 1 ? G : r == 1 && c == 2 ? V : { lift: 0.22 }),
        t: [-23 + c * 15.3, 0 - r * 12, 7],
      });
  for (const x of [-18, 18])
    cal.tube(
      arc(0, 0, 7.5, -60, 240, 22).map(([p, b]) => [x, 28 + b, 1.5 + p]),
      2.4,
      {},
    );
  a.add(cal);
  const ck = new Icon({ ...o, rx: 8, ry: -30, hard: true, scale: 0.95, at: [44, 30] });
  ck.disc(41, 14, { rx: 90, b: 3.6, n: 120 });
  ck.disc(33, 3, { rx: 90, t: [0, 0, 6.4], lift: 0.3, b: 1 });
  for (let k = 0; k < 12; k++)
    ck.extrude(rr(k % 3 ? 1.6 : 3, k % 3 ? 4 : 7, 0.8), 2, 0.5, {
      ...DK,
      rz: -30 * k,
      t: [26.5 * Math.sin(k * 30 * D), 26.5 * Math.cos(k * 30 * D), 8.6],
    });
  ck.extrude(rr(4.4, 19, 2), 3, 1, { ...DK, rz: 60, t: [-7.4, 4.4, 10] });
  ck.extrude(rr(3.6, 25, 1.7), 3, 1, { ...G, rz: -2, t: [0.6, 11.5, 11.4] });
  ck.ball(4, { ...G, t: [0, 0, 12] });
  a.add(ck);
  for (const [x, y, s, rx, ry, m] of [
    [-62, 20, 0.5, 60, 40, {}],
    [92, -8, 0.5, 30, -30, {}],
    [-20, 42, 0.42, 70, -30, G],
    [60, -52, 0.62, 50, 40, {}],
  ]) {
    const c = new Icon({ ...o, rx: 0, ry: 0, hard: true, scale: s, at: [x, y] });
    c.disc(26, 9, { rx, ry, b: 2.4, n: 70, ...m });
    c.face(
      null,
      `<circle r="20" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>`,
    );
    a.add(c);
  }
  return a;
};
S.figures = () => {
  const a = new Icon({
    rx: 24,
    ry: -34,
    hard: true,
    vio: [-0.1, -1.1, 0.8, 1],
    amb: [-0.2, 0.1, 0.5, 0.9],
    amb2: [1.4, 1.2, 0.4, 0],
  });
  const st = (x, z, n, o) => {
    for (let k = 0; k < n; k++)
      a.disc(17, 10, {
        t: [x, -50 + k * 10.6, z],
        b: 1.6,
        n: 80,
        ...(typeof o == "function" ? o(k) : o),
      });
    a.face(null, `<circle r="13" fill="none" stroke="#000" stroke-opacity=".4" stroke-width="1"/>`);
  };
  st(-46, -4, 4, (k) => (k < 1 ? V : G));
  st(-8, -4, 6, (k) => (k < 2 ? V : G));
  st(30, -4, 10, { lift: 0.22, gain: 0.95 });
  const g = new Icon({
    rx: 12,
    ry: -24,
    hard: true,
    scale: 0.72,
    at: [-16, -44],
    vio: [0.7, 0.7, 0.7, 1],
    amb: [0.6, -0.6, 0.6, 1],
  });
  g.disc(42, 11, { rx: 90, b: 3, n: 110, lift: 0.3 });
  g.extrude(sector(34, 25, -40, 60), 3.4, 1, { ...PL, t: [0, 0, 6.5] });
  g.extrude(sector(34, 25, 64, 130), 3.4, 1, { ...G, t: [0, 0, 6.5] });
  g.extrude(sector(34, 25, 134, 220), 3.4, 1, { t: [0, 0, 6.5], lift: 0.4 });
  g.extrude(
    soft(
      [
        [-3.4, -5],
        [3.4, -5],
        [0.9, 25],
        [-0.9, 25],
      ],
      0.7,
    ),
    3.4,
    1,
    { ...DK, rz: -32, t: [0, 0, 8.6] },
  );
  g.ball(6, { ...G, t: [0, 0, 9.6] });
  a.add(g);
  return a;
};
S.todo = () => {
  const a = new Icon({
    rx: 14,
    ry: -28,
    hard: true,
    vio: [0.7, 0.6, 0.6, 1],
    amb: [0.5, -0.9, 0.6, 1],
  });
  a.extrude(rr(62, 84, 9), 12, 3, { t: [0, -4, 0], lift: 0.46 });
  a.face(null, [-1, 0, 1].map((k) => ln(-2, k * 19 + 4, 20, k * 19 + 4, 3.4, "#3f2434")).join(""));
  for (const k of [-1, 0, 1])
    a.extrude(k == 1 ? rr(12, 12, 3) : tick(0.8), 4, 1.2, {
      ...(k == 1 ? DK : G),
      t: [-17, k == 1 ? -23 : -4 - k * 19, 7],
    });
  a.extrude(rr(34, 12, 4), 10, 2.4, { t: [0, 38, 5] });
  const t = new Icon({
    rx: 8,
    ry: 26,
    hard: true,
    scale: 0.62,
    at: [44, -30],
    vio: [0.7, 0.6, 0.7, 1],
  });
  t.extrude(rr(68, 68, 16), 18, 4, {});
  t.extrude(tick(2.2), 10, 2.4, { ...G, t: [0, -1, 12] });
  a.add(t);
  return a;
};
S.horn = () => {
  const i = new Icon({ rx: 8, ry: -42 });
  i.tube(
    [
      [-12, -10, 0],
      [-8, -34, 0],
    ],
    4.6,
    G,
  );
  i.lathe(
    [
      [10.5, -24],
      [12, -23],
      [12.4, -21],
      [12.4, -8],
      [11, -6],
    ],
    { rz: -90, t: [-14, 2, 0], gain: 0.9 },
  );
  i.lathe(
    [
      [12.8, -11],
      [13.2, -10],
      [12.8, -9],
    ],
    { rz: -90, t: [-14, 2, 0], ...G },
  );
  const c = [];
  for (let k = 0; k <= 70; k++) {
    const t = k / 70;
    c.push([11 + 24 * t * t + 2 * t, t * 44 - 8]);
  }
  i.lathe(c, { rz: -90, t: [-14, 2, 0], n: 110 });
  i.lathe(
    [
      [34.5, 36],
      [37.6, 36.6],
      [38.4, 38],
      [37.6, 39.6],
      [34, 39.8],
    ],
    { rz: -90, t: [-14, 2, 0], ...G, n: 110 },
  );
  const j = [];
  for (let k = 0; k <= 50; k++) {
    const t = k / 50;
    j.push([34 * (1 - t) + 8 * t, 39 - 22 * t * (2 - t) * 0.75]);
  }
  i.lathe(j, { rz: -90, t: [-14, 2, 0], n: 110, tone: "plum", lift: 0.1 });
  i.ball(8.6, { t: [9, 2, 0], ...G });
  return i;
};
S.clock = () => {
  const i = new Icon({
    rx: 10,
    ry: -26,
    hard: true,
    vio: [0.7, 0.6, 0.7, 1],
    amb: [0.5, -0.8, 0.6, 1],
  });
  i.disc(42, 13, { rx: 90, b: 3.8, n: 130 });
  i.disc(34, 3, { rx: 90, t: [0, 0, 6], lift: 0.34, b: 1, n: 110, sheen: 0.1 });
  for (let k = 0; k < 12; k++)
    i.extrude(rr(k % 3 ? 1.6 : 3, k % 3 ? 4 : 7, 0.8), 2, 0.5, {
      ...DK,
      rz: -30 * k,
      t: [27 * Math.sin(k * 30 * D), 27 * Math.cos(k * 30 * D), 8],
    });
  i.extrude(rr(4.4, 19, 2), 3, 1, { ...DK, rz: -90, t: [8, 0, 9.6] });
  i.extrude(rr(3.6, 25, 1.7), 3, 1, { ...PL, rz: 0, t: [0, 11.5, 11] });
  i.ball(4.2, { ...G, t: [0, 0, 12] });
  for (const s of [-1, 1]) i.ball(9, { h: 7, rz: -s * 38, t: [s * 27, 39, -3], ...G });
  return i;
};

// ---- symbols added for the build ----
const page = (i, w, h, x, y, z, lines = 3, o = {}) => {
  i.extrude(rr(w, h, 6), 6, 1.8, { t: [x, y, z], ...o });
  i.face(
    3.1,
    Array.from({ length: lines }, (_, k) =>
      ln(-w * 0.3, -h * 0.3 + k * 11, k === lines - 1 ? w * 0.05 : w * 0.3, -h * 0.3 + k * 11, 3),
    ).join(""),
  );
};
const starP = (R, r) =>
  soft(
    Array.from({ length: 10 }, (_, k) => {
      const a = (90 + k * 36) * D,
        q = k % 2 ? r : R;
      return [q * Math.cos(a), q * Math.sin(a)];
    }),
    R * 0.12,
  );
const clockAt = (i, x, y, z, s) => {
  i.disc(20 * s, 8 * s, { rx: 90, b: 2 * s, t: [x, y, z], ...G });
  i.disc(15.6 * s, 1.6, { rx: 90, b: 0.6, t: [x, y, z + 4.4 * s], lift: 0.22 });
  i.extrude(rr(2.6 * s, 11 * s, 1.2 * s), 1.6, 0.6, {
    ...DK,
    t: [x, y + 4.6 * s, z + 4.4 * s + 1.6],
  });
  i.extrude(rr(2.6 * s, 9 * s, 1.2 * s), 1.6, 0.6, {
    ...DK,
    rz: -90,
    t: [x + 3.6 * s, y, z + 4.4 * s + 1.6],
  });
  i.ball(2.1 * s, { ...G, t: [x, y, z + 4.4 * s + 2.4] });
};
P.maintenance = I({ rx: 10, ry: -16 }, (i) => {
  const s = 0.94,
    m = { rz: -45 };
  i.tube(
    [
      [0, -2, 0],
      [0, 36, 0],
    ],
    3.1,
    { ...m },
  );
  i.extrude(
    soft(
      [
        [-3, 34],
        [3, 34],
        [5.6, 41],
        [4.6, 48],
        [-4.6, 48],
        [-5.6, 41],
      ],
      1,
    ),
    4,
    1.2,
    m,
  );
  i.lathe(
    [
      [4, -46],
      [7.6, -45],
      [9.2, -41],
      [9.2, -32],
      [7.8, -28],
      [9.2, -23],
      [9, -10],
      [7, -5],
      [4, -3.6],
    ],
    { ...m, ...G, reed: 1 },
  );
  const w = [
    ...arc(0, 31, 16, -66, 64, 20),
    [6.6, 44],
    [6.6, 33],
    [0, 28.5],
    [-6.6, 33],
    [-6.6, 44],
    ...arc(0, 31, 16, 116, 246, 20),
    ...arc(0, -35, 10.5, 122, 418, 30),
  ].map((p) => p.map((v) => v * s));
  i.extrude([w, hole(circ(0, -35 * s, 4.6, 30))], 8, 2, { rz: 45, t: [0, 0, 11] });
});
P.equipment = I({ rx: 18, ry: -30 }, (i) => {
  for (const x of [-25, 25]) i.extrude(rr(7, 8, 1.6), 7, 1.2, { ...DK, t: [x, -41, 12] });
  i.extrude(rr(66, 74, 5), 40, 2.6, { t: [0, -1, 0] });
  for (const k of [-1, 0, 1]) i.disc(5, 5, { rx: 90, b: 1.2, t: [k * 17, 27, 22], ...G });
  i.extrude(rr(56, 48, 4), 4, 1.4, { t: [0, -9, 21], lift: 0.12 });
  i.extrude(rr(42, 24, 3), 1.8, 0.7, { ...DK, t: [0, -15, 23.8] });
  i.face(1, ln(-15, -3, 15, -3, 1.8, "#f2b79a") + ln(-15, 4, 15, 4, 1.8, "#f2b79a"));
  for (const x of [-20, 20])
    i.tube(
      [
        [x, 6.5, 23],
        [x, 6.5, 28],
      ],
      1.6,
      G,
    );
  i.tube(
    [
      [-24, 6.5, 28.5],
      [24, 6.5, 28.5],
    ],
    2.6,
    G,
  );
});
P.functionsheet = I({ rx: 12, ry: -26 }, (i) => {
  page(i, 56, 76, -6, 2, 0, 4);
  i.extrude(starP(22, 10.5), 8, 2.6, { ...G, t: [19, -20, 12] });
  i.extrude(starP(8, 3.8), 4, 1.3, { ...PL, t: [25, 12, 9] });
});
P.enquiry = I({ rx: 14, ry: -24 }, (i) => {
  i.extrude(rr(82, 58, 6), 10, 2.4, { gain: 0.88 });
  i.face(5.1, ln(-34, 23, -12, 3, 2) + ln(34, 23, 12, 3, 2));
  i.extrude(
    soft(
      [
        [-39, 27.5, 4],
        [0, -9, 6],
        [39, 27.5, 4],
      ],
      4,
    ),
    4,
    1.6,
    { t: [0, 0, 6.6], lift: 0.2 },
  );
  i.disc(9, 5, { rx: 90, b: 1.6, t: [0, -6, 10], ...G });
});
P.door = I({ rx: 12, ry: -14 }, (i) => {
  i.extrude(rr(74, 8, 2), 30, 1.6, { t: [0, -42, 8] });
  i.extrude(rr(52, 80, 2), 3, 1, { ...DK, t: [0, 0, -4] });
  i.extrude([rr(62, 84, 3), hole(rr(48, 76, 1.5, 0, -2))], 9, 1.8, {});
  const a = 48,
    w = 46,
    c = Math.cos(a * D),
    s = Math.sin(a * D);
  const o = { ry: -a };
  i.extrude(rr(w, 75, 2), 5, 1.4, {
    ...o,
    t: [-23 + (w / 2) * c, -2, 3 + (w / 2) * s],
    lift: 0.12,
  });
  i.face(
    2.6,
    [-19, 15]
      .map(
        (y) =>
          `<rect x="-15" y="${y - 13}" width="30" height="26" rx="2.5" fill="none" stroke="#6c5663" stroke-width="2"/>`,
      )
      .join(""),
  );
  i.ball(3.6, { ...G, t: [-23 + (w - 6) * c - 3, -3, 3 + (w - 6) * s + 4] });
});
P.roomkey = I({ rx: 10, ry: -18 }, (i) => {
  const k = { rz: -26, t: [-13, -3, 0] };
  i.extrude(
    [
      soft(
        [
          [-3.6, 12],
          [-3.6, -38],
          [3.6, -38],
          [3.6, -34],
          [13, -34],
          [13, -27],
          [3.6, -27],
          [3.6, -22],
          [10, -22],
          [10, -15],
          [3.6, -15],
          [3.6, 12],
        ],
        1.1,
      ),
    ],
    7,
    1.8,
    { ...k },
  );
  i.extrude([circ(0, 24, 15.5), hole(circ(0, 24, 8.6, 40))], 7, 2, k);
  i.extrude(
    [
      soft(
        [
          [-13, -34, 6],
          [13, -34, 6],
          [13, 10, 8],
          [5, 20, 5],
          [-5, 20, 5],
          [-13, 10, 8],
        ],
        5,
      ),
      hole(circ(0, 12, 3.4, 30)),
    ],
    7,
    2,
    { ...G, rz: 20, t: [22, -7, 8] },
  );
  i.face(
    3.6,
    `<text y="17" text-anchor="middle" font-family="Inter, sans-serif" font-weight="700" font-size="17" fill="#63304f">12</text>`,
  );
  i.tube(
    arc(8, 20, 13, -20, 200, 40).map(([x, y]) => [x, y, 9]),
    1.7,
    {},
  );
});
P.umbrella = I({ rx: 20, ry: -18 }, (i) => {
  i.tube([[0, 20, 0], [0, -26, 0], ...arc(-7, -30, 7, 0, -180, 18).map((p) => [...p, 0])], 2.7, G);
  const F = [],
    x = i.xf({ t: [0, -4, 0] }),
    n = 8;
  const at = (u, v) => {
    const a = u * D,
      sc = Math.abs(Math.sin((u * D * n) / 2)),
      ph = v * 84 * D,
      r = 44 * Math.sin(ph) * (1 - 0.05 * sc * v * v);
    return [r * Math.cos(a), 40 * Math.cos(ph) + 4.5 * sc * v ** 4, r * Math.sin(a)];
  };
  for (let k = 0; k < n; k++)
    for (let a = 0; a < 14; a++)
      for (let b = 0; b < 26; b++) {
        const u = k * 45 + (a * 45) / 14,
          u2 = u + 45 / 14,
          v = b / 26,
          v2 = (b + 1) / 26,
          P4 = [at(u, v), at(u2, v), at(u2, v2), at(u, v2)],
          m = ((u + u2) / 2) * D,
          ph = ((v + v2) / 2) * 84 * D,
          puff = 0.22 * Math.cos(((a + 0.5) / 14) * 180 * D);
        let N = [
          Math.sin(ph) * Math.cos(m - puff) * 40,
          Math.cos(ph) * 44,
          Math.sin(ph) * Math.sin(m - puff) * 40,
        ];
        const l = Math.hypot(...N);
        i.quad(
          F,
          x,
          P4,
          N.map((q) => q / l),
          k % 2 ? { ...G } : { lift: 0.06 },
        );
      }
  i.poly(F);
  i.tube(
    [
      [0, 34, 0],
      [0, 42, 0],
    ],
    2,
    G,
  );
});
P.diary = I({ rx: 44, ry: -20 }, (i) => {
  const o = { rx: -90 };
  i.extrude(rr(88, 60, 4), 4, 1.4, { ...o, ...PL, t: [0, -6, 0] });
  for (const s of [-1, 1]) {
    i.extrude(rr(41, 54, 3), 9, 2.4, { ...o, t: [s * 20.6, 0, 0], lift: 0.12 });
    i.face(4.6, [-15, -5, 5, 15].map((y, k) => ln(-12, y, k % 2 ? 6 : 12, y, 2.6)).join(""));
  }
  i.extrude(rr(7, 46, 1), 1.4, 0.5, { ...o, ...G, t: [0, 5.4, -2] });
  i.extrude(
    soft(
      [
        [-3.5, 14],
        [-3.5, -14],
        [0, -9, 1],
        [3.5, -14],
        [3.5, 14],
      ],
      0.8,
    ),
    1.6,
    0.5,
    { ...G, t: [0, -7, 32] },
  );
});
P.sun = I({ rx: 12, ry: -18 }, (i) => {
  for (let k = 0; k < 10; k++) {
    const a = k * 36 * D;
    i.extrude(
      soft(
        [
          [-5, -7],
          [5, -7],
          [2.2, 8],
          [-2.2, 8],
        ],
        2.1,
      ),
      6,
      2,
      { ...(k % 2 ? { lift: 0.06 } : G), rz: -k * 36, t: [36 * Math.sin(a), 36 * Math.cos(a), 0] },
    );
  }
  i.disc(24, 9, { rx: 90, b: 3, lift: 0.08 });
  i.ball(19, { h: 19, ...G, t: [0, 0, 3] });
});
P.hourglass = I({ rx: 16, ry: -20 }, (i) => {
  i.disc(27, 7, { t: [0, -39, 0], ...G });
  for (const [x, z] of [
    [-20, -12],
    [20, -12],
  ])
    i.tube(
      [
        [x, -36, z],
        [x, 36, z],
      ],
      2,
      {},
    );
  const pr = [];
  for (let k = 0; k <= 60; k++) {
    const y = -34 + (68 * k) / 60,
      q = Math.abs(y) / 34;
    pr.push([
      3 +
        17 *
          Math.pow(Math.sin(Math.min(1, q * 1.12) * 90 * D), 1.5) *
          (q > 0.9 ? 1 - (q - 0.9) * 2.2 : 1),
      y,
    ]);
  }
  const cut = (a, b) => pr.filter(([, y]) => y >= a && y <= b);
  i.lathe(cut(-34, -14), { ...G, n: 90 });
  i.lathe(cut(-15.5, 16), { ...V, n: 90, lift: 0.1 });
  i.lathe(cut(14.5, 24), { ...G, n: 90 });
  i.lathe(cut(22.5, 34), { ...V, n: 90, lift: 0.1 });
  for (const [x, z] of [
    [-20, 14],
    [20, 14],
  ])
    i.tube(
      [
        [x, -36, z],
        [x, 36, z],
      ],
      2.2,
      {},
    );
  i.disc(27, 7, { t: [0, 39, 0], ...G });
});
P.bottle = I({ rx: 14, ry: -20 }, (i) => {
  i.lathe(
    [
      [20, -43],
      [22.5, -42],
      [23.5, -39],
      [23.5, 4],
      [22.5, 10],
      [18, 16],
      [11, 20],
      [8.5, 23],
      [8.5, 27],
    ],
    { n: 100 },
  );
  i.lathe(
    [
      [10, 25],
      [11, 26],
      [11, 35],
      [10, 36.5],
      [0.1, 36.5],
    ],
    { ...G, reed: 1 },
  );
  i.lathe(
    [
      [4, 36],
      [4, 42],
      [0.1, 42.5],
    ],
    G,
  );
  i.extrude(rr(20, 5, 2.4), 8, 2, { ...G, t: [-5, 43, 0] });
  i.lathe(
    [
      [23.8, -34],
      [24.3, -33.5],
      [24.3, -2.5],
      [23.8, -2],
    ],
    { ...V, n: 100, lift: 0.12 },
  );
  for (const s of [-1, 1])
    i.extrude(
      bez([
        [
          [0, -12],
          [10, -6],
          [9, 6],
          [0, 13],
        ],
        [
          [0, 13],
          [-9, 6],
          [-10, -6],
          [0, -12],
        ],
      ]).map((p) => p.map((v) => v * 0.72)),
      3,
      1.2,
      { ...(s > 0 ? PL : G), rz: -s * 32, t: [s * 5.5 - 1, -17, 25] },
    );
});
P.gift = I({ rx: 22, ry: -32 }, (i) => {
  i.extrude(rr(60, 46, 3), 52, 2, { t: [0, -18, 0] });
  i.extrude(rr(12, 45, 1), 1.4, 0.5, { ...G, t: [0, -18, 26.6] });
  i.extrude(rr(68, 15, 3.5), 60, 2.2, { t: [0, 10, 0], lift: 0.1 });
  i.extrude(rr(13, 14.5, 1), 1.4, 0.5, { ...G, t: [0, 10, 30.6] });
  i.extrude(rr(13, 59, 1), 1.4, 0.5, { ...G, rx: -90, t: [0, 18, 0] });
  i.extrude(rr(67, 13, 1), 1.4, 0.5, { ...G, rx: -90, t: [0, 18.2, 0] });
  for (const s of [-1, 1])
    i.extrude(
      [
        bez([
          [
            [0, 0],
            [s * 8, 20],
            [s * 30, 24],
            [s * 29, 10],
          ],
          [
            [s * 29, 10],
            [s * 28, 0],
            [s * 10, -3],
            [0, 0],
          ],
        ]),
        bez([
          [
            [s * 7, 4],
            [s * 12, 14],
            [s * 23, 16],
            [s * 23, 10],
          ],
          [
            [s * 23, 10],
            [s * 22, 4],
            [s * 12, 2],
            [s * 7, 4],
          ],
        ]),
      ].map((r, k) => (s > 0 === (k === 0) ? hole(r) : r)),
      10,
      2,
      { ...G, t: [0, 19, 0] },
    );
  i.ball(6, { ...G, t: [0, 22, 3] });
});
P.voucher = I({ rx: 16, ry: -22 }, (i) => {
  const n = 8;
  const out = [
    ...arc(38, -22, 5, -90, 0, 6),
    ...arc(43, 0, n, 270, 90, 16),
    ...arc(38, 22, 5, 0, 90, 6),
    ...arc(-38, 22, 5, 90, 180, 6),
    ...arc(-43, 0, n, 90, -90, 16),
    ...arc(-38, -22, 5, 180, 270, 6),
  ];
  i.extrude(out, 8, 2, { rz: 14 });
  i.face(
    4.1,
    [-18, -9, 0, 9, 18].map((y) => `<circle cx="17" cy="${y}" r="2" fill="#4a3642"/>`).join("") +
      ln(26, -8, 26, 8, 3),
  );
  i.disc(14, 4, { rx: 90, b: 1.2, t: [-11, -2.7, 7], ...G });
  i.extrude(circ(0, 0, 0.1, 6), 0.1, 0.01, { rz: 14, t: [-11, -2.7, 9.3] });
  i.face(0, pound(0.95, "#63304f"));
});
P.rota = I({ rx: 14, ry: -24 }, (i) => {
  i.extrude(rr(68, 64, 9), 12, 2.6, { t: [-5, 1, 0] });
  i.extrude(rr(68, 20, 8), 13, 2.6, { t: [-5, 23, 0.6], ...PL });
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++)
      i.extrude(rr(9, 8, 2), 3.4, 1, {
        ...(r === 0 && c === 1 ? G : { lift: 0.18 }),
        t: [-27.5 + c * 15, 4 - r * 11.5, 7],
      });
  for (const x of [-23, 13])
    i.tube(
      arc(0, 0, 7.5, -60, 240, 22).map(([a, b]) => [x, 33 + b, 1.5 + a]),
      2.5,
      G,
    );
  clockAt(i, 24, -22, 14, 1);
});
P.weekplan = I({ rx: 14, ry: -24 }, (i) => {
  i.extrude(rr(82, 66, 7), 9, 2.4, { t: [-2, 2, 0] });
  for (let c = 0; c < 5; c++) i.extrude(rr(12, 8, 2), 3, 1, { ...PL, t: [-32 + c * 15, 26, 5.5] });
  [
    [0, 1, 1, {}],
    [1, 2, 1, G],
    [3, 2, 1, {}],
    [0, 2, 2, G],
    [2, 2, 2, {}],
    [4, 1, 2, G],
    [1, 2, 3, {}],
    [3, 2, 3, G],
  ].forEach(([c, w, r, o]) =>
    i.extrude(rr(12 + 15 * (w - 1), 9.5, 2.4), 3, 1, {
      ...o,
      ...(o === G ? {} : { lift: 0.2 }),
      t: [-32 + (c + (w - 1) / 2) * 15, 25 - r * 13.5, 5.5],
    }),
  );
  const m = { rz: -38, t: [24, -14, 17] };
  i.extrude(rr(11, 40, 1), 9, 2, { ...m, ...G });
  i.lathe(
    [
      [0.4, -33],
      [1.8, -30.5],
    ],
    { ...m, ...DK },
  );
  i.lathe(
    [
      [1.8, -30.5],
      [5.6, -20],
    ],
    { ...m, lift: 0.2 },
  );
  i.lathe(
    [
      [5.6, 20],
      [5.8, 24],
    ],
    { ...m },
  );
  i.lathe(
    [
      [5.5, 24],
      [5.5, 29],
      [4, 31],
      [0.1, 31.5],
    ],
    { ...m, ...PL },
  );
});
P.timesheet = I({ rx: 12, ry: -26 }, (i) => {
  page(i, 56, 78, -7, 1, 0, 5);
  clockAt(i, 19, -20, 13, 1.1);
});
P.absence = I({ rx: 20, ry: -34 }, (i) => {
  const leg = (x, z) =>
    i.tube(
      [
        [x, -8, z],
        [x * 1.08, -44, z * 1.08],
      ],
      2.8,
      G,
    );
  leg(-19, -19);
  leg(19, -19);
  for (const x of [-19, 19])
    i.tube(
      [
        [x, -6, -20],
        [x, 16, -22],
      ],
      2.8,
      G,
    );
  i.extrude(rr(50, 34, 10), 8, 3, { rx: -5, t: [0, 28, -23] });
  i.extrude(rr(52, 50, 9), 10, 3.6, { rx: -90, t: [0, -4, 2], ...V, lift: 0.08 });
  leg(-19, 22);
  leg(19, 22);
});
P.newstarter = I({ rx: 10, ry: -22 }, (i) => {
  for (const s of [-1, 1])
    i.extrude(
      soft(
        [
          [s * 22 - 4, 46],
          [s * 22 - 4, 45],
          [-3.5 + s * 2, 14],
          [3.5 + s * 2, 14],
          [s * 22 + 4, 45],
          [s * 22 + 4, 46],
        ],
        0.5,
      ),
      3,
      0.9,
      { ...PL, t: [0, 0, s * 1.5] },
    );
  i.extrude(rr(12, 11, 2.5), 7, 1.8, { ...G, t: [0, 14, 2] });
  i.extrude([rr(52, 56, 7), hole(rr(14, 4, 1.9, 0, 21))], 7, 2.2, { t: [0, -17, 0] });
  i.ball(8, { ...G, t: [0, -10, 7] });
  i.extrude(
    soft(
      [
        [-15, -33, 2],
        [15, -33, 2],
        [13, -23, 9],
        [-13, -23, 9],
      ],
      4,
    ),
    6,
    2.4,
    { ...G, t: [0, 0, 5] },
  );
  i.face(3, ln(-9, 38.5, 9, 38.5, 2.6));
});
P.medal = I({ rx: 12, ry: -22 }, (i) => {
  for (const s of [1, -1])
    i.extrude(
      [
        [s * 24 - 8, 44],
        [s * 2 - 8, 2],
        [s * 2 + 8, 2],
        [s * 24 + 8, 44],
      ],
      4,
      1,
      { ...(s > 0 ? V : PL), t: [0, 0, s > 0 ? -2 : 2] },
    );
  i.disc(25, 9, { rx: 90, b: 2.6, t: [0, -18, 4], n: 90, reed: 1 });
  i.disc(20, 1.6, { rx: 90, b: 0.6, t: [0, -18, 9], lift: -0.1 });
  i.extrude(starP(15, 7), 5, 1.9, { ...G, t: [0, -18, 11.5] });
});
P.certificate = I({ rx: 12, ry: -24 }, (i) => {
  i.extrude(rr(84, 60, 5), 6, 1.8, { t: [0, 5, 0] });
  i.face(
    3.1,
    `<rect x="-36" y="-24" width="72" height="48" rx="3" fill="none" stroke="#b85a2b" stroke-width="1.8"/>` +
      ln(-20, -12, 20, -12, 3.4) +
      ln(-26, -1, 14, -1, 2.4) +
      ln(-26, 8, 4, 8, 2.4),
  );
  for (const s of [-1, 1])
    i.extrude(
      soft(
        [
          [-5, 0],
          [-5, -26],
          [0, -21],
          [5, -26],
          [5, 0],
        ],
        0.8,
      ),
      3,
      0.9,
      { ...PL, rz: s * 17, t: [22 + s * 3, -18, 6] },
    );
  i.disc(15, 6, { rx: 90, b: 2, t: [22, -15, 9], ...G, reed: 1 });
  i.disc(8.5, 1.4, { rx: 90, b: 0.5, t: [22, -15, 12.5], lift: 0.15 });
});
P.wallet = I({ rx: 16, ry: -26 }, (i) => {
  i.extrude(rr(58, 34, 3), 2, 0.7, { ...G, rz: 7, t: [-4, 16, -4] });
  i.face(1.1, `<circle r="7" cy="-4" fill="none" stroke="#63304f" stroke-width="2"/>`);
  i.extrude(rr(58, 34, 3), 2, 0.7, { lift: 0.2, t: [2, 12, 0] });
  i.extrude(rr(80, 56, 9), 20, 4.5, { t: [0, -8, 0], ...PL, lift: 0.1 });
  i.extrude(rr(80, 56, 9), 4, 2, { t: [0, -8, 10], gain: 0.95 });
  i.face(
    2.1,
    `<rect x="-35.5" y="-23.5" width="71" height="47" rx="5.5" fill="none" stroke="#6c5663" stroke-width="1.3" stroke-dasharray="3 2.4"/>`,
  );
  i.extrude(
    [
      ...soft(
        [
          [8, -10],
          [41, -10],
          [41, 10],
          [8, 10, 10],
        ],
        3,
      ),
    ],
    7,
    2.4,
    { ...V, t: [0, -8, 14], lift: 0.05 },
  );
  i.ball(4.6, { ...G, t: [19, -8, 18.5] });
});
P.plaster = I({ rx: 14, ry: -20 }, (i) => {
  const o = { rz: 38 };
  i.extrude(rr(94, 34, 16.5), 6, 2.6, { ...o, ...G });
  i.face(
    3.1,
    [-1, 1]
      .flatMap((s) =>
        [-7, 0, 7].flatMap((y) =>
          [27, 35].map((x) => `<circle cx="${s * x}" cy="${y}" r="1.7" fill="#8a5a48"/>`),
        ),
      )
      .join(""),
  );
  i.extrude(rr(34, 31, 4), 4, 1.6, { ...o, t: [0, 0, 4], lift: 0.16 });
  i.face(
    2.1,
    [-8, 0, 8]
      .flatMap((x) => [-7, 0, 7].map((y) => `<circle cx="${x}" cy="${y}" r="1.7" fill="#6c5663"/>`))
      .join(""),
  );
});
P.lock = I({ rx: 14, ry: -26 }, (i) => {
  i.tube(
    [
      [-17, -2, 0],
      [-17, 18, 0],
      ...arc(0, 20, 17, 180, 0, 40).map((p) => [...p, 0]),
      [17, 18, 0],
      [17, -2, 0],
    ],
    5,
    {},
  );
  i.extrude(rr(62, 50, 9), 24, 4, { t: [0, -19, 0] });
  i.extrude(rr(34, 34, 17), 3, 1.2, { ...G, t: [0, -19, 13] });
  i.extrude(circ(0, 0, 5), 2, 0.7, { ...DK, t: [0, -15, 15] });
  i.extrude(
    soft(
      [
        [-2.6, 0],
        [-4.2, -13],
        [4.2, -13],
        [2.6, 0],
      ],
      0.8,
    ),
    2,
    0.7,
    { ...DK, t: [0, -16, 15] },
  );
});
P.till = I({ rx: 22, ry: -32 }, (i) => {
  i.extrude(rr(80, 22, 4), 56, 2.6, { t: [0, -32, 0] });
  i.extrude(rr(66, 14, 2), 2, 0.7, { t: [0, -32, 28.6], lift: 0.14 });
  i.extrude(rr(16, 4, 1.9), 4, 1.3, { ...G, t: [0, -31, 31] });
  i.extrude(rr(9, 28, 2), 7, 1.6, { t: [-14, 10, -20] });
  i.extrude(rr(68, 30, 4), 30, 2.6, { t: [0, -8, -8], gain: 0.94 });
  i.extrude(rr(62, 40, 4), 7, 2, { rx: -52, t: [0, -8, 11], lift: 0.05 });
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++) {
      const y = 11 - r * 11,
        cs = Math.cos(52 * D),
        sn = Math.sin(52 * D);
      i.extrude(rr(c === 3 ? 13 : 10, 8, 2), 4, 1.3, {
        ...(c === 3 ? G : { lift: 0.18 }),
        rx: -52,
        t: [-21 + c * 13.6, -8 + y * cs + 4 * sn, 11 - y * sn + 4 * cs],
      });
    }
  i.extrude(rr(50, 28, 4), 7, 2, { t: [-3, 29, -16] });
  i.extrude(rr(42, 20, 2.5), 1.6, 0.6, { ...DK, t: [-3, 29, -12.2] });
  i.face(
    0.9,
    `<text x="17" y="6" text-anchor="end" font-family="Inter, sans-serif" font-weight="700" font-size="17" fill="#ffd3b6">£</text>` +
      ln(-16, 0, -2, 0, 2.6, "#f2b79a"),
  );
});
P.thermometer = I({ rx: 10, ry: -20 }, (i) => {
  const o = { rz: -24 };
  i.extrude(soft([...arc(0, -28, 17, 120, 420, 40), ...arc(0, 34, 9.5, 0, 180, 24)], 0.01), 13, 4, {
    ...o,
  });
  i.extrude(circ(0, -28, 11), 3, 1.2, { ...o, ...PL, t: [0, 0, 7] });
  i.extrude(rr(7, 58, 3.4, 0, 8), 2.4, 1, { ...o, t: [0, 0, 7], lift: 0.25 });
  i.extrude(rr(5.4, 38, 2.6, 0, -6), 3, 1.1, { ...o, ...PL, t: [0, 0, 8] });
  for (let k = 0; k < 4; k++) i.extrude(rr(11, 3.6, 1.7, 18, 0 + k * 10.5), 4, 1.4, { ...o, ...G });
});
P.spray = I({ rx: 12, ry: -24 }, (i) => {
  i.lathe(
    [
      [17, -45],
      [20, -44],
      [21, -41],
      [21, -16],
      [19, -8],
      [11, 3],
      [8, 7],
      [8, 10],
    ],
    { n: 100, t: [4, 0, 0] },
  );
  i.lathe(
    [
      [21.3, -37],
      [21.8, -36.5],
      [21.8, -20],
      [21.3, -19.5],
    ],
    { ...PL, n: 100, t: [4, 0, 0] },
  );
  i.lathe(
    [
      [9, 9],
      [10, 10],
      [10, 17],
      [9, 18],
    ],
    { ...G, t: [4, 0, 0], reed: 1 },
  );
  i.extrude(
    bez([
      [
        [-10, 20],
        [-13, 14],
        [-13, 8],
        [-18, 2],
      ],
      [
        [-18, 2],
        [-13, 2],
        [-8, 8],
        [-5, 20],
      ],
    ]),
    5,
    1.6,
    { ...G, t: [-4, 0, 0] },
  );
  i.extrude(
    soft(
      [
        [-24, 22, 2],
        [24, 20, 4],
        [26, 31, 8],
        [6, 38, 6],
        [-24, 34, 3],
      ],
      3,
    ),
    13,
    3.4,
    { t: [2, 0, 0] },
  );
  i.extrude(rr(6, 9, 1.5), 9, 1.8, { ...G, t: [-24, 28, 0] });
  for (const [y, r] of [
    [38, 2.4],
    [28, 2.7],
    [18, 2.4],
  ])
    i.ball(r, { ...V, t: [-36, y, 0] });
});
P.folder = I({ rx: 14, ry: -26 }, (i) => {
  i.extrude(
    soft(
      [
        [-41, -32],
        [41, -32],
        [41, 25],
        [0, 25],
        [-7, 34],
        [-41, 34],
      ],
      4,
    ),
    5,
    1.8,
    { gain: 0.88, t: [0, 0, -8] },
  );
  i.extrude(rr(68, 50, 3), 2, 0.7, { lift: 0.24, t: [3, 6, -3] });
  i.face(1.1, ln(-26, -18, 18, -18, 2.6));
  i.extrude(rr(68, 48, 3), 2, 0.7, { ...G, t: [1, 2, 1] });
  i.extrude(rr(84, 50, 5), 6, 2.2, { t: [0, -9, 8], lift: 0.03 });
  i.extrude(rr(30, 13, 2.5), 2.4, 0.9, { ...PL, t: [-18, -2, 12] });
  i.face(1.3, ln(-9, 0, 9, 0, 2.4, "#ffd3b6"));
});
P.audit = I({ rx: 12, ry: -26 }, (i) => {
  page(i, 56, 78, -8, 2, 0, 5);
  const x = 15,
    y = -13;
  i.disc(16, 2, { rx: 90, t: [x, y, 12], lift: 0.2 });
  i.extrude(tick(0.95), 3.4, 1.2, { ...PL, t: [x - 0.5, y - 1, 15] });
  i.extrude([circ(x, y, 22), hole(circ(x, y, 16))], 8, 2.6, { ...G, t: [0, 0, 13] });
  i.tube(
    [
      [x + 16, y - 16, 13],
      [x + 29, y - 29, 13],
    ],
    5,
    PL,
  );
});
P.scales = I({ rx: 14, ry: -20 }, (i) => {
  i.disc(22, 6, { t: [0, -42, 0], ...G });
  i.lathe(
    [
      [9, -39],
      [5, -36],
      [3.6, -30],
      [3.2, 24],
      [5, 28],
      [5, 31],
    ],
    {},
  );
  i.tube(
    [
      [-36, 24, 0],
      [-18, 27, 0],
      [0, 29, 0],
      [18, 27, 0],
      [36, 24, 0],
    ],
    2.8,
    G,
  );
  i.ball(6, { ...G, t: [0, 34, 0] });
  for (const s of [-1, 1]) {
    for (const [dx, dz] of [
      [-13, 0],
      [13, 0],
    ])
      i.tube(
        [
          [s * 34, 24, 0],
          [s * 34 + dx, -8, dz],
        ],
        1.2,
        { ...V },
      );
    const b = [];
    for (let k = 0; k <= 24; k++) {
      const a = (-90 + (k * 90) / 24) * D;
      b.push([16 * Math.cos(a), -8 + 11 * Math.sin(a)]);
    }
    i.lathe(b, { t: [s * 34, 0, 0], n: 80 });
    i.disc(16.4, 2, { t: [s * 34, -8, 0], lift: -0.08, b: 0.8 });
  }
});
P.exit = I({ rx: 10, ry: -24 }, (i) => {
  for (const x of [-22, 22])
    i.tube(
      [
        [x, 28, 0],
        [x, 42, 0],
      ],
      2,
      G,
    );
  i.extrude(rr(88, 58, 8), 9, 2.6, {});
  i.extrude(rr(77, 47, 5), 3, 1, { ...PL, t: [0, 0, 4.5] });
  i.face(
    1.6,
    `<text y="-1" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="24" letter-spacing="1" fill="#fff4ec">EXIT</text>`,
  );
  i.extrude(
    soft(
      [
        [-24, -3.4],
        [8, -3.4],
        [8, -10],
        [24, 0],
        [8, 10],
        [8, 3.4],
        [-24, 3.4],
      ],
      1.2,
    ),
    3.4,
    1.2,
    { ...G, t: [0, -12, 7.5] },
  );
});
P.pin = I({ rx: 14, ry: -8 }, (i) => {
  i.extrude(
    [
      circ(0, 0, 30, 80).map(([x, y]) => [x, y * 0.42]),
      hole(circ(0, 0, 20, 80).map(([x, y]) => [x, y * 0.42])),
    ],
    4,
    1.4,
    { t: [0, -39, 0], ...V },
  );
  const pr = [[0.2, -42]];
  for (let k = 1; k <= 70; k++) {
    const y = -42 + (84 * k) / 70;
    const c = 16,
      R = 26;
    const yt = c - R * 0.62;
    pr.push(
      y < yt
        ? [R * 0.785 * Math.pow((y + 42) / (yt + 42), 0.86), y]
        : [Math.sqrt(Math.max(0, R * R - (y - c) ** 2)), y],
    );
  }
  i.lathe(pr, { ...G, n: 110 });
  i.disc(13.5, 5, { rx: 90, b: 1.8, t: [2, 15, 24], lift: 0.14 });
});
P.plug = I({ rx: 14, ry: -24 }, (i) => {
  const o = { rz: -32 };
  i.tube(
    [
      [0, -20, 0],
      [0, -30, 0],
      [0, -36, 0],
      [-2, -43, 0],
      [-7, -49, 0],
      [-14, -52, 0],
      [-22, -51, 0],
      [-29, -47, 0],
      [-33, -40, 0],
      [-34, -32, 0],
    ],
    4,
    { ...V, rz: -16 },
  );
  for (const x of [-12, 12])
    i.extrude(rr(7, 24, 1.8), 6, 1.5, {
      ...G,
      ...o,
      t: [
        x * Math.cos(32 * D) + 34 * Math.sin(32 * D),
        34 * Math.cos(32 * D) - x * Math.sin(32 * D),
        0,
      ],
    });
  i.extrude(
    soft(
      [
        [-22, 22, 5],
        [-22, -2, 12],
        [-9, -22, 5],
        [9, -22, 5],
        [22, -2, 12],
        [22, 22, 5],
      ].map(([x, y, r]) => [x, y, r]),
      5,
    ),
    24,
    5,
    { ...o },
  );
  i.extrude(rr(46, 7, 3), 27, 2.6, {
    ...o,
    t: [21 * Math.sin(32 * D), 21 * Math.cos(32 * D), 0],
    lift: 0.08,
  });
  i.extrude(
    soft(
      [
        [3, 11],
        [-9, -3],
        [-1.5, -3],
        [-4, -13],
        [9, 2],
        [1.5, 2],
      ],
      1,
    ),
    3,
    1,
    { ...G, ...o, t: [0, 1, 13.5] },
  );
});
P.help = I({ rx: 12, ry: -24 }, (i) => {
  i.disc(42, 13, { rx: 90, b: 4, n: 100 });
  i.disc(34, 2, { rx: 90, t: [0, 0, 6.8], lift: -0.1, b: 0.8, n: 90 });
  i.tube(
    [
      ...arc(0, 9, 11.5, 165, -40, 34).map((p) => [...p, 12]),
      [4.5, -2, 12],
      [1, -6, 12],
      [0, -11, 12],
    ],
    4.2,
    { ...G, n: 22 },
  );
  i.ball(5, { ...G, t: [0, -22, 12] });
});
P.bell = I({ rx: 12, ry: -20 }, (i) => {
  i.ball(7.5, { ...G, t: [0, -34, 4] });
  i.lathe(
    [
      [36, -31],
      [38.5, -30],
      [39, -27.5],
      [37, -25],
      [31.5, -19],
      [28.5, -10],
      [27, 2],
      [25, 14],
      [20, 24],
      [13, 30],
      [5, 33],
      [0.1, 33.5],
    ]
      .flatMap((p, k, a) =>
        k < a.length - 1
          ? Array.from({ length: 10 }, (_, s) => s / 10).map((t) => {
              const q = a[Math.max(0, k - 1)],
                n = a[k + 1],
                m = a[Math.min(a.length - 1, k + 2)];
              return [0, 1].map(
                (j) =>
                  0.5 *
                  (2 * p[j] +
                    (n[j] - q[j]) * t +
                    (2 * q[j] - 5 * p[j] + 4 * n[j] - m[j]) * t * t +
                    (3 * p[j] - q[j] - 3 * n[j] + m[j]) * t * t * t),
              );
            })
          : [p],
      )
      .map(([r, y]) => [Math.max(0.1, r), y]),
    { n: 110 },
  );
  i.lathe(
    [
      [32, -20.5],
      [32.8, -19.5],
      [31.8, -18],
    ],
    { ...G, n: 110 },
  );
  i.tube(
    arc(0, 38, 6.5, -50, 230, 30).map((p) => [...p, 0]),
    2.8,
    G,
  );
});
P.me = I({ rx: 10, ry: -18 }, (i) => {
  person(i, 0, 0, 1.5, {}, 6);
  i.lathe(
    [
      [10, 14.5],
      [11.5, 15.5],
      [11, 17],
      [9, 18],
    ].map(([r, y]) => [r, y - 1]),
    { ...G, sz: 0.8 },
  );
  i.extrude(rr(13, 10, 2.5), 3, 1, { ...G, rx: -8, t: [10, -16, 17.5] });
});
// the large pictures on the phone Home's cards
for (const [k, f] of Object.entries(S)) P["card-" + k] = f;

export const icons = P;
