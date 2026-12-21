import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { UiButton } from '../../../shared/design-system';
import { Tickets } from './tickets';
import { topics, type Topic } from '../models/support.model';

const faq: { topic: Topic; question: string; answer: string }[] = [
  { topic: 'account', question: '¿Cómo recupero mi contraseña?',
    answer: 'Abre Iniciar sesión, elige la recuperación de contraseña e introduce el correo completo de tu cuenta. Revisa también la carpeta de correo no deseado.' },
  { topic: 'account', question: '¿Cómo cambio mis preferencias?',
    answer: 'En Configuración puedes editar tu perfil, tus intereses y quién puede ponerse en contacto contigo.' },
  { topic: 'events', question: '¿Dónde veo mis inscripciones?',
    answer: 'Mi agenda reúne tus eventos y viajes. Filtra por fecha o tipo y abre la ficha para gestionar tu inscripción.' },
  { topic: 'events', question: '¿Cómo funciona la lista de espera?',
    answer: 'En la ficha puedes consultar tu posición o salir de la lista. Revisa la campana para saber si tu plaza está confirmada o tienes una oferta pendiente de aceptar.' },
  { topic: 'groups', question: '¿Cómo publico un evento?',
    answer: 'Desde el espacio de organización, selecciona un grupo activo que hayas creado. Completa la ficha y envíala a revisión. Si quieres continuar más tarde, guarda un borrador.' },
  { topic: 'trips', question: '¿Dónde encuentro mis bonos y documentos?',
    answer: 'En Mis reservas abre la ficha del viaje. Allí verás los documentos disponibles, el alojamiento y el contacto de coordinación.' },
  { topic: 'trips', question: '¿Una prerreserva ocupa plaza?',
    answer: 'Sí. La prerreserva queda pendiente de pago. Consulta su estado en Mis reservas y revisa las condiciones antes de cancelar.' },
  { topic: 'payments', question: '¿Cómo consulto mi plan de organizador?',
    answer: 'En Configuración, abre Suscripciones de organizador para ver el plan de cada grupo, su precio y las opciones de cambio o baja. Los pagos de suscripción son simulados.' },
  { topic: 'social', question: '¿Por qué no puedo abrir un muro?',
    answer: 'El plan debe haber finalizado. En eventos necesitas inscripción activa y asistencia registrada. En viajes necesitas una reserva confirmada.' },
  { topic: 'social', question: '¿Cómo denuncio un mensaje o contenido?',
    answer: 'Para denunciar a una persona, abre su perfil. Las publicaciones y comentarios del muro tienen su propia opción de denuncia. Evita copiar conversaciones privadas en una incidencia.' },
];

@Component({
  imports: [Tickets, UiButton],
  templateUrl: './help.html',
  styleUrl: './help.scss',
})
export class HelpPage {
  readonly vm = inject(SinglesPlansFacade);
  readonly topics = topics;
  readonly modules = Object.keys(topics).filter(key => key !== 'other') as Topic[];
  readonly filter = signal('');
  readonly questions = computed(() => faq.filter(item => !this.filter() || item.topic === this.filter()));
  readonly query = toSignal(inject(ActivatedRoute).queryParamMap);
}
