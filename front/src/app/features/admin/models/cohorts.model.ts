export interface CohortRate {
  count: number;
  base: number;
  percent: number | null;
}

export interface CohortMetrics {
  activation: CohortRate;
  repeat: CohortRate;
  attendance: CohortRate;
  conversion: CohortRate;
  cancelled: number;
  unrecorded: number;
}

export interface CohortReport {
  asOf: string;
  weeks: number;
  minimum: number;
  rows: {
    week: string;
    accounts: number | null;
    missing: number | null;
    d7: CohortMetrics | null;
    d30: CohortMetrics | null;
  }[];
}
