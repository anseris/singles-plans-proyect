export interface PerformanceSummary {
  plans: number;
  capacity: number;
  occupied: number;
  registrations: number;
  cancelled: number;
  preReserved: number;
  interested: number;
  converted: number;
  participants: number;
  returning: number;
}

export interface OrganizerPerformance {
  all: PerformanceSummary;
  event: PerformanceSummary;
  trip: PerformanceSummary;
  cancelledEvents: number;
}
