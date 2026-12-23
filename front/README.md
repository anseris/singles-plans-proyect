# Plandeando — Frontend

Interfaz pública y administrativa construida con Angular 21, PrimeNG, PrimeFlex y SCSS.

## Accesibilidad y pruebas de navegador

Ejecuta `npm run test:a11y` desde `front` con Chrome instalado o define `CHROME_PATH` con la ruta del ejecutable. El comando compila para producción y abre Chrome sin interfaz. Playwright intercepta las solicitudes, sirve la compilación local y responde a la API con datos ficticios. El navegador bloquea los servicios externos y el service worker durante la prueba.

La prueba recorre los siguientes estados con ventanas de 360, 390, 768 y 1440 píxeles de ancho y 800 de alto.

| Vista | Comprobaciones |
| --- | --- |
| Todos los eventos | Tarjeta, búsqueda sin resultados, limpieza, apertura de filtros, Escape y retorno del foco |
| Diálogo de cuenta | Acceso con correo inválido, asociación del error, visibilidad de contraseña, paso a registro, cierre con Escape, retorno del foco y envío del acceso con teclado |
| Navegación pública | Vuelta a eventos con teclado, rutas de grupos y viajes sin resultados y centro de ayuda |
| Mensajes | Bandeja, selección de conversación con teclado, escritura, envío y aparición del mensaje en el historial accesible |

El proceso falla si detecta desbordamiento horizontal de la página, errores de JavaScript o infracciones de las reglas automáticas de axe para WCAG A y AA hasta 2.2. El informe indica el ancho, la vista, la regla y el selector. El archivo `scripts/accessibility.mjs` contiene las respuestas simuladas y el recorrido.

Para completar la revisión manual, comprueba el orden de lectura, los avisos de error y los mensajes nuevos con un lector de pantalla. Repite el recorrido con zoom y teclado virtual en un teléfono. Las vistas de administración y los datos reales quedan fuera de esta prueba.

## PWA en producción

Ejecuta `npm run build` desde `front`. El paso posterior a Angular genera `sw.js` con las huellas de los estáticos. Publica el contenido de `dist/front/browser` en la raíz de un origen HTTPS o localhost. El registro está desactivado en desarrollo con `npm start`.

Sirve los archivos existentes directamente, con el tipo MIME correcto y sin transformar su contenido. Configura `sw.js` e `index.html` para revalidar en cada petición. Mantén las rutas de la API y las subidas separadas. Redirige internamente las demás navegaciones de la aplicación a `index.html` para admitir rutas profundas. Publica los archivos de cada versión juntos.

Tras la primera carga con conexión, una navegación sin red muestra una pantalla pública para reintentar la misma URL. No se guardan páginas de usuario, datos de la API ni archivos subidos en Cache Storage. Al detectar una versión instalada en espera aparece «Actualizar». Guarda los formularios antes de pulsarlo, ya que recarga la pestaña.

### Comprobación local

Después de compilar ejecuta `node scripts/pwa-check.mjs` con Node 22 actualizado. Usa Chrome instalado en la ruta habitual de Windows o define `CHROME_PATH` con la ruta del ejecutable. La prueba usa un perfil temporal y un servidor local con respuestas ficticias. Comprueba los requisitos de instalación, el ancho móvil, el contenido de la caché, la actualización, la pérdida de conexión y la recuperación de una ruta profunda.

Para comprobar la instalación en un teléfono, abre la web desplegada por HTTPS, elige instalar o añadir a la pantalla de inicio y ábrela desde el icono. Comprueba el modo independiente, activa el modo avión y vuelve a abrirla. Desactiva el modo avión y pulsa «Reintentar».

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
- Eventos: el formulario de creación y edición tiene diez pasos: nombre, zona o ciudad, punto de encuentro, imagen, intereses, edad, horario, plazas y precio, descripción y vista previa. Imagen e intereses son opcionales; el rango puede ser para personas adultas de cualquier edad (18+) y el precio puede marcarse como gratis. Si falta imagen, la tarjeta muestra la inicial del evento. El punto de encuentro ofrece sugerencias de Photon con datos de OpenStreetMap; el enlace del evento abre la ubicación en OpenStreetMap.
- Descripciones: el paso de descripción usa un editor de texto enriquecido (negrita, cursiva, subrayado, listas, enlaces y emoticonos), no un `textarea`. El contador mide el texto visible: hasta 1500 caracteres en grupos y 5000 en eventos. El HTML se sanea antes de guardarse y antes de mostrarse. La vista previa del asistente y la vista de detalle usan el mismo componente `app-rich-text`, así que el resultado es idéntico en ambos sitios.
- Detalle de evento: **Editar**, **Cancelar evento** y **Eliminar** solo aparecen para quien creó el evento, aunque la sesión sea de administrador. Quien no es creador ve **Asistiré** si está publicado y aún no se ha apuntado, o **Desapuntarme** si ya tiene plaza. La pantalla **Personas asistentes** tiene dos pestañas: **Asistentes** (reservas activas) y **Han cancelado** (personas que se desapuntaron y pueden volver a apuntarse).

### Sugerencias de lugares (Photon y OpenStreetMap)

Las sugerencias consultan el servidor público de Photon (`photon.komoot.io`) con datos de OpenStreetMap; no hace falta clave ni configuración de facturación. Las consultas se limitan a cinco resultados, se esperan tres caracteres y se aplica un debounce para reducir peticiones. El servicio público pide un uso razonable: puede limitar o bloquear uso intensivo y no garantiza disponibilidad; para mucho tráfico conviene alojar una instancia propia. Se muestra atribución a Photon y OpenStreetMap en el formulario. Los resultados seleccionados guardan el nombre, dirección y coordenadas, y el enlace del evento abre OpenStreetMap.

### Autenticación

Los botones «Inicia sesión con Google/Apple/Facebook» redirigen a `/api/auth/oauth/<proveedor>`; el proveedor vuelve a `/cuenta/oauth/callback`, donde se guarda la sesión y se entra en `/eventos`. Por defecto se usa el proxy `/api` de desarrollo. Si la API está en otro origen público (necesario para Apple con túnel HTTPS), define `apiOrigin` en `public/singlesplans-config.js` con esa URL, sin barra final. Con `OAUTH_DEMO=1` en la API, los botones abren una pantalla de prueba local; consulta el README de `back/` para las credenciales reales de cada proveedor.

### Área del usuario

Al iniciar sesión, la cabecera muestra el avatar (imagen o primera letra del nombre) con un menú de **Ver perfil**, **Configuración** y **Salir**. `/cuenta/perfil` muestra los datos a la izquierda y, a la derecha, las pestañas **Mis grupos** y **Grupos que gestiono**; esta última solo aparece para `superusuario` o si el usuario gestiona algún grupo.

`/cuenta/configuracion` muestra en la cabecera el avatar editable, el nombre guardado y el rol (**Organizador** si `superusuario` es `true`, **Miembro** en caso contrario). El cuerpo tiene tres pestañas: **Perfil** (nombre, ubicación, «Sobre mí» y los switches «Mostrar grupos de Plandeando» y «Mostrar estado civil», con tooltips informativos), **Información Personal** (fecha de nacimiento, género, intereses, estado civil y trabajo) y **Privacidad** (quién puede contactar contigo). El botón **Guardar cambios** envía todas las pestañas a la vez. La imagen admite JPG, PNG o WebP de hasta 2 MB y se pulsa directamente sobre el avatar para cambiarla; el proxy de desarrollo también reenvía `/uploads` a la API para mostrar la imagen guardada.

El registro y la recuperación usan Cloudflare Turnstile: la clave pública del sitio se configura en `public/singlesplans-config.js` como `turnstileSiteKey`. La verificación no se ejecuta automáticamente: el usuario debe marcar la casilla «Soy humano» para iniciarla. El inicio de sesión no muestra captcha. La clave secreta nunca se envía al cliente; vive únicamente en `back/.env` como `TURNSTILE_SECRET_KEY`. “Mantenerme conectado” conserva la sesión en `localStorage`. La recuperación envía el enlace al correo indicado; al abrirlo se accede a `/cuenta/restablecer` con el token ya aplicado, se elige la nueva contraseña y la aplicación redirige a `/eventos` con la sesión iniciada. Sin SMTP configurado en la API, el formulario devuelve un error en lugar de enviar el correo.

## Organización del código

- `core/`: autenticación y fachada de estado/acciones de la aplicación.
- `features/events/`, `features/groups/`, `features/admin/`: modelos, acceso a datos, páginas y componentes propios de cada dominio.
- `layout/`: cabecera y estructura de navegación.
- `shared/`: componentes reutilizables entre funcionalidades.
- `app.ts` y `app.html`: composición de alto nivel; la lógica de negocio y las vistas de dominio viven fuera del componente raíz.
