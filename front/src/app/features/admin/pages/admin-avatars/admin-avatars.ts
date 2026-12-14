import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UiButton, UiInputText } from '../../../../shared/design-system';
import type { AvatarOption } from '../../../account/models/avatar-option.model';
import { AdminService } from '../../data-access/admin.service';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 2 * 1024 * 1024;

@Component({
  selector: 'app-admin-avatars',
  imports: [FormsModule, RouterLink, UserAvatar, UiButton, UiInputText],
  templateUrl: './admin-avatars.html',
  styleUrl: './admin-avatars.scss',
})
export class AdminAvatarsPage implements OnInit, OnDestroy {
  private readonly adminApi = inject(AdminService);
  private objectUrl = '';

  readonly avatars = signal<AvatarOption[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly deletingId = signal<string | null>(null);
  readonly error = signal('');
  readonly notice = signal('');
  readonly name = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly previewUrl = signal('');
  readonly canCreate = computed(
    () =>
      this.name().trim().length > 0 &&
      this.name().trim().length <= 60 &&
      Boolean(this.selectedFile()) &&
      !this.saving(),
  );

  async ngOnInit(): Promise<void> {
    await this.loadAvatars();
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  async loadAvatars(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.avatars.set(await firstValueFrom(this.adminApi.listAvatars()));
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudieron cargar los avatares.'));
    } finally {
      this.loading.set(false);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      this.error.set('Formato no permitido. Usa una imagen JPG, PNG o WebP.');
      input.value = '';
      return;
    }
    if (file.size > MAX_SIZE) {
      this.error.set('La imagen no puede superar los 2 MB.');
      input.value = '';
      return;
    }

    this.revokeObjectUrl();
    this.objectUrl = URL.createObjectURL(file);
    this.selectedFile.set(file);
    this.previewUrl.set(this.objectUrl);
    this.error.set('');
  }

  async createAvatar(): Promise<void> {
    const file = this.selectedFile();
    const name = this.name().trim();
    if (!file || !name || this.saving()) return;

    this.saving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const avatar = await firstValueFrom(this.adminApi.createAvatar(name, file));
      this.avatars.update((items) => [...items, avatar]);
      this.resetDraft();
      this.notice.set(`Avatar «${avatar.name}» añadido correctamente.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo añadir el avatar.'));
    } finally {
      this.saving.set(false);
    }
  }

  async deleteAvatar(avatar: AvatarOption): Promise<void> {
    if (this.isDefault(avatar) || this.deletingId()) return;
    if (!window.confirm(`¿Eliminar el avatar «${avatar.name}»?`)) return;

    this.deletingId.set(avatar._id);
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.adminApi.deleteAvatar(avatar._id));
      this.avatars.update((items) => items.filter((item) => item._id !== avatar._id));
      this.notice.set(`Avatar «${avatar.name}» eliminado.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo eliminar el avatar.'));
    } finally {
      this.deletingId.set(null);
    }
  }

  isDefault(avatar: AvatarOption): boolean {
    return avatar.key?.startsWith('default-') ?? false;
  }

  private resetDraft(): void {
    this.revokeObjectUrl();
    this.name.set('');
    this.selectedFile.set(null);
    this.previewUrl.set('');
    const input = document.getElementById('avatar-option-file') as HTMLInputElement | null;
    if (input) input.value = '';
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = '';
    }
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string') {
      return error.error.message;
    }
    return fallback;
  }
}
