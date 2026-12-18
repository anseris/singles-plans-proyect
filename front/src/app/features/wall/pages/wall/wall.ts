import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UiButton } from '../../../../shared/design-system';
import { PhotoPicker } from '../../components/photo-picker/photo-picker';
import { PostsService } from '../../data-access/posts.service';
import type { Post, PostPage } from '../../models/post.model';

@Component({
  selector: 'app-wall',
  imports: [DatePipe, FormsModule, RouterLink, UserAvatar, UiButton, PhotoPicker],
  templateUrl: './wall.html',
  styleUrl: './wall.scss',
})
export class WallPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly api = inject(PostsService);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly embedded = input(false);
  readonly kind = this.route.snapshot.data['kind'] ?? 'event';
  readonly id = computed(() => this.params().get('id'));
  readonly experience = computed(() => this.kind + ':' + this.id());
  readonly plan = signal<PostPage['plan'] | null>(null);
  readonly audiences = [
    {
      value: 'attendees',
      label: 'Asistentes de este ' + (this.kind === 'event' ? 'evento' : 'viaje'),
    },
    { value: 'private', label: 'Solo yo' },
  ];
  legacyFollowers = false;

  audienceLabel(value: string) {
    if (value === 'followers') return 'Seguidores que asistieron';
    return this.audiences.find((option) => option.value === value)?.label;
  }
  readonly posts = signal<Post[]>([]);
  readonly next = signal<string | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly preparing = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly editing = signal<string | null>(null);
  readonly reporting = signal('');
  readonly deleting = signal('');
  readonly photos = signal<string[]>([]);
  text = '';
  audience = '';
  reason = '';
  private generation = 0;

  constructor() {
    effect(() => {
      const user = this.vm.user()?.id;
      const id = this.id();
      this.query().get('aviso');
      untracked(() => {
        this.generation++;
        this.plan.set(null);
        this.posts.set([]);
        this.next.set(null);
        this.loading.set(false);
        this.saving.set(false);
        this.cancel();
        if (user && id) void this.load();
      });
    });
  }

  async load(before?: string) {
    const generation = ++this.generation;
    this.loading.set(true);
    this.error.set('');
    try {
      const page = await firstValueFrom(this.api.list(this.experience(), before));
      if (this.generation !== generation) return;
      this.plan.set(page.plan);
      this.posts.update((items) => (before ? [...items, ...page.items] : page.items));
      this.next.set(page.next);
    } catch (error) {
      if (this.generation !== generation) return;
      if (error instanceof HttpErrorResponse && [401, 403, 404].includes(error.status)) {
        this.posts.set([]);
        this.next.set(null);
        this.plan.set(null);
      }
      this.error.set('No se pudo abrir este muro. Comprueba tu sesión y tu asistencia al plan.');
    } finally {
      if (this.generation === generation) this.loading.set(false);
    }
  }

  cancel() {
    this.editing.set(null);
    this.reporting.set('');
    this.deleting.set('');
    this.photos.set([]);
    this.preparing.set(false);
    this.error.set('');
    this.notice.set('');
    this.legacyFollowers = false;
    this.text = this.audience = this.reason = '';
  }

  edit(post?: Post) {
    this.cancel();
    this.editing.set(post?._id ?? '');
    if (post) {
      this.text = post.text;
      this.audience = post.audience;
      this.photos.set([...post.photos]);
      this.legacyFollowers = post.audience === 'followers';
    }
  }

  async submit() {
    if (this.saving() || this.preparing()) return;
    if (
      this.editing() !== null &&
      (!this.audience || (!this.text.trim() && !this.photos().length))
    ) {
      this.error.set('Elige una audiencia y añade texto o fotos.');
      return;
    }
    const generation = this.generation;
    const report = this.reporting();
    const remove = this.deleting();
    const id = this.editing();
    const draft = {
      text: this.text.trim(),
      photos: this.photos(),
      audience: this.audience,
      experience: this.experience(),
    };
    this.error.set('');
    this.saving.set(true);
    try {
      if (report) await firstValueFrom(this.api.report(report, this.reason.trim()));
      else if (remove) await firstValueFrom(this.api.delete(remove));
      else await firstValueFrom(this.api.save(draft, id || undefined));
      if (generation !== this.generation) return;
      this.cancel();
      this.notice.set(
        report
          ? 'Denuncia enviada.'
          : remove
            ? 'Publicación eliminada.'
            : id
              ? 'Cambios guardados.'
              : 'Experiencia publicada.',
      );
      this.posts.set([]);
      this.next.set(null);
      this.saving.set(false);
      await this.load();
    } catch (error) {
      if (generation === this.generation) {
        const message = error instanceof HttpErrorResponse ? error.error?.message : '';
        this.error.set(message || 'No se pudo completar la operación. Vuelve a intentarlo.');
        this.saving.set(false);
      }
    }
  }
}
