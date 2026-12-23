import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { whileVisible } from '../../../../core/visible-polling';
import { switchMap, timer } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UiButton } from '../../../../shared/design-system';
import { PostsService } from '../../data-access/posts.service';
import type { WallFilter } from '../../models/post.model';

@Component({
  selector: 'app-wall-list',
  imports: [DatePipe, RouterLink, UiButton],
  templateUrl: './wall-list.html',
  styleUrl: './wall-list.scss',
})
export class WallListPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly api = inject(PostsService);
  private readonly account = computed(() => this.vm.user()?.id);
  readonly filter = linkedSignal<string | undefined, WallFilter>({
    source: this.account,
    computation: () => 'all',
  });
  readonly cursors = linkedSignal(() => {
    this.account();
    this.filter();
    return [] as string[];
  });
  readonly page = rxResource({
    params: () =>
      this.vm.user()?.id
        ? {
            account: this.account(),
            filter: this.filter(),
            before: this.cursors().at(-1),
          }
        : undefined,
    stream: ({ params }) =>
      whileVisible(timer(0, 30_000).pipe(switchMap(() => this.api.summary(params.filter, params.before)))),
  });
  readonly expired = computed(() => {
    const error = this.page.error();
    return error instanceof HttpErrorResponse && [401, 403].includes(error.status);
  });

  next(cursor: string) {
    this.cursors.update((items) => [...items, cursor]);
  }

  previous() {
    this.cursors.update((items) => items.slice(0, -1));
  }
}
