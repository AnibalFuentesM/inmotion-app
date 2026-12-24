# AGENTS.md

Contexto para agentes y LLMs que trabajen en este repo. Leer completo antes del primer cambio.

## Qué es

Un sitio estático con dos superficies que comparten dominio pero **no** código:
el **catálogo de videos** (raíz, en producción) y la **app de la academia**
(`/academia/`, prototipo). Sin build, sin framework, sin backend propio.

## Dónde se trabaja

Se trabaja **siempre sobre esta misma app**: `academia/`, dentro de
`~/Documents/Inmotion`, sobre `main`. Esto aplica a cualquier agente o LLM.

- **No crear apps, prototipos, maquetas ni "versiones para probar" aparte.**
  Si algo hay que experimentar, se experimenta acá. El cliente ve una sola app.
- **No crear ramas, worktrees ni clones** salvo que Mariano lo pida explícitamente.
  Ya pasó: una sesión dejó un checkout en `~/.codex/worktrees/1755/Inmotion` con un
  `python3 -m http.server 5500` sirviendo una copia vieja. Antes de dar por bueno lo
  que ves en el navegador, confirmá desde qué carpeta sirve el puerto:
  `lsof -nP -iTCP:5500 -sTCP:LISTEN` y `lsof -a -p <pid> -d cwd`.
- **El agente puede ejecutar directamente los comandos normales de git**, incluidos
  `add`, `commit` y `push`, cuando formen parte del trabajo solicitado. Antes de
  commitear debe revisar el estado, incluir únicamente los archivos correspondientes
  a su tarea y preservar cualquier cambio ajeno que ya exista. No debe usar operaciones
  destructivas, reescribir historial, hacer force-push ni borrar archivos de la carpeta
  salvo que Mariano lo pida explícitamente.
- Usá `git --no-optional-locks status` para consultar: un `git status` normal puede
  dejar un `.git/index.lock` que el agente no puede borrar y que bloquea el siguiente
  comando de Mariano.

## Dónde tocar qué

| Quiero cambiar… | Archivo |
| --- | --- |
| Apariencia de la app | `academia/assets/css/academy-theme.css` |
| Comportamiento / pantallas de la app | `academia/assets/js/academy.js` |
| Estructura, intro y shell de la app | `academia/index.html` |
| El catálogo (maquetado) | `index.html` |
| Apariencia del catálogo | `assets/css/app.css` (y `dance-player.css` para el reproductor) |
| Videos del catálogo y a qué nivel le sirve cada uno | `assets/js/practice-videos.js` |
| Datos del catálogo (sheet, gid, webapp) | `assets/js/config.js` |
| Lógica del catálogo | `assets/js/*.js` |
| Panel de staff (Drive + Sheets) | `apps-script/Code.gs`, `apps-script/Index.html` |

## Reglas

1. **`academia/` es autocontenida.** No la hagas depender de `/assets/` ni al revés.
   Está duplicado el logo a propósito: así la carpeta se puede sacar a su propio repo
   sin reescribir una sola ruta.
   Única excepción: el inicio del alumno muestra los videos de su nivel y para eso carga
   `assets/js/practice-videos.js` con `import()` (`loadPracticeVideos`). Ese archivo es solo
   datos y funciones puras; si no está, el inicio muestra un enlace al catálogo y nada se rompe.
2. **El estilo de la app se cambia en `academy-theme.css`, nunca en `academy.css`.**
   El theme es una capa de overrides que se carga después; borrarlo devuelve el diseño base
   intacto. Si un cambio no se puede expresar como override, decilo antes de editar la base.
3. **Un solo rojo.** Desde el 16/09/2026 `--red` y `--brand-red` valen ambos `#e20c14`,
   el rojo de la marca. Antes `--red` era `#d81e5b` (rosado) y la regla era no mezclarlos;
   se unificaron porque el rosado no era de la academia. Las dos variables siguen
   existiendo: si alguna vez se vuelven a separar, se cambia solo el valor en
   `academy-theme.css`, nunca los usos.
4. **El logo animado de la intro va inline en `academia/index.html`.**
   No lo conviertas a `<img src>`: el navegador renderiza el SVG pero no ejecuta sus
   animaciones CSS, y la intro sale en negro. Sin sesión, la cortina sale a los 2.45s, justo
   después de que termina la animación; si cambiás una, cambiá la otra.
   Con sesión guardada (`html[data-boot]`, script del `<head>`) la quita `finishIntro` cuando el
   portal está listo: completa una vez por semana (`full`) y breve las demás (`quick`).
5. **La app no tiene backend.** Todo persiste en `localStorage` bajo la clave
   `inmotion-academy-demo-v1`. No inventes llamadas a una API que no existe.
6. **El catálogo se configura solo desde `assets/js/config.js`.** No hardcodees URLs
   de Sheets ni de Apps Script en otro archivo.
7. **No hay paso de build.** No agregues bundler, framework ni dependencias sin acordarlo.
   El catálogo ya no usa Tailwind por CDN ni la fuente completa de íconos de Google: su CSS está
   escrito a mano en `assets/css/app.css` y los íconos salen de `assets/fonts/iconos.woff2`, que
   solo trae los que se usan. Para sumar un ícono, sigue la nota al inicio de `app.css`; si falta,
   en pantalla sale su nombre en letras.
8. **Entrada de la academia: login o demo.** Sin parámetros, `academia/` muestra el login
   (Supabase Auth) y el rol sale de `profiles.role`; una cuenta sin rol válido no entra.
   Los alumnos ingresan con su teléfono: la cuenta usa el correo interno
   `502XXXXXXXX@tel.inmotion.invalid` (ver `loginIdToEmail`); el equipo puede usar su correo.
   Las cuentas se crean con `scripts/crear-cuentas.mjs` (requiere la migración 005).
   Si alguien olvida su contraseña, administración la reinicia con «Reiniciar contraseña» en la
   ficha del alumno (`admin_reset_password`, migración 011), desde «Accesos» (regla 20) o con `scripts/reiniciar-contrasena.mjs`
   (también sirve para el equipo, por correo). No hay recuperación por correo.
   Las listas de alumnos y contraseñas van en `cuentas/`, que está en `.gitignore`.
   El selector de roles con datos ficticios solo aparece en `academia/?demo`. En el HTML,
   `data-demo-only` y `data-login-only` marcan qué se ve en cada modo.
   Alumnos, encargados y maestros deben crear su propia contraseña en el primer ingreso
   (`mustChangePassword`: falta `user_metadata.password_changed_at`, que `updatePassword` marca).
   El enlace `academia/#tel=55551234` deja escrito el teléfono en el login (lo usan las invitaciones).
   **Sin conexión no se cierra la sesión.** Solo se borra si Supabase la rechaza (400/401/403);
   un fallo de red sale como `err.offline`. Alumnos y encargados abren con lo último que vieron
   (`readBootSnapshot`, solo en su dispositivo, 30 días, se borra al cerrar sesión) mientras llegan
   los datos nuevos; maestros y administración esperan los datos reales. `loadRemoteData` pide todo
   a la vez: una consulta nueva se agrega a ese `Promise.all`, no en fila después.
   Administración tiene «Ver como alumno»: muestra el portal de un alumno real en solo lectura
   (`studentPreviewId` en `academy.js`; `setReadOnlyPreview` corta toda escritura en `authFetch`).
9. **El plan manda sobre las clases.** Cada alumno tiene su pase en `memberships.plan_name`;
   qué clases cubre cada pase está en `pass_plans`/`pass_plan_classes` (migración 009) y,
   para armar la lista en pantalla, en `PLAN_CLASS_RULES` de `academy.js`: si cambia uno,
   cambia el otro. El alumno marca sus clases con «Elegir mis clases» (`set_my_classes`
   valida contra su plan) y completa correo, cumpleaños y contacto de emergencia en
   «Mis datos y contraseña». Nombre, teléfono, nivel y notas solo los cambia administración.
   **Cumpleaños:** cada quien (alumno, maestro, administración, encargado) agrega el suyo;
   mientras `profiles.birth_date` esté vacío, su inicio muestra la tarjeta «¿Cuándo cumples
   años?» (`birthdayPromptCard`). El inicio pide **una cosa a la vez** (`homePromptCard`:
   encuesta, cumpleaños, contacto; nunca junto al aviso de privacidad) y «Ahora no» la guarda
   7 días. Administración ve «Cumpleaños de <mes>» en su inicio (los que faltan del mes) y la columna Cumpleaños en «Completar datos › Maestros y staff»,
   solo lectura: no se llena por otros.
   Administración carga plan, clase del Dancer/Weekend, pago del mes, apellido y maestros
   en «Completar datos» (ruta `#/datos`, solo en el menú lateral): reemplaza al Excel
   «datos para la academia». Un «Pagó …» ahí registra el pago con método «Antes de la app».
10. **Cobro mes a mes (migración 012).** La mensualidad de cada mes la crea «Abrir cobros
   de <mes>» (en Pagos de administración, con aviso en su Inicio, RPC `open_month_memberships`) con
   el último plan de cada alumno activo y vencimiento el día `PAYMENT_DUE_DAY` (5, decidido
   por Mariano el 16/11/2026); pasada esa fecha sale «En mora». «Registrar pago» también
   registra la inscripción (Q150, `register_extra_payment`, `payments.concept`) y la promo
   de primer mes Q250 para quien nunca pagó (`apply_new_student_promo`). El membership
   anual (Q125) por ahora no se cobra. Las inscripciones van en `extraPayments`, aparte de
   `state.payments`, para no marcar el mes como pagado.
   **Abonos (migración 015, decidido por Mariano el 26/11/2026).** En «Registrar pago» se
   escribe el monto que la persona pagó: si es menor que el saldo queda como abono y el mes
   sigue pendiente hasta que los abonos sumen la cuota; nunca se acepta más que el saldo
   (`register_payment_idempotent` lo valida con la mensualidad bloqueada). Cada item de
   `state.payments` es la mensualidad de un alumno en un mes: `amount` es la cuota,
   `abonos` los pagos y `paidAmount` su suma (`paidAmountOf`, `balanceOf`). Si el mes no tiene
   mensualidad, el pago la abre con el último plan del alumno (como «Abrir cobros»).
   **Pagos sin plan y enlace posterior (migración 019, decidido por Mariano el 02/12/2026).**
   El pago ya no depende de tener plan cargado: tanto `+ Registrar pago`, la pestaña
   «Carga rápida» de Pagos (`renderQuickPaymentsTab`) y «Conciliar listados» aceptan pagos
   de mensualidad con monto libre (`membership_id = null` en `payments`) aunque el alumno no
   tenga plan. Luego, en «Completar datos», la app sugiere el plan según el monto pagado
   (`suggestedPlanForAmount`) y `assign_student_plan_period` crea la mensualidad, enlaza los
   pagos sueltos del mes y recalcula si ya quedó `active` (Pagado) o `past_due` (con saldo).
   Métodos: Transferencia, Efectivo, Tarjeta, VisaLink y Débito automático (`PAYMENT_METHODS`).
   **Conciliar listados** (ruta oculta `conciliar`, botón en Pagos): el día 5 la academia
   comparte los listados de VisaLink y de transferencias; se pegan desde Excel o se suben en
   CSV, la app busca al alumno por carné, teléfono o nombre y registra solo las filas que
   administración marca. Cada fila lleva `idempotency_key` =
   `CONC-R<referencia>-<centavos>-<fecha>` (o `CONC-H<huella del nombre>-…` sin referencia;
   sin fecha, `M<mes del listado>`; `-2`, `-3` si se repite en el listado), sin el origen:
   volver a cargar el mismo listado no duplica, y dos pagos con la misma referencia genérica
   no chocan. Una clave que ya está en otro alumno o mes con otra nota sale «¿Repetido?» y,
   si se marca, se registra con `-x`; con la misma nota es la recarga del listado («Ya
   cargado»). Como referencia solo se adivinan autorización, boleta o referencia con un valor
   distinto por fila (nunca «No.», «ID» ni la tarjeta). No lee .xlsx (sin dependencias).
11. **Lo que no funciona con datos reales no se muestra como si funcionara.** Fuera de `?demo`
   no hay cupos (`capacityTag`) y Pases sale de la barra inferior y queda en el menú lateral
   con la marca «Pronto» (`routeFeatureEnabled`). La Rockola (`MUSIC_ENABLED`) se enciende sola
   para alumno y maestro cuando la base tiene `song_requests` (migración 013); administración
   no la carga. El alumno pide solo para las clases de `songClassesForStudent`, que copia a
   `student_can_attend`: carné activo y el plan de la última membresía no cancelada
   (`activePlan`, distinto de `plan`, que Pagos muestra aunque esté cancelado). El conteo de asistencia del alumno y
   el carné QR siguen solo en la demo (`ATTENDANCE_ENABLED`).
   En el inicio del alumno lo pendiente va en una sola línea (`comingSoonStrip`).
   El catálogo muestra «Gestión del catálogo» solo si la academia guardó un rol de equipo en
   `localStorage['inmotion_catalog_role']`, y ordena los videos por el nivel y las clases que guardó
   en `inmotion_catalog_student` (sin nombre ni carné). Las dos claves se borran al cerrar sesión.
12. **Pasar lista (migración 013).** El maestro pasa lista de sus clases en «Pasar lista»
   (`renderTeacherAttendance`, `CLASS_LIST_ENABLED`); administración ve la última lista de cada
   clase en Asistencia y abre la misma pantalla en la ruta oculta `lista` (`HIDDEN_ROUTES`).
   La lista sale de `class_roster`: inscritos más alumnos cuyo plan cubre la clase
   (`student_can_attend`), con la mensualidad del mes. Sin 013 la app vuelve a la lista por
   inscripción. El maestro corrige hasta 14 días atrás, nunca fechas futuras, y solo escribe
   por las RPC (`sync_session_attendances`, `set_attendance`): directo en `class_sessions` y
   `attendances` solo lee. Un trigger en `class_sessions` aplica el día de la clase y «nada
   futuro» a cualquier escritura, también la de administración. Los errores del servidor se
   muestran con `friendlyError`: solo pasan los mensajes en español de las validaciones de la
   base; lo demás (sin conexión, errores de Postgres en inglés) sale como un texto general. La app carga 12 semanas de asistencia y pagina de a 1000 filas
   (`db.getAll`, `db.rpcAll`): Supabase corta cada respuesta en 1000 sin avisar. Su inicio muestra
   la próxima clase, las listas que faltan, los pagos pendientes de sus alumnos, las canciones
   pedidas y el acceso a subir videos (`../index.html#subir-video` abre el panel del catálogo).
13. **Anuncio emergente.** Al entrar a la app sale el anuncio de `PROMO` en `academy.js`
   (imagen en `academia/assets/anuncios/`, texto alternativo en `#promoLayer` de `index.html`):
   una vez al día por dispositivo, nunca en «Ver como alumno», y deja de salir solo después de
   `PROMO.until`. Para otro anuncio se cambian id, imagen, texto alternativo y fecha.
   Con `reserveUrl: null` es un saludo: no sale «Reservar mi cupo», solo el botón de cerrar (`closeLabel`).
14. **Nunca commitear** `.env*.local` ni `.vercel/` (ya están en `.gitignore`).
15. **Analítica de uso (migración 017).**
    - Registra eventos de uso propio en `app_events` vía la RPC `log_events` (pantallas, videos, pasos, búsquedas, acciones del equipo y errores), sin servicios de terceros ni datos personales en `props`.
    - Dos módulos independientes (`academia/assets/js/analytics.js` y `assets/js/analytics.js`) comparten cola y sesión por `localStorage`.
    - Nunca registra en `?demo` ni durante «Ver como alumno» (`studentPreviewId`).
    - Cada usuario puede apagarlo desde el aviso inicial o «Mis datos y contraseña».
    - El tablero «Uso de la app» vive en el menú lateral de administración (`admin:analitica`).
    - Todo evento nuevo debe documentarse en la sección 5 de `docs/analitica/ESPECIFICACION.md`.
16. **Comentarios de alumnos (migración 018).** Alumnos, encargados y maestros mandan comentarios desde la tarjeta «¿Cómo vamos?» en su Inicio (y desde «Mis datos y contraseña») vía `submit_feedback`, con opción anónima que no guarda autor ni nivel y llega al día siguiente. La bandeja «Comentarios» (`admin:comentarios`, solo menú lateral) es exclusiva de administración para filtrar, cambiar estado y responder dentro de la app (`feedback_inbox`, `feedback_update`). Los comentarios nunca se registran en la analítica de uso (017) para preservar el anonimato.
17. **Navidad (1 dic – 6 ene).** El `<head>` de `academia/index.html` pone `html[data-season="navidad"]` por fecha de Guatemala y cambia ícono y manifest; el logo de acceso, los adornos de la intro y la nieve salen de `academia/assets/navidad/`. Se apaga solo. `?navidad=1`/`?navidad=0` para probar. Detalle en `docs/navidad.md`.
18. **Encuesta de alumnos (migración 020).** El alumno la contesta desde una tarjeta en su Inicio (`surveyCard`), una sola vez; «Ahora no» la esconde 3 días en ese dispositivo. Administración ve solo totales en «Encuesta» (`admin:encuesta`, menú lateral), desde 5 respuestas.
    - Es anónima: `survey_participants` guarda quién contestó y `survey_responses` qué se contestó, sin nada que los una ni fecha. No agregar autor, hora ni eventos de analítica.
    - Fechas y opciones válidas están en la tabla `surveys`; los textos, en `SURVEY` de `academy.js`. Si cambia uno, cambia el otro.
19. **Videos para practicar.** Están en `assets/practica/` y los sirve Vercel, no Supabase Storage, para no gastar la cuota de descarga del plan gratis.
    Antes de agregar uno, comprimirlo (H.264, 720p, CRF 30, `+faststart`; unos 10 MB por minuto) y dejar la carpeta por debajo de 100 MB. Los originales quedan en `assets/videos/`, fuera de git.
    Van en caché un año (`vercel.json`): para cambiar un video se sube con otro nombre y se actualizan `practice-videos.js` y `video-steps.js`.
    Si el video es de un nivel nuevo, súmalo también en `GROUP_VIDEO_LEVELS` de `practice-videos.js`: de ahí sale «Tu nivel» en el inicio y en el catálogo.
    `index.html#video=<id>` abre un video directo; «Atrás» lo cierra sin salir del catálogo.
20. **Accesos (migración 021).** «Accesos» (`admin:accesos`, menú lateral e Inicio de administración) muestra quién ya entró a la app por nivel (`access_overview`) e invita por WhatsApp a quien falta.
    - A quien nunca ha entrado se le puede crear una contraseña temporal (`admin_reset_password`) que sale en el mensaje; a quien ya entró nunca se le cambia desde aquí. La contraseña no se guarda ni se registra.
    - `log_access_invite` anota la fecha de la invitación cuando se abre WhatsApp; no sabe si el mensaje se envió.
    - Sin la 021 la pantalla lo avisa y el resto de la app funciona igual.
21. **El cartel de inicio (`stageFrame`).** Los cuatro inicios abren con el mismo cartel: saludo, la hora de lo que sigue en grande y los botones que más se usan. Alumnos y encargados llevan los bailarines; maestros y administración, las ondas (`stage--waves`). Debajo van primero los pendientes y lo que más se usa, en filas (`class-row`, `todo-row`), no en tarjetas. Una lista larga muestra lo primero y el resto se abre con «Ver los otros…».
22. **Pantalla completa del reproductor (`dance-player.js`).** Todo cuelga de la clase `is-fullscreen`; en el CSS no se usa `:fullscreen` ni `:-webkit-full-screen` (un navegador que no conozca uno descarta la regla entera).
    - Computadora, Android y iPad usan la pantalla completa del navegador. El iPhone solo la da para el reproductor de Apple, sin espejo ni pasos: ahí el reproductor cubre la ventana con CSS, y las barras de Safari solo desaparecen con la app instalada en la pantalla de inicio.
    - Un video horizontal en un teléfono parado se gira (`turnForVideo`): `screen.orientation.lock` donde se puede y, si no, `is-rotated` con CSS. Girado, la ventana sigue siendo angosta: el ancho se mira con `is-row` e `is-wide`, no con `@media`, y la línea de tiempo se lee de arriba hacia abajo.
    - Los controles van en una fila y se esconden solos; pasos y bucle A-B se abren con «Pasos». Entrar deja una entrada en el historial (`handleFullscreenChange` en `ui-modal.js`): «Atrás» sale primero de pantalla completa. Si se entró girando el teléfono no la deja, porque Safari se salta las entradas creadas sin un toque: ahí «Atrás» cierra el video (o vuelve a la academia, si se llegó con `#video=`). Con el teléfono parado el video queda arriba de los controles, para no tapar los pies.

## Convenciones

- UI y comentarios en español; nombres de variables y funciones en inglés.
- HTML, CSS y JS planos. Módulos ES nativos (`<script type="module">`).
- Horario y tarifas son los reales de In Motion (oct-dic 2026, `SCHEDULE_CLASSES`, `PASS_PLANS` y `membershipPlans` en `academy.js`, y la tabla `classes` vía `docs/migrations/007`). Los alumnos, maestros y pagos de `?demo` son ficticios.

## Antes de dar algo por terminado

- Levantar `python3 -m http.server 5500` y abrir **las dos** superficies.
- Consola del navegador sin errores.
- Probar la app a 375px de ancho: la barra superior y la inferior cambian de layout ahí.
