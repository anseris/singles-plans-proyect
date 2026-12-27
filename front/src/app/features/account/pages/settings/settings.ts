import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { getProBillingOptions } from '../../../groups/models/group.model';
import { FormsModule } from '@angular/forms';
import { dayOptions, interestIcon, interestOptions, MAX_INTERESTS, periods } from '../../models/preference-options';
import { NotificationSettingsPanel } from '../../components/notification-settings/notification-settings';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService, type ContactPermission } from '../../../../core/auth/auth.service';
import { UiDialog, UiPassword } from '../../../../shared/design-system';
import { GroupsService } from '../../../groups/data-access/groups.service';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { AvatarsService } from '../../data-access/avatars.service';
import { SubscriptionsService } from '../../data-access/subscriptions.service';
import type { AvatarOption } from '../../models/avatar-option.model';
import type {
  OrganizerPlan,
  OrganizerSubscription,
  SubscriptionOverview,
} from '../../models/subscription.model';
import {
  GENDERS,
  LANGUAGES,
  MARITAL_STATUSES,
  OCCUPATIONS,
  TIMEZONES,
} from '../../models/profile-options';

type SettingsTab =
  | 'notifications'
  | 'profile'
  | 'personal'
  | 'security'
  | 'account'
  | 'social'
  | 'interests'
  | 'subscriptions'
  | 'payment-methods'
  | 'payments-made'
  | 'payments-received';
type AccountAction = 'delete' | 'deactivate';
const BILLING_TABS: ReadonlySet<SettingsTab> = new Set([
  'subscriptions',
  'payment-methods',
  'payments-made',
  'payments-received',
]);

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 2 * 1024 * 1024;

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
  imports: [FormsModule, UserAvatar, UiDialog, UiPassword, NotificationSettingsPanel],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly groupsApi = inject(GroupsService);
  private readonly avatarsApi = inject(AvatarsService);
  private readonly subscriptionsApi = inject(SubscriptionsService);
  private readonly router = inject(Router);
  private initializedFor = '';
  private objectUrl = '';

  readonly user = this.auth.user;
  readonly today = new Date().toISOString().slice(0, 10);
  readonly interestCatalog = signal<string[]>([]);
  readonly availabilityGroups = [
    { label: 'Días', options: dayOptions },
    { label: 'Franjas horarias', options: periods },
  ];
  readonly hasLegacyAvailability = computed(() =>
    this.availability().some((slot) => /^(mon|tue|wed|thu|fri|sat|sun)-/.test(slot)),
  );
  readonly availableInterests = computed(() => interestOptions(this.interestCatalog(), this.interests()));
  readonly interestIcon = interestIcon;
  readonly genderOptions = GENDERS;
  readonly maritalStatusOptions = MARITAL_STATUSES;
  readonly occupationOptions = OCCUPATIONS;
  readonly languageOptions = LANGUAGES;
  readonly timezoneOptions = TIMEZONES;
  readonly contactOptions = CONTACT_OPTIONS;

  readonly activeTab = signal<SettingsTab>('profile');
  readonly isOrganizer = computed(() => this.user()?.superusuario === true);
  readonly isBillingTab = computed(() => BILLING_TABS.has(this.activeTab()));
  readonly billingOverview = signal<SubscriptionOverview | null>(null);
  readonly billingLoading = signal(false);
  readonly billingError = signal('');
  readonly billingNotice = signal('');
  readonly billingActionBusy = signal(false);
  readonly cancelSubscriptionTarget = signal<OrganizerSubscription | null>(null);
  readonly changePlanTarget = signal<OrganizerSubscription | null>(null);
  readonly selectedPlan = signal<OrganizerPlan>('pro');
  readonly email = signal('');
  readonly language = signal('es');
  readonly timezone = signal('Europe/Madrid');
  readonly name = signal('');
  readonly location = signal('');
  readonly radiusKm = signal('');
  readonly aboutMe = signal('');
  readonly showGroups = signal(false);
  readonly showMaritalStatus = signal(false);
  readonly showSocialLinks = signal(false);
  readonly phone = signal('');
  readonly showPhone = signal(false);
  readonly showOccupation = signal(false);
  readonly showInterests = signal(true);
  readonly birthDate = signal('');
  readonly gender = signal('');
  readonly interests = signal<string[]>([]);
  readonly availability = signal<string[]>([]);
  readonly customInterestDraft = signal('');
  readonly maritalStatus = signal('');
  readonly occupation = signal('');
  readonly contactPermission = signal<ContactPermission>('organizadores');
  readonly facebookUrl = signal('');
  readonly instagramUrl = signal('');
  readonly twitterUrl = signal('');
  readonly linkedinUrl = signal('');
  readonly previewUrl = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly removeAvatar = signal(false);
  readonly avatarOptions = signal<AvatarOption[]>([]);
  readonly avatarOptionsLoading = signal(true);
  readonly avatarOptionsError = signal('');
  readonly selectedAvatarOptionId = signal('');
  readonly avatarDialogOpen = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');

  readonly passwordDialogOpen = signal(false);
  readonly currentPassword = signal('');
  readonly newPassword = signal('');
  readonly confirmPassword = signal('');
  readonly changingPassword = signal(false);
  readonly passwordError = signal('');
  readonly passwordNotice = signal('');

  readonly accountAction = signal<AccountAction | null>(null);
  readonly accountActionBusy = signal(false);
  readonly accountActionError = signal('');
  readonly reactivating = signal(false);
  readonly isDeactivated = computed(() => Boolean(this.user()?.deactivatedAt));
  readonly accountActionTitle = computed(() =>
    this.accountAction() === 'delete' ? 'Eliminar tu cuenta' : 'Desactivar tu cuenta',
  );

  readonly roleLabel = computed(() => (this.user()?.superusuario ? 'Organizador' : 'Miembro'));
  readonly canSave = computed(() => {
    const radius = this.radiusKm().trim();
    const radiusValue = radius ? Number(radius) : null;
    const radiusValid =
      radiusValue === null || (Number.isSafeInteger(radiusValue) && radiusValue >= 1 && radiusValue <= 500);
    return (
      this.name().trim().length > 0 &&
      this.name().trim().length <= 100 &&
      this.location().trim().length <= 120 &&
      radiusValid &&
      this.aboutMe().length <= 1000 &&
      this.contactPermission().length > 0 &&
      this.language().length > 0 &&
      this.timezone().length > 0 &&
      [this.facebookUrl(), this.instagramUrl(), this.twitterUrl(), this.linkedinUrl()].every(
        (url) => url.trim().length <= 300,
      ) &&
      !this.saving()
    );
  });
  readonly canChangePassword = computed(
    () =>
      this.currentPassword().length > 0 &&
      this.newPassword().length >= 8 &&
      this.newPassword().length <= 72 &&
      this.newPassword() === this.confirmPassword() &&
      this.newPassword() !== this.currentPassword() &&
      !this.changingPassword(),
  );

  constructor() {
    effect(() => {
      const current = this.user();
      if (!current) {
        this.initializedFor = '';
        return;
      }
      if (current.id === this.initializedFor) return;
      this.email.set(current.email);
      this.language.set(current.language ?? 'es');
      this.timezone.set(current.timezone ?? 'Europe/Madrid');
      this.name.set(current.name);
      this.location.set(current.location ?? '');
      this.radiusKm.set(current.radiusKm != null ? String(current.radiusKm) : '');
      this.aboutMe.set(current.aboutMe ?? '');
      this.showGroups.set(current.showGroups ?? false);
      this.showMaritalStatus.set(current.showMaritalStatus ?? false);
      this.showSocialLinks.set(current.showSocialLinks ?? false);
      this.phone.set(current.phone ?? '');
      this.showPhone.set(current.showPhone ?? false);
      this.showOccupation.set(current.showOccupation ?? false);
      this.showInterests.set(current.showInterests ?? true);
      this.birthDate.set(current.birthDate ?? '');
      this.gender.set(current.gender ?? '');
      this.interests.set(current.interests ?? []);
      this.availability.set(current.availability ?? []);
      this.maritalStatus.set(current.maritalStatus ?? '');
      this.occupation.set(current.occupation ?? '');
      this.contactPermission.set(current.contactPermission ?? 'organizadores');
      this.facebookUrl.set(current.facebookUrl ?? '');
      this.instagramUrl.set(current.instagramUrl ?? '');
      this.twitterUrl.set(current.twitterUrl ?? '');
      this.linkedinUrl.set(current.linkedinUrl ?? '');
      this.previewUrl.set(current.avatarUrl ?? '');
      this.syncSelectedAvatar();
      this.initializedFor = current.id;
    });
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.loadInterests(),
      this.loadAvatarOptions(),
      this.isOrganizer() ? this.loadBillingOverview() : Promise.resolve(),
    ]);
  }

  private async loadInterests(): Promise<void> {
    try {
      const interests = await firstValueFrom(this.groupsApi.allInterests());
      this.interestCatalog.set(interests.map((interest) => interest.name));
    } catch {
      this.error.set('No se ha podido cargar el catálogo de intereses.');
    }
  }

  async loadAvatarOptions(): Promise<void> {
    this.avatarOptionsLoading.set(true);
    this.avatarOptionsError.set('');
    try {
      this.avatarOptions.set(await firstValueFrom(this.avatarsApi.list()));
      this.syncSelectedAvatar();
    } catch {
      this.avatarOptionsError.set('No se pudieron cargar los avatares. Inténtalo de nuevo.');
    } finally {
      this.avatarOptionsLoading.set(false);
    }
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  selectTab(tab: SettingsTab): void {
    this.activeTab.set(tab);
  }

  async loadBillingOverview(): Promise<void> {
    if (!this.isOrganizer() || this.billingLoading()) return;
    this.billingLoading.set(true);
    this.billingError.set('');
    try {
      this.billingOverview.set(await firstValueFrom(this.subscriptionsApi.overview()));
    } catch (error) {
      this.billingError.set(
        this.readErrorMessage(error, 'No se pudieron cargar tus suscripciones y pagos.'),
      );
    } finally {
      this.billingLoading.set(false);
    }
  }

  openCancelSubscription(subscription: OrganizerSubscription): void {
    if (subscription.status !== 'active') return;
    this.billingError.set('');
    this.cancelSubscriptionTarget.set(subscription);
  }

  closeCancelSubscription(): void {
    if (!this.billingActionBusy()) this.cancelSubscriptionTarget.set(null);
  }

  async confirmCancelSubscription(): Promise<void> {
    const subscription = this.cancelSubscriptionTarget();
    if (!subscription || this.billingActionBusy()) return;
    this.billingActionBusy.set(true);
    this.billingError.set('');
    this.billingNotice.set('');
    try {
      const response = await firstValueFrom(this.subscriptionsApi.cancel(subscription.groupId));
      this.cancelSubscriptionTarget.set(null);
      this.billingNotice.set(response.message);
      await this.loadBillingOverview();
    } catch (error) {
      this.billingError.set(
        this.readErrorMessage(error, 'No se pudo programar la cancelación. Inténtalo de nuevo.'),
      );
    } finally {
      this.billingActionBusy.set(false);
    }
  }

  openChangePlan(subscription: OrganizerSubscription): void {
    this.billingError.set('');
    this.selectedPlan.set(subscription.plan === 'pro' ? 'standard' : 'pro');
    this.changePlanTarget.set(subscription);
  }

  closeChangePlan(): void {
    if (!this.billingActionBusy()) this.changePlanTarget.set(null);
  }

  async confirmChangePlan(): Promise<void> {
    const subscription = this.changePlanTarget();
    const plan = this.selectedPlan();
    if (!subscription || plan === subscription.plan || this.billingActionBusy()) return;
    this.billingActionBusy.set(true);
    this.billingError.set('');
    this.billingNotice.set('');
    try {
      const response = await firstValueFrom(
        this.subscriptionsApi.changePlan(subscription.groupId, plan),
      );
      this.changePlanTarget.set(null);
      this.billingNotice.set(response.message);
      await this.loadBillingOverview();
    } catch (error) {
      this.billingError.set(
        this.readErrorMessage(error, 'No se pudo cambiar el plan. Inténtalo de nuevo.'),
      );
    } finally {
      this.billingActionBusy.set(false);
    }
  }

  formatBillingDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  proOption(subscription: OrganizerSubscription) {
    const settings = this.billingOverview()?.planSettings;
    return settings && getProBillingOptions(settings).find(
      option => option.id === (subscription.proBillingPeriod ?? 'monthly'),
    );
  }

  formatBillingAmount(value: number): string {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
    }).format(value);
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

  toggleAvailability(slot: string): void {
    const current = this.availability();
    const legacy = current.some((item) => /^(mon|tue|wed|thu|fri|sat|sun)-/.test(item));
    const base = legacy ? [] : current;
    this.availability.set(
      base.includes(slot) ? base.filter((item) => item !== slot) : [...base, slot],
    );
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

  openPasswordDialog(): void {
    this.currentPassword.set('');
    this.newPassword.set('');
    this.confirmPassword.set('');
    this.passwordError.set('');
    this.passwordNotice.set('');
    this.passwordDialogOpen.set(true);
  }

  closePasswordDialog(): void {
    if (!this.changingPassword()) this.passwordDialogOpen.set(false);
  }

  async changePassword(): Promise<void> {
    if (!this.canChangePassword()) return;
    this.changingPassword.set(true);
    this.passwordError.set('');
    this.passwordNotice.set('');
    try {
      const response = await this.auth.changePassword(this.currentPassword(), this.newPassword());
      this.currentPassword.set('');
      this.newPassword.set('');
      this.confirmPassword.set('');
      this.passwordNotice.set(response.message);
    } catch (error) {
      this.passwordError.set(
        this.readErrorMessage(error, 'No se pudo cambiar la contraseña. Inténtalo de nuevo.'),
      );
    } finally {
      this.changingPassword.set(false);
    }
  }

  openAccountAction(action: AccountAction): void {
    this.accountActionError.set('');
    this.accountAction.set(action);
  }

  closeAccountAction(): void {
    if (!this.accountActionBusy()) this.accountAction.set(null);
  }

  async reactivateAccount(): Promise<void> {
    if (this.reactivating()) return;
    this.reactivating.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const response = await this.auth.reactivateAccount();
      this.notice.set(response.message);
    } catch (error) {
      this.error.set(
        this.readErrorMessage(error, 'No se pudo activar la cuenta. Inténtalo de nuevo.'),
      );
    } finally {
      this.reactivating.set(false);
    }
  }

  async confirmAccountAction(): Promise<void> {
    const action = this.accountAction();
    if (!action) return;
    this.accountActionBusy.set(true);
    this.accountActionError.set('');
    try {
      if (action === 'delete') {
        await this.auth.deleteAccount();
      } else {
        await this.auth.deactivateAccount();
      }
      this.accountAction.set(null);
      await this.router.navigate(['/eventos']);
    } catch (error) {
      this.accountActionError.set(
        this.readErrorMessage(
          error,
          action === 'delete'
            ? 'No se pudo eliminar la cuenta. Inténtalo de nuevo.'
            : 'No se pudo desactivar la cuenta. Inténtalo de nuevo.',
        ),
      );
    } finally {
      this.accountActionBusy.set(false);
    }
  }

  openAvatarDialog(): void {
    this.error.set('');
    this.avatarDialogOpen.set(true);
  }

  closeAvatarDialog(): void {
    this.avatarDialogOpen.set(false);
  }

  choosePhoto(): void {
    const input = document.getElementById('avatar-file') as HTMLInputElement | null;
    input?.click();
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
    this.selectedAvatarOptionId.set('');
    this.previewUrl.set(this.objectUrl);
    this.error.set('');
    this.avatarDialogOpen.set(false);
  }

  selectAvatar(option: AvatarOption): void {
    this.revokeObjectUrl();
    this.selectedFile.set(null);
    this.removeAvatar.set(false);
    this.selectedAvatarOptionId.set(option._id);
    this.previewUrl.set(option.imageUrl);
    this.error.set('');
    this.avatarDialogOpen.set(false);
    const input = document.getElementById('avatar-file') as HTMLInputElement | null;
    if (input) input.value = '';
  }

  removeImage(): void {
    this.revokeObjectUrl();
    this.selectedFile.set(null);
    this.removeAvatar.set(true);
    this.selectedAvatarOptionId.set('');
    this.previewUrl.set('');
    const input = document.getElementById('avatar-file') as HTMLInputElement | null;
    if (input) input.value = '';
  }

  async save(): Promise<void> {
    if (this.activeTab() === 'notifications') return;
    if (!this.canSave()) return;
    this.saving.set(true);
    this.error.set('');
    this.notice.set('');

    try {
      await this.auth.updateProfile({
        language: this.language(),
        timezone: this.timezone(),
        name: this.name().trim(),
        location: this.location().trim(),
        radiusKm: this.radiusKm().trim() ? Number(this.radiusKm()) : null,
        aboutMe: this.aboutMe().trim(),
        showGroups: this.showGroups(),
        showMaritalStatus: this.showMaritalStatus(),
        showSocialLinks: this.showSocialLinks(),
        phone: this.phone().trim(),
        showPhone: !!this.phone().trim() && this.showPhone(),
        showOccupation: this.showOccupation(),
        showInterests: this.showInterests(),
        birthDate: this.birthDate(),
        gender: this.gender(),
        interests: this.interests(),
        availability: this.availability(),
        maritalStatus: this.maritalStatus(),
        occupation: this.occupation(),
        contactPermission: this.contactPermission(),
        facebookUrl: this.facebookUrl().trim(),
        instagramUrl: this.instagramUrl().trim(),
        twitterUrl: this.twitterUrl().trim(),
        linkedinUrl: this.linkedinUrl().trim(),
        avatar: this.selectedFile(),
        avatarOptionId: this.selectedAvatarOptionId() || undefined,
        removeAvatar: this.removeAvatar(),
      });
      this.revokeObjectUrl();
      this.selectedFile.set(null);
      this.removeAvatar.set(false);
      this.previewUrl.set(this.user()?.avatarUrl ?? '');
      this.syncSelectedAvatar();
      this.availability.set(this.user()?.availability ?? []);
      this.radiusKm.set(this.user()?.radiusKm != null ? String(this.user()?.radiusKm) : '');
      this.notice.set('Tu configuración se ha guardado.');
    } catch (error) {
      this.error.set(
        this.readErrorMessage(error, 'No se pudo guardar la configuración. Inténtalo de nuevo.'),
      );
    } finally {
      this.saving.set(false);
    }
  }

  private readErrorMessage(error: unknown, fallback: string): string {
    return error instanceof HttpErrorResponse &&
      typeof error.error === 'object' &&
      error.error !== null &&
      typeof (error.error as { message?: unknown }).message === 'string'
      ? (error.error as { message: string }).message
      : fallback;
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = '';
    }
  }

  private syncSelectedAvatar(): void {
    const currentUrl = this.user()?.avatarUrl ?? '';
    const match = this.avatarOptions().find((option) => option.imageUrl === currentUrl);
    this.selectedAvatarOptionId.set(match?._id ?? '');
  }
}
