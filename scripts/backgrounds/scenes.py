"""Header background scenes (see generate.py). Each function returns SVG markup for a w x h box."""
import math, random

def _shade(uid, w, h):
    return (f'<linearGradient id="sh{uid}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#06141F" stop-opacity=".88"/>'
            f'<stop offset=".45" stop-color="#06141F" stop-opacity=".62"/>'
            f'<stop offset=".8" stop-color="#06141F" stop-opacity="0"/></linearGradient>'
            f'<rect width="{w}" height="{h}" fill="url(#sh{uid})"/>'
            # The phone hero puts text across most of its width, so it gets an even veil as well.
            + (f'<rect width="{w}" height="{h}" fill="#06141F" opacity=".32"/>' if w < 600 else ''))

def aurora(uid, w, h):
    s = min(w, h)
    blobs = [(.15,.2,.55,'#20D6BE',.55),(.55,.1,.6,'#1F6FD1',.45),(.85,.6,.5,'#19BFA2',.5),(.4,.95,.6,'#6A4BC4',.35),(.75,.25,.35,'#5FF0D8',.4)]
    g = ''.join(f'<ellipse cx="{x*w:.0f}" cy="{y*h:.0f}" rx="{r*w*.6:.0f}" ry="{r*h*.9:.0f}" fill="{c}" opacity="{o}"/>' for x,y,r,c,o in blobs)
    return (f'<defs><filter id="bl{uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{s*.12:.0f}"/></filter></defs>'
            f'<rect width="{w}" height="{h}" fill="#0A1E2D"/><g filter="url(#bl{uid})">{g}</g>' + _shade(uid,w,h))

def tide(uid, w, h):
    out = [f'<defs><linearGradient id="tg{uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0C2436"/><stop offset="1" stop-color="#114A55"/></linearGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#tg{uid})"/>']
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
        col = '#20D6BE' if i % 3 else '#9BF7E7'
        out.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{col}" stroke-width="1.4" opacity="{op:.2f}"/>')
    return ''.join(out) + _shade(uid,w,h)

def skyline(uid, w, h):
    r = random.Random(3)
    out = [f'<defs><linearGradient id="sk{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#081A29"/><stop offset=".7" stop-color="#16405A"/><stop offset="1" stop-color="#2B6E7A"/></linearGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#sk{uid})"/>',
           f'<circle cx="{w*.9:.0f}" cy="{h*.16:.0f}" r="{min(w,h)*.05:.0f}" fill="#E8FFFB" opacity=".85"/>',
           f'<circle cx="{w*.9:.0f}" cy="{h*.16:.0f}" r="{min(w,h)*.11:.0f}" fill="#9BF7E7" opacity=".12"/>']
    for i in range(40):
        out.append(f'<circle cx="{r.random()*w:.0f}" cy="{r.random()*h*.45:.0f}" r="{r.choice([.8,1,1.3])}" fill="#fff" opacity="{r.uniform(.3,.8):.2f}"/>')
    for layer, (col, hmin, hmax, lit) in enumerate([('#123852',.25,.5,.15),('#0C2738',.3,.65,.35)]):
        x = -10
        while x < w:
            bw = r.uniform(w*.03, w*.07); bh = h*r.uniform(hmin, hmax)
            y = h - bh
            out.append(f'<rect x="{x:.0f}" y="{y:.0f}" width="{bw:.0f}" height="{bh:.0f}" fill="{col}"/>')
            if layer == 1:
                for wy in range(int(y+8), int(h-6), 11):
                    for wx in range(int(x+5), int(x+bw-6), 9):
                        if r.random() < lit:
                            out.append(f'<rect x="{wx}" y="{wy}" width="4" height="5" fill="#FFD9A8" opacity="{r.uniform(.5,.95):.2f}"/>')
            x += bw + r.uniform(2, 8)
    return ''.join(out) + _shade(uid,w,h)

def coast(uid, w, h):
    out = [f'<defs><linearGradient id="cs{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0E2A3E"/><stop offset=".55" stop-color="#2A6A78"/><stop offset=".72" stop-color="#F0A985"/></linearGradient>'
           f'<linearGradient id="cw{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1D5D69"/><stop offset="1" stop-color="#0B2232"/></linearGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#cs{uid})"/>',
           f'<circle cx="{w*.45:.0f}" cy="{h*.7:.0f}" r="{h*.12:.0f}" fill="#FFE3CC" opacity=".9"/>',
           f'<rect y="{h*.7:.0f}" width="{w}" height="{h*.3:.0f}" fill="url(#cw{uid})"/>']
    for k in range(9):
        y = h*(.74 + k*.028)
        out.append(f'<path d="M{w*(.33-k*.02):.0f} {y:.0f}h{w*(.24+k*.04):.0f}" stroke="#FFE3CC" stroke-width="1.5" opacity="{.5-k*.05:.2f}"/>')
    out.append(f'<path d="M0 {h*.5:.0f} L{w*.12:.0f} {h*.46:.0f} L{w*.24:.0f} {h*.56:.0f} L{w*.34:.0f} {h*.62:.0f} L{w*.42:.0f} {h*.72:.0f} L0 {h*.72:.0f}Z" fill="#0F3142"/>')
    out.append(f'<path d="M{w:.0f} {h*.55:.0f} L{w*.9:.0f} {h*.6:.0f} L{w*.82:.0f} {h*.72:.0f} L{w} {h*.72:.0f}Z" fill="#0F3142"/>')
    lx, ly = w*.9, h*.56
    out.append(f'<path d="M{lx-6:.0f} {ly:.0f} L{lx-4:.0f} {ly-h*.2:.0f} L{lx+4:.0f} {ly-h*.2:.0f} L{lx+6:.0f} {ly:.0f}Z" fill="#E8F1F4"/>')
    out.append(f'<rect x="{lx-6:.0f}" y="{ly-h*.25:.0f}" width="12" height="{h*.05:.0f}" fill="#20D6BE"/>')
    out.append(f'<path d="M{lx:.0f} {ly-h*.23:.0f} L{w*.55:.0f} {ly-h*.36:.0f} L{w*.55:.0f} {ly-h*.12:.0f}Z" fill="#9BF7E7" opacity=".12"/>')
    return ''.join(out) + _shade(uid,w,h)

def alpine(uid, w, h):
    r = random.Random(7)
    out = [f'<defs><linearGradient id="al{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#081A29"/><stop offset="1" stop-color="#1E5468"/></linearGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#al{uid})"/>']
    for i in range(50):
        out.append(f'<circle cx="{r.random()*w:.0f}" cy="{r.random()*h*.5:.0f}" r="{r.choice([.7,1,1.3])}" fill="#fff" opacity="{r.uniform(.3,.9):.2f}"/>')
    def ridge(base, amp, col, seed, snow=False):
        rr = random.Random(seed); pts = [(0, h)]; x = 0
        peaks = []
        while x <= w:
            y = h*base - rr.uniform(0, amp)*h; pts.append((x, y)); peaks.append((x,y)); x += rr.uniform(w*.06, w*.14)
        pts.append((w, h*base)); pts.append((w, h))
        d = 'M' + ' L'.join(f'{a:.0f} {b:.0f}' for a,b in pts) + 'Z'
        s = f'<path d="{d}" fill="{col}"/>'
        if snow:
            pk = pts[1:-2]
            for i in range(1, len(pk)-1):
                (ax, ay), (px, py), (bx, by) = pk[i-1], pk[i], pk[i+1]
                if py < ay and py < by and py < h*(base-amp*.5):
                    f = .32
                    lx_, ly_ = px+(ax-px)*f, py+(ay-py)*f
                    rx_, ry_ = px+(bx-px)*f, py+(by-py)*f
                    mx, my = (lx_+rx_)/2, max(ly_, ry_)-(abs(ly_-ry_))*.2-4
                    s += f'<path d="M{px:.0f} {py:.0f} L{rx_:.0f} {ry_:.0f} L{(rx_+mx)/2:.0f} {my+5:.0f} L{mx:.0f} {my:.0f} L{(lx_+mx)/2:.0f} {my+6:.0f} L{lx_:.0f} {ly_:.0f}Z" fill="#E8F7F3" opacity=".8"/>'
        return s
    out.append(ridge(.7, .34, '#1A4A60', 1, True))
    out.append(ridge(.78, .22, '#12384B', 2))
    out.append(ridge(.92, .12, '#0B2534', 3))
    cx, cy = w*.7, h*.86
    out.append(f'<path d="M{cx-26:.0f} {cy:.0f} L{cx:.0f} {cy-22:.0f} L{cx+26:.0f} {cy:.0f}Z" fill="#0B2534"/><rect x="{cx-20:.0f}" y="{cy:.0f}" width="40" height="18" fill="#0B2534"/>'
               f'<rect x="{cx-12:.0f}" y="{cy+4:.0f}" width="8" height="7" fill="#FFD9A8"/><rect x="{cx+4:.0f}" y="{cy+4:.0f}" width="8" height="7" fill="#FFD9A8"/>'
               '')
    return ''.join(out) + _shade(uid,w,h)

def botanical(uid, w, h):
    r = random.Random(11)
    out = [f'<rect width="{w}" height="{h}" fill="#0B2A2E"/>']
    cols = ['#0F3D3E','#134E4C','#17625C','#1C7A6E','#20D6BE']
    for i in range(26):
        x = r.uniform(-.1, 1.1)*w; y = r.uniform(-.1, 1.1)*h
        L = r.uniform(.25, .6)*h; a = r.uniform(0, 360)
        c = cols[min(4, int(r.random()*4.4))]
        op = .9 if c != '#20D6BE' else .35
        out.append(f'<g transform="translate({x:.0f} {y:.0f}) rotate({a:.0f})"><path d="M0 0 C{L*.35:.0f} {-L*.3:.0f} {L*.75:.0f} {-L*.2:.0f} {L:.0f} 0 C{L*.75:.0f} {L*.2:.0f} {L*.35:.0f} {L*.3:.0f} 0 0Z" fill="{c}" opacity="{op}"/>'
                   f'<path d="M0 0 L{L*.95:.0f} 0" stroke="#0B2A2E" stroke-width="1.5" opacity=".5"/></g>')
    return ''.join(out) + _shade(uid,w,h)

def contour(uid, w, h):
    out = [f'<defs><radialGradient id="ct{uid}" cx=".75" cy=".4" r=".9"><stop offset="0" stop-color="#16505E"/><stop offset="1" stop-color="#0A1E2D"/></radialGradient></defs>',
           f'<rect width="{w}" height="{h}" fill="url(#ct{uid})"/>']
    for cx, cy, n in [(.75,.45,12),(.2,.9,8),(1.0,-.05,6)]:
        for i in range(1, n+1):
            rx = w*.04*i*1.3; ry = h*.07*i
            pts = []
            for k in range(0, 61):
                t = k/60*2*math.pi
                wob = 1 + .08*math.sin(3*t + i*.6) + .05*math.sin(5*t + i)
                pts.append(f'{cx*w + rx*wob*math.cos(t):.1f},{cy*h + ry*wob*math.sin(t):.1f}')
            out.append(f'<polygon points="{" ".join(pts)}" fill="none" stroke="#20D6BE" stroke-width="1.2" opacity="{.55-.035*i:.2f}"/>')
    return ''.join(out) + _shade(uid,w,h)

def geometric(uid, w, h):
    out = [f'<rect width="{w}" height="{h}" fill="#0C2436"/>']
    s = 48; cols = ['#0F3044','#123A50','#17485C','#1B5866','#0D2A3C','#20D6BE']
    r = random.Random(5)
    for j in range(-1, int(h/s)+2):
        for i in range(-1, int(w/s)+2):
            x = i*s + (s/2 if j % 2 else 0); y = j*s*.866
            for flip in (0,1):
                c = cols[r.randrange(5)] if r.random() > .04 else cols[5]
                op = 1 if c != '#20D6BE' else .5
                if flip: d = f'M{x:.0f} {y:.0f}L{x+s:.0f} {y:.0f}L{x+s/2:.0f} {y+s*.866:.0f}Z'
                else: d = f'M{x+s:.0f} {y:.0f}L{x+s*1.5:.0f} {y+s*.866:.0f}L{x+s/2:.0f} {y+s*.866:.0f}Z'
                out.append(f'<path d="{d}" fill="{c}" opacity="{op}"/>')
    return ''.join(out) + _shade(uid,w,h)

def classic(uid, w, h):
    return (f'<defs><linearGradient id="cl{uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#102C40"/><stop offset=".6" stop-color="#123A4C"/><stop offset="1" stop-color="#17545A"/></linearGradient></defs>'
            f'<rect width="{w}" height="{h}" fill="url(#cl{uid})"/>'
            f'<path d="M0 {h*.7:.0f} L{w*.18:.0f} {h*.6:.0f} L{w*.36:.0f} {h*.67:.0f} L{w*.56:.0f} {h*.56:.0f} L{w*.77:.0f} {h*.65:.0f} L{w} {h*.58:.0f} V{h} H0Z" fill="#1E5A62" opacity=".55"/>'
            f'<path d="M0 {h*.8:.0f} L{w*.23:.0f} {h*.73:.0f} L{w*.46:.0f} {h*.78:.0f} L{w*.72:.0f} {h*.71:.0f} L{w} {h*.77:.0f} V{h} H0Z" fill="#247070" opacity=".55"/>')

SCENES = [('aurora','Aurora',aurora),('tide','Tide',tide),('skyline','City at night',skyline),('coast','Coast at dusk',coast),
          ('alpine','Mountain lodge',alpine),('botanical','Botanical',botanical),('contour','Contours',contour),('geometric','Facets',geometric),('classic','Classic navy',classic)]

