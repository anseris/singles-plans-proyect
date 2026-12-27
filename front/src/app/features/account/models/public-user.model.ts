import type { GroupStatus } from '../../groups/models/group.model';

export interface PublicUserGroup {
  id: string;
  name: string;
  city: string;
  imageUrl: string;
  status?: GroupStatus;
}

export interface PublicSocialLinks {
  facebook?: string;
  instagram?: string;
  twitter?: string;
  linkedin?: string;
}

export interface PublicUserProfile {
  id: string;
  name: string;
  avatarUrl: string;
  location: string;
  aboutMe: string;
  interests: string[];
  memberSince: string;
  followStatus?: 'pending' | 'accepted';
  canContact: boolean;
  isBlockedByMe: boolean;
  isReportedByMe: boolean;
  maritalStatus?: string;
  phone?: string;
  occupation?: string;
  socialLinks?: PublicSocialLinks;
  groups: PublicUserGroup[];
}
