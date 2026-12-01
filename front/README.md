# SinglesPlans — Frontend

Interfaz pública y administrativa construida con Angular 21, PrimeNG, PrimeFlex y SCSS.

## Desarrollo

```powershell
npm install
npm start
```

La configuración local de Angular reenvía `/api` a `http://localhost:3000` mediante `proxy.conf.json`. Para conectar otro origen, configura el proxy de desarrollo o publica la API bajo el mismo origen.

## Áreas

- Público: dos vistas de menú, **Eventos** y **Viajes**, con búsqueda. Cualquiera puede consultar y hace falta iniciar sesión para crear grupos, proponer eventos sociales o reservar plazas.
- Eventos: eventos de la comunidad; las propuestas quedan pendientes de aprobación administrativa. La vista principal muestra por defecto los eventos de los grupos a los que pertenece la persona. Las pestañas separan **Mis grupos**, **Eventos sugeridos**, **Mis eventos publicados**, **Propuestas pendientes** y **Mis reservas**; el enlace **Todos los eventos** abre el catálogo completo, con una búsqueda general junto al botón de icono (lupa a la derecha) que consulta todos los campos del evento; el botón abre un **drawer lateral izquierdo** amplio con zona, punto de encuentro, grupo, intereses, franja horaria, rango de edad y precio con sliders, fechas y plazas libres, y un contador de resultados en vivo entre **Limpiar** y **Aplicar filtros**. **Eventos sugeridos** aparece solo con sesión iniciada y reúne los eventos destacados de prueba, los de los grupos a los que pertenece la persona y los que coinciden con su perfil (intereses, ubicación y edad), aunque sean de otros grupos. Tener eventos propios ya no sustituye a los eventos de los grupos. El listado de grupos es público; las personas con grupos propios pueden alternar entre **Mis grupos** y **Todos los grupos**, y las personas autenticadas también consultan **Grupos de interés**. Este listado incluye los grupos a los que se unieron directamente y los grupos de eventos que reservaron. La vista **Todos los grupos** replica el catálogo de eventos: búsqueda general con la lupa a la derecha, botón de icono que abre el mismo drawer lateral amplio, filtros de zona, plan, estado, intereses y rango de edad con sliders, y el contador de resultados en vivo entre **Limpiar** y **Aplicar filtros**. Las tarjetas abren una vista con los datos del grupo. La creación de grupos se realiza en siete pasos: nombre, zona o ciudad, imagen, intereses, descripción, plan y vista previa. Solo el nombre y la descripción son obligatorios; la imagen admite JPG, PNG o WebP de hasta 2 MB.
- Viajes: viajes y excursiones gestionados y publicados solo por administración.
- Administración: gestión del catálogo de intereses de grupos, moderación de eventos propuestos y creación, publicación, edición y eliminación de viajes y excursiones oficiales; solo se muestra con una sesión de rol `admin` y la API vuelve a comprobar ese rol. La sesión se restaura una sola vez al arrancar y las cargas de eventos se serializan para que la vista pública no sobrescriba los datos del panel. **Ver página pública** vuelve a `/eventos`; el botón de la cabecera alterna entre `/administracion` y `/eventos`.
- Eventos: el formulario de creación y edición tiene diez pasos: nombre, zona o ciudad, punto de encuentro, imagen, intereses, edad, horario, plazas y precio, descripción y vista previa. Imagen e intereses son opcionales; el rango puede ser para personas adultas de cualquier edad (18+) y el precio puede marcarse como gratis. Si falta imagen, la tarjeta muestra la inicial del evento. El punto de encuentro usa Google Places si se configura la clave; en la tarjeta, el enlace abre la ubicación en Google Maps.
- Descripciones: el paso de descripción usa un editor de texto enriquecido (negrita, cursiva, subrayado, listas, enlaces y emoticonos), no un `textarea`. El contador mide el texto visible: hasta 1500 caracteres en grupos y 5000 en eventos. El HTML se sanea antes de guardarse y antes de mostrarse. La vista previa del asistente y la vista de detalle usan el mismo componente `app-rich-text`, así que el resultado es idéntico en ambos sitios.
- Detalle de evento: **Editar**, **Cancelar evento** y **Eliminar** solo aparecen para quien creó el evento, aunque la sesión sea de administrador. Quien no es creador ve **Asistiré** si está publicado y aún no se ha apuntado, o **Desapuntarme** si ya tiene plaza. La pantalla **Personas asistentes** tiene dos pestañas: **Asistentes** (reservas activas) y **Han cancelado** (personas que se desapuntaron y pueden volver a apuntarse).

### Google Places

En `public/google-maps-config.js`, configura `googleMapsApiKey` con una clave de navegador de Google Maps Platform. Habilita Maps JavaScript API y Places API (New), configura facturación y restringe la clave por los dominios de la aplicación (HTTP referrers). La clave del navegador se entrega al cliente: no la reutilices como clave privada de servidor. Sin clave, el formulario permite introducir el lugar manualmente y crea un enlace de búsqueda en Google Maps. Con la clave configurada, las sugerencias se pueden seleccionar con ratón o teclado y rellenan el mismo campo de búsqueda.

### Autenticación

Los botones «Inicia sesión con Google/Apple/Facebook» redirigen a `/api/auth/oauth/<proveedor>`; el proveedor vuelve a `/cuenta/oauth/callback`, donde se guarda la sesión y se entra en `/eventos`. Por defecto se usa el proxy `/api` de desarrollo. Si la API está en otro origen público (necesario para Apple con túnel HTTPS), define `apiOrigin` en `public/google-maps-config.js` con esa URL, sin barra final. Con `OAUTH_DEMO=1` en la API, los botones abren una pantalla de prueba local; consulta el README de `back/` para las credenciales reales de cada proveedor.

### Área del usuario

Al iniciar sesión, la cabecera muestra el avatar (imagen o primera letra del nombre) con un menú de **Ver perfil**, **Configuración** y **Salir**. `/cuenta/perfil` muestra los datos a la izquierda y, a la derecha, las pestañas **Mis grupos** y **Grupos que gestiono**; esta última solo aparece para `superusuario` o si el usuario gestiona algún grupo.

`/cuenta/configuracion` muestra en la cabecera el avatar editable, el nombre guardado y el rol (**Organizador** si `superusuario` es `true`, **Miembro** en caso contrario). El cuerpo tiene tres pestañas: **Perfil** (nombre, ubicación, «Sobre mí» y los switches «Mostrar grupos de SinglesPlans» y «Mostrar estado civil», con tooltips informativos), **Información Personal** (fecha de nacimiento, género, intereses, estado civil y trabajo) y **Privacidad** (quién puede contactar contigo). El botón **Guardar cambios** envía todas las pestañas a la vez. La imagen admite JPG, PNG o WebP de hasta 2 MB y se pulsa directamente sobre el avatar para cambiarla; el proxy de desarrollo también reenvía `/uploads` a la API para mostrar la imagen guardada.

El registro y la recuperación usan Cloudflare Turnstile: la clave pública del sitio se configura en `public/google-maps-config.js` como `turnstileSiteKey`. La verificación no se ejecuta automáticamente: el usuario debe marcar la casilla «Soy humano» para iniciarla. El inicio de sesión no muestra captcha. La clave secreta nunca se envía al cliente; vive únicamente en `back/.env` como `TURNSTILE_SECRET_KEY`. “Mantenerme conectado” conserva la sesión en `localStorage`. La recuperación envía el enlace al correo indicado; al abrirlo se accede a `/cuenta/restablecer` con el token ya aplicado, se elige la nueva contraseña y la aplicación redirige a `/eventos` con la sesión iniciada. Sin SMTP configurado en la API, el formulario devuelve un error en lugar de enviar el correo.

## Organización del código

- `core/`: autenticación y fachada de estado/acciones de la aplicación.
- `features/events/`, `features/groups/`, `features/admin/`: modelos, acceso a datos, páginas y componentes propios de cada dominio.
- `layout/`: cabecera y estructura de navegación.
- `shared/`: componentes reutilizables entre funcionalidades.
- `app.ts` y `app.html`: composición de alto nivel; la lógica de negocio y las vistas de dominio viven fuera del componente raíz.

## Identidad visual

La página abre por defecto en **Eventos** y permite cambiar a **Viajes** desde la navegación principal. La portada incluye accesos directos a ambos catálogos y prioriza los eventos antes que los grupos. La identidad visual combina verde bosque y coral con una base cálida; los tokens globales están en `src/styles/_tokens.scss`. El logo y el favicon SVG comparten una ruta en forma de «S» con dos puntos de encuentro. Las vistas se adaptan a móvil y ofrecen un enlace de salto al contenido para navegación por teclado.
