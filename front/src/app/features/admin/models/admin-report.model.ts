export type UserReportStatus = 'pending' | 'reviewed' | 'dismissed';

export interface AdminUserRef {
  _id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  deactivatedAt?: string | null;
}

export interface AdminReport {
  _id: string;
  reporter: AdminUserRef | null;
  reported: AdminUserRef | null;
  reason: string;
  status: UserReportStatus;
  adminNote: string;
  resolvedAt: string | null;
  resolvedBy: { _id: string; name: string } | null;
  createdAt: string;
}
