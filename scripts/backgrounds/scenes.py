"""Header background scenes (see generate.py). Each function returns SVG markup for a w x h box.

The colours are the Sunrise values from src/app/globals.css and mixes of them; no other hues.
Home prints white text on these pictures, so every part of a picture is dark enough for it
(4.5:1) except the "sky corner" of the wide shape: the far right, and the top right above the
figures, where no text sits. Only there may the light go up to peach and cream. The phone shape
has text nearly everywhere, so all of it stays dark enough.
"""
import math, random

NIGHT = '#1e141b'   # dark --background
INK = '#3f2434'     # --foreground
DEEP = '#63304f'    # --primary-hover
PLUM = '#7b3f66'    # --primary
ROSE = '#b5698f'    # --highlight
PEACH = '#f2b79a'   # --accent
APRICOT = '#ffd3b6' # --home-band, middle stop
CREAM = '#fff4e3'   # --home-band, first stop


def _rgb(c):
    return [int(c[i:i + 2], 16) for i in (1, 3, 5)]


def mix(a, b, t):
    """a at t = 0, b at t = 1."""
    return '#' + ''.join(f'{round(x + (y - x) * t):02x}' for x, y in zip(_rgb(a), _rgb(b)))


def _lum(c):
    f = [v / 255 / 12.92 if v / 255 <= .04045 else ((v / 255 + .055) / 1.055) ** 2.4 for v in _rgb(c)]
    return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]


# PEACH darkened by ROSE, then softened with it: how the warm colours look where they must stay dark.
EMBER = mix('#' + ''.join(f'{x * y // 255:02x}' for x, y in zip(_rgb(PEACH), _rgb(ROSE))), mix(ROSE, PLUM, .35), .42)


def dim(c, limit=.155):
    """The colour, darkened until white text is readable on it (limit .183 = 4.5:1): warm colours
    towards ember, so they stay warm, and the others towards deep plum."""
    r, _, b = _rgb(c)
    dark = EMBER if r - b > 45 else DEEP
    t = 0
    while _lum(mix(c, dark, t)) > limit and t < 1:
        t += .02
    return mix(c, dark, min(t, 1))


def ramp(t, stops=(NIGHT, INK, DEEP, PLUM, ROSE, PEACH, APRICOT, CREAM)):
    t = min(max(t, 0), 1) * (len(stops) - 1)
    i = min(int(t), len(stops) - 2)
    return mix(stops[i], stops[i + 1], t - i)


def low_ramp(t):
    """The same climb from night to warm light, every step of it dark enough for white text."""
    return dim(ramp(t, (NIGHT, INK, DEEP, PLUM, mix(PLUM, ROSE, .55), EMBER, mix(EMBER, PEACH, .1))))


def open_sky(x, y, w, h):
    """True where no text sits, so the light may be bright (see the note at the top)."""
    return w > 600 and (x > w * .89 or (x > w * .66 and y < h * .4))


def lit(c, w, h, *points):
    """The colour as it is in the open sky, dimmed anywhere else."""
    return c if all(open_sky(x, y, w, h) for x, y in points) else dim(c)


def _linear(uid, stops, x1=0, y1=0, x2=0, y2=1):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{uid}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'


def _glow(uid, cx, cy, rx, ry, c, top):
    """A soft light that fades to nothing at its edge."""
    s = ''.join(f'<stop offset="{o}" stop-color="{c}" stop-opacity="{top * k:.3f}"/>'
                for o, k in [(0, 1), (.2, .8), (.4, .5), (.6, .24), (.8, .07), (1, 0)])
    return (f'<radialGradient id="{uid}">{s}</radialGradient>'
            f'<ellipse cx="{cx:.0f}" cy="{cy:.0f}" rx="{rx:.0f}" ry="{ry:.0f}" fill="url(#{uid})"/>')


def daylight(x, y, w, h):
    """How far the light may come up here: 0 wherever text can sit, rising to 1 in the open sky."""
    if w < 600:
        return 0
    corner = 1 - math.hypot((x - w) / (w * .37), y / (h * .46))
    side = 1 - math.hypot((x - w) / (w * .112), (y - h * .3) / (h * .8))
    v = min(max(corner, side, 0) * 2, 1)
    return v * v * (3 - 2 * v)


def _daylight_mask(uid, w, h):
    """The same rule as a mask: the picture's bright copy is laid over its dark one through it."""
    fade = [(0, 1), (.5, 1), (.62, .84), (.75, .5), (.87, .16), (1, 0)]
    s = ''.join(f'<stop offset="{o}" stop-color="#fff" stop-opacity="{a}"/>' for o, a in fade)
    return (f'<radialGradient id="dg{uid}">{s}</radialGradient>'
            f'<mask id="dm{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="{w}" height="{h}">'
            f'<ellipse cx="{w}" cy="0" rx="{w * .37:.0f}" ry="{h * .46:.0f}" fill="url(#dg{uid})"/>'
            f'<ellipse cx="{w}" cy="{h * .3:.0f}" rx="{w * .112:.0f}" ry="{h * .8:.0f}" fill="url(#dg{uid})"/></mask>')


def _sky(uid, w, h, stops, **k):
    return f'<defs>{_linear(uid, stops, **k)}</defs><rect width="{w}" height="{h}" fill="url(#{uid})"/>'


def _stars(r, n, w, h, depth):
    out = []
    for _ in range(n):
        x, y = r.random() * w, r.random() * h * depth
        o = r.uniform(.35, .9) if open_sky(x, y, w, h) else r.uniform(.12, .24)
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r.choice([.8, 1, 1.3])}" fill="{CREAM}" opacity="{o:.2f}"/>')
    return ''.join(out)


def _smooth(pts):
    """A soft curve through the points."""
    d = f'M{pts[0][0]:.1f} {pts[0][1]:.1f}'
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        d += (f'C{p1[0] + (p2[0] - p0[0]) / 6:.1f} {p1[1] + (p2[1] - p0[1]) / 6:.1f} '
              f'{p2[0] - (p3[0] - p1[0]) / 6:.1f} {p2[1] - (p3[1] - p1[1]) / 6:.1f} {p2[0]:.1f} {p2[1]:.1f}')
    return d


def aurora(uid, w, h):
    """Curtains of light made of fine rays: rose and plum on the left, peach and cream at the top right."""
    wide = w > 600
    n = 84 if wide else 40

    def curtains(tag, colours):
        r = random.Random(9)
        out = ''
        for k, c in enumerate(colours):
            out += (f'<linearGradient id="{tag}{k}{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{c}" stop-opacity="0"/>'
                    f'<stop offset=".6" stop-color="{c}" stop-opacity=".45"/><stop offset=".9" stop-color="{c}"/><stop offset="1" stop-color="{c}" stop-opacity="0"/></linearGradient>'
                    f'<g fill="url(#{tag}{k}{uid})">')
            glow = .7
            for i in range(-1, n + 1):
                x = i / n
                foot = h * (.5 + .27 * k - .26 * x + .13 * math.sin(x * (7 if wide else 4.6) + k * 1.9) + .05 * math.sin(x * 15 + k * 2.3))
                glow = min(max(glow + r.uniform(-.22, .22), .35), 1)
                tall = h * (.62 + .22 * glow)
                out += f'<rect x="{x * w:.0f}" y="{foot - tall:.0f}" width="{w / n * 1.5:.1f}" height="{tall:.0f}" opacity="{glow:.2f}"/>'
            out += '</g>'
        return out
    soft = f'<filter id="bl{uid}" x="-5%" y="-10%" width="110%" height="120%"><feGaussianBlur stdDeviation="{7 if wide else 5} 4"/></filter>'
    out = (f'<defs>{soft}{_daylight_mask(uid, w, h) if wide else ""}</defs>' + _sky(f'av{uid}', w, h, [(0, NIGHT), (.5, INK), (1, DEEP)], x2=1, y2=.4)
           + f'<g filter="url(#bl{uid})">{curtains("ad", [mix(PLUM, ROSE, .4), EMBER, mix(DEEP, PLUM, .8)])}</g>')
    if wide:
        out += (f'<g mask="url(#dm{uid})"><rect width="{w}" height="{h}" fill="{mix(ROSE, PEACH, .4)}"/>'
                f'<g filter="url(#bl{uid})">{curtains("ab", [CREAM, APRICOT, mix(ROSE, PEACH, .75)])}</g></g>')
    return out


def tide(uid, w, h):
    """Long swells drawn in fine lines, catching the light at the top right."""
    wide = w > 600
    out = [_sky(f'tg{uid}', w, h, [(0, NIGHT), (.5, INK), (1, DEEP)], x2=1),
           _glow(f'tl{uid}', w * .95, 0, w * (.42 if wide else .9), h * .75, PEACH if wide else dim(PEACH), .85)]
    # The line colour is a light of its own: cream by the corner, dimmed well before any text.
    far = dim(PEACH)
    stops = ([(0, CREAM), (.3, APRICOT), (.52, PEACH), (.72, far), (1, dim(ROSE, .12))] if wide
             else [(0, far), (.6, dim(ROSE)), (1, PLUM)])
    out.append(f'<defs><radialGradient id="ts{uid}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" '
               f'gradientTransform="translate({w} 0) scale({w * (.42 if wide else 1):.0f} {h * (.6 if wide else 1):.0f})">'
               + ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops) + '</radialGradient></defs>')
    n = 24
    for i in range(n):
        y0 = h * (.02 + 1.0 * i / n)
        amp = h * .08 * (1 + .6 * math.sin(i * .7))
        pts = []
        for k in range(41):
            x = w * k / 40
            pts.append((x, y0 + amp * math.sin(k / 40 * math.pi * 2.2 + i * .35) + amp * .4 * math.sin(k / 40 * math.pi * 5 + i)))
        line = ' '.join(f'{x:.1f},{y:.1f}' for x, y in pts)
        if i % 5 == 2:
            out.append(f'<polygon points="0,{h} {line} {w},{h}" fill="{DEEP if i % 2 else NIGHT}" opacity=".28"/>')
        out.append(f'<polyline points="{line}" fill="none" stroke="url(#ts{uid})" stroke-width="{1.6 if i % 3 else 2.2}" opacity="{.5 + .4 * (i % 4) / 3:.2f}"/>')
    return ''.join(out)


def skyline(uid, w, h):
    """The city before dawn: a peach moon, a rose horizon and lit windows."""
    r = random.Random(3)
    wide = w > 600
    s = min(w, h)
    mx, my, mr = w * .9, h * (.2 if wide else .32), s * (.075 if wide else .055)
    out = [_sky(f'sk{uid}', w, h, [(0, NIGHT), (.3, INK), (.62, PLUM), (.85, dim(ROSE)), (1, dim(PEACH))]),
           _glow(f'sg{uid}', mx, my, w * (.26 if wide else .5), h * .62, ROSE if wide else dim(ROSE), .8),
           _stars(r, 46, w, h, .45),
           _glow(f'sm{uid}', mx, my, mr * 3, mr * 3, PEACH if wide else dim(PEACH), .75),
           f'<circle cx="{mx:.0f}" cy="{my:.0f}" r="{mr:.0f}" fill="{APRICOT if wide else dim(APRICOT, .175)}"/>']
    for layer, (col, hmin, hmax, on) in enumerate([(mix(DEEP, PLUM, .35), .28, .52, 0), (mix(NIGHT, INK, .45), .22, .56, .36)]):
        x = -10
        while x < w:
            bw = r.uniform(w * .03, w * .07) if wide else r.uniform(w * .07, w * .13)
            y = h - h * r.uniform(hmin, hmax)
            out.append(f'<rect x="{x:.0f}" y="{y:.0f}" width="{bw:.0f}" height="{h - y:.0f}" fill="{col}"/>')
            roof = r.random()
            if roof < .3:
                out.append(f'<path d="M{x + bw * .5:.0f} {y:.0f}v-{h * .07:.0f}" stroke="{col}" stroke-width="2"/>')
            elif roof < .55:
                out.append(f'<rect x="{x + bw * .22:.0f}" y="{y - h * .03:.0f}" width="{bw * .56:.0f}" height="{h * .04:.0f}" fill="{col}"/>')
            if layer == 1:
                for wy in range(int(y + 8), int(h - 6), 11):
                    for wx in range(int(x + 5), int(x + bw - 6), 9):
                        if r.random() < on:
                            c = lit(r.choice([PEACH, APRICOT, APRICOT]), w, h, (wx, wy))
                            out.append(f'<rect x="{wx}" y="{wy}" width="4" height="5" fill="{c}" opacity="{r.uniform(.6, 1):.2f}"/>')
            x += bw + r.uniform(2, 8)
    return ''.join(out)


def coast(uid, w, h):
    """The sun on the water, two headlands and the lighthouse."""
    wide = w > 600
    sea = h * .7
    sx, sr = w * (.955 if wide else .5), h * (.17 if wide else .13)
    sun = CREAM if wide else dim(APRICOT, .175)
    halo = APRICOT if wide else dim(PEACH)
    out = [_sky(f'cs{uid}', w, h, [(0, INK), (.34, PLUM), (.58, dim(ROSE)), (.7, dim(PEACH))]),
           _glow(f'ce{uid}', sx, sea, w * (.5 if wide else 1), h * .55, dim(PEACH), .95),
           _glow(f'cg{uid}', sx, sea, w * (.088 if wide else .6), h * .75, halo, .95),
           f'<circle cx="{sx:.0f}" cy="{sea - h * .03:.0f}" r="{sr:.0f}" fill="{sun}"/>']
    # Thin bars of cloud.
    for x, y, L in [(.1, .2, .2), (.3, .32, .24), (.5, .14, .16), (.6, .4, .16)] + ([(.8, .16, .17), (.89, .3, .16)] if wide else []):
        out.append(f'<rect x="{x * w:.0f}" y="{y * h:.0f}" width="{L * w:.0f}" height="{h * .014:.0f}" rx="{h * .007:.0f}" fill="{lit(PEACH, w, h, (x * w, y * h))}" opacity=".5"/>')
    out.append(f'<defs>{_linear(f"cw{uid}", [(0, mix(DEEP, PLUM, .8)), (.45, DEEP), (1, NIGHT)])}</defs>'
               f'<rect y="{sea:.0f}" width="{w}" height="{h - sea:.0f}" fill="url(#cw{uid})"/>')
    for k in range(9):
        y = sea + h * (.025 + k * .031)
        half = w * (.016 + .0045 * (k * 1.7 % 4) + k * .001) if wide else w * (.09 + .03 * (k * 1.7 % 4))
        out.append(f'<path d="M{sx - half:.0f} {y:.0f}h{half * 2:.0f}" stroke="{sun if wide else dim(PEACH)}" stroke-width="2.4" stroke-linecap="round" opacity="{.95 - k * .08:.2f}"/>')
    land, near = mix(INK, DEEP, .45), mix(NIGHT, INK, .6)
    out.append(f'<path d="{_smooth([(-5, h * .5), (w * .1, h * .45), (w * .22, h * .54), (w * .33, h * .63), (w * .42, sea + 1)])}L-5 {sea + 1:.0f}Z" fill="{land}"/>')
    out.append(f'<path d="{_smooth([(-5, h * .6), (w * .08, h * .585), (w * .17, h * .65), (w * .25, sea + 1)])}L-5 {sea + 1:.0f}Z" fill="{near}"/>')
    # The headland with the lighthouse stands dark against the light.
    lx = w * (.8 if wide else .88)
    ly = h * .6
    a, b = (.68, .9) if wide else (.7, 1.02)
    out.append(f'<path d="{_smooth([(w * a, sea + 1), (lx - w * .05, h * .635), (lx, ly), (lx + w * .035, h * .625), (w * b, sea + 1)])}Z" fill="{near}"/>')
    top = h * (.3 if wide else .36)
    if wide:
        out.append(f'<defs><linearGradient id="cb{uid}"><stop offset="0" stop-color="{PEACH}" stop-opacity="0"/><stop offset="1" stop-color="{PEACH}"/></linearGradient></defs>'
                   f'<path d="M{lx:.0f} {top + 5:.0f} L{w * .5:.0f} {top - h * .19:.0f} L{w * .5:.0f} {top + h * .02:.0f}Z" fill="url(#cb{uid})" opacity=".45"/>')
    out.append(f'<path d="M{lx - 8:.0f} {ly + 3:.0f} L{lx - 5:.0f} {top + 10:.0f} h10 L{lx + 8:.0f} {ly + 3:.0f}Z" fill="{near}"/>'
               f'<rect x="{lx - 8:.0f}" y="{top + 9:.0f}" width="16" height="3" fill="{near}"/>'
               f'<rect x="{lx - 4:.0f}" y="{top:.0f}" width="8" height="9" fill="{CREAM if wide else dim(APRICOT, .175)}"/>'
               f'<path d="M{lx - 7:.0f} {top:.0f}h14l-7 -8Z" fill="{near}"/>')
    return ''.join(out)


def alpine(uid, w, h):
    """First light on the peaks, mist in the valleys and a lodge with its lamps on."""
    r = random.Random(7)
    wide = w > 600
    sx, sy, sr = w * (.835 if wide else .74), h * (.2 if wide else .4), h * (.12 if wide else .1)
    out = [_sky(f'al{uid}', w, h, [(0, INK), (.4, PLUM), (.75, dim(ROSE))]),
           _stars(r, 60 if wide else 26, w, h, .4),
           _glow(f'ae{uid}', sx, sy, w * (.42 if wide else .9), h * .8, dim(PEACH), .9),
           _glow(f'ag{uid}', sx, sy, w * (.15 if wide else .6), h * (.31 if wide else .6), PEACH if wide else dim(PEACH), .9),
           f'<circle cx="{sx:.0f}" cy="{sy:.0f}" r="{sr:.0f}" fill="{CREAM if wide else dim(APRICOT, .175)}"/>']
    # The far range: each peak has a sunlit cap and a side in shade.
    peaks = ([(-.02, .5), (.09, .36), (.17, .52), (.26, .42), (.34, .55), (.46, .33), (.55, .54), (.66, .45), (.73, .56),
              (.8, .47), (.88, .55), (.955, .2), (1.03, .5)] if wide else
             [(-.05, .55), (.13, .4), (.3, .58), (.47, .48), (.6, .62), (.88, .36), (1.06, .56)])
    P = [(x * w, y * h) for x, y in peaks]
    far = mix(DEEP, PLUM, .55)
    out.append(f'<path d="M{P[0][0]:.0f} {h} L' + ' L'.join(f'{x:.0f} {y:.0f}' for x, y in P) + f' L{P[-1][0]:.0f} {h}Z" fill="{far}"/>')
    for i in range(1, len(P) - 1, 2):
        (ax, ay), (px, py), (bx, by) = P[i - 1], P[i], P[i + 1]
        f = .42
        L = (px + (ax - px) * f, py + (ay - py) * f)
        R = (px + (bx - px) * f, py + (by - py) * f)
        m = (px + (R[0] - px) * .12, max(L[1], R[1]) + h * .02)
        q = ((L[0] + m[0]) / 2, min(L[1], m[1]) - h * .015)
        z = ((R[0] + m[0]) / 2, min(R[1], m[1]) - h * .015)
        sunny = lit(APRICOT, w, h, L, m)
        shade = lit(ROSE, w, h, (px, py), R) if open_sky(px, py, w, h) else dim(ROSE, .11)
        near_sun, away = (sunny, shade) if px > sx else (shade, sunny)
        out.append(f'<path d="M{px:.0f} {py:.0f}L{L[0]:.0f} {L[1]:.0f}L{q[0]:.0f} {q[1]:.0f}L{m[0]:.0f} {m[1]:.0f}Z" fill="{near_sun}"/>'
                   f'<path d="M{px:.0f} {py:.0f}L{m[0]:.0f} {m[1]:.0f}L{z[0]:.0f} {z[1]:.0f}L{R[0]:.0f} {R[1]:.0f}Z" fill="{away}"/>')

    def ridge(base, amp, top, foot, seed, k):
        rr = random.Random(seed)
        pts, x = [], -.02 * w
        while x < w * 1.25:
            pts.append((x, h * base - rr.uniform(0, amp) * h))
            x += rr.uniform(.05, .1) * w * (1 if wide else 1.7)
        d = 'M' + ' L'.join(f'{a:.0f} {b:.0f}' for a, b in pts) + f' L{pts[-1][0]:.0f} {h} L{pts[0][0]:.0f} {h}Z'
        return f'<defs>{_linear(f"ar{k}{uid}", [(0, top), (1, foot)])}</defs><path d="{d}" fill="url(#ar{k}{uid})"/>'
    # Each range is darker than the one behind and fades into mist at its foot.
    out.append(ridge(.72, .14, DEEP, dim(ROSE, .12), 1, 0))
    out.append(ridge(.84, .12, mix(INK, DEEP, .5), PLUM, 2, 1))
    out.append(ridge(.95 if wide else .8, .07 if wide else .03, mix(NIGHT, INK, .6), INK, 3, 2))
    dark = mix(NIGHT, INK, .35)
    cx, cy = w * (.945 if wide else .7), h * (.86 if wide else .72)
    pines = [(-74, 40), (-58, 54), (-44, 36), (40, 48), (54, 62), (70, 42)]
    if wide:
        pines += [(x * w - cx, 26 + 24 * r.random()) for x in (.03, .05, .065, .2, .22, .38, .4, .415, .56, .58, .7, .715, .73)]
    for dx, t in pines:
        x, y = cx + dx, cy + 20
        for j in range(3):
            hw = t * (.13 + .065 * j)
            yy = y - t + t * .27 * j
            out.append(f'<path d="M{x:.0f} {yy:.0f}l{hw:.0f} {t * .42:.0f}h-{hw * 2:.0f}Z" fill="{dark}"/>')
        out.append(f'<rect x="{x - 1.5:.0f}" y="{y - 5:.0f}" width="3" height="{16 if wide else 7}" fill="{dark}"/>')
    lamp = lit(APRICOT, w, h, (cx - 26, cy))
    if wide:
        out.append(_glow(f'ah{uid}', cx, cy + 6, 52, 34, PEACH, .7))
    out.append(f'<path d="M{cx - 32:.0f} {cy:.0f}L{cx:.0f} {cy - 26:.0f}L{cx + 32:.0f} {cy:.0f}Z" fill="{dark}"/>'
               f'<rect x="{cx + 12:.0f}" y="{cy - 28:.0f}" width="6" height="16" fill="{dark}"/>'
               f'<rect x="{cx - 25:.0f}" y="{cy - 1:.0f}" width="50" height="{h if wide else 23:.0f}" fill="{dark}"/>'
               + ''.join(f'<rect x="{cx + d:.0f}" y="{cy + 5:.0f}" width="9" height="9" fill="{lamp}"/>' for d in (-19, -4.5, 10))
               + f'<circle cx="{cx:.0f}" cy="{cy - 10:.0f}" r="4" fill="{lamp}"/>')
    return ''.join(out)


def _leaf(x, y, length, angle, light, shade, vein, op=1.0, fat=.3):
    """One leaf: a lit half, a half in shade, the midrib and its side veins."""
    L = length
    up = f'M0 0C{L * .3:.1f} {-L * fat:.1f} {L * .72:.1f} {-L * fat * .75:.1f} {L:.1f} 0Z'
    down = f'M0 0C{L * .3:.1f} {L * fat:.1f} {L * .72:.1f} {L * fat * .75:.1f} {L:.1f} 0Z'
    ribs = ''.join(f'M{L * k:.1f} 0l{L * .13:.1f} {s * L * fat * .52 * math.sin(math.pi * (k + .1)):.1f}'
                   for k in (.16, .32, .48, .64) for s in (-1, 1))
    return (f'<g transform="translate({x:.0f} {y:.0f}) rotate({angle:.0f})" opacity="{op}"><path d="{up}" fill="{light}"/>'
            f'<path d="{down}" fill="{shade}"/><path d="M0 0H{L * .94:.1f}{ribs}" fill="none" stroke="{vein}" stroke-width="1.2" opacity=".6"/></g>')


def botanical(uid, w, h):
    """Leaves in plum and mauve; the branch nearest the light turns rose and peach."""
    r = random.Random(11)
    wide = w > 600
    out = [_sky(f'bo{uid}', w, h, [(0, NIGHT), (.55, INK), (1, DEEP)], x2=1, y2=.3)]
    out.append(_glow(f'bg{uid}', w, 0, w * (.4 if wide else .9), h * .9, ROSE if wide else dim(ROSE), .7))
    tones = [mix(INK, DEEP, .5), DEEP, mix(DEEP, PLUM, .6), PLUM]
    n = 30 if wide else 12
    for i in range(n):  # the leaves behind, spread evenly and turned at random
        x = (i + r.uniform(.1, .9)) / n * w * .98
        y = ((i * .382) % 1 * 1.1 - .05) * h
        c = tones[min(3, int(x / w * 3.2 + r.random()))]
        out.append(_leaf(x, y, r.uniform(.24, .46) * h, r.uniform(-75, 40) + (180 if r.random() < .3 else 0),
                         c, mix(c, NIGHT, .28), NIGHT, .85))

    def branch(p0, p1, p2, size, light, pairs):
        stem = f'<path d="M{p0[0]:.0f} {p0[1]:.0f}Q{p1[0]:.0f} {p1[1]:.0f} {p2[0]:.0f} {p2[1]:.0f}" fill="none" stroke="{dim(ROSE)}" stroke-width="2.5" stroke-linecap="round"/>'
        leaves = ''
        for k in range(pairs + 1):
            t = .1 + .9 * k / pairs
            x = (1 - t) ** 2 * p0[0] + 2 * t * (1 - t) * p1[0] + t * t * p2[0]
            y = (1 - t) ** 2 * p0[1] + 2 * t * (1 - t) * p1[1] + t * t * p2[1]
            a = math.degrees(math.atan2((1 - t) * (p1[1] - p0[1]) + t * (p2[1] - p1[1]), (1 - t) * (p1[0] - p0[0]) + t * (p2[0] - p1[0])))
            L = size * (1.05 - .4 * t)
            for turn in ((-48, 48) if k < pairs else (0,)):
                q = math.radians(a + turn)
                pts = [(x, y), (x + L * math.cos(q), y + L * math.sin(q)),
                       (x + L * .5 * math.cos(q) + L * .25, y + L * .5 * math.sin(q) + L * .25),
                       (x + L * .5 * math.cos(q) - L * .25, y + L * .5 * math.sin(q) + L * .25)]
                c = mix(light[0], light[1], t)
                hi, lo = lit(c, w, h, *pts), lit(mix(c, ROSE, .55), w, h, *pts)
                if hi != c:
                    hi, lo = mix(hi, PLUM, .7 if wide else .25), mix(lo, DEEP, .6)
                leaves += _leaf(x, y, L, a + turn, hi, lo, DEEP)
        return stem + leaves
    if wide:
        out.append(branch((w * .7, h * 1.12), (w * .58, h * .75), (w * .6, h * .22), h * .3, (PLUM, ROSE), 5))
        out.append(branch((w * 1.01, h * 1.02), (w * .985, h * .3), (w * .8, h * .1), h * .33, (ROSE, APRICOT), 6))
        out.append(branch((w * .13, -h * .12), (w * .17, h * .4), (w * .3, h * .72), h * .27, (DEEP, PLUM), 5))
    else:
        out.append(branch((w * 1.04, h * .95), (w * .85, h * .42), (w * .42, h * .3), h * .26, (ROSE, PEACH), 5))
        out.append(branch((-w * .02, h * .2), (w * .1, h * .65), (w * .4, h * .82), h * .24, (DEEP, PLUM), 4))
    return ''.join(out)


def contour(uid, w, h):
    """A map of hills in stepped tints, the summit in full light."""
    wide = w > 600
    hills = [(.1, 1.0, 8, .6, .07), (.52, .95, 7, .66, .06), (.94, .06, 13, .95, .085)] if wide else [(.05, .95, 7, .6, .07), (.8, .35, 11, .8, .07)]
    dark, bright = [], []
    for cx, cy, n, peak, step in hills:
        for i in range(n, 0, -1):
            rx = (w * .05 if wide else w * .1) * i ** .92
            ry = h * step * i * (1.12 if cy < .5 else 1)
            pts = []
            for k in range(0, 73, 2):
                t = k / 72 * 2 * math.pi
                wob = 1 + .08 * math.sin(3 * t + i * .35) + .05 * math.sin(5 * t + i * .5)
                pts.append((cx * w + rx * wob * math.cos(t), cy * h + ry * wob * math.sin(t)))
            up = 1 - (i - 1) / n
            v = peak * up ** (1.35 if wide and cy < .5 else 1.05) + .06
            d = _smooth(pts) + 'Z'
            c, edge = low_ramp(peak * up * 1.05 + .08), low_ramp(peak * up * 1.05 + .3)
            dark.append(f'<path d="{d}" fill="{c}" stroke="{edge}" stroke-width="1.4"/>')
            if wide and cy < .5:
                bright.append(f'<path d="{d}" fill="{ramp(v)}" stroke="{ramp(v + .13)}" stroke-width="1.4"/>')
    out = f'<rect width="{w}" height="{h}" fill="{mix(NIGHT, INK, .7)}"/>' + ''.join(dark)
    if wide:
        out += f'<defs>{_daylight_mask(uid, w, h)}</defs><g mask="url(#dm{uid})">{"".join(bright)}</g>'
    return out


def geometric(uid, w, h):
    """Small facets that turn from plum to peach as they near the light."""
    s = 48
    wide = w > 600
    r = random.Random(5)
    out = [f'<rect width="{w}" height="{h}" fill="{INK}"/>']
    for j in range(-1, int(h / (s * .866)) + 2):
        for i in range(-1, int(w / s) + 2):
            x, y = i * s + (s / 2 if j % 2 else 0), j * s * .866
            for tri in ([(x, y), (x + s, y), (x + s / 2, y + s * .866)], [(x + s, y), (x + s * 1.5, y + s * .866), (x + s / 2, y + s * .866)]):
                mx, my = sum(p[0] for p in tri) / 3 / w, sum(p[1] for p in tri) / 3 / h
                far = math.hypot((1 - mx) * (1.0 if wide else .7), my * (.42 if wide else .5))
                v = .93 - far * 1.05 + r.uniform(-.09, .09)
                if r.random() < .05:
                    v += .12
                c = ramp(max(v, .07 + r.uniform(0, .13)))
                # A facet is as bright as its darkest corner allows.
                sun = min(daylight(min(px, w), max(py, 0), w, h) for px, py in tri)
                low = low_ramp(min(v, 1 if wide else .72) + .1 + r.uniform(-.13, .13))
                keep = mix(low, c, sun) if sun else low
                d = 'M' + 'L'.join(f'{px:.0f} {py:.0f}' for px, py in tri) + 'Z'
                out.append(f'<path d="{d}" fill="{keep}" stroke="{keep}" stroke-width=".6"/>')
    return ''.join(out)


def classic(uid, w, h):
    """The quiet one: a plain plum to peach sky over two low hills."""
    wide = w > 600
    lift = _sky(f'cl{uid}', w, h, [(0, INK), (.5, DEEP), (1, mix(PLUM, ROSE, .3))], x2=1, y2=.3 if wide else .8)
    lift += _glow(f'cr{uid}', w, h * .3, w * (.45 if wide else 1), h * (.9 if wide else .8), EMBER, .98)
    if wide:
        lift += _glow(f'cq{uid}', w, h * .2, w * .19, h * .48, APRICOT, .95)
    return (lift
            + f'<path d="{_smooth([(-5, h * .74), (w * .18, h * .6), (w * .38, h * .7), (w * .6, h * .58), (w * .8, h * .68), (w + 5, h * .56)])}V{h}H-5Z" fill="{mix(DEEP, PLUM, .6)}"/>'
            + f'<path d="{_smooth([(-5, h * .84), (w * .25, h * .76), (w * .48, h * .85), (w * .74, h * .74), (w + 5, h * .82)])}V{h}H-5Z" fill="{mix(INK, DEEP, .45)}"/>')


def sign_in_lines(w, h, start, end, line, shine):
    """The faint wave lines of the sign-in panel (not a Home picture)."""
    out = [f'<defs><linearGradient id="tgpanel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{start}"/><stop offset="1" stop-color="{end}"/></linearGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#tgpanel)"/>']
    n = 22
    for i in range(n):
        y0 = h*(0.15 + 0.9*i/n)
        amp = h*0.08*(1+0.6*math.sin(i*0.7))
        pts = []
        for k in range(0, 41):
            x = w*k/40
            y = y0 + amp*math.sin(k/40*math.pi*2.2 + i*0.35) + amp*0.4*math.sin(k/40*math.pi*5 + i)
            pts.append(f'{x:.1f},{y:.1f}')
        op = 0.12 + 0.5*(i/n)
        col = line if i % 3 else shine
        out.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{col}" stroke-width="1.4" opacity="{op:.2f}"/>')
    return ''.join(out)


SCENES = [('aurora', 'Aurora', aurora), ('tide', 'Tide', tide), ('skyline', 'City at night', skyline), ('coast', 'Coast at dusk', coast),
          ('alpine', 'Mountain lodge', alpine), ('botanical', 'Botanical', botanical), ('contour', 'Contours', contour),
          ('geometric', 'Facets', geometric), ('classic', 'Classic', classic)]
