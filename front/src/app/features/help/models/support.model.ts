export const topics = {
  account: 'Cuenta y acceso',
  events: 'Eventos y agenda',
  groups: 'Grupos y organización',
  trips: 'Viajes y reservas',
  payments: 'Pagos y suscripciones',
  social: 'Mensajes, privacidad y muro',
  other: 'Otros temas',
};

export const states = { open: 'Abierta', assigned: 'En curso', resolved: 'Resuelta' };
export type Topic = keyof typeof topics;
export interface TicketDraft {
  topic: Topic;
  subject: string;
  description: string;
}
export interface Ticket extends TicketDraft {
  _id: string;
  status: keyof typeof states;
  createdAt: string;
  resolvedAt?: string;
  response?: string;
  assignee?: string;
  revision?: number;
}
export interface TicketList {
  items: Ticket[];
  pages: number;
  agents?: { _id: string; name: string }[];
}
