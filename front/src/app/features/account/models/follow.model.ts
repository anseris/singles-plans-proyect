export interface Follow {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string;
  createdAt: string;
  sent: boolean;
  status: 'pending' | 'accepted';
}

export const followViews = [
  {
    path: 'enviadas', label: 'Solicitudes de seguimiento enviadas', short: 'Enviadas',
    sent: true, status: 'pending', empty: 'No tienes solicitudes enviadas pendientes.',
  },
  {
    path: 'enviadas/aceptadas', label: 'Solicitudes aceptadas enviadas', short: 'Personas que sigues',
    sent: true, status: 'accepted', empty: 'Todavía no sigues a nadie.',
  },
  {
    path: 'recibidas', label: 'Solicitudes de seguimiento recibidas', short: 'Recibidas',
    sent: false, status: 'pending', empty: 'No tienes solicitudes por responder.',
  },
  {
    path: 'recibidas/aceptadas', label: 'Solicitudes aceptadas recibidas', short: 'Seguidores',
    sent: false, status: 'accepted', empty: 'Todavía no tienes seguidores.',
  },
] as const;

export type FollowView = typeof followViews[number];
