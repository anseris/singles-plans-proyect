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
export const priorities = { low: 'Baja', normal: 'Normal', high: 'Alta', urgent: 'Urgente' } as const;
export type Topic = keyof typeof topics;
export type TicketPriority = keyof typeof priorities;
export interface TicketDraft {
  topic: Topic;
  subject: string;
  description: string;
}
export interface TicketNote {
  author: string;
  text: string;
  createdAt: string;
}
export interface TicketAudit {
  action: 'reopened' | 'assigned' | 'resolved' | 'priority' | 'due' | 'note';
  by: string;
  at: string;
  meta?: string;
}
export interface Ticket extends TicketDraft {
  _id: string;
  status: keyof typeof states;
  priority?: TicketPriority;
  dueAt?: string;
  createdAt: string;
  resolvedAt?: string;
  response?: string;
  assignee?: string;
  revision?: number;
  managementNotes?: TicketNote[];
  audit?: TicketAudit[];
}
export interface SupportMetrics {
  total: number;
  open: number;
  assigned: number;
  resolved: number;
  overdue: number;
  avgResponseHours: number | null;
  resolvedCount: number;
}
export interface TicketList {
  items: Ticket[];
  pages: number;
  agents?: { _id: string; name: string }[];
  metrics?: SupportMetrics;
}
