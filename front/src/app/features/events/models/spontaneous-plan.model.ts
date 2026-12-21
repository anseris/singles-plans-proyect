export interface SpontaneousPlanCreator {
  _id: string;
  name: string;
  avatarUrl: string;
}

export interface SpontaneousPlan {
  _id: string;
  activity: string;
  zone: string;
  startsAt: string;
  expiresAt: string;
  capacity: number;
  status: 'active' | 'cancelled';
  createdBy: SpontaneousPlanCreator;
  isMine: boolean;
  createdAt: string;
}

export interface SpontaneousPlansResponse {
  items: SpontaneousPlan[];
  now: string;
}

export interface CreateSpontaneousPlanPayload {
  activity: string;
  zone: string;
  startsAt: string;
  capacity: number;
}
