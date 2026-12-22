# Genera los adornos navideños del logo (ver docs/navidad.md). Uso, desde la raíz del repo:
#   python3 docs/navidad/generar-navidad.py logo    > academia/assets/navidad/inmotion-logo-navidad.svg
#   python3 docs/navidad/generar-navidad.py adornos > academia/assets/navidad/adornos-navidad.svg
#   python3 docs/navidad/generar-navidad.py icon    > /tmp/icon.svg   (luego capturar a PNG 512 y reducir)
import math, re, sys, random, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
LOGO = (ROOT / 'academia/assets/inmotion-logo.svg').read_text()
logo_inner = re.search(r'<title>.*?</title>(.*)</svg>', LOGO, re.S).group(1).strip()

CX, CY, RX, RY, ROT = 583, 243, 448, 168, -3.0
def ell(t):
    a = math.radians(t); r = math.radians(ROT)
    x, y = RX*math.cos(a), RY*math.sin(a)
    return CX + x*math.cos(r) - y*math.sin(r), CY + x*math.sin(r) + y*math.cos(r)

# Tramo de la guirnalda: desde arriba-derecha (t=-70) en sentido horario hasta arriba-izquierda (t=205)
T0, T1 = -70, 205
N_LIGHTS = 25
# Colores de foco (vidrio encendido): cálido, ámbar, verde, azul, naranja
COLORS = ['#fff0b8', '#ffb43a', '#41e27f', '#5ec2ff', '#ff7a45']
DARK = ['#6b5a2a', '#6b4512', '#145e30', '#1d4f73', '#6e2c12']

def light_ts():
    return [T0 + (T1-T0)*(i+0.5)/N_LIGHTS for i in range(N_LIGHTS)]

def normal(t):
    return math.cos(math.radians(t)), math.sin(math.radians(t))

def wire():
    # El cable cuelga un poco hacia adentro entre foco y foco
    ts = [T0] + light_ts() + [T1]
    pts = [ell(t) for t in ts]
    d = f'M{pts[0][0]:.1f} {pts[0][1]:.1f}'
    for i in range(1, len(pts)):
        (x0, y0), (x1, y1) = pts[i-1], pts[i]
        tm = (ts[i-1] + ts[i]) / 2
        nx, ny = normal(tm)
        cx, cy = (x0+x1)/2 - nx*10, (y0+y1)/2 - ny*10
        d += f' Q{cx:.1f} {cy:.1f} {x1:.1f} {y1:.1f}'
    return d

BULB = 'M-5.5 0 C-9.5 7 -9 17 0 25 C9 17 9.5 7 5.5 0Z'
def light_defs():
    g = []
    for k, (c, dk) in enumerate(zip(COLORS, DARK)):
        g.append(f'<radialGradient id="xmLit{k}" cx="38%" cy="32%" r="75%">'
                 f'<stop offset="0" stop-color="#fff"/><stop offset=".28" stop-color="{c}"/>'
                 f'<stop offset=".8" stop-color="{c}"/><stop offset="1" stop-color="{dk}"/></radialGradient>')
        g.append(f'<radialGradient id="xmHalo{k}"><stop offset="0" stop-color="{c}" stop-opacity=".85"/>'
                 f'<stop offset=".35" stop-color="{c}" stop-opacity=".35"/><stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>')
    return ''.join(g)

def lights():
    out = []
    for i, t in enumerate(light_ts()):
        x, y = ell(t)
        k = i % len(COLORS)
        # Tres grupos que se apagan por turnos, como una serie de luces de verdad
        d = -((i % 3) * 0.8 + (i * 0.13) % 0.25)
        out.append(
          f'<g class="xm-light" style="--d:{d:.2f}s" transform="translate({x:.1f} {y:.1f}) rotate({t-90:.1f}) scale(1.15)">'
          f'<circle class="xm-glow" cx="0" cy="13" r="30" fill="url(#xmHalo{k})"/>'
          f'<path d="{BULB}" fill="{DARK[k]}"/>'
          f'<path class="xm-bulb" d="{BULB}" fill="url(#xmLit{k})"/>'
          f'<ellipse cx="-3" cy="8" rx="1.8" ry="4.5" fill="#fff" opacity=".75" transform="rotate(12 -3 8)"/>'
          f'<rect x="-5.5" y="-7" width="11" height="9" rx="2" fill="#1f3a24"/>'
          f'<path d="M-5.5 -3.5 H5.5 M-5.5 -0.5 H5.5" stroke="#3d6b45" stroke-width="1"/></g>')
    return '\n'.join(out)

def holly(x, y, s=1.0, r=0):
    leaf = 'M0 0 C8 -10 22 -14 34 -10 C30 -6 33 -2 30 1 C34 4 30 8 26 9 C18 12 8 8 0 0Z'
    return (f'<g transform="translate({x} {y}) rotate({r}) scale({s})">'
            f'<path d="{leaf}" fill="#1f8a3b" transform="rotate(-150)"/>'
            f'<path d="{leaf}" fill="#27a046" transform="rotate(-30)"/>'
            f'<path d="M0 0 L-28 -6 M0 0 L29 -7" stroke="#145c27" stroke-width="1.5"/>'
            f'<circle cx="-6" cy="4" r="7" fill="#c8102e"/><circle cx="6" cy="5" r="7" fill="#e0182f"/><circle cx="0" cy="-6" r="7" fill="#b00d26"/>'
            f'<circle cx="-8" cy="2" r="2" fill="#fff" opacity=".6"/><circle cx="4" cy="3" r="2" fill="#fff" opacity=".6"/></g>')

def hat():
    # Gorro de Santa sobre el «in» (punto de la i ≈ 291,62)
    return ('<g class="xm-hat" transform="translate(290 62) rotate(-14) scale(.8)">'
            '<path d="M-38 0 C-34 -34 -6 -62 26 -56 C44 -52 56 -36 62 -18 C52 -28 40 -32 30 -26 C34 -16 36 -8 38 0Z" fill="#d6101c"/>'
            '<path d="M-20 -30 C-6 -48 12 -54 26 -50" stroke="#ff4a52" stroke-width="5" fill="none" stroke-linecap="round" opacity=".55"/>'
            '<circle cx="64" cy="-14" r="11" fill="#fff"/>'
            '<rect x="-44" y="-8" width="88" height="20" rx="10" fill="#fff"/>'
            '<rect x="-44" y="-8" width="88" height="7" rx="3.5" fill="#e9eef5"/></g>')

# ---- Nieve acumulada sobre las letras ----
# Una capa que sigue el borde de arriba de cada letra: más gruesa donde la superficie es
# plana o está arriba, y se adelgaza hasta cero hacia los lados, con un leve relieve.
def _lump(i, n, amp=0.18, k=3.1):
    return 1 + amp*math.sin(i*k) * math.sin(i*1.7 + 0.6)

def flat_cap(x0, x1, ytop, h=8, over=3, icicles=()):
    # Montículo sobre un tope plano (barra de la T, tope de la I y de la N)
    n = 18
    top = []
    for i in range(n+1):
        u = i/n
        x = x0 - over + (x1 - x0 + 2*over)*u
        prof = math.sin(math.pi*u) ** 0.6          # 0 en las orillas, 1 al centro
        top.append((x, ytop + 1.5 - h*prof*_lump(i, n)))
    d = f'M{x0-over:.1f} {ytop+2.5:.1f} ' + ' '.join(f'L{x:.1f} {y:.1f}' for x, y in top)
    d += f' L{x1+over:.1f} {ytop+2.5:.1f} Q{(x0+x1)/2:.1f} {ytop+4:.1f} {x0-over:.1f} {ytop+2.5:.1f}Z'
    out = [f'<path d="{d}"/>']
    for (ix, ybot, ln) in icicles:                  # carámbanos bajo la barra
        out.append(f'<path d="M{ix-2.6:.1f} {ybot:.1f} Q{ix:.1f} {ybot+ln*0.4:.1f} {ix:.1f} {ybot+ln:.1f} Q{ix+0.4:.1f} {ybot+ln*0.4:.1f} {ix+2.6:.1f} {ybot:.1f}Z" fill="#eef5ff" opacity=".9"/>')
    return ''.join(out)

def arc_cap(cx, cy, r, h=11, spread=68):
    # Media luna sobre una O: gruesa arriba, cero a ±spread grados del tope
    n = 36
    outer, inner = [], []
    for i in range(n+1):
        a = -90 - spread + 2*spread*i/n
        w = math.cos(math.radians((a + 90) * 90 / spread)) ** 1.4
        hh = h * w * _lump(i, n, .14, 2.3)
        ra = math.radians(a)
        outer.append((cx + (r + hh)*math.cos(ra), cy + (r + hh)*math.sin(ra)))
        inner.append((cx + (r - 3)*math.cos(ra), cy + (r - 3)*math.sin(ra)))
    d = 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in outer)
    d += ' L' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in reversed(inner)) + 'Z'
    return f'<path d="{d}"/>'

def peak_cap(apex, left, right, reach=0.2, h=6.5):
    # Capa en el pico de la M: sigue las dos laderas y se adelgaza hacia abajo
    ax, ay = apex
    def side(p, sign):
        px, py = p
        dx, dy = px-ax, py-ay
        L = math.hypot(dx, dy); ux, uy = dx/L, dy/L
        nx, ny = uy*sign, -ux*sign                  # normal hacia afuera
        pts = []
        for i in range(10, -1, -1) if sign < 0 else range(0, 11):
            u = i/10
            t = reach*L*u
            th = h*(1-u)**1.3
            pts.append((ax+ux*t+nx*th, ay+uy*t+ny*th, ax+ux*t, ay+uy*t))
        return pts
    l = side(left, -1)   # de la punta de abajo hacia el pico
    r = side(right, 1)
    outer = [(x, y) for x, y, _, _ in l] + [(ax, ay - h*1.05)] + [(x, y) for x, y, _, _ in r]
    inner = [(bx, by + 2) for _, _, bx, by in reversed(r)] + [(bx, by + 2) for _, _, bx, by in reversed(l)]
    d = 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in outer + inner) + 'Z'
    return f'<path d="{d}"/>'

def snowcaps():
    s = [
        peak_cap((268, 153.5), (241.5, 285), (313, 258), .22, 10),     # M pico izq
        peak_cap((356, 155), (313, 258), (382.5, 285), .22, 10),       # M pico der
        arc_cap(459.5, 220.5, 68, 16, 66),                            # O
        flat_cap(535, 616.5, 155.5, 13, 4, [(552, 166.5, 9), (598, 166.5, 6)]),  # T
        flat_cap(633.5, 645.5, 152.5, 11, 4),                # I
        arc_cap(734.5, 220.5, 68, 16, 66),                            # O
        flat_cap(822.5, 833.5, 157.5, 10, 4),              # N izq
        flat_cap(910.5, 921.5, 154, 11, 4),                  # N der
    ]
    body = ''.join(s).replace(' stroke="url(#xmSnow)"', '')
    # Debajo, la misma nieve corrida 3 px en gris azulado: marca dónde la nieve se apoya en la letra
    return ('<g class="xm-snowcaps"><defs><g id="xmCaps">' + body + '</g></defs>'
            '<use href="#xmCaps" fill="#9fb3cb" transform="translate(0 3)" opacity=".9"/>'
            '<use href="#xmCaps" fill="url(#xmSnow)" stroke="url(#xmSnow)" stroke-width="2" stroke-linejoin="round" filter="url(#xmSoft)"/></g>')

def star(x, y, r, d):
    p = f'M0 {-r} C{r*.15} {-r*.15} {r*.15} {-r*.15} {r} 0 C{r*.15} {r*.15} {r*.15} {r*.15} 0 {r} C{-r*.15} {r*.15} {-r*.15} {r*.15} {-r} 0 C{-r*.15} {-r*.15} {-r*.15} {-r*.15} 0 {-r}Z'
    return f'<g class="xm-spark" style="--d:{d:.2f}s" transform="translate({x} {y})"><path d="{p}" fill="#ffd970"/></g>'

def sparkles():
    pos = [(150,150,13),(1035,120,15),(1068,300,10),(118,380,11),(430,440,9),(860,440,12),(600,30,10),(985,415,9),(215,95,8),(760,40,8)]
    return ''.join(star(x,y,r,(i*0.53)%2.2) for i,(x,y,r) in enumerate(pos))

DEFS = ('<defs>' + light_defs() + '<linearGradient id="xmSnow" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0" stop-color="#ffffff"/><stop offset=".65" stop-color="#f4f8fc"/><stop offset="1" stop-color="#d9e4f0"/></linearGradient>'
        '<filter id="xmSoft" x="-20%" y="-50%" width="140%" height="200%">'
        '<feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="#7f93ad" flood-opacity=".55"/></filter></defs>')

def deco():
    return (DEFS + '<g class="xm-deco">'
            f'<path class="xm-wire" d="{wire()}" fill="none" stroke="#10261a" stroke-width="4" stroke-linecap="round"/>'
            f'<path d="{wire()}" fill="none" stroke="#2f5a3a" stroke-width="1.4" stroke-dasharray="6 5" stroke-linecap="round"/>'
            + lights() + holly(700, 72, 1.15, 8) + holly(178, 338, 1.0, -30) + hat() + snowcaps() + sparkles() + '</g>')

STYLE = '''<style>
.xm-light .xm-glow, .xm-light .xm-bulb { animation: xmChase 2.4s ease-in-out var(--d, 0s) infinite; }
.xm-light .xm-glow { transform-box: fill-box; transform-origin: center; animation-name: xmHalo; }
.xm-spark { opacity: .9; }
@keyframes xmChase { 0%, 52% { opacity: 1; } 62%, 88% { opacity: .12; } 100% { opacity: 1; } }
@keyframes xmHalo { 0%, 52% { opacity: 1; transform: scale(1); } 62%, 88% { opacity: 0; transform: scale(.6); } 100% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) {
  .xm-light .xm-glow, .xm-light .xm-bulb { animation: none; opacity: 1; transform: none; }
}
</style>'''
VB = '40 -10 1080 480'
if __name__ == '__main__':
    what = sys.argv[1]
    if what == 'logo':
        print(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}" role="img" aria-label="In Motion Dance Academy · Navidad">\n<title>In Motion Dance Academy · Navidad</title>\n<!-- Logo + adornos navideños (foquitos que titilan). Generado; ver docs/navidad.md -->\n{STYLE}\n{logo_inner}\n{deco()}\n</svg>')
    elif what == 'frag':
        print(deco())

def icon_svg(size=512):
    random.seed(7)
    dots = ''.join(f'<circle cx="{random.uniform(10,502):.0f}" cy="{random.uniform(10,502):.0f}" r="{random.choice([1.6,2.2,2.8,3.4])}" fill="#fff" opacity="{random.uniform(.35,.85):.2f}"/>' for _ in range(70))
    static = '<style>.xm-glow{opacity:1}.xm-bulb{opacity:1}.xm-spark{opacity:.9}</style>'
    w = 400; h = w*480/1080  # dentro de la zona segura de íconos maskable
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 512 512">'
            f'<rect width="512" height="512" fill="#0b0b0c"/>{dots}'
            f'<svg x="{(512-w)/2:.1f}" y="{(512-h)/2+6:.1f}" width="{w}" height="{h:.1f}" viewBox="{VB}">{static}{logo_inner}{deco()}</svg></svg>')

if __name__ == '__main__' and sys.argv[1] == 'icon':
    print(icon_svg())

if __name__ == '__main__' and sys.argv[1] == 'adornos':
    print(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}" aria-hidden="true">\n<!-- Adornos navideños del logo (mismo sistema de coordenadas que inmotion-logo.svg). Generado; ver docs/navidad.md -->\n{STYLE}\n{deco()}\n</svg>')
