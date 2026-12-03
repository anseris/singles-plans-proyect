import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, HostListener, inject, input, output, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { UiDialog } from '../../design-system';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SinglesPlansFacade } from '../../../core/application/singles-plans.facade';
import { UsersService } from '../../../features/account/data-access/users.service';
import { MessagesService } from '../../../features/messages/data-access/messages.service';
import type { PublicUserProfile } from '../../../features/account/models/public-user.model';
import { OCCUPATIONS, optionLabel } from '../../../features/account/models/profile-options';
import { UserAvatar } from '../user-avatar/user-avatar';

@Component({
  selector: 'app-user-info',
  imports: [UiDialog, RouterLink, UserAvatar],
  templateUrl: './user-info.html',
  styleUrl: './user-info.scss',
})
export class UserInfo {
  private readonly usersApi = inject(UsersService);
  readonly auth = inject(AuthService);
  private readonly vm = inject(SinglesPlansFacade);
  private readonly messagesApi = inject(MessagesService);
  private readonly router = inject(Router);
  private requestId = 0;

  readonly userId = input('');
  readonly closed = output<void>();

  readonly isSelf = computed(() => {
    const id = this.userId();
    return !!id && id === this.auth.user()?.id;
  });
  readonly visible = computed(() => !!this.userId());
  readonly profile = signal<PublicUserProfile | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly chatError = signal('');
  readonly startingChat = signal(false);
  readonly expandedAvatarUrl = signal('');
  readonly memberSince = computed(() => {
    const value = this.profile()?.memberSince;
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${months[date.getMonth()]} ${date.getFullYear()}`;
  });
  readonly occupationLabel = computed(() => optionLabel(OCCUPATIONS, this.profile()?.occupation));
  readonly socialLinks = computed(() => {
    const links = this.profile()?.socialLinks;
    if (!links) return [];
    return [
      { label: 'Facebook', icon: 'pi pi-facebook', url: links.facebook ?? '' },
      { label: 'Instagram', icon: 'pi pi-instagram', url: links.instagram ?? '' },
      { label: 'Twitter', icon: 'pi pi-twitter', url: links.twitter ?? '' },
      { label: 'LinkedIn', icon: 'pi pi-linkedin', url: links.linkedin ?? '' },
    ].filter((link) => link.url.trim().length > 0);
  });

  constructor() {
    effect(() => {
      const id = this.userId();
      const viewer = this.auth.user();
      const currentRequest = ++this.requestId;
      if (!id) {
        this.profile.set(null);
        this.loading.set(false);
        this.error.set('');
        this.expandedAvatarUrl.set('');
        return;
      }
      this.profile.set(null);
      this.loading.set(true);
      this.error.set('');
      this.expandedAvatarUrl.set('');
      void firstValueFrom(this.usersApi.userById(id))
        .then((profile) => {
          if (currentRequest !== this.requestId) return;
          const user = viewer?.id === id ? viewer : null;
          this.profile.set(
            user
              ? {
                  ...profile,
                  name: user.name,
                  avatarUrl: user.avatarUrl ?? '',
                  location: user.location ?? '',
                  aboutMe: user.aboutMe ?? '',
                  interests: user.showInterests === false ? [] : [...(user.interests ?? [])],
                  maritalStatus: user.showMaritalStatus ? (user.maritalStatus ?? '') : '',
                  occupation: user.showOccupation ? (user.occupation ?? '') : '',
                  socialLinks: user.showSocialLinks
                    ? {
                        facebook: user.facebookUrl ?? '',
                        instagram: user.instagramUrl ?? '',
                        twitter: user.twitterUrl ?? '',
                        linkedin: user.linkedinUrl ?? '',
                      }
                    : undefined,
                }
              : profile,
          );
        })
        .catch(() => {
          if (currentRequest === this.requestId) this.error.set('No se pudo cargar la información de esta persona.');
        })
        .finally(() => {
          if (currentRequest === this.requestId) this.loading.set(false);
        });
    });
  }

  close(): void {
    if (this.expandedAvatarUrl()) {
      this.expandedAvatarUrl.set('');
      return;
    }
    this.closed.emit();
  }

  expandAvatar(url: string): void {
    this.expandedAvatarUrl.set(url);
  }

  socialHref(url: string): string {
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }

  closeAvatar(): void {
    this.expandedAvatarUrl.set('');
  }

  openLogin(): void {
    this.vm.openAuth('login');
  }

  async startChat(person: PublicUserProfile): Promise<void> {
    if (!person.canContact || this.startingChat()) return;
    this.startingChat.set(true);
    this.chatError.set('');
    try {
      const { id } = await firstValueFrom(this.messagesApi.startConversation(person.id));
      this.closed.emit();
      await this.router.navigate(['/mensajes'], {
        queryParams: { conversacion: id, origen: this.router.url },
      });
    } catch (error) {
      this.chatError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo abrir la conversación. Vuelve a intentarlo.',
      );
    } finally {
      this.startingChat.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeAvatar();
  }
}
