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
    path: 'enviadas/aceptadas',
    label: 'Sigues a',
    short: 'Sigues a',
    sent: true,
    status: 'accepted',
    empty: 'Todavía no sigues a nadie.',
  },
  {
    path: 'recibidas/aceptadas',
    label: 'Te siguen',
    short: 'Te siguen',
    sent: false,
    status: 'accepted',
    empty: 'Todavía no tienes seguidores.',
  },
  {
    path: 'enviadas',
    label: 'Solicitudes enviadas',
    short: 'Solicitudes enviadas',
    sent: true,
    status: 'pending',
    empty: 'No tienes solicitudes enviadas pendientes.',
  },
  {
    path: 'recibidas',
    label: 'Solicitudes recibidas',
    short: 'Solicitudes recibidas',
    sent: false,
    status: 'pending',
    empty: 'No tienes solicitudes por responder.',
  },
] as const;

export type FollowView = (typeof followViews)[number];
