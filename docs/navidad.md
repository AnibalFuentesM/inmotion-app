# Logo navideño (1 de diciembre – 6 de enero)

Pedido por Mariano el 4/12/2026: en diciembre el logo de inicio y el ícono de la app llevan
adornos (gorro de Santa, nieve acumulada sobre las letras con su sombra y carámbanos en la T, guirnalda con foquitos, acebo y destellos),
tomando como referencia la imagen que mandó. Solo se animan los foquitos y la nieve (cae); los destellos dorados quedan fijos. Los foquitos son tipo C9 (vidrio con reflejo y halo) y se apagan por turnos en tres grupos, como una serie de luces real (`xmChase`, 2.4 s).

## Cómo se enciende

- El `<head>` de `academia/index.html` (y el de `index.html`, solo para el ícono) calcula la
  fecha en hora de Guatemala (UTC-6). Del 1/12 al 6/1 pone `html[data-season="navidad"]` y
  cambia `manifest` por `manifest-navidad.json` y `apple-touch-icon` e `icon` por los de `assets/icons/navidad/`.
- Fuera de esas fechas no cambia nada y no se descarga ningún archivo navideño. No hace falta
  otro deploy para quitarlo.
- Para probar en cualquier fecha: `?navidad=1` (forzar) o `?navidad=0` (apagar).

## Piezas

| Pieza | Archivo |
| --- | --- |
| Logo de la pantalla de acceso | `academia/assets/navidad/inmotion-logo-navidad.svg` (logo + adornos) |
| Adornos sobre la intro animada | `academia/assets/navidad/adornos-navidad.svg` (solo adornos; se superpone al SVG inline) |
| Nieve que cae | `.xm-snow` en `index.html`: 34 copos en tres planos (lejos, medio, cerca) creados por el script junto a `.access-logo`; cada copo cae (`xmFall`) y se mece de lado (`xmSway`); el ciclo empieza y termina fuera de la pantalla (en acceso la capa es `position: fixed`, del alto de la ventana; la de la intro se quita al terminar la intro) |
| Estilos | sección «Navidad» al final de `academia/assets/css/academy-theme.css` |
| Íconos | `academia/assets/icons/navidad/` y `assets/icons/navidad/` (180, 192, 512) + `manifest-navidad.json` |
| Generador | `docs/navidad/generar-navidad.py` |

Íconos: `python3 docs/navidad/generar-navidad.py icon > /tmp/icon.svg`, capturarlo a 512×512
(Chrome/Playwright) y reducir con ImageMagick a 192 y 180 (`convert … -resize 192x192 -strip`);
`apple-touch-icon.png` es copia del de 180. Los mismos PNG van en `academia/` y en la raíz.

Con `prefers-reduced-motion` los foquitos quedan encendidos y la nieve quieta.

## Límite del ícono instalado

Un ícono ya instalado en la pantalla de inicio no siempre cambia solo: en iPhone queda el que
había al «Agregar a inicio»; en Android Chrome puede tardar días en actualizarse (y al revés en
enero). El ícono de la pestaña y las instalaciones nuevas sí cambian según la fecha.
