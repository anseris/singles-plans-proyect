import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService, type ContactPermission } from '../../../../core/auth/auth.service';
import { GroupsService } from '../../../groups/data-access/groups.service';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';

type SettingsTab = 'profile' | 'personal' | 'privacy';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 2 * 1024 * 1024;
const MAX_INTERESTS = 10;

const GENDERS = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'mujer', label: 'Mujer' },
  { value: 'hombre', label: 'Hombre' },
  { value: 'no-binario', label: 'No binario' },
  { value: 'otro', label: 'Otro' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

const MARITAL_STATUSES = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'soltero', label: 'Soltero/a' },
  { value: 'en-pareja', label: 'En pareja' },
  { value: 'casado', label: 'Casado/a' },
  { value: 'divorciado', label: 'Divorciado/a' },
  { value: 'viudo', label: 'Viudo/a' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

const OCCUPATIONS = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'tecnologia', label: 'Tecnología' },
  { value: 'sanidad', label: 'Sanidad' },
  { value: 'educacion', label: 'Educación' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'finanzas', label: 'Finanzas' },
  { value: 'hosteleria', label: 'Hostelería' },
  { value: 'arte-diseno', label: 'Arte y diseño' },
  { value: 'deporte', label: 'Deporte' },
  { value: 'estudiante', label: 'Estudiante' },
  { value: 'jubilado', label: 'Jubilado/a' },
  { value: 'otro', label: 'Otro' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

const CONTACT_OPTIONS: { value: ContactPermission; label: string }[] = [
  { value: 'organizadores', label: 'Solo organizadores' },
  { value: 'miembros-grupos', label: 'Miembros de mis grupos' },
  { value: 'cualquiera', label: 'Cualquiera' },
  { value: 'nadie', label: 'Nadie' },
];
const CONTACT_PERMISSION_VALUES: ReadonlySet<string> = new Set(CONTACT_OPTIONS.map((option) => option.value));

function isContactPermission(value: string): value is ContactPermission {
  return CONTACT_PERMISSION_VALUES.has(value);
}

@Component({
  selector: 'app-settings-page',
  imports: [FormsModule, UserAvatar],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly groupsApi = inject(GroupsService);
  private initialized = false;
  private objectUrl = '';

  readonly user = this.auth.user;
  readonly today = new Date().toISOString().slice(0, 10);
  readonly interestCatalog = signal<string[]>([]);
  readonly availableInterests = computed(() => {
    const names = new Map<string, string>();
    for (const name of [...this.interestCatalog(), ...this.interests()]) {
      const key = name.toLocaleLowerCase('es');
      if (!names.has(key)) names.set(key, name);
    }
    return [...names.values()];
  });
  readonly genderOptions = GENDERS;
  readonly maritalStatusOptions = MARITAL_STATUSES;
  readonly occupationOptions = OCCUPATIONS;
  readonly contactOptions = CONTACT_OPTIONS;

  readonly activeTab = signal<SettingsTab>('profile');
  readonly name = signal('');
  readonly location = signal('');
  readonly aboutMe = signal('');
  readonly showGroups = signal(false);
  readonly showMaritalStatus = signal(false);
  readonly birthDate = signal('');
  readonly gender = signal('');
  readonly interests = signal<string[]>([]);
  readonly customInterestDraft = signal('');
  readonly maritalStatus = signal('');
  readonly occupation = signal('');
  readonly contactPermission = signal<ContactPermission>('organizadores');
  readonly previewUrl = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly removeAvatar = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');

  readonly roleLabel = computed(() => (this.user()?.superusuario ? 'Organizador' : 'Miembro'));
  readonly canSave = computed(
    () =>
      this.name().trim().length > 0 &&
      this.name().trim().length <= 100 &&
      this.location().trim().length <= 120 &&
      this.aboutMe().length <= 1000 &&
      this.contactPermission().length > 0 &&
      !this.saving(),
  );

  constructor() {
    effect(() => {
      const current = this.user();
      if (!current || this.initialized) return;
      this.name.set(current.name);
      this.location.set(current.location ?? '');
      this.aboutMe.set(current.aboutMe ?? '');
      this.showGroups.set(current.showGroups ?? false);
      this.showMaritalStatus.set(current.showMaritalStatus ?? false);
      this.birthDate.set(current.birthDate ?? '');
      this.gender.set(current.gender ?? '');
      this.interests.set(current.interests ?? []);
      this.maritalStatus.set(current.maritalStatus ?? '');
      this.occupation.set(current.occupation ?? '');
      this.contactPermission.set(current.contactPermission ?? 'organizadores');
      this.previewUrl.set(current.avatarUrl ?? '');
      this.initialized = true;
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const interests = await firstValueFrom(this.groupsApi.allInterests());
      this.interestCatalog.set(interests.map((interest) => interest.name));
    } catch {
      this.error.set('No se ha podido cargar el catálogo de intereses.');
    }
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  selectTab(tab: SettingsTab): void {
    this.activeTab.set(tab);
  }

  setContactPermission(value: string): void {
    if (isContactPermission(value)) this.contactPermission.set(value);
  }

  toggleInterest(interest: string): void {
    this.interests.update((current) => {
      if (current.includes(interest)) return current.filter((item) => item !== interest);
      if (current.length >= MAX_INTERESTS) {
        this.error.set(`Puedes elegir un máximo de ${MAX_INTERESTS} intereses.`);
        return current;
      }
      this.error.set('');
      return [...current, interest];
    });
  }

  addCustomInterest(): void {
    const name = this.customInterestDraft().trim();
    if (!name || name.length > 40) return;
    const existing = this.availableInterests().find(
      (item) => item.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
    );
    if (existing) {
      this.error.set('Ese interés ya está en la lista.');
      this.customInterestDraft.set('');
      return;
    }
    if (this.interests().length >= MAX_INTERESTS) {
      this.error.set(`Puedes elegir un máximo de ${MAX_INTERESTS} intereses.`);
      return;
    }
    this.interests.update((current) => [...current, name]);
    this.customInterestDraft.set('');
    this.error.set('');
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
    this.removeAvatar.set(false);
    this.previewUrl.set(this.objectUrl);
    this.error.set('');
  }

  removeImage(): void {
    this.revokeObjectUrl();
    this.selectedFile.set(null);
    this.removeAvatar.set(true);
    this.previewUrl.set('');
    const input = document.getElementById('avatar-file') as HTMLInputElement | null;
    if (input) input.value = '';
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.error.set('');
    this.notice.set('');

    try {
      await this.auth.updateProfile({
        name: this.name().trim(),
        location: this.location().trim(),
        aboutMe: this.aboutMe().trim(),
        showGroups: this.showGroups(),
        showMaritalStatus: this.showMaritalStatus(),
        birthDate: this.birthDate(),
        gender: this.gender(),
        interests: this.interests(),
        maritalStatus: this.maritalStatus(),
        occupation: this.occupation(),
        contactPermission: this.contactPermission(),
        avatar: this.selectedFile(),
        removeAvatar: this.removeAvatar(),
      });
      this.revokeObjectUrl();
      this.selectedFile.set(null);
      this.removeAvatar.set(false);
      this.previewUrl.set(this.user()?.avatarUrl ?? '');
      this.notice.set('Tu configuración se ha guardado.');
    } catch (error) {
      this.error.set(
        error instanceof HttpErrorResponse &&
          typeof error.error === 'object' &&
          error.error !== null &&
          typeof (error.error as { message?: unknown }).message === 'string'
          ? (error.error as { message: string }).message
          : 'No se pudo guardar la configuración. Inténtalo de nuevo.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = '';
    }
  }
}
