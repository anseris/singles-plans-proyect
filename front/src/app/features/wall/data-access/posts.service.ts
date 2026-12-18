import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { PostDraft, PostInteractions, PostPage, ReactionKind } from '../models/post.model';

@Injectable({ providedIn: 'root' })
export class PostsService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/posts';

  list(experience: string, before?: string) {
    return this.http.get<PostPage>(this.url, {
      params: { experience, ...(before ? { before } : {}) },
    });
  }

  save(draft: PostDraft, id?: string) {
    return id ? this.http.patch(this.url + '/' + id, draft) : this.http.post(this.url, draft);
  }

  delete(id: string) {
    return this.http.delete(this.url + '/' + id);
  }

  report(id: string, reason: string) {
    return this.http.post(this.url + '/' + id + '/report', { reason });
  }

  interactions(id: string) {
    return this.http.get<PostInteractions>(this.url + '/' + id + '/interactions');
  }

  comment(id: string, text: string, requestId: string) {
    return this.http.post(this.url + '/' + id + '/comments', { text, requestId });
  }

  deleteComment(id: string, commentId: string) {
    return this.http.delete(this.url + '/' + id + '/comments/' + commentId);
  }

  reportComment(id: string, commentId: string, reason: string) {
    return this.http.post(this.url + '/' + id + '/comments/' + commentId + '/report', { reason });
  }

  react(id: string, kind: ReactionKind | null) {
    return this.http.put(this.url + '/' + id + '/reaction', { kind });
  }
}
