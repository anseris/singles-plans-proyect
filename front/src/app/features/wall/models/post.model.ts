export interface PostDraft {
  text: string;
  photos: string[];
  audience: string;
  experience: string;
}

export interface Post extends PostDraft {
  _id: string;
  author: { _id: string; name: string; avatarUrl?: string };
  createdAt: string;
  updatedAt: string;
  experienceTitle: string;
}

export interface PostPage {
  plan: { title: string; startsAt: string; isCreator?: boolean; reunionOptIn?: boolean };
  items: Post[];
  next: string | null;
}

export type ReactionKind = 'like' | 'love' | 'funny';

export interface PostInteractions {
  comments: {
    _id: string;
    author: { _id: string; name: string; avatarUrl?: string };
    text: string;
    createdAt: string;
  }[];
  counts: Record<ReactionKind, number>;
  mine: ReactionKind | null;
}
