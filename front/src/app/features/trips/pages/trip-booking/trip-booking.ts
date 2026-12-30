import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UiButton, UiDialog, UiCheckbox, UiInputText } from '../../../../shared/design-system';
import { TripPayment } from '../../components/trip-payment/trip-payment';
import { TripsService } from '../../data-access/trips.service';
import type {
  TripPaymentMethod,
  TripBookingPersonalData,
  TripBookingResult,
  TripInsurance,
  TripItem,
  TripRoomType,
} from '../../models/trip.model';

type PersonalField = keyof TripBookingPersonalData;

const PERSONAL_FIELDS: readonly PersonalField[] = [
  'fullName',
  'email',
  'phone',
  'documentId',
  'birthDate',
  'address',
  'city',
  'postalCode',
  'emergencyContactName',
  'emergencyContactPhone',
  'notes',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+()\d\s.-]{6,30}$/;

function emptyPersonalData(): TripBookingPersonalData {
  return {
    fullName: '',
    email: '',
    phone: '',
    documentId: '',
    birthDate: '',
    address: '',
    city: '',
    postalCode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    notes: '',
  };
}

@Component({
  selector: 'app-trip-booking',
  imports: [TripPayment, FormsModule, RouterLink, UiButton, UiDialog, UiCheckbox, UiInputText],
  templateUrl: './trip-booking.html',
  styleUrl: './trip-booking.scss',
})
export class TripBookingPage implements OnInit {
  readonly vm = inject(SinglesPlansFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly tripsApi = inject(TripsService);

  readonly tripId = signal('');
  readonly trip = signal<TripItem | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');

  readonly personalData = signal<TripBookingPersonalData>(emptyPersonalData());
  readonly touched = signal<Partial<Record<PersonalField, boolean>>>({});
  readonly checkout = signal<Exclude<TripPaymentMethod, 'form'> | null>(null);
  readonly paymentMethod = signal<TripPaymentMethod | null>(null);
  readonly payNow = computed(
    () => this.paymentMethod() !== null && this.paymentMethod() !== 'form',
  );
  readonly submitLabel = computed(() => {
    if (this.payNow()) return 'Confirmar reserva';
    return this.paymentMethod() === 'form' ? 'Enviar formulario' : 'Confirmar';
  });
  readonly formNotice =
    'Tu plaza quedará prerreservada. En menos de 48 horas nos pondremos en contacto contigo para darte las instrucciones de pago. La reserva solo se confirmará cuando realices el pago.';
  readonly chatPrompt = signal(false);
  readonly chatOptIn = signal(false);
  readonly acceptedTerms = signal(false);
  readonly termsTouched = signal(false);
  readonly submitting = signal(false);
  readonly submitError = signal('');
  readonly loginRequired = signal(false);
  readonly bookingResult = signal<TripBookingResult | null>(null);

  readonly birthDateMax = new Date().toISOString().slice(0, 10);
  readonly selectedInsuranceIds = signal<string[]>([]);
  readonly busStopIndex = signal<number | null>(null);
  readonly roomType = signal<TripRoomType | null>(null);
  readonly roomPreference = signal('');
  readonly roomTouched = signal(false);

  readonly heroImage = computed(() => this.trip()?.detailImageUrl || this.trip()?.imageUrl || '');
  readonly insurances = computed<TripInsurance[]>(() => {
    const trip = this.trip();
    if (trip?.insurances.length) return trip.insurances;
    return trip?.insurance ? [trip.insurance] : [];
  });
  readonly dateRange = computed(() => {
    const trip = this.trip();
    if (!trip) return '';
    const start = this.formatDate(trip.startsAt);
    const end = this.formatDate(trip.endsAt);
    return start && end ? `${start} - ${end}` : start || end;
  });
  readonly ageRangeLabel = computed(() => {
    const ageRange = this.trip()?.ageRange;
    return ageRange ? `${ageRange.min}–${ageRange.max} años` : 'Cualquier edad';
  });
  readonly selectedInsurances = computed<TripInsurance[]>(() => {
    const selected = new Set(this.selectedInsuranceIds());
    return this.insurances().filter((insurance) => selected.has(insurance.id));
  });
  readonly hasBus = computed(() => {
    const bus = this.trip()?.bus;
    return !!bus?.enabled && bus.stops.length > 0;
  });
  readonly selectedBusStop = computed(() => {
    if (!this.hasBus()) return null;
    const index = this.busStopIndex();
    const stops = this.trip()?.bus.stops ?? [];
    return index === null ? null : (stops[index] ?? null);
  });
  readonly roomingEnabled = computed(() => this.trip()?.rooming?.enabled === true);
  readonly singleRoom = computed(
    () => this.trip()?.rooming?.single ?? { supplement: 0, available: 0, remaining: 0 },
  );
  readonly sharedRoom = computed(
    () => this.trip()?.rooming?.shared ?? { supplement: 0, available: 0, remaining: 0 },
  );
  readonly singleRoomAvailable = computed(
    () => (this.singleRoom().remaining ?? this.singleRoom().available) > 0,
  );
  readonly sharedRoomAvailable = computed(
    () => (this.sharedRoom().remaining ?? this.sharedRoom().available) > 0,
  );
  readonly selectedRoomOption = computed(() => {
    const type = this.roomType();
    if (!this.roomingEnabled() || !type) return null;
    return type === 'single' ? this.singleRoom() : this.sharedRoom();
  });
  readonly roomTotal = computed(() => this.selectedRoomOption()?.supplement ?? 0);
  readonly roomTypeError = computed(() => {
    if (!this.roomingEnabled() || !this.roomTouched()) return '';
    if (!this.roomType()) return 'Selecciona el tipo de habitación.';
    if (this.roomType() === 'single' && !this.singleRoomAvailable())
      return 'La habitación individual no está disponible.';
    if (this.roomType() === 'shared' && !this.sharedRoomAvailable())
      return 'La habitación compartida no está disponible.';
    return '';
  });
  readonly roomPreferenceError = computed(() => {
    const value = this.roomPreference().trim();
    return value.length > 500
      ? 'La preferencia de habitación no puede superar los 500 caracteres.'
      : '';
  });
  readonly basePrice = computed(() => this.trip()?.price ?? 0);
  readonly insuranceTotal = computed(() =>
    this.selectedInsurances().reduce((total, insurance) => total + insurance.price, 0),
  );
  readonly busTotal = computed(() => this.selectedBusStop()?.price ?? 0);
  readonly totalPrice = computed(
    () => this.basePrice() + this.insuranceTotal() + this.busTotal() + this.roomTotal(),
  );
  readonly totalLabel = computed(() => this.formatPrice(this.totalPrice()));
  readonly basePriceLabel = computed(() => this.formatPrice(this.basePrice()));

  constructor() {
    effect(() => {
      const user = this.vm.user();
      if (!user) return;
      this.personalData.update((data) => ({
        ...data,
        fullName: data.fullName || user.name || '',
        email: data.email || user.email || '',
        birthDate: data.birthDate || this.toDateInput(user.birthDate),
        city: data.city || user.location || '',
      }));
    });
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('No se encontró el viaje.');
      this.loading.set(false);
      return;
    }
    this.tripId.set(id);
    await Promise.all([this.vm.ensureSession(), this.loadTrip(id)]);
    this.applyQuerySelection();
  }

  setField(field: PersonalField, value: string): void {
    this.personalData.update((data) => ({ ...data, [field]: value }));
    if (this.submitError()) this.submitError.set('');
  }

  markTouched(field: PersonalField): void {
    this.touched.update((touched) => ({ ...touched, [field]: true }));
  }

  fieldError(field: PersonalField): string {
    return this.touched()[field] ? this.validationMessage(field) : '';
  }

  setAcceptedTerms(value: boolean): void {
    this.acceptedTerms.set(value);
    this.termsTouched.set(true);
    if (value && this.submitError()) this.submitError.set('');
  }

  setRoomType(value: TripRoomType): void {
    this.roomType.set(value);
    this.roomTouched.set(true);
    if (this.submitError()) this.submitError.set('');
  }

  setRoomPreference(value: string): void {
    this.roomPreference.set(value);
    if (this.submitError()) this.submitError.set('');
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.checkout() || this.bookingResult()) return;

    this.markAllTouched();
    const paymentMethod = this.paymentMethod();
    if (!paymentMethod) {
      this.submitError.set('Elige una forma de pago para continuar.');
      document.getElementById('pay-now')?.focus();
      return;
    }
    if (this.roomingEnabled() && !this.roomType()) {
      this.roomTouched.set(true);
      this.submitError.set('Selecciona el tipo de habitación para continuar.');
      return;
    }
    if (this.roomTypeError() || this.roomPreferenceError()) {
      this.roomTouched.set(true);
      this.submitError.set('Revisa las opciones de habitación antes de confirmar tu inscripción.');
      return;
    }
    if (PERSONAL_FIELDS.some((field) => this.validationMessage(field)) || !this.acceptedTerms()) {
      this.submitError.set('Revisa los campos marcados antes de confirmar tu inscripción.');
      return;
    }

    if (!this.vm.user()) {
      this.loginRequired.set(true);
      this.submitError.set('');
      this.vm.openAuth('login');
      return;
    }

    this.loginRequired.set(false);
    this.submitError.set('');
    this.chatPrompt.set(true);
  }

  async continueBooking(): Promise<void> {
    const paymentMethod = this.paymentMethod();
    if (!paymentMethod || !this.chatPrompt()) return;
    this.chatPrompt.set(false);
    if (paymentMethod === 'form') {
      await this.saveBooking(paymentMethod);
    } else {
      this.checkout.set(paymentMethod);
    }
  }

  async confirmPayment(): Promise<void> {
    const method = this.checkout();
    if (method) await this.saveBooking(method);
  }

  private async saveBooking(paymentMethod: TripPaymentMethod): Promise<void> {
    const trip = this.trip();
    if (!trip || this.submitting() || this.bookingResult()) return;
    this.submitting.set(true);
    this.submitError.set('');

    try {
      const result = await firstValueFrom(
        this.tripsApi.book(trip._id, {
          offerId: this.route.snapshot.queryParamMap.get('oferta') ?? undefined,
          paymentMethod,
          personalData: this.normalizedPersonalData(),
          insuranceIds: this.selectedInsuranceIds(),
          busStopIndex: this.selectedBusStop() ? this.busStopIndex() : null,
          roomType: this.roomingEnabled() ? this.roomType() : null,
          roomPreference: this.roomingEnabled() ? this.roomPreference().trim() : '',
          chatOptIn: this.chatOptIn(),
          acceptedTerms: this.acceptedTerms(),
        }),
      );
      this.bookingResult.set(result);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.loginRequired.set(true);
        this.vm.openAuth('login');
      } else {
        this.submitError.set(
          error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
            ? error.error.message
            : 'No se pudo completar la inscripción. Inténtalo de nuevo.',
        );
      }
    } finally {
      this.checkout.set(null);
      this.submitting.set(false);
    }
  }

  formatPrice(price: number): string {
    const hasCents = Math.round(price * 100) % 100 !== 0;
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    }).format(price);
  }

  formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }

  private async loadTrip(id: string): Promise<void> {
    try {
      const trip = await firstValueFrom(this.tripsApi.getPublic(id));
      if (trip.operation === 'closed' || trip.operation === 'cancelled') {
        this.error.set('Esta salida no admite reservas.');
      } else if (trip.operation === 'waitlist' && !this.route.snapshot.queryParamMap.get('oferta')) {
        this.error.set('Acepta primero una plaza en la lista de espera de esta salida.');
      } else {
        this.trip.set(trip);
      }
    } catch (error) {
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 404
          ? 'No se encontró el viaje.'
          : 'No se pudo cargar el viaje. Inténtalo de nuevo más tarde.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  private applyQuerySelection(): void {
    const trip = this.trip();
    if (!trip) return;

    const availableInsuranceIds = new Set(this.insurances().map((insurance) => insurance.id));
    const requestedInsuranceIds =
      this.route.snapshot.queryParamMap.get('seguros')?.split(',') ?? [];
    this.selectedInsuranceIds.set([
      ...new Set(
        requestedInsuranceIds.map((id) => id.trim()).filter((id) => availableInsuranceIds.has(id)),
      ),
    ]);

    const busParam = this.route.snapshot.queryParamMap.get('autobus');
    if (busParam !== null && this.hasBus()) {
      const index = Number(busParam);
      if (Number.isInteger(index) && index >= 0 && index < trip.bus.stops.length) {
        this.busStopIndex.set(index);
      }
    }

    const roomParam = this.route.snapshot.queryParamMap.get('habitacion');
    if (this.roomingEnabled() && (roomParam === 'single' || roomParam === 'shared')) {
      const option = roomParam === 'single' ? this.singleRoom() : this.sharedRoom();
      if ((option.remaining ?? option.available) > 0) {
        this.setRoomType(roomParam);
      }
    }
  }

  private markAllTouched(): void {
    this.touched.set(
      Object.fromEntries(PERSONAL_FIELDS.map((field) => [field, true])) as Record<
        PersonalField,
        boolean
      >,
    );
    this.termsTouched.set(true);
  }

  private validationMessage(field: PersonalField): string {
    const value = this.personalData()[field].trim();
    switch (field) {
      case 'fullName':
        if (!value) return 'Escribe tu nombre completo.';
        if (value.length < 2) return 'El nombre debe tener al menos 2 caracteres.';
        return value.length > 120 ? 'El nombre no puede superar los 120 caracteres.' : '';
      case 'email':
        if (!value) return 'Escribe tu correo electrónico.';
        return EMAIL_PATTERN.test(value) ? '' : 'Introduce un correo electrónico válido.';
      case 'phone':
        if (!value) return 'Escribe tu teléfono.';
        return PHONE_PATTERN.test(value) ? '' : 'Introduce un teléfono válido.';
      case 'documentId':
        if (!value) return 'Escribe tu documento de identidad.';
        return value.length > 40 ? 'El documento no puede superar los 40 caracteres.' : '';
      case 'birthDate':
        if (!value) return 'Indica tu fecha de nacimiento.';
        if (Number.isNaN(new Date(`${value}T00:00:00`).getTime())) {
          return 'Introduce una fecha de nacimiento válida.';
        }
        if (this.ageFrom(value) < 18) return 'Debes tener al menos 18 años para inscribirte.';
        return this.ageFrom(value) > 120 ? 'Revisa tu fecha de nacimiento.' : '';
      case 'address':
        return value.length > 200 ? 'La dirección no puede superar los 200 caracteres.' : '';
      case 'city':
        return value.length > 120 ? 'La ciudad no puede superar los 120 caracteres.' : '';
      case 'postalCode':
        return value.length > 20 ? 'El código postal no puede superar los 20 caracteres.' : '';
      case 'emergencyContactName':
        return value.length > 120
          ? 'El nombre del contacto no puede superar los 120 caracteres.'
          : '';
      case 'emergencyContactPhone':
        if (!value) return '';
        return PHONE_PATTERN.test(value) ? '' : 'Introduce un teléfono de emergencia válido.';
      case 'notes':
        return value.length > 1000 ? 'Las notas no pueden superar los 1000 caracteres.' : '';
      default:
        return '';
    }
  }

  private normalizedPersonalData(): TripBookingPersonalData {
    const data = this.personalData();
    return {
      fullName: data.fullName.trim(),
      email: data.email.trim().toLocaleLowerCase('es'),
      phone: data.phone.trim(),
      documentId: data.documentId.trim(),
      birthDate: data.birthDate,
      address: data.address.trim(),
      city: data.city.trim(),
      postalCode: data.postalCode.trim(),
      emergencyContactName: data.emergencyContactName.trim(),
      emergencyContactPhone: data.emergencyContactPhone.trim(),
      notes: data.notes.trim(),
    };
  }

  private ageFrom(value: string): number {
    const birthDate = new Date(`${value}T00:00:00`);
    if (Number.isNaN(birthDate.getTime())) return -1;
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDelta = today.getMonth() - birthDate.getMonth();
    if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < birthDate.getDate())) {
      age -= 1;
    }
    return age;
  }

  private toDateInput(value?: string): string {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  }
}
