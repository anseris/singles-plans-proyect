import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AuthService, type AppUser } from '../../../../core/auth/auth.service';
import { GroupsService } from '../../../groups/data-access/groups.service';
import { AvatarsService } from '../../data-access/avatars.service';
import { SubscriptionsService } from '../../data-access/subscriptions.service';
import type {
  OrganizerSubscription,
  SubscriptionOverview,
} from '../../models/subscription.model';
import { interestIcon } from '../../models/preference-options';
import { SettingsPage } from './settings';

describe('SettingsPage', () => {
  const user = signal<AppUser | null>(null);
  let createInterest: ReturnType<typeof vi.fn>;
  let reactivateAccount: ReturnType<typeof vi.fn>;
  let updateProfile: ReturnType<typeof vi.fn>;
  let loadSubscriptions: ReturnType<typeof vi.fn>;
  let cancelSubscription: ReturnType<typeof vi.fn>;
  let changeSubscriptionPlan: ReturnType<typeof vi.fn>;
  const subscription: OrganizerSubscription = {
    groupId: 'group-1',
    groupName: 'Senderismo Madrid',
    plan: 'standard',
    planLabel: 'Estándar',
    status: 'active',
    billingCycle: 'event',
    price: 4.99,
    freeEvents: 3,
    eventsCount: 5,
    startedAt: '2026-02-01T12:00:00.000Z',
    cancelAt: null,
  };
  const overviewResponse: SubscriptionOverview = {
    subscriptions: [subscription],
    planSettings: {
      standardPrice: 4.99,
      standardFreeEvents: 3,
      proMonthlyPrice: 19.99,
      proSemiannualMonthlyPrice: 15.99,
      proAnnualMonthlyPrice: 12.99,
    },
    paymentMethods: [
      {
        id: 'card-1',
        brand: 'Visa',
        last4: '4242',
        holder: 'Ana García',
        expiry: '12/29',
        isDefault: true,
        simulated: true,
      },
    ],
    paymentsMade: [
      {
        id: 'payment-1',
        date: '2026-02-01T12:00:00.000Z',
        concept: 'Plan Estándar',
        amount: 4.99,
        status: 'paid',
        groupName: 'Senderismo Madrid',
      },
    ],
    paymentsReceived: [
      {
        id: 'payment-2',
        date: '2026-02-02T12:00:00.000Z',
        concept: 'Reserva de evento',
        amount: 20,
        status: 'received',
        groupName: 'Senderismo Madrid',
      },
    ],
  };

  beforeEach(async () => {
    user.set({
      id: 'user-1',
      name: 'Ana García',
      email: 'ana@example.com',
      role: 'user',
      superusuario: true,
      location: 'Madrid',
      aboutMe: 'Me encantan los planes al aire libre.',
      showGroups: true,
      showMaritalStatus: false,
      birthDate: '1995-06-15',
      gender: 'mujer',
      interests: ['Viajes'],
      maritalStatus: 'soltero',
      occupation: 'tecnologia',
      contactPermission: 'miembros-grupos',
    });
    createInterest = vi.fn();
    reactivateAccount = vi.fn();
    updateProfile = vi.fn().mockResolvedValue(undefined);
    loadSubscriptions = vi.fn().mockReturnValue(of(overviewResponse));
    cancelSubscription = vi.fn().mockReturnValue(
      of({
        message: 'La cancelación se ha programado para el último día del mes.',
        cancelAt: '2026-02-28T23:59:59.999Z',
      }),
    );
    changeSubscriptionPlan = vi.fn().mockReturnValue(
      of({ message: 'El plan se ha cambiado correctamente.', plan: 'pro' }),
    );

    await TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [
        { provide: AuthService, useValue: { user, reactivateAccount, updateProfile } },
        {
          provide: GroupsService,
          useValue: {
            allInterests: () => of([
              { _id: 'interest-1', name: 'Senderismo' },
              { _id: 'interest-2', name: 'Cine' },
            ]),
            createInterest,
          },
        },
        {
          provide: AvatarsService,
          useValue: {
            list: () =>
              of([
                {
                  _id: 'avatar-1',
                  name: 'Exploradora',
                  imageUrl: '/uploads/avatar-options/default-1.svg',
                  key: 'default-1',
                },
                {
                  _id: 'avatar-2',
                  name: 'Aventurero',
                  imageUrl: '/uploads/avatar-options/default-2.svg',
                  key: 'default-2',
                },
              ]),
          },
        },
        {
          provide: SubscriptionsService,
          useValue: {
            overview: loadSubscriptions,
            cancel: cancelSubscription,
            changePlan: changeSubscriptionPlan,
          },
        },
      ],
    }).compileComponents();
  });

  it('muestra el rol Organizador y sus pestañas financieras', () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();

    expect(fixture.componentInstance.roleLabel()).toBe('Organizador');
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Perfil');
    expect(text).toContain('Información Personal');
    expect(text).toContain('Seguridad');
    expect(text).toContain('Gestión de cuentas');
    expect(text).toContain('Redes sociales');
    expect(text).toContain('Intereses');
    expect(text).toContain('Suscripciones de organizador');
    expect(text).toContain('Métodos de pago');
    expect(text).toContain('Pagos realizados');
    expect(text).toContain('Pagos recibidos');
    expect(text).not.toContain('Mi nombre de usuario');
  });

  it('muestra Miembro cuando no es superusuario', () => {
    user.set({ ...user()!, superusuario: false });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();

    expect(fixture.componentInstance.roleLabel()).toBe('Miembro');
    expect(fixture.nativeElement.textContent).not.toContain('Suscripciones de organizador');
  });

  it('permite programar la cancelación y muestra la confirmación del servidor', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.selectTab('subscriptions');
    page.openCancelSubscription(subscription);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('se cancelará el último día de este mes');
    expect(fixture.nativeElement.textContent).toContain('se eliminarán el grupo y todos sus eventos');

    await page.confirmCancelSubscription();
    fixture.detectChanges();

    expect(cancelSubscription).toHaveBeenCalledWith('group-1');
    expect(loadSubscriptions).toHaveBeenCalledTimes(2);
    expect(page.billingNotice()).toContain('La cancelación se ha programado');
  });

  it('muestra la cuota y el total anual con céntimos antes de cambiar a Pro', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.selectTab('subscriptions');
    await fixture.whenStable();
    page.openChangePlan({ ...subscription, proBillingPeriod: 'annual' });
    fixture.detectChanges();
    const text = fixture.nativeElement.querySelector('.group-plan-card.selected').textContent;
    expect(text).toContain('12,99');
    expect(text).toContain('155,88');
    expect(text).toContain('Anual');
    expect(changeSubscriptionPlan).not.toHaveBeenCalled();
  });

  it('permite cambiar el plan y refresca las suscripciones', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.selectTab('subscriptions');
    page.openChangePlan(subscription);
    fixture.detectChanges();
    expect(page.selectedPlan()).toBe('pro');
    expect(fixture.nativeElement.querySelectorAll('.group-plan-card')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.group-plan-card.selected .plan-name')?.textContent)
      .toContain('Pro');

    await page.confirmChangePlan();

    expect(changeSubscriptionPlan).toHaveBeenCalledWith('group-1', 'pro');
    expect(loadSubscriptions).toHaveBeenCalledTimes(2);
    expect(page.billingNotice()).toBe('El plan se ha cambiado correctamente.');
  });

  it('muestra datos simulados en las pestañas de pagos sin el botón de guardar', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    await vi.waitFor(() => expect(page.billingLoading()).toBe(false));
    fixture.detectChanges();

    page.selectTab('payment-methods');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Visa terminada en 4242');
    expect(fixture.nativeElement.textContent).toContain('Simulado');
    expect(fixture.nativeElement.textContent).not.toContain('Guardar cambios');

    page.selectTab('payments-made');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Plan Estándar');
    expect(fixture.nativeElement.textContent).toContain('4,99');

    page.selectTab('payments-received');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Reserva de evento');
    expect(fixture.nativeElement.textContent).toContain('+20,00');
    expect(fixture.nativeElement.textContent).not.toContain('Guardar cambios');
  });

  it('incluye Nadie y usa Solo organizadores cuando falta una preferencia guardada', async () => {
    user.set({ ...user()!, contactPermission: undefined });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;

    expect(page.contactPermission()).toBe('organizadores');
    expect(page.contactOptions.map((option) => option.label)).toContain('Nadie');

    page.selectTab('security');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('#settings-contact') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toContain('nadie');
    expect(select.value).toBe('organizadores');
  });

  it('carga el catálogo de intereses desde la BBDD', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.interestCatalog()).toEqual(['Senderismo', 'Cine']);
    expect(fixture.componentInstance.availableInterests()).toEqual(['Senderismo', 'Cine', 'Viajes']);
    fixture.componentInstance.selectTab('interests');
    fixture.detectChanges();
    const tags = Array.from(
      fixture.nativeElement.querySelectorAll('.interest-tag') as NodeListOf<HTMLElement>,
    );
    expect(tags.map((element) => element.textContent?.trim())).toEqual([
      'Senderismo',
      'Cine',
      'Viajes',
    ]);
    expect(tags.map((element) => element.querySelector('i')?.className)).toEqual([
      'pi pi-mountain',
      'pi pi-film',
      'pi pi-compass',
    ]);
  });

  it('asigna un icono representativo a cada interés del catálogo', () => {
    expect(interestIcon('Viajes')).toBe('pi-compass');
    expect(interestIcon('Cine')).toBe('pi-film');
    expect(interestIcon('Música')).toBe('pi-music');
    expect(interestIcon('Senderismo')).toBe('pi-mountain');
    expect(interestIcon('Gastronomía')).toBe('pi-utensils');
    expect(interestIcon('Fotografía')).toBe('pi-camera');
    expect(interestIcon('Deporte')).toBe('pi-trophy');
    expect(interestIcon('Lectura')).toBe('pi-book');
    expect(interestIcon('Arte')).toBe('pi-palette');
    expect(interestIcon('Tecnología')).toBe('pi-laptop');
    expect(interestIcon('Mascotas')).toBe('pi-paw');
    expect(interestIcon('Cocina')).toBe('pi-chef-hat');
    expect(interestIcon('Padel')).toBe('pi-sparkles');
  });

  it('guarda el radio y los cambios de varias pestañas juntos y permite quitar el límite', async () => {
    user.set({ ...user()!, radiusKm: 15 });
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();
    const input = (id: string, value: string) => {
      const field = root.querySelector<HTMLInputElement>('#settings-' + id)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const submit = () => root.querySelector<HTMLButtonElement>('.settings-submit')!;
    expect(root.querySelector<HTMLInputElement>('#settings-radius')!.value).toBe('15');
    input('radius', '1.5');
    expect(submit().disabled).toBe(true);
    input('radius', '45');
    input('location', 'Sevilla');
    input('about', 'Me gusta el cine');
    page.selectTab('personal');
    fixture.detectChanges();
    await fixture.whenStable();
    page.toggleAvailability('morning');
    page.selectTab('security');
    fixture.detectChanges();
    await fixture.whenStable();
    root.querySelector<HTMLInputElement>('[name="showGroups"]')!.click();
    page.selectTab('social');
    fixture.detectChanges();
    await fixture.whenStable();
    input('instagram', 'https://instagram.com/ejemplo');
    submit().click();
    await fixture.whenStable();
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({
      radiusKm: 45, location: 'Sevilla', aboutMe: 'Me gusta el cine', showGroups: false,
      availability: ['morning'], instagramUrl: 'https://instagram.com/ejemplo',
    }));
    page.selectTab('profile');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root.querySelector<HTMLInputElement>('#settings-radius')!.value).toBe('45');
    input('radius', '');
    submit().click();
    await fixture.whenStable();
    expect(updateProfile).toHaveBeenLastCalledWith(expect.objectContaining({
      radiusKm: null, availability: ['morning'], location: 'Sevilla',
    }));
  });

  it('actualiza los requisitos al cambiar la contraseña y evita reutilizar la actual', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.componentInstance.openPasswordDialog();
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const type = (id: string, value: string) => {
      const field = root.querySelector<HTMLInputElement>('#' + id)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return root.querySelectorAll('#change-password-checks .met').length;
    };
    const submit = root.querySelector<HTMLButtonElement>('dialog .settings-submit')!;
    type('current-password', 'Anterior1');
    expect(type('new-password', 'abcdefgh')).toBe(1);
    expect(type('new-password', 'Ñbcdefgh')).toBe(2);
    expect(type('new-password', 'Ñbcdefg1')).toBe(3);
    expect(submit.disabled).toBe(true);
    expect(type('confirm-password', 'Ñbcdefg1')).toBe(4);
    expect(submit.disabled).toBe(false);
    type('current-password', 'Ñbcdefg1');
    expect(submit.disabled).toBe(true);
    expect(root.querySelector('dialog')?.textContent).toContain('distinta de la actual');
    expect(type('confirm-password', '')).toBe(3);
  });

  it('solo permite mostrar el teléfono cuando se ha introducido y lo oculta al borrarlo', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    page.selectTab('security');
    fixture.detectChanges();
    await fixture.whenStable();
    const toggle = () => fixture.nativeElement.querySelector('[name="showPhone"]');
    expect(toggle()).toBeNull();
    page.phone.set('600 000 000');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(toggle().checked).toBe(false);
    toggle().click();
    await page.save();
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ phone: '600 000 000', showPhone: true }));
    page.phone.set('');
    fixture.detectChanges();
    expect(toggle()).toBeNull();
    await page.save();
    expect(updateProfile).toHaveBeenLastCalledWith(expect.objectContaining({ phone: '', showPhone: false }));
  });

  it('muestra y permite editar la disponibilidad en Información personal', async () => {
    user.set({ ...user()!, availability: ['morning', 'weekends'] });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.componentInstance.selectTab('personal');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;

    expect(page.availability()).toEqual(['morning', 'weekends']);

    page.toggleAvailability('morning');
    expect(page.availability()).toEqual(['weekends']);
    page.toggleAvailability('any-day');
    expect(page.availability()).toEqual(['weekends', 'any-day']);
  });

  it('carga los valores guardados y permite alternar intereses', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;

    expect(page.name()).toBe('Ana García');
    expect(page.aboutMe()).toContain('planes al aire libre');
    expect(page.interests()).toEqual(['Viajes']);

    page.toggleInterest('Cine');
    expect(page.interests()).toEqual(['Viajes', 'Cine']);
    page.toggleInterest('Cine');
    expect(page.interests()).toEqual(['Viajes']);
  });

  it('añade un interés personalizado solo a los intereses del usuario', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    page.customInterestDraft.set('  Padel  ');
    page.addCustomInterest();

    expect(page.interests()).toEqual(['Viajes', 'Padel']);
    expect(page.availableInterests()).toContain('Padel');
    expect(page.interestCatalog()).toEqual(['Senderismo', 'Cine']);
    expect(createInterest).not.toHaveBeenCalled();
  });

  it('abre desde la foto de perfil la opción de subir una imagen o elegir un avatar', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;

    const trigger = fixture.nativeElement.querySelector('.avatar-edit') as HTMLButtonElement;
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    trigger.click();
    fixture.detectChanges();

    expect(page.avatarDialogOpen()).toBe(true);
    const dialog = fixture.nativeElement.querySelector('.avatar-dialog') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Subir una foto');
    expect(dialog.textContent).toContain('O elige un avatar');
    expect(dialog.querySelector('.avatar-upload-action')).toBeTruthy();
    expect(dialog.querySelectorAll('.avatar-option')).toHaveLength(2);
  });

  it('marca el avatar actual del catálogo y permite elegir otro', async () => {
    user.set({ ...user()!, avatarUrl: '/uploads/avatar-options/default-1.svg' });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;

    expect(page.avatarOptions()).toHaveLength(2);
    expect(page.selectedAvatarOptionId()).toBe('avatar-1');

    page.openAvatarDialog();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.avatar-option.selected')?.textContent,
    ).toContain('Exploradora');

    page.selectAvatar(page.avatarOptions()[1]);
    fixture.detectChanges();

    expect(page.avatarDialogOpen()).toBe(false);
    expect(page.selectedAvatarOptionId()).toBe('avatar-2');
    expect(page.previewUrl()).toBe('/uploads/avatar-options/default-2.svg');

    page.openAvatarDialog();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.avatar-option.selected')?.textContent,
    ).toContain('Aventurero');
    page.closeAvatarDialog();
    fixture.detectChanges();

    await page.save();

    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ avatarOptionId: 'avatar-2', avatar: null }),
    );
    expect(page.notice()).toBe('Tu configuración se ha guardado.');
  });

  it('incluye los tooltips de privacidad en la pestaña Seguridad', () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    fixture.componentInstance.selectTab('security');
    fixture.detectChanges();

    const tooltips = Array.from(
      fixture.nativeElement.querySelectorAll('.info-icon') as NodeListOf<HTMLElement>,
    ).map((element) => element.dataset['tooltip']);
    expect(tooltips).toContain('Todos los usuarios podrán ver tus grupos');
    expect(tooltips).toContain('Todos los usuarios podrán ver tu estado civil');
    expect(tooltips).toContain('Todos los usuarios podrán ver tus redes sociales');
    expect(tooltips).toContain('Todos los usuarios podrán ver tu profesión');
    expect(tooltips).toContain('Todos los usuarios podrán ver tus intereses');
  });

  it('explica la visibilidad de la edad en un tooltip junto a la fecha de nacimiento', () => {
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    fixture.componentInstance.selectTab('personal');
    fixture.detectChanges();

    const icon = fixture.nativeElement.querySelector(
      '.info-icon[data-tooltip="La edad solo es visible para administración."]',
    ) as HTMLElement | null;
    expect(icon).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('La edad solo es visible');
  });

  it('muestra Activar cuenta cuando la cuenta está desactivada', async () => {
    user.set({ ...user()!, deactivatedAt: '2026-01-01T00:00:00.000Z' });
    reactivateAccount.mockResolvedValue({
      message: 'Tu cuenta se ha activado de nuevo. Ya eres visible para el resto de usuarios.',
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    fixture.componentInstance.selectTab('account');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Tu cuenta está desactivada');
    expect(text).not.toContain('Desactivar cuenta');

    const button = fixture.nativeElement.querySelector(
      '.account-button.activate',
    ) as HTMLButtonElement;
    expect(button.textContent).toContain('Activar cuenta');

    button.click();
    await fixture.whenStable();

    expect(reactivateAccount).toHaveBeenCalledTimes(1);
  });
});
