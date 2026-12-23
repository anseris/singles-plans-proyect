import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UiButton } from '../../../../shared/design-system';
import { PhotoPicker } from '../../components/photo-picker/photo-picker';
import { NotificationChanges } from '../../../account/data-access/notification-settings.service';
import { PostsService } from '../../data-access/posts.service';
import type { Post, PostInteractions, PostPage, ReactionKind } from '../../models/post.model';

function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

@Component({
  selector: 'app-wall',
  imports: [DatePipe, FormsModule, RouterLink, UserAvatar, UiButton, PhotoPicker],
  templateUrl: './wall.html',
  styleUrl: './wall.scss',
})
export class WallPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly api = inject(PostsService);
  private readonly changes = inject(NotificationChanges);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly embedded = input(false);
  readonly kind = this.route.snapshot.data['kind'] ?? 'event';
  readonly id = computed(() => this.params().get('id'));
  readonly experience = computed(() => this.kind + ':' + this.id());
  readonly plan = signal<PostPage['plan'] | null>(null);
  readonly savingPreference = signal(false);
  readonly preferenceError = signal('');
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
  readonly interactions = signal<Record<string, PostInteractions>>({});
  readonly interactionLoading = signal<Record<string, boolean>>({});
  readonly interactionLoadErrors = signal<Record<string, string>>({});
  readonly interactionBusy = signal(false);
  readonly interactionError = signal('');
  readonly commentReport = signal('');
  readonly reactionOptions: { kind: ReactionKind; label: string; emoji: string }[] = [
    { kind: 'like', label: 'Me gusta', emoji: '👍' },
    { kind: 'love', label: 'Me encanta', emoji: '❤️' },
    { kind: 'funny', label: 'Me divierte', emoji: '😄' },
  ];
  commentText: Record<string, string> = {};
  commentReason = '';
  private requests: Record<string, { text: string; id: string }> = {};

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.generation++; });
    effect(() => {
      const user = this.vm.user()?.id;
      const id = this.id();
      this.query().get('aviso');
      untracked(() => {
        this.resetWall();
        if (user && id) void this.load();
      });
    });
  }

  private resetWall() {
    this.generation++;
    this.plan.set(null);
    this.savingPreference.set(false);
    this.preferenceError.set('');
    this.posts.set([]);
    this.interactions.set({});
    this.interactionLoading.set({});
    this.interactionLoadErrors.set({});
    this.interactionBusy.set(false);
    this.interactionError.set('');
    this.commentText = {};
    this.requests = {};
    this.commentReport.set('');
    this.next.set(null);
    this.loading.set(false);
    this.saving.set(false);
    this.cancel();
    this.commentReason = '';
  }

  private accessLost(error: unknown, wallRequest = false) {
    if (!(error instanceof HttpErrorResponse) ||
        !(error.status === 401 || error.status === 403 || (wallRequest && error.status === 404))) return false;
    this.resetWall();
    this.error.set('No se pudo abrir este muro. Comprueba tu sesión y tu asistencia al plan.');
    return true;
  }

  private async markRead(page: PostPage, generation: number) {
    const ids = page.items.filter(post => post.unread).map(post => post._id);
    if (!ids.length) return;
    try {
      const { count } = await firstValueFrom(this.api.read(this.experience(), ids));
      if (count && generation === this.generation) this.changes.next();
    } catch (error) {
      if (generation !== this.generation || this.accessLost(error, true)) return;
      this.error.set('No se pudo guardar la lectura. Actualiza el muro para reintentar.');
    }
  }

  async loadInteractions(id: string) {
    const generation = this.generation;
    if (this.interactionLoading()[id]) return;
    this.interactionLoading.update(items => ({ ...items, [id]: true }));
    this.interactionLoadErrors.update(items => ({ ...items, [id]: '' }));
    try {
      const data = await firstValueFrom(this.api.interactions(id));
      if (generation === this.generation) this.interactions.update(items => ({ ...items, [id]: data }));
    } catch (error) {
      if (generation === this.generation) {
        if (this.accessLost(error)) return;
        if (error instanceof HttpErrorResponse && error.status === 404) {
          this.posts.update(items => items.filter(post => post._id !== id));
          return;
        }
        const message = error instanceof HttpErrorResponse ? error.error?.message : '';
        this.interactionLoadErrors.update(items => ({
          ...items, [id]: message || 'No se pudieron cargar los comentarios y reacciones.',
        }));
      }
    } finally {
      if (generation === this.generation) {
        this.interactionLoading.update(items => ({ ...items, [id]: false }));
      }
    }
  }

  async interact(id: string, action: 'comment' | 'delete' | 'report' | 'react', value?: string) {
    if (this.interactionBusy()) return;
    const generation = this.generation;
    this.interactionBusy.set(true);
    this.interactionError.set('');
    try {
      if (action === 'comment') {
        const text = this.commentText[id]?.trim();
        if (!text) return;
        if (this.requests[id]?.text !== text) this.requests[id] = { text, id: newRequestId() };
        await firstValueFrom(this.api.comment(id, text, this.requests[id].id));
        if (generation !== this.generation) return;
        delete this.requests[id];
        this.commentText[id] = '';
      } else if (action === 'delete' && value) {
        await firstValueFrom(this.api.deleteComment(id, value));
      } else if (action === 'report' && value) {
        await firstValueFrom(this.api.reportComment(id, value, this.commentReason.trim()));
        this.commentReport.set('');
        this.commentReason = '';
      } else if (action === 'react') {
        const kind = this.reactionOptions.find(option => option.kind === value)?.kind;
        if (!kind) return;
        await firstValueFrom(this.api.react(id, this.interactions()[id]?.mine === kind ? null : kind));
      }
      if (generation === this.generation) await this.loadInteractions(id);
    } catch (error) {
      if (generation === this.generation && !this.accessLost(error)) this.interactionError.set(
        error instanceof HttpErrorResponse && error.error?.message || 'No se pudo completar la operación.',
      );
    } finally {
      if (generation === this.generation) this.interactionBusy.set(false);
    }
  }

  async toggleReunionPreference(input: HTMLInputElement) {
    const id = this.id();
    const account = this.vm.user()?.id;
    const plan = this.plan();
    if (!id || !account || !plan || this.savingPreference()) return;
    const enabled = input.checked;
    input.checked = !!plan.reunionOptIn;
    this.savingPreference.set(true);
    this.preferenceError.set('');
    const current = () => this.id() === id && this.vm.user()?.id === account;
    try {
      const result = await firstValueFrom(this.api.setReunionPreference(id, enabled));
      if (current()) this.plan.update(item => item && { ...item, reunionOptIn: result.enabled });
    } catch (error) {
      if (current() && !this.accessLost(error)) this.preferenceError.set('No se pudo guardar la preferencia. Vuelve a intentarlo.');
    } finally {
      if (current()) this.savingPreference.set(false);
    }
  }

  async load(before?: string) {
    const generation = ++this.generation;
    this.interactionBusy.set(false);
    this.interactionLoading.set({});
    this.interactionLoadErrors.set({});
    if (!before) this.interactions.set({});
    this.loading.set(true);
    this.error.set('');
    try {
      const page = await firstValueFrom(this.api.list(this.experience(), before));
      if (this.generation !== generation) return;
      this.plan.set(page.plan);
      this.posts.update((items) => (before ? [...items, ...page.items] : page.items));
      this.next.set(page.next);
      void this.markRead(page, generation);
      for (const post of this.posts()) {
        if (!this.interactions()[post._id]) void this.loadInteractions(post._id);
      }
    } catch (error) {
      if (this.generation !== generation) return;
      if (this.accessLost(error, true)) return;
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
        if (this.accessLost(error)) return;
        const message = error instanceof HttpErrorResponse ? error.error?.message : '';
        this.error.set(message || 'No se pudo completar la operación. Vuelve a intentarlo.');
        this.saving.set(false);
      }
    }
  }
}
