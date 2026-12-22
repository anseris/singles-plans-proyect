# Plandeando

Guía para trabajar en todo el repositorio. Responde en español y mantén en español los textos visibles. «SinglesPlans» y «singles-plans» aparecen en nombres técnicos, almacenamiento y documentación histórica. Conserva esos identificadores salvo que la tarea incluya su migración.

## Arquitectura y fuentes de referencia

Dos proyectos npm independientes, cada uno con su propio package.json, package-lock.json y tsconfig.json. No hay scripts npm en la raíz. La SPA Angular consume una API REST Express que persiste en MongoDB. El contrato se mantiene en ambos proyectos mediante tipos separados. Para resolver discrepancias con los README, consulta los manifiestos, las rutas, los controladores y los esquemas actuales. Por ejemplo, el frontend actual usa componentes propios y SCSS. PrimeNG y PrimeFlex no figuran en sus dependencias.

- `front/` usa Angular y CLI 21.2, TypeScript 5.9, RxJS 7.8, SCSS, Vitest y jsdom. `angular.json` define compilación, presupuestos de tamaño, servidor, proxy y pruebas.
- `back/` usa Node.js, TypeScript 5.9 estricto, ESM, Express 5, Mongoose 9, dotenv, cors, bcryptjs, jsonwebtoken, Multer y Nodemailer. Desarrollo con tsx y pruebas con node:test y mongodb-memory-server.
- Flujo habitual de lectura o escritura en la web: página o componente → fachada o servicio de dominio → HttpClient → interceptor → router Express → middleware → controlador → servicios y modelos Mongoose. Los controladores también consultan directamente los modelos.

## Preparación y comandos

Usa Node.js 22 actualizado y npm (el frontend declara npm 11.21.1). Necesitas una instancia de MongoDB accesible para ejecutar la API. Emplea una base de desarrollo aislada. El arranque escribe en ella y algunas lecturas disparan limpiezas.

Desde la raíz, en una terminal PowerShell para la API:

```powershell
Set-Location back
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Configura .env antes de arrancar
npm run dev
```

Define `MONGODB_URI` y un `JWT_SECRET` aleatorio de al menos 32 caracteres. Por defecto la API escucha en el puerto 3000 y permite el origen http://localhost:4200. Comprueba `GET http://localhost:3000/api/health` y el campo `ok`.

Desde la raíz, en otra terminal para la web:

```powershell
Set-Location front
npm ci
npm start
```

Abre http://localhost:4200. `front/proxy.conf.json` redirige `/api` y `/uploads` a http://localhost:3000. Si cambias el puerto revisa también el proxy, los orígenes y los callbacks. En despliegue configura esas rutas en el servidor web y permite recargar rutas Angular profundas.

| Directorio | Comando | Resultado |
| --- | --- | --- |
| back | `npm run build` | tsc compila src en dist con ES2022 y NodeNext |
| back | `npm start` | Ejecuta dist/server.js tras compilar |
| back | `npm test` | Ejecuta en serie los archivos enumerados en package.json |
| front | `npm run build` | Compila la aplicación con Angular CLI |
| front | `npm run watch` | Recompila en modo desarrollo al cambiar archivos |
| front | `npm test` o `npm test -- --watch=false` | Pruebas Angular interactivas o en una sola pasada |

No hay script npm de lint. Para instalar dependencias nuevas usa npm en el subproyecto afectado y revisa su archivo de bloqueo. No edites dist ni node_modules.

### Configuración e integraciones

- Con smtp.resend.com y onboarding@resend.dev, la recuperación busca la cuenta por su dirección completa y envía los alias de Gmail con + al buzón base. Este debe coincidir con la cuenta de Resend.
- Si falla el envío, POST /api/auth/password/forgot devuelve 503 y retira solo el token de esa solicitud.
- Los avisos de administración, comprobaciones y cancelaciones de pagos, valoraciones y respuestas también usan SMTP y el mismo tratamiento de alias que la recuperación. Un fallo de correo conserva el aviso interno.
- Cada 15 minutos la API revisa las valoraciones pendientes de los últimos diez días, incluso sin sesión abierta. Enrollment.reviewEmailSentAt registra la aceptación SMTP y reviewEmailRetryAt reserva el envío y permite reintentarlo tras seis horas si falla.

- Usa `back/.env.example` como plantilla. `PORT`, `FRONTEND_ORIGIN` y `API_ORIGIN` configuran puertos y URL. Revisa las variables de Google, Facebook y Apple en `oauth.controller.ts`, incluidas las redirecciones por proveedor. Reserva `OAUTH_DEMO=1` para desarrollo.
- El correo de recuperación y de difusión de eventos utiliza la configuración SMTP. Para Turnstile coordina `TURNSTILE_SECRET_KEY` del servidor con la clave pública `turnstileSiteKey`. Consulta `front/public/singlesplans-config.js` y `core/runtime-config.d.ts` para `window.SINGLESPLANS_CONFIG` y `apiOrigin`. Todo lo que se entrega al navegador es público.
- En `back/src/scripts/`, `npm run seed:admin` usa `ADMIN_EMAIL` para promover una cuenta existente. Para crearla proporciona también `ADMIN_PASSWORD`. Ejecuta los comandos desde `back/`. Renueva la sesión tras cambiar el rol. `npm run seed:events` y `npm run seed:organizers` generan datos. Comprueba el destino antes de usar estos scripts. No los ejecutes como parte de una verificación ordinaria.
- No versiones secretos, archivos .env, tokens, avatares locales ni datos personales de pruebas. Evita registrar documentos de identidad, credenciales o conversaciones.

## Frontend

Las rutas siguientes de archivos Angular son relativas a `front/src/app/`. `front/src/main.ts` arranca la aplicación. `app.config.ts` registra los datos regionales es-ES, router, gestión de errores globales y HttpClient. `app.ts` y `app.html` componen la cabecera, router-outlet, pie, formularios de sesión y diálogos compartidos.

### Estado y componentes

- `core/auth/auth.service.ts` mantiene el usuario en una señal. Busca `singles-plans-token` primero en sessionStorage y después en localStorage para sesiones recordadas. El cierre limpia ambos. `auth.interceptor.ts` añade Bearer únicamente a URL que empiezan por `/api/`. Una URL absoluta cambia ese comportamiento.
- `core/application/singles-plans.facade.ts` contiene SinglesPlansFacade. Coordina Router, AuthService, EventsService, GroupsService y TripsService, el estado compartido y los formularios. Antes de duplicar una carga, comprueba los datos derivados y las recargas de la fachada. Varias páginas consultan servicios directamente.
- `features/<dominio>/` agrupa páginas en pages, componentes locales en components, clientes HTTP en data-access, tipos en models y lógica auxiliar en utils o directives cuando procede.
- `layout/site-header/` consume AuthService, MessagesService y Router. `shared/components/` contiene site-footer, user-avatar, user-info, vistas de detalle de grupo y evento, editor y visor de texto enriquecido y turnstile-widget. UserInfo conecta perfil público, sesión, mensajería y fachada.
- `shared/design-system/` exporta button, checkbox, dialog, input, password y tag. Revisa `shared/utils/` para texto, contenido enriquecido y detalle de evento. Los estilos globales parten de `front/src/styles.scss` y los parciales de `front/src/styles/` separan tokens, iconos, estructura, páginas y componentes.

### Navegación y dependencias por funcionalidad

`app.routes.ts` asigna componentes directamente. La raíz espera la sesión y redirige a `/administracion` para administradores y a `/eventos` para el resto. El comodín redirige a `/eventos`. Mantén las rutas específicas antes de las parametrizadas y el comodín al final. No hay guardas canActivate declaradas en esta tabla. La autorización se comprueba en la API.

| Rutas de la SPA | Componentes y responsabilidades |
| --- | --- |
| `/eventos`, `/viajes` | EventsList elige la sección mediante data.section. Usa fachada, Router e IpGeolocationService. En viajes muestra el número de reservas y los favoritos propios, que pueden filtrarse desde el resumen. Revisa event-card, trip-card, group-collection y los filtros, sugerencias y agrupación por día al cambiar los listados. |
| `/eventos/todos`, `/eventos/crear`, `/eventos/detalles/:id` y su sufijo `/asistentes` | AllEventsPage, EventCreatePage, EventDetailPage y EventAttendeesPage combinan fachada y EventsService. App y el detalle comparten AttendanceConfirmationService. La directiva Photon y sus tipos gestionan el autocompletado de lugares. |
| `/grupos/mios` | Mis grupos muestra las membresías de /groups/interests y comparte el recuento con el menú de usuario. |
| `/grupos/todos`, `/grupos/crear`, `/grupos/:id`, `/grupos/:id/resenas` | Listado, formulario, detalle, membresía y reseñas. GroupReviewsPage usa GroupsService y EventsService. |
| `/grupos/crear/pago`, `/eventos/crear/pago` | GroupPaymentPage distingue eventos mediante data.paymentMode. Simula el pago y llama a submitGroup o submitEvent de la fachada. No hay confirmación de cobro real en este flujo. |
| `/viajes/detalles/:id` y su sufijo `/inscripcion` | TripDetailPage y TripBookingPage consultan TripsService. La inscripción también usa la fachada. |
| `/organizador` | OrganizerPage usa fachada y Router para la gestión propia. Organizador no es un tercer rol JWT. |
| `/cuenta/agenda` | Mi agenda consulta GET /api/events/mine/agenda con sesión. Exporta ICS manual en UTC con la zona del perfil, UID por inscripción o reserva y bajas conservadas. Agrupa por periodo, filtra por tipo y muestra los planes vigentes en un calendario mensual según la zona del perfil. |
| `/cuenta/reservas`, `/cuenta/reservas/:id` | ReservationsPage lista las reservas propias activas o prerreservadas. ReservationPanelPage muestra estado, pagos, bonos y documentos (descarga autenticada), alojamiento, condiciones de cancelación y contacto del coordinador. Permite descargar en PDF la ficha pública del viaje, incluido su itinerario. |
| `/cuenta/perfil`, `/cuenta/configuracion`, `/cuenta/restablecer`, `/cuenta/oauth/callback` | Perfil y configuración usan AuthService y GroupsService. SettingsPage gestiona también suscripciones y, al pulsar la foto, permite subir una imagen o elegir un avatar del catálogo mediante AvatarsService. ResetPassword y OAuthCallback completan los flujos de acceso. |
| `/mensajes` | MessagesPage usa MessagesService, AuthService, fachada y parámetros de navegación para conversaciones, lectura y envío. |
| `/seguidos` | Vista pública → Seguidos. Redirige a `/seguidos/recibidas`. FollowsPage y followViews comparten las rutas enviadas, enviadas/aceptadas, recibidas y recibidas/aceptadas. Solo se muestran relaciones de la cuenta autenticada. |
| `/administracion` | AdminPage selecciona vistas con data.adminPage. Revisa admin-page-view.model.ts, AdminDashboard, AdminService, AdminTrips, AdminTripCreate y AdminAvatarsPage al añadir una vista. |

`/administracion/usuarios` redirige a `/administracion/usuarios/listado`. AdminUsers consulta `GET /api/admin/users` con filtros q, role, status y page (20 usuarios por página). El filtro role=organizer usa superusuario=true y puede coincidir con role=admin. El filtro role=user excluye organizadores. El menú lateral y el menú de administración comparten `admin-navigation.ts`. En `/organizador`, seccion=grupos o seccion=eventos selecciona la vista.

La tarjeta de administración `/administracion/pagos` enlaza a `/viajes` y `/eventos` bajo ese prefijo. La API de administración ofrece GET /api/admin/payments/:kind con trips o events, page, q, status (checked, unchecked o cancelled), period (upcoming, ongoing o past) y archived. TripBooking.paidAt indica la fecha de pago simulado o de confirmación manual. En la creación de eventos, simulatedCreationPayment indica la simulación del plan Estándar. El servidor calcula simulatedCreationFee y distingue los datos históricos estimados. POST /api/admin/payments/:kind/:id recibe date y action (check, chat, cancel y, para viajes finalizados, archive, restore o delete). El servidor resuelve el titular y comprueba permisos. La acción check guarda una notificación en TripBooking o Event (receiptId, receiptRecipient y receiptRead). ChatMessage.paymentReceiptKey solo identifica comprobaciones históricas. El rol admin del JWT permite contactar con las cuentas activas incluso con preferencias restrictivas o bloqueos. POST /api/admin/users/:id/contact recibe channel (app o notification) y message. Las notificaciones directas se guardan en User.adminNotices, excluido de las consultas ordinarias. Avatares sigue en Gestionar usuarios.

En pagos, cancel sustituye la notificación de comprobación por la de cancelación y no reembolsa dinero. En viajes cancela la reserva individual y en eventos solo el pago de creación. El archivo y el borrado definitivo afectan a la reserva individual de un viaje finalizado. El listado ordena por cercanía de la fecha de inicio, con los finalizados al final.

La campana de usuario suma las valoraciones y los pagos y los avisos de administración sin leer. GET /api/receipts devuelve las notificaciones propias de eventos, reservas, cancelaciones administrativas y avisos directos. POST /api/receipts/:id/read marca la lectura y POST /api/receipts/:id/cancel cancela la reserva activa del titular sin reembolso automático. Una nueva inscripción borra el aviso anterior.

En `/administracion/viajes/reservas`, AdminBookings consulta `GET /api/admin/bookings` (status, paymentMethod, pending, page) y `GET /api/admin/bookings/:id` para la ficha. PATCH sobre la ficha usa action (review, confirm, cancel) y updatedAt. POST en su sufijo /message admite email por SMTP al correo de inscripción o app a la cuenta del viajero. Las inscripciones y las cancelaciones del viajero activan adminPending en TripBooking. La campana de administración consulta `GET /api/admin/notifications/count`, que suma eventos y denuncias pendientes, reservas sin revisar y pagos sin comprobar (payments.trips y payments.events). Los avisos son compartidos y revisar, confirmar o cancelar los retira. Confirmar no realiza cargos y cancelar no devuelve dinero.

Bajo `/administracion/eventos` existen `lista`, `intereses`, `planes`, `grupos` y `denuncias`. Bajo `/administracion/viajes` existen `gestionar`, `anadir`, `editar/:id`, `listado`, `categorias`, `epocas` y `seguros`. Las tres últimas incluyen `lista` y `anadir`. La época del año se elige en el paso Información del asistente de viaje, se guarda en `Trip.season` y solo sirve para filtrar: no se muestra en la tarjeta ni en el detalle. `/administracion/avatares` abre el catálogo de avatares gestionado por administración.

## Backend

En `back/src/`, `server.ts` carga dotenv, valida el secreto, conecta MongoDB, siembra el catálogo de avatares, programa la limpieza horaria de suscripciones y abre el puerto. `app.ts` configura CORS, desactiva ETag y caché de la API, admite JSON de hasta 12 MB y formularios, sirve `/uploads/avatars` y `/uploads/avatar-options` desde el directorio de trabajo y devuelve un mensaje genérico ante errores internos. Arranca desde back para resolver correctamente las rutas locales.

- `routes/*.routes.ts` enlaza métodos HTTP y middleware con `controllers/*.controller.ts`. Las reseñas se reparten entre eventos y grupos. Las reservas de viaje tienen su propio controlador.
- `middleware/auth.middleware.ts` verifica JWT y coloca userId y role en req.auth. optionalAuth permite continuar como visitante, requireAuth exige token válido (401) y requireAdmin exige rol admin (403). Comprueba además propiedad, pertenencia y permisos sobre cada recurso en el controlador. `middleware/upload.middleware.ts` gestiona avatares.
- `services/` concentra emisión de tokens, ciclo de vida de cuentas, permisos de contacto, bloqueos, tratamiento de descripciones, validación de entradas de eventos y viajes, correo, notificaciones de reseñas, Turnstile y suscripciones.
- `models/*.model.ts` define esquemas e índices. `config/database.ts` crea colecciones faltantes e índices de los modelos enumerados y asigna active a inscripciones y grupos antiguos sin estado. PlanSettings tiene esquema propio y no figura en esa lista explícita.
- `services/avatar-catalog.ts` siembra al arrancar doce avatares SVG predeterminados en `uploads/avatar-options/` y los registra en `AvatarOption`; el catálogo público y la gestión de administración se sirven desde ahí. Los archivos se escriben en el directorio de trabajo y no se versionan.

### Mapa de la API

Los prefijos de la tabla van detrás de `/api`. Para parámetros, cuerpos de petición y respuestas exactas consulta juntos el router, el controlador y el cliente Angular correspondiente.

| Prefijo | Operaciones |
| --- | --- |
| `/auth` | Registro, login, password/forgot y password/reset, OAuth por proveedor y callback GET o POST. Con sesión, GET/PATCH/DELETE me, desactivación, reactivación y cambio de contraseña. |
| `/auth/me/preferences` | PATCH con cuenta activa para la bienvenida. Acepta únicamente location, radiusKm, interests y availability, todos opcionales. Un objeto vacío descarta la bienvenida sin cambiar preferencias. |
| `/users` | GET /:id con sesión opcional. Con sesión, POST o DELETE /:id/block y POST /:id/report. |
| `/avatars` | GET público con los avatares activos del catálogo. |
| `/groups`, `/interests` | Listado, planes, detalles y reseñas. Intereses públicos en /interests. Con sesión, /groups/mine, /groups/interests, creación, edición, eliminación y acciones join, leave y cancel. |
| `/events` | Listado, /:id/details y /:id/reviews con sesión opcional. POST /:id/share para correo. Con sesión, mine, favorites, pending-reviews, asistentes, creación, edición, cancelación, eliminación, reseñas y respuestas. POST y DELETE sobre /:id/enroll y /:id/favorite. |
| `/trips` | GET listado y /:id públicos; POST /:id/share comparte por SMTP. Con sesión, GET /favorites y POST/DELETE /:id/favorite gestionan favoritos privados de viajes; POST /:id/bookings, GET /mine/bookings (estado, importe y versión de las inscripciones propias) y POST /:id/bookings/cancel con updatedAt gestionan reservas. El detalle y el aviso de pago muestran las condiciones antes de cancelar. Área del viajero (solo el titular; el resto recibe 404): GET /mine/reservations, GET /mine/reservations/:id (panel sin datos personales) y GET /mine/reservations/:id/documents/:documentId. Trip.coordinatorContact (nombre, teléfono, correo; select:false) solo se muestra en el panel. Bonos y documentos (PDF, JPG o PNG, 5 MB, 10 por reserva) los sube el administrador con POST/GET/DELETE /api/admin/bookings/:id/documents desde la ficha de reservas. Se guardan en `uploads/trip-documents` (o `TRIP_DOCUMENTS_DIR`), fuera de los estáticos; deben persistir y respaldarse. Pruebas en back/test/traveler.test.ts. |
| `/subscriptions` | Con sesión, GET resumen, PATCH /:groupId para cambiar de plan y POST /:groupId/cancel para solicitar la baja. |
| `/messages` | Todo requiere sesión. GET lista, POST /conversations inicia conversación, GET o POST /:id consulta o envía y POST /:id/read marca lectura. |
| `/admin` | requireAuth y requireAdmin para todo el router. Gestión de grupos, intereses, planes, avatares, eventos con archive y restore, trips, trip-categories, trip-seasons, trip-insurances y reports con dismiss, message o delete-user. |

### Bienvenida y preferencias

App ofrece Welcome a cada cuenta activa con welcomePending, incluidas las antiguas sin welcomeDone. Completar o descartar la bienvenida guarda welcomeDone en la cuenta. Los pasos omitidos conservan sus datos. Configuración → Intereses permite volver a abrir el asistente. La ciudad y las aficiones reutilizan location e interests. El radio privado radiusKm admite kilómetros enteros positivos o null para quitarlo. La disponibilidad privada acepta una selección de any-day, weekends, morning, afternoon y evening. Se conservan las combinaciones antiguas como tue-afternoon hasta editar la disponibilidad. Solo la sesión propia recibe radiusKm, availability y welcomePending.

### Coorganizadores de eventos

- Aceptar inscribe al coorganizador si necesita plaza, respetando las ofertas y el aforo. Sin plaza queda pendiente. La baja retira también los permisos aceptados y una nueva inscripción no los recupera. El detalle presenta coorganizerProfiles con identificador, nombre y avatar de los perfiles aceptados visibles. En asistentes se indican con isCoorganizer. La inscripción no acredita la asistencia real. Al arrancar se recuperan las plazas de coorganizadores aceptados sin inscripción en eventos publicados futuros si hay disponibilidad. Se respetan las bajas y la cola. En asistentes, unseated identifica al coorganizador sin plaza y queda fuera del recuento.

- Bajo `/api/events/:id`, GET /coorganizers devuelve los permisos de la sesión. El creador invita con POST /coorganizers/:userId y retira el acceso con DELETE /coorganizers/:invitationId. Solo el destinatario responde con POST /coorganizers/:invitationId/decision y accept booleano. Las invitaciones de la campana permanecen pendientes hasta resolverlas.
- Event.coorganizers se excluye por defecto. Los permisos attendees y announcements son independientes, requieren aceptación y no modifican createdBy, el rol JWT, los pagos ni los permisos de edición. El creador busca cuentas activas por nombre con q y page en GET /coorganizers. PATCH /attendees/:userId cambia checkedIn sin alterar la inscripción. DELETE /attendees/:userId da de baja a otro asistente antes del inicio, protege al creador y reutiliza el ajuste de aforo y la promoción automática. POST /announcements envía por SMTP y guarda los avisos en Enrollment.announcements para las inscripciones activas y GET /api/receipts los muestra hasta su lectura. Pruebas en back/test/coorganizers.test.ts.

- En inscripciones activas, checkedIn=true confirma asistencia. PATCH /attendees/:userId admite checkedIn=false y absent=true para registrar una ausencia solo tras finalizar. Ambos en false retiran el registro. Las inscripciones antiguas sin registro no cuentan como ausencias. GET /events/mine devuelve attendance (total, present, absent) en eventos publicados propios y checkedIn en inscripciones propias. Mi agenda muestra el historial personal. «Has asistido» muestra todos los eventos publicados finalizados con asistencia registrada, sin límite temporal y con enlace al muro desde cada tarjeta.

### Muro de experiencias

- Las publicaciones admiten comentarios de hasta 2000 caracteres y una reacción por cuenta (Me gusta, Me encanta o Me divierte). El acceso y las operaciones comprueban la audiencia, la asistencia y los bloqueos; los comentarios y reacciones de cuentas bloqueadas o inactivas no se muestran. GET /api/posts/:id/interactions obtiene las interacciones; POST /:id/comments exige text y requestId UUID v4, reutilizado en reintentos para evitar duplicados, y DELETE /:id/comments/:commentId solo permite al autor retirarlo. PUT /:id/reaction recibe kind (like, love, funny o null).
- POST /api/posts/:id/comments/:commentId/report denuncia un comentario visible y lo oculta al denunciante. Administración consulta GET /api/admin/post-comments/reports y resuelve con POST /api/admin/posts/:id/comments/:commentId/review (action, reports y revision); puede mantenerlo o eliminarlo. La campana incluye los comentarios denunciados.

- Al crear una publicación para asistentes, Post.unreadBy registra a los demás asistentes con acceso. GET /api/receipts devuelve wallPost con el identificador de la publicación y eventId o tripId tras comprobar permisos. POST /api/receipts/:id/read retira solo el aviso propio. La campana abre el muro y se actualiza cada 30 segundos. Las publicaciones privadas y las ediciones no generan avisos.

- La ruta Angular `/muro` lista los muros de la agenda propia, incluso sin publicaciones. Las fichas y el listado enlazan a `/eventos/detalles/:id/muro` o `/viajes/detalles/:id/muro`. Solo entran planes finalizados. Los eventos deben estar publicados y requieren inscripción activa con checkedIn. Los viajes requieren reserva active.
- La API `/api/posts` exige cuenta activa. GET requiere `experience` (event:id o trip:id), pagina por cursor `before` y devuelve `plan`, `items` y `next`. POST crea en esa experiencia y PATCH /:id exige mantenerla. Solo el autor puede editar o eliminar con DELETE /:id. Los datos antiguos sin vínculo se conservan fuera del listado.
- La audiencia `private` corresponde al autor y `attendees` a los asistentes del mismo plan. Las publicaciones anteriores con `followers` conservan la restricción adicional de seguimiento aceptado. Se aplican los bloqueos y las denuncias de usuario pendientes en ambas direcciones. Las fotos se convierten en JPEG y se guardan en Post, sin ruta estática.
- POST /:id/report registra una denuncia de contenido y oculta la publicación al denunciante. GET /api/admin/posts/reports y POST /api/admin/posts/:id/review permiten revisar y mantener o eliminar publicaciones desde administración. El contador suma una alerta por publicación pendiente. Las pruebas usan back/test/posts.test.ts.

### Lista de espera de eventos y viajes

- Los listados de viajes y favoritos devuelven availableSeats para la tarjeta, descontando reservas, prerreservas y plazas con prioridad para la cola. bookedCount solo cuenta reservas confirmadas.

- Al eliminar una cuenta, tanto por solicitud propia como por administración, se revisan de inmediato las colas de viajes afectadas por sus reservas, prerreservas u ofertas pendientes. El proceso periódico sigue cubriendo los reintentos.

- El listado público de eventos y los favoritos incluyen isWaitlisted para la cuenta actual. En /eventos alimenta la pestaña «En lista de espera» y la etiqueta morada de las tarjetas.

- En eventos publicados futuros, `GET /api/events/:id/attendees` incluye perfiles visibles con `status: 'waiting'` por orden de solicitud, sin datos de la oferta. La pestaña «En lista de espera» solo aparece si hay perfiles visibles en espera. No cuentan como asistentes confirmados.

- En `/api/events/:id/waitlist` y `/api/trips/:id/waitlist`, GET con sesión opcional indica disponibilidad y solo la posición y oferta propias. POST y DELETE requieren sesión para entrar y salir. La posición cero indica que no se está en la cola.
- `Waitlist` mantiene una cola privada por plan en MongoDB. `services/plan-availability.ts` coordina las altas y el aforo. Cuando alguien se desapunta de un evento, confirma automáticamente la plaza del primer usuario en espera sin oferta vigente. Enrollment.promotionNoticeId guarda el aviso de campana hasta su lectura y se envía un correo de confirmación. Para las demás vacantes asigna por orden de entrada y reserva cada plaza 24 horas como máximo, hasta el inicio del plan. Salir supone renunciar a la oferta. La API revisa las colas al arrancar y cada 30 segundos, además de procesar las bajas.
- La campana muestra la oferta en `GET /api/receipts` con `waitlist: true` hasta que se resuelve. El correo usa el SMTP existente. Abrir la oferta no inscribe. La aceptación usa el POST normal de inscripción con `offerId`, incluido el formulario y método de pago en viajes. Las ofertas no cuentan como asistentes ni generan avisos a seguidores hasta la inscripción.
- Angular comparte `shared/components/waitlist/` entre las dos fichas. Las pruebas de la API están en `back/test/waitlist.test.ts`.

### Bandeja de mensajes

En cada hilo privado, de evento o de grupo, PATCH en el sufijo /messages/:messageId/reaction recibe emoji o null para retirar la reacción propia. Solo se muestra el recuento visible y si la reacción es propia. DELETE en /messages/:messageId elimina para todos un mensaje escrito por el solicitante. El organizador tampoco puede eliminar mensajes ajenos. Los avisos automáticos y los justificantes históricos están protegidos.

GET /api/messages prioriza las invitaciones al chat de grupo y cuenta cada invitación pendiente como un aviso hasta aceptarla o rechazarla. Las demás conversaciones requieren al menos un mensaje visible. El detalle del grupo devuelve chatId a miembros aceptados para reabrir el chat aunque esté vacío. En privados, grupos y eventos, el envío admite replyTo con el identificador de un mensaje visible del mismo hilo. La respuesta incluye reply con id, senderName y un extracto si el original sigue siendo visible para quien consulta.

### Relaciones e invariantes

GET /api/users/follows lista las relaciones propias visibles con dirección, estado, fecha de solicitud, identificador, nombre y avatar. DELETE /api/users/follows/:id exige el estado actual en la consulta status. Solo quien envió la solicitud puede retirarla con pending. Con accepted cualquiera de las dos personas puede terminar el seguimiento. UsersService.followChanges actualiza los listados y la campana tras cada cambio.

El seguimiento es direccional. POST /api/users/:id/follow crea una solicitud única y POST /api/users/follow-requests/:id con action accept o deny permite resolverla solo al destinatario. GET /api/users/:id incluye followStatus para el solicitante. GET /api/receipts incluye solicitudes pendientes y nuevas inscripciones de personas seguidas. Abrir la solicitud la mantiene pendiente hasta decidir. La lectura de una inscripción elimina ese aviso. Las solicitudes y las nuevas inscripciones se notifican también por SMTP. Una prerreserva cuenta como inscripción y su confirmación no genera otro aviso. Bloquear, denunciar o eliminar una cuenta retira las relaciones afectadas y sus avisos.

1. **Cuenta y privacidad.** User tiene correo único, roles user y admin y preferencias de contacto. UserBlock es direccional y único por blocker y blocked. UserReport admite pending, reviewed y dismissed. Al cambiar visibilidad revisa perfiles, asistentes, recuentos, conversaciones y moderación. Examina `account-lifecycle.ts` antes de cambiar desactivación o borrado.
2. **Grupos.** Group tiene nombre único, creador, estado active o cancelled y plan standard o pro. GroupMembership es único por grupo y usuario. GroupInterest usa una clave única. PlanSettings centraliza precios y eventos gratuitos. Revisa la fachada y la configuración del administrador antes de modificar los límites. Pro admite periodos monthly, semiannual y annual.
3. **Bajas.** La baja programada usa subscriptionCancelAt y el fin de mes del servidor. `services/subscriptions.ts` elimina grupos vencidos, sus eventos, inscripciones, reseñas y membresías. Se ejecuta cada hora y al pasar por las rutas de grupos, eventos y suscripciones. Distingue este borrado de la cancelación por estado. Prueba fechas límite y ejecuciones repetidas en una base aislada.
4. **Eventos.** La creación comunitaria exige un grupo activo del creador y genera un Event pending. Los demás estados son published, rejected, cancelled y archived. El listado público contempla eventos futuros publicados y cancelados. Revisa el estado previo al restaurar archivados. Los favoritos pertenecen al usuario. Enrollment y EventReview tienen cada uno índice único por evento y usuario. Las reseñas admiten actualización y respuesta. Event admite registrationOpensAt y registrationClosesAt opcionales (apertura ≤ cierre ≤ inicio) y hasta cinco enrollmentQuestions de texto sin campos sensibles; se copian al duplicar y se validan al crear y editar.
5. **Aforo.** Mantén coordinados Enrollment, su estado active o cancelled y enrolledCount. Conserva la actualización condicional de capacidad y la compensación ante errores. Prueba doble inscripción, última plaza concurrente, baja y reinscripción. Fuera de la ventana de inscripción no se admiten altas, entradas en lista de espera, ofertas ni promociones; las respuestas a las preguntas del evento se guardan en Enrollment.answers (select: false) y se exigen en la inscripción.
6. **Viajes.** Aunque Event admite event, trip y excursion, el catálogo de viajes usa Trip, TripCategory, TripSeason, TripInsurancePlan y TripBooking. `Trip.season` es opcional y no se representa en la tarjeta ni en el detalle; el filtro de viajes la compara sin distinguir acentos. El POST de inscripción exige paymentMethod. simulated_card y simulated_bizum confirman la plaza (active) sin cobro real. TripPayment comparte la tarjeta de prueba con GroupPaymentPage y simula la autorización de Bizum durante tres minutos antes de caducar la solicitud. Solo se envía la reserva tras confirmar el pago simulado. form genera una prerreserva (pre_reserved) pendiente de pago. Ambas cuentan para el aforo y el plazo de contacto de 48 horas no implica caducidad. La reserva es única por viaje y usuario y conserva datos personales, seguros, parada, importes desglosados, total y aceptación de condiciones. Valida opciones e importes en el servidor y evita exponer estos datos en el catálogo público.
7. **Mensajería.** En privados, ChatConversation identifica la pareja con pairKey única e inmutable. ChatMessage indexa conversación y fecha, además de destinatario, lectura y conversación. Al cambiar mensajes revisa permisos de contacto, bloqueos, avisos de reseñas y contador de la cabecera.
   En la ficha de un grupo activo, el creador abre su único chat mediante POST /api/messages/groups con groupId. La clave group:<id del grupo> y members mantienen los privados separados. /mensajes?conversacion=group-<id del chat> usa GET y POST /api/messages/groups/:id y POST /read. PATCH en el chat admite action y target. Solo el creador invita o retira miembros del chat (invite, remove con identificador de usuario) y fija o desfija mensajes (pin, unpin con identificador de mensaje). Las invitaciones aparecen en Mensajes y el destinatario responde con accept o decline. Cada aceptación guarda la secuencia actual como límite de historial, fijados y lectura. Salir del grupo retira el acceso al chat. Expulsar del chat conserva la pertenencia al grupo. Pruebas en back/test/group-chat.test.ts.
   El chat de evento usa /mensajes?conversacion=event-<id> y GET o POST /api/messages/events/:eventId, con POST /read bajo esa ruta. GET /api/messages combina los chats privados, de grupo y de evento. Solo acceden el creador y las inscripciones activas mientras el evento siga publicado, incluso después de finalizar. EventChatMessage usa una secuencia por evento. Al activar una plaza se guarda chatSince para limitar historial, vista previa y contador a la última alta. La consulta muestra hasta 100 mensajes visibles recientes y excluye bloqueos y denuncias pendientes en ambas direcciones. Al borrar definitivamente eventos o cuentas se eliminan sus mensajes.
8. **Avatares.** AvatarOption usa `key` única y distingue los predeterminados (`default-*`) de los añadidos por administración. El perfil guarda en User.avatarUrl la URL de la opción elegida; subir una foto sigue usando `/uploads/avatars/`. Al eliminar una opción personalizada se limpia avatarUrl de quienes la usaban y se borra el archivo. Los predeterminados no se eliminan y la siembra solo inserta los que faltan.

## Convenciones y procedimiento de cambio

- Sigue el estilo local de TypeScript estricto, nombres técnicos en inglés, clases PascalCase, miembros camelCase, archivos en kebab-case y sufijos como .service.ts, .model.ts y .controller.ts. En back conserva las extensiones .js de los imports relativos de TypeScript por NodeNext.
- En Angular usa componentes standalone, inject, señales para estado y computed para derivados según el patrón vecino. Mantén plantillas HTML y estilos SCSS junto al componente. Respeta `front/.prettierrc` (100 columnas, comillas simples y parser Angular para HTML). Reutiliza tokens y controles compartidos. Conserva accesibilidad por teclado, etiquetas y estados de carga, vacío y error.
- Para cambiar un campo sigue el recorrido esquema → validación de entrada → controlador y serialización → modelo Angular → servicio HTTP → fachada o página → plantilla y pruebas. Verifica nombres de identificadores, fechas, valores opcionales y compatibilidad con documentos existentes. Si añades un modelo revisa índices, inicialización, datos antiguos y borrados relacionados.
- Para añadir una ruta revisa método, orden, autenticación, permisos y errores en Express. Actualiza el cliente de data-access y, si hay pantalla, app.routes.ts, navegación y datos de ruta. Conserva las respuestas de error con message. No confíes en que ocultar un botón proteja una operación.
- Para modificar event-card revisa sus entradas y salidas y localiza todos los usos del selector en plantillas. Comprueba navegación al detalle, interacción con acciones internas y representación en móvil y escritorio. Mantén el filtrado y las sugerencias en las utilidades de dominio.
- Para contenido enriquecido revisa juntos editor, visor, `shared/utils/rich-text.ts` y `back/src/services/description.ts`. Mantén la sanitización al guardar y representar contenido.
- Antes de editar revisa `git status --short`. Respeta cambios ajenos y limita el alcance al encargo. Evita reformateos globales. Actualiza esta guía cuando cambien contratos, rutas, comandos o reglas de negocio.

### Comprobación antes de entregar cambios de código

- Ejecuta compilación y pruebas de cada lado afectado. Si cambia un contrato, verifica ambos. En Angular añade pruebas .spec.ts junto al código. En back usa `test/helpers.ts` y registra los nuevos archivos .test.ts en el script test, que enumera explícitamente cuenta, administración, avatares, favoritos, perfil público, reseñas y suscripciones. MongoDB en memoria puede requerir descargar el binario en la primera ejecución.
- Prueba los recorridos afectados como visitante, usuario, propietario y administrador según corresponda. Incluye acceso directo por URL, recarga, sesión caducada y errores de permisos. Para cambios visuales revisa los distintos tamaños de pantalla.
- Revisa `git diff --check`, `git diff` y `git status --short`. Indica qué verificaste y qué quedó sin ejecutar. No ejecutes semillas ni operaciones de borrado sobre datos compartidos para validar una modificación.
