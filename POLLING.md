# Tráfico de mensajería y sondeo en segundo plano

## Medición reproducible

La prueba de Angular monta la cabecera y la página de mensajes con un hilo privado abierto, reloj virtual y transporte simulado. El historial contiene 100 mensajes de 120 caracteres cada uno. Se descarta la carga inicial y se cuentan 60 segundos en reposo, otros 60 con la pestaña oculta y una reanudación. La referencia se midió en el commit 5aef01d con la misma muestra.

| Escenario | GET bandeja | POST lectura | GET hilo | Total por minuto | Bytes de JSON por minuto |
| --- | ---: | ---: | ---: | ---: | ---: |
| Antes, visible u oculta | 8 | 4 | 4 | 16 | 110 600 |
| Visible, solo sondeo compartido | 4 | 4 | 4 | 12 | 109 104 |
| Visible con SSE | 4 | 1 | 1 | 6 | 28 398 |
| Oculta, con o sin SSE | 0 | 0 | 0 | 0 | 0 |

La comparación mide cuerpos JSON sin comprimir. Excluye cabeceras, transporte, intentos de conexión, otras funciones de la web y señales SSE. El canal SSE mantiene una conexión abierta y envía un comentario de 8 bytes cada 15 segundos en reposo. La reducción del JSON en el escenario visible es del 74,3 %. Compartir únicamente la bandeja ahorra el 1,4 %. Estos resultados dependen del tamaño del historial y de la frecuencia de cambios. No se han medido usuarios reales ni carga de MongoDB.

Desde la raíz, en PowerShell, se pueden ejecutar las pruebas de cada proyecto.

```powershell
npm --prefix front test -- --watch=false --include="**/messages/**/*.spec.ts"
Set-Location back
node --import tsx --test --test-concurrency=1 test/event-chat.test.ts test/group-chat.test.ts
```

## Operación

- La pestaña visible comparte una consulta de bandeja por cuenta cada 15 segundos. Ocultar la pestaña, salir de la página o perder la conexión de red suspende los sondeos. Al volver se recarga el estado actual. La cuenta atrás de un pago continúa según su vencimiento.
- El hilo abierto utiliza GET en la ruta normal de conversación con el sufijo `/stream`. El cliente envía el token Bearer en la cabecera Authorization. El proxy debe reenviar esta cabecera, permitir respuestas progresivas sin almacenamiento intermedio y tolerar los intervalos entre latidos.
- El servidor valida la sesión y la pertenencia al abrir, vuelve a validar el acceso ante cambios y cada 15 segundos y cierra al caducar el token. El canal solo envía señales de apertura, cambio o revocación. El historial se obtiene por la ruta habitual, con sus filtros y su límite de 100 mensajes.
- Cada apertura o reconexión recupera una instantánea del hilo. No hay cola de eventos persistente. El aviso inmediato se distribuye dentro del mismo proceso de API. Los cambios de otras réplicas, avisos automáticos y caducidades se recogen en la reconciliación de 60 segundos.
- Si falla el canal o pasan 8 segundos sin apertura o 35 segundos sin tráfico, el cliente vuelve al sondeo de 15 segundos. Los intentos de reconexión empiezan a los 30 segundos y se espacian hasta cinco minutos. Una denegación 401 o 403 o una señal de revocación cierra el hilo sin reintentos.

