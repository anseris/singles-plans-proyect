import { inject } from '@angular/core';
import { SinglesPlansFacade } from './core/application/singles-plans.facade';
import { Routes } from '@angular/router';
import { EventsList } from './features/events/pages/events-list/events-list';
import { EventDetailPage } from './features/events/pages/event-detail/event-detail';
import { EventAttendeesPage } from './features/events/pages/event-attendees/event-attendees';
import { AllEventsPage } from './features/events/pages/all-events/all-events';
import { EventCreatePage } from './features/events/pages/event-create/event-create';
import { GroupCreatePage } from './features/groups/pages/group-create/group-create';
import { GroupPaymentPage } from './features/groups/pages/group-payment/group-payment';
import { GroupDetail } from './features/groups/pages/group-detail/group-detail';
import { GroupReviewsPage } from './features/groups/pages/group-reviews/group-reviews';
import { AllGroupsPage } from './features/groups/pages/all-groups/all-groups';
import { AdminPage } from './features/admin/pages/admin-page/admin-page';
import { OrganizerPage } from './features/organizer/pages/organizer-page/organizer-page';
import { ResetPassword } from './features/account/pages/reset-password/reset-password';
import { OAuthCallback } from './features/account/pages/oauth-callback/oauth-callback';
import { ProfilePage } from './features/account/pages/profile/profile';
import { SettingsPage } from './features/account/pages/settings/settings';
import { followViews } from './features/account/models/follow.model';
import { FollowsPage } from './features/account/pages/follows/follows';
import { MessagesPage } from './features/messages/pages/messages-page/messages-page';
import { TripBookingPage } from './features/trips/pages/trip-booking/trip-booking';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: async () => {
      const vm = inject(SinglesPlansFacade);
      await vm.ensureSession();
      return vm.isAdmin ? '/administracion' : '/eventos';
    },
  },
  {
    path: 'muro',
    loadComponent: () => import('./features/wall/pages/wall-list/wall-list').then((m) => m.WallListPage),
    title: 'Plandeando | Mis muros',
  },
  {
    path: 'eventos/detalles/:id/muro',
    component: EventDetailPage,
    data: { openWall: true },
    title: 'Plandeando | Muro del evento',
  },
  {
    path: 'viajes/detalles/:id/muro',
    loadComponent: () => import('./features/wall/pages/wall/wall').then((m) => m.WallPage),
    data: { kind: 'trip' },
    title: 'Plandeando | Muro del viaje',
  },
  { path: 'seguidos/circulos', loadComponent: () => import('./features/account/pages/circles/circles').then(m => m.CirclesPage) },
  { path: 'seguidos', pathMatch: 'full', redirectTo: 'seguidos/recibidas' },
  ...followViews.map(view => ({
    path: 'seguidos/' + view.path,
    pathMatch: 'full' as const,
    component: FollowsPage,
    data: { view },
    title: 'Plandeando | ' + view.label,
  })),
  { path: 'eventos/rapidos/:quickId', loadComponent: () => import('./features/events/components/spontaneous-plans/spontaneous-plans').then(m => m.SpontaneousPlans) },
  { path: 'eventos', component: EventsList, data: { section: 'events' } },
  { path: 'viajes/detalles/:id/inscripcion', component: TripBookingPage },
  { path: 'viajes/detalles/:id', loadComponent: () => import('./features/trips/pages/trip-detail/trip-detail').then(m => m.TripDetailPage) },
  { path: 'viajes', component: EventsList, data: { section: 'trips' } },
  {
    path: 'buscar',
    loadComponent: () => import('./features/search/pages/search-page/search-page').then((m) => m.SearchPage),
    title: 'Plandeando | Buscar',
  },
  { path: 'eventos/todos', component: AllEventsPage },
  { path: 'eventos/crear/pago', component: GroupPaymentPage, data: { paymentMode: 'event' } },
  { path: 'eventos/detalles/:id/asistentes', component: EventAttendeesPage },
  { path: 'eventos/detalles/:id', component: EventDetailPage },
  { path: 'eventos/crear', component: EventCreatePage },
  { path: 'grupos/crear', component: GroupCreatePage },
  { path: 'grupos/crear/pago', component: GroupPaymentPage },
  { path: 'grupos/mios', component: AllGroupsPage, data: { membershipsOnly: true } },
  { path: 'grupos/todos', component: AllGroupsPage },
  { path: 'grupos/:id/resenas', component: GroupReviewsPage, title: 'Plandeando | Reseñas del grupo' },
  { path: 'grupos/:id', component: GroupDetail },
  {
    path: 'ayuda',
    loadComponent: () => import('./features/help/pages/help').then(m => m.HelpPage),
    title: 'Plandeando | Centro de ayuda',
  },
  { path: 'administracion/incidencias', component: AdminPage, data: { adminPage: 'support' } },
  { path: 'administracion', pathMatch: 'full', component: AdminPage, data: { adminPage: 'home' } },
  { path: 'administracion/pagos', component: AdminPage, data: { adminPage: 'payments' } },
  { path: 'administracion/pagos/viajes', component: AdminPage, data: { adminPage: 'trip-payments' } },
  { path: 'administracion/pagos/eventos', component: AdminPage, data: { adminPage: 'event-payments' } },
  { path: 'administracion/notificaciones', pathMatch: 'full', component: AdminPage, data: { adminPage: 'notifications' } },
  { path: 'administracion/eventos', pathMatch: 'full', component: AdminPage, data: { adminPage: 'events-home' } },
  { path: 'administracion/eventos/lista', pathMatch: 'full', component: AdminPage, data: { adminPage: 'event-list' } },
  { path: 'administracion/eventos/intereses', pathMatch: 'full', component: AdminPage, data: { adminPage: 'interests' } },
  { path: 'administracion/eventos/planes', pathMatch: 'full', component: AdminPage, data: { adminPage: 'plans' } },
  { path: 'administracion/eventos/grupos', pathMatch: 'full', component: AdminPage, data: { adminPage: 'groups' } },
  { path: 'administracion/eventos/denuncias', pathMatch: 'full', component: AdminPage, data: { adminPage: 'reports' } },
  { path: 'administracion/usuarios', redirectTo: 'administracion/usuarios/listado', pathMatch: 'full' },
  { path: 'administracion/usuarios/listado', component: AdminPage, data: { adminPage: 'users' } },
  { path: 'administracion/avatares', pathMatch: 'full', component: AdminPage, data: { adminPage: 'avatars' } },
  { path: 'administracion/viajes', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trips-home' } },
  { path: 'administracion/viajes/reservas', component: AdminPage, data: { adminPage: 'bookings' } },
  { path: 'administracion/viajes/gestionar', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-manage' } },
  { path: 'administracion/viajes/anadir', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-create' } },
  { path: 'administracion/viajes/editar/:id', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-edit' } },
  { path: 'administracion/viajes/listado', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-list' } },
  { path: 'administracion/viajes/categorias', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-categories' } },
  { path: 'administracion/viajes/categorias/lista', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-category-list' } },
  { path: 'administracion/viajes/categorias/anadir', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-category-create' } },
  { path: 'administracion/viajes/epocas', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-seasons' } },
  { path: 'administracion/viajes/epocas/lista', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-season-list' } },
  { path: 'administracion/viajes/epocas/anadir', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-season-create' } },
  { path: 'administracion/viajes/seguros', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-insurances' } },
  { path: 'administracion/viajes/seguros/lista', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-insurance-list' } },
  { path: 'administracion/viajes/seguros/anadir', pathMatch: 'full', component: AdminPage, data: { adminPage: 'trip-insurance-create' } },
  { path: 'organizador', component: OrganizerPage },
  { path: 'cuenta/restablecer', component: ResetPassword },
  { path: 'cuenta/oauth/callback', component: OAuthCallback },
  {
    path: 'cuenta/agenda',
    loadComponent: () => import('./features/account/pages/agenda/agenda').then((m) => m.AgendaPage),
  },
  {
    path: 'cuenta/reservas',
    loadComponent: () =>
      import('./features/account/pages/reservations/reservations').then((m) => m.ReservationsPage),
  },
  {
    path: 'cuenta/reservas/:id',
    loadComponent: () =>
      import('./features/account/pages/reservation-panel/reservation-panel').then(
        (m) => m.ReservationPanelPage,
      ),
  },
  { path: 'cuenta/perfil', component: ProfilePage },
  { path: 'cuenta/configuracion', component: SettingsPage },
  { path: 'mensajes', component: MessagesPage },
  { path: '**', redirectTo: 'eventos' },
];
