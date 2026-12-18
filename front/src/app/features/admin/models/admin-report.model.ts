export type UserReportStatus = 'pending' | 'reviewed' | 'dismissed';

export interface AdminUserRef {
  _id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  deactivatedAt?: string | null;
}

export interface ReportedPost {
  _id: string;
  author: AdminUserRef | null;
  text: string;
  photos: string[];
  updatedAt: string;
  reports: { reporter: AdminUserRef | null; reason: string }[];
}

export interface ReportedComment {
  _id: string;
  postId: string;
  author: AdminUserRef | null;
  text: string;
  revision: number;
  reports: { reporter: AdminUserRef | null; reason: string }[];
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
