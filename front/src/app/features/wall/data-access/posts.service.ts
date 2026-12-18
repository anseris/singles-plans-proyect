import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { PostDraft, PostPage } from '../models/post.model';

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
}
