# Inscripción en un evento

`POST /api/events/:id/enroll` reserva una plaza para la cuenta autenticada. Usa el identificador MongoDB del evento en la ruta y envía la sesión en `Authorization: Bearer <token>`.

## Solicitud

Envía JSON con `Content-Type: application/json`. Para una inscripción ordinaria sin preguntas obligatorias basta con `{}`. Este ejemplo solicita también unirse al grupo y responde a una pregunta del evento.

```json
{
  "joinGroup": true,
  "answers": [
    { "questionId": "65a000000000000000000001", "answer": "Ruta corta" }
  ]
}
```

- `guestCount` indica el número entero de invitados, desde cero. Si se omite vale cero. La reserva ocupa una plaza por invitado más la del titular y respeta las ofertas de la lista de espera. La baja libera la reserva completa.
- `chatOptIn` es un booleano que por defecto vale `true`. Si vale `false`, la inscripción no da acceso al chat ni a sus avisos. Desactivar el chat del evento impide el acceso a todos. Solo el titular recibe sus dos preferencias en el detalle del evento.
- En `GET /api/events/:id/attendees`, cada inscripción activa visible con invitados incluye `guestCount`. El listado no expone la preferencia del chat.
- Solo el booleano `true` activa `joinGroup`.
- Para aceptar una oferta de lista de espera, añade `offerId` con el identificador vigente de la cuenta para ese evento. Si no tienes oferta, omite el campo. Esta operación no añade a la lista de espera.
- Cada `questionId` debe corresponder a una pregunta del evento y aparecer como máximo una vez. El evento admite hasta cinco preguntas. Omitir `answers` o enviar `null` equivale a enviar una lista vacía.
- Se recortan los espacios de los extremos de cada respuesta y se permiten hasta 500 caracteres. Los valores que no son texto se consideran vacíos. Las respuestas vacías se omiten y las preguntas obligatorias deben tener una respuesta. Las respuestas se guardan en la inscripción y se excluyen de las consultas ordinarias.

## Respuesta

El estado `201` devuelve `{ message: string, joinedGroup: boolean }`. El campo `joinedGroup` refleja si se solicitó unirse al grupo. Por sí solo no confirma la membresía.

Los errores devuelven `{ message: string }`.

| Estado | Motivo |
| --- | --- |
| 401 | Falta una sesión válida. |
| 404 | Identificador inválido, evento inexistente, sin publicar o ya iniciado. |
| 409 | Inscripción fuera de plazo, plaza ya reservada, aforo completo u oferta no válida. |
| 400 | Respuestas inválidas o incompletas. |
| 500 | Error interno. |

La apertura y el cierre son inclusivos, siempre antes del inicio. La API comprueba el plazo antes de validar las respuestas y valida las respuestas antes de comprobar si la cuenta ya tiene plaza.

La reserva coordina el aforo con las ofertas de la cola. Si dos cuentas compiten por la última plaza disponible, solo una obtiene el alta. Repetir una solicitud válida tras el alta devuelve `409`. Tras una baja se puede volver a solicitar plaza si quedan plazas y el plazo sigue abierto.

## Pruebas

Desde `back/`, ejecuta las pruebas de integración con MongoDB temporal.

```powershell
node --import tsx --test --test-concurrency=1 test/event-registration.test.ts test/waitlist.test.ts
```
