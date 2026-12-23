import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, EMPTY, firstValueFrom, merge, startWith, Subject, switchMap, timer } from 'rxjs';
import { whileVisible } from '../../../../core/visible-polling';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { normalizeText } from '../../../../shared/utils/text';
import { UsersService } from '../../data-access/users.service';
import { followViews, type Follow, type FollowView } from '../../models/follow.model';

@Component({
  selector: 'app-follows',
  imports: [DatePipe, RouterLink, UserAvatar, UserInfo, UiButton, UiDialog],
  templateUrl: './follows.html',
  styleUrl: './follows.scss',
})
export class FollowsPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly users = inject(UsersService);
  readonly view = inject(ActivatedRoute).snapshot.data['view'] as FollowView;
  readonly refresh = new Subject<void>();
  readonly rows = signal<Follow[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly query = signal('');
  readonly profile = signal('');
  readonly removing = signal<Follow | null>(null);
  readonly busy = signal(false);
  readonly sections = computed(() => followViews.map(view => ({
    ...view,
    items: this.rows().filter(row => row.sent === view.sent && row.status === view.status),
  })));
  readonly visible = computed(() => {
    const term = normalizeText(this.query().trim());
    const list = this.sections().find(section => section.path === this.view.path)!.items;
    return term ? list.filter(row => normalizeText(row.name).includes(term)) : list;
  });
  readonly removeLabel = this.view.status === 'pending' ? 'Retirar solicitud'
    : this.view.sent ? 'Dejar de seguir' : 'Quitar seguidor';

  constructor() {
    if (this.vm.adminView() || this.vm.organizerView()) this.vm.switchSection(this.vm.activeSection());
    effect(onCleanup => {
      const id = this.vm.user()?.id;
      this.rows.set([]);
      this.profile.set('');
      this.removing.set(null);
      this.error.set('');
      this.feedback.set('');
      this.loading.set(!!id);
      if (!id) return;
      const sub = whileVisible(merge(timer(30000, 30000), this.users.followChanges, this.refresh).pipe(
        startWith(null),
        switchMap(() => this.users.follows().pipe(
          catchError((e: HttpErrorResponse) => {
            this.loading.set(false);
            this.rows.set([]);
            this.error.set(e.status === 401 ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
              : 'No se pudieron cargar los seguimientos.');
            return EMPTY;
          }),
        )),
      )).subscribe(rows => {
        this.rows.set(rows);
        this.loading.set(false);
        this.error.set('');
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  async resolve(row: Follow, action: 'accept' | 'deny' | 'remove') {
    if (this.busy()) return;
    this.busy.set(true);
    this.feedback.set('');
    const owner = this.vm.user()?.id;
    try {
      if (action === 'remove') await firstValueFrom(this.users.removeFollow(row));
      else await firstValueFrom(this.users.decideFollow(row.id, action));
      if (owner !== this.vm.user()?.id) return;
      this.feedback.set(action === 'accept' ? `Has aceptado la solicitud de ${row.name}.`
        : action === 'deny' ? `Has denegado la solicitud de ${row.name}.`
        : row.status === 'pending' ? 'Has retirado la solicitud.'
        : row.sent ? `Has dejado de seguir a ${row.name}.` : `${row.name} ya no te sigue.`);
    } catch (e) {
      if (owner !== this.vm.user()?.id) return;
      this.feedback.set(e instanceof HttpErrorResponse && e.error?.message
        ? e.error.message : 'No se pudo completar la acción. Inténtalo de nuevo.');
      this.refresh.next();
    } finally {
      this.busy.set(false);
      this.removing.set(null);
    }
  }
}
