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

# Tramo de la guirnalda: desde arriba-derecha (t=-75) en sentido horario hasta arriba-izquierda (t=200)
T0, T1 = -70, 205
COLORS = ['#ffd45c', '#47e07a', '#fff3c4', '#5cc8ff', '#ffb03b', '#47e07a']
def wire():
    pts = []
    n = 120
    for i in range(n+1):
        t = T0 + (T1-T0)*i/n
        x, y = ell(t)
        # leve ondulación del cable entre foquitos
        k = 6*math.sin(math.radians((t-T0)*360/22))
        nx, ny = math.cos(math.radians(t)), math.sin(math.radians(t))
        pts.append((x+nx*k*0.3, y+ny*k))
    return 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in pts)

def lights():
    out = []
    n = 25
    for i in range(n):
        t = T0 + (T1-T0)*(i+0.5)/n
        x, y = ell(t)
        c = COLORS[i % len(COLORS)]
        ang = t + 90  # tangente → el foco cuelga hacia afuera
        rot = t - 90 + 180 if False else t + 90 - 90
        d = (i*0.37) % 1.6
        out.append(
          f'<g class="xm-light" style="--d:{d:.2f}s" transform="translate({x:.1f} {y:.1f}) rotate({t-90+180:.1f})">'
          f'<circle class="xm-glow" r="15" fill="{c}" />'
          f'<rect x="-4.5" y="-15" width="9" height="7" rx="1.5" fill="#2c4a2e" />'
          f'<ellipse class="xm-bulb" cx="0" cy="0" rx="7.5" ry="10" fill="{c}" />'
          f'<ellipse cx="-2.4" cy="-3" rx="2.2" ry="3.4" fill="#fff" opacity=".7" /></g>')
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
    return ('<g class="xm-hat" transform="translate(292 74) rotate(-14) scale(.82)">'
            '<path d="M-38 0 C-34 -34 -6 -62 26 -56 C44 -52 56 -36 62 -18 C52 -28 40 -32 30 -26 C34 -16 36 -8 38 0Z" fill="#d6101c"/>'
            '<path d="M-20 -30 C-6 -48 12 -54 26 -50" stroke="#ff4a52" stroke-width="5" fill="none" stroke-linecap="round" opacity=".55"/>'
            '<circle cx="64" cy="-14" r="11" fill="#fff"/>'
            '<rect x="-44" y="-8" width="88" height="20" rx="10" fill="#fff"/>'
            '<rect x="-44" y="-8" width="88" height="7" rx="3.5" fill="#e9eef5"/></g>')

def cap(x0, x1, ytop, bumps=3, drip=None, th=10):
    # Copete de nieve: barra redondeada con bolitas que cuelgan
    out = [f'<rect x="{x0-5:.1f}" y="{ytop-9:.1f}" width="{x1-x0+10:.1f}" height="14" rx="7"/>']
    n = max(2, bumps+1)
    for i in range(n):
        x = x0 + (x1-x0)*i/(n-1)
        r = 6.5 if i % 2 else 8
        if drip is not None and i == drip+1: r = 7; out.append(f'<circle cx="{x:.1f}" cy="{ytop+11:.1f}" r="4.5"/>')
        out.append(f'<circle cx="{x:.1f}" cy="{ytop+3:.1f}" r="{r}"/>')
    return ''.join(out)

def arc_cap(cx, cy, r, a0, a1, th=11):
    # Nieve sobre la parte de arriba de una O: bolitas sobre el arco
    p0 = (cx + (r-3)*math.cos(math.radians(a0+6)), cy + (r-3)*math.sin(math.radians(a0+6)))
    p1 = (cx + (r-3)*math.cos(math.radians(a1-6)), cy + (r-3)*math.sin(math.radians(a1-6)))
    out = [f'<path d="M{p0[0]:.1f} {p0[1]:.1f} A{r-3} {r-3} 0 0 1 {p1[0]:.1f} {p1[1]:.1f}" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round"/>']
    n = 9
    for i in range(n):
        a = math.radians(a0 + (a1-a0)*i/(n-1))
        rr = [9, 11, 8.5, 12, 9.5][i % 5]
        if i in (0, n-1): rr = 7
        out.append(f'<circle cx="{cx + (r-4)*math.cos(a):.1f}" cy="{cy + (r-4)*math.sin(a):.1f}" r="{rr}"/>')
    a = math.radians((a0+a1)/2 + 18)
    out.append(f'<circle cx="{cx + (r-14)*math.cos(a):.1f}" cy="{cy + (r-14)*math.sin(a):.1f}" r="5"/>')
    return ''.join(out)

def snowcaps():
    s = [
        cap(258, 280, 153, 1, 0, 9),     # M pico izq
        cap(346, 368, 155, 1, None, 9),     # M pico der
        arc_cap(459.5, 220.5, 68, -150, -30),  # O
        cap(536, 616, 156, 5, 2, 9),     # T
        cap(633, 645, 153, 1, None, 8),     # I
        arc_cap(734.5, 220.5, 68, -150, -30),  # O
        cap(821, 834, 156, 1, None, 8),     # N izq
        cap(909, 922, 155, 1, 0, 8),     # N der
    ]
    return '<g class="xm-snowcaps" fill="#fff" filter="url(#xmSoft)">' + ''.join(s) + '</g>'

def star(x, y, r, d):
    p = f'M0 {-r} C{r*.15} {-r*.15} {r*.15} {-r*.15} {r} 0 C{r*.15} {r*.15} {r*.15} {r*.15} 0 {r} C{-r*.15} {r*.15} {-r*.15} {r*.15} {-r} 0 C{-r*.15} {-r*.15} {-r*.15} {-r*.15} 0 {-r}Z'
    return f'<g class="xm-spark" style="--d:{d:.2f}s" transform="translate({x} {y})"><path d="{p}" fill="#ffd970"/></g>'

def sparkles():
    pos = [(150,150,13),(1035,120,15),(1068,300,10),(118,380,11),(430,440,9),(860,440,12),(600,30,10),(985,415,9),(215,95,8),(760,40,8)]
    return ''.join(star(x,y,r,(i*0.53)%2.2) for i,(x,y,r) in enumerate(pos))

DEFS = ('<defs><filter id="xmSoft" x="-20%" y="-50%" width="140%" height="200%">'
        '<feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="#7f93ad" flood-opacity=".55"/></filter></defs>')

def deco():
    return (DEFS + '<g class="xm-deco">'
            f'<path class="xm-wire" d="{wire()}" fill="none" stroke="#1d3b22" stroke-width="3.5" stroke-linecap="round"/>'
            + lights() + holly(700, 72, 1.15, 8) + holly(178, 338, 1.0, -30) + hat() + snowcaps() + sparkles() + '</g>')

STYLE = '''<style>
.xm-glow { opacity: .3; }
.xm-light .xm-bulb { opacity: .55; }
.xm-light .xm-glow, .xm-light .xm-bulb { animation: xmTwinkle 1.6s ease-in-out var(--d, 0s) infinite alternate; }
.xm-spark { animation: xmSpark 2.2s ease-in-out var(--d, 0s) infinite; transform-box: fill-box; transform-origin: center; }
@keyframes xmTwinkle { 0%, 35% { opacity: .35; } 100% { opacity: 1; } }
@keyframes xmSpark { 0%, 100% { opacity: .25; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .xm-light .xm-glow, .xm-light .xm-bulb, .xm-spark { animation: none; opacity: .9; }
}
</style>'''
VB = '40 -10 1080 480'
if __name__ == '__main__':
    what = sys.argv[1]
    if what == 'logo':
        print(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}" role="img" aria-label="In Motion Dance Academy · Navidad">\n<title>In Motion Dance Academy · Navidad</title>\n{STYLE}\n{logo_inner}\n{deco()}\n</svg>')
    elif what == 'frag':
        print(deco())

def icon_svg(size=512):
    random.seed(7)
    dots = ''.join(f'<circle cx="{random.uniform(10,502):.0f}" cy="{random.uniform(10,502):.0f}" r="{random.choice([1.6,2.2,2.8,3.4])}" fill="#fff" opacity="{random.uniform(.35,.85):.2f}"/>' for _ in range(70))
    static = '<style>.xm-glow{opacity:.55}.xm-bulb{opacity:1}.xm-spark{opacity:.9}</style>'
    w = 440; h = w*480/1080
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 512 512">'
            f'<rect width="512" height="512" fill="#0b0b0c"/>{dots}'
            f'<svg x="{(512-w)/2:.1f}" y="{(512-h)/2+6:.1f}" width="{w}" height="{h:.1f}" viewBox="{VB}">{static}{logo_inner}{deco()}</svg></svg>')

if __name__ == '__main__' and sys.argv[1] == 'icon':
    print(icon_svg())

if __name__ == '__main__' and sys.argv[1] == 'adornos':
    print(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VB}" aria-hidden="true">\n<!-- Adornos navideños del logo (mismo sistema de coordenadas que inmotion-logo.svg). Generado; ver docs/navidad.md -->\n{STYLE}\n{deco()}\n</svg>')
