import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RichText } from '../../../../../shared/components/rich-text/rich-text';
import { RichTextEditor } from '../../../../../shared/components/rich-text-editor/rich-text-editor';
import { UiButton, UiInputText } from '../../../../../shared/design-system';
import { richTextToPlainText } from '../../../../../shared/utils/rich-text';
import { PhotonPlaceAutocompleteDirective } from '../../../../events/directives/photon-place-autocomplete.directive';
import type { PhotonPlaceSuggestion } from '../../../../events/models/photon.types';
import { AdminService } from '../../../data-access/admin.service';
import type {
  AdminTrip,
  DepartureOption,
  AdminTripBusStop,
  AdminTripCategory,
  AdminTripHotel,
  AdminTripInsurancePlan,
  AdminTripItineraryDay,
  AdminTripSeason,
  CreateAdminTripInput,
} from '../../../models/admin-trip.model';
import { SPANISH_PROVINCES } from '../../../models/trip-options';

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const DAY_ORDINALS = [
  'Primer',
  'Segundo',
  'Tercer',
  'Cuarto',
  'Quinto',
  'Sexto',
  'Séptimo',
  'Octavo',
  'Noveno',
  'Décimo',
];

const MAX_TRIP_DAYS = 60;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_SIDE = 1600;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface TripWizardStep {
  key: string;
  label: string;
}

// Compara los campos del formulario sin serializar las imágenes en cada pulsación.
function sameFields(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && sameFields(Reflect.get(a, key), Reflect.get(b, key)),
    )
  );
}

function emptyItineraryDay(title = ''): AdminTripItineraryDay {
  return { title, description: '', imageUrl: '' };
}

function emptyHotel(): AdminTripHotel {
  return {
    name: '',
    description: '',
    imageUrl: '',
    location: '',
    latitude: null,
    longitude: null,
    website: '',
  };
}

function emptyBusStop(): AdminTripBusStop {
  return {
    province: '',
    locality: '',
    location: '',
    latitude: null,
    longitude: null,
    price: 0,
  };
}

function emptyTrip(): CreateAdminTripInput {
  return {
    publication: 'published', operation: null, modality: '', origin: '',
    title: '',
    description: '',
    category: '',
    season: '',
    destination: '',
    interests: [],
    startsAt: '',
    endsAt: '',
    days: 0,
    price: 0,
    capacity: 1,
    imageUrl: '',
    detailImageUrl: '',
    itinerary: [emptyItineraryDay()],
    moreInfo: { offers: '', includes: '', excludes: '' },
    hotel: emptyHotel(),
    insurances: [],
    ageRange: null,
    cancellationPolicy: '',
    bus: { enabled: false, stops: [] },
    rooming: {
      enabled: false,
      single: { supplement: 0, available: 0 },
      shared: { supplement: 0, available: 0 },
    },
    coordinator: false,
    coordinatorContact: { name: '', phone: '', email: '' },
  };
}

function tripDayCount(startsAt: string, endsAt: string): number {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (
    !startsAt ||
    !endsAt ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime())
  ) {
    return 0;
  }
  if (end < start) return 0;
  const startDay = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endDay = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.min(MAX_TRIP_DAYS, Math.round((endDay - startDay) / 86_400_000) + 1);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('No se pudo leer la imagen.'));
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('La imagen no es válida.'));
    image.src = source;
  });
}

/** Reduce las fotos grandes antes de enviarlas para no saturar la petición. */
async function optimizeImage(file: File): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined') return dataUrl;

  const image = await loadImage(dataUrl);
  const needsResize = image.width > MAX_IMAGE_SIDE || image.height > MAX_IMAGE_SIDE;
  if (!needsResize && file.size <= 500 * 1024) return dataUrl;

  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.84);
}

@Component({
  selector: 'app-admin-trip-create',
  imports: [
    DecimalPipe,
    FormsModule,
    RouterLink,
    RichText,
    RichTextEditor,
    UiButton,
    UiInputText,
    PhotonPlaceAutocompleteDirective,
  ],
  templateUrl: './admin-trip-create.html',
  styleUrl: './admin-trip-create.scss',
})
export class AdminTripCreateWizard {
  private readonly adminApi = inject(AdminService);

  readonly created = output<AdminTrip>();
  readonly updated = output<AdminTrip>();
  readonly trip = input<AdminTrip | null>(null);
  readonly departures = input<DepartureOption[]>([]);
  readonly linked = computed(() => this.departures().filter(item =>
    !!item.seriesId && item.seriesId === this.trip()?.seriesId));

  draft = emptyTrip();
  busStopDraft = emptyBusStop();
  ageMinimum = 18;
  ageMaximum = 100;
  interestsText = '';

  readonly provinces = SPANISH_PROVINCES;
  readonly categories = signal<AdminTripCategory[]>([]);
  readonly categoriesLoading = signal(false);
  readonly categoriesError = signal('');
  readonly seasons = signal<AdminTripSeason[]>([]);
  readonly seasonsLoading = signal(false);
  readonly seasonsError = signal('');
  readonly insuranceOptions = signal<AdminTripInsurancePlan[]>([]);
  readonly insuranceLoading = signal(false);
  readonly insuranceError = signal('');
  readonly selectedInsuranceIds = signal<string[]>([]);
  readonly ageRangeEnabled = signal(false);
  readonly dayCount = signal(0);
  readonly error = signal('');
  readonly submitting = signal(false);
  readonly pendingImages = signal(0);
  readonly createdTrip = signal<AdminTrip | null>(null);

  readonly steps = computed<TripWizardStep[]>(() => [
    { key: 'info', label: 'Información' },
    { key: 'details', label: 'Detalle del viaje' },
    { key: 'age-range', label: 'Rango de edad' },
    { key: 'more', label: 'Más información' },
    { key: 'hotel', label: 'Hotel' },
    { key: 'insurance', label: 'Seguros' },
    { key: 'cancellation', label: 'Cancelación' },
    { key: 'bus', label: 'Autobús' },
    { key: 'extras', label: 'Extras' },
    { key: 'price', label: 'Precio, plazas y habitación' },
    { key: 'preview', label: 'Vista previa' },
  ]);

  readonly currentStepIndex = signal(0);
  readonly maxStepReached = signal(0);
  readonly currentDayIndex = signal(0);
  readonly currentStep = computed(
    () => this.steps()[Math.min(this.currentStepIndex(), this.steps().length - 1)],
  );
  readonly selectedInsurances = computed(() => {
    const selectedIds = new Set(this.selectedInsuranceIds());
    const options = this.insuranceOptions().filter((option) => selectedIds.has(option._id));
    const optionIds = new Set(options.map((option) => option._id));
    const existing = (this.trip()?.insurances ?? [])
      .filter((insurance) => selectedIds.has(insurance.id) && !optionIds.has(insurance.id))
      .map((insurance) => ({
        _id: insurance.id,
        name: insurance.name,
        price: insurance.price,
        coverage: insurance.coverage,
      }));
    return [...options, ...existing];
  });
  readonly daySubsteps = computed(() =>
    Array.from({ length: this.dayCount() }, (_, index) => ({
      index,
      title: this.draft.itinerary[index]?.title || `Día ${index + 1}`,
    })),
  );

  private autoDayTitles: string[] = ['Día 1'];
  private initialState?: ReturnType<AdminTripCreateWizard['editState']>;

  private editState() {
    return {
      draft: this.draft,
      insuranceIds: [...this.selectedInsuranceIds()].sort(),
      ages: this.ageRangeEnabled() ? [this.ageMinimum, this.ageMaximum] : null,
      interests: this.interestsText.trim(),
    };
  }

  hasChanges(): boolean {
    return !!this.initialState && !sameFields(this.initialState, this.editState());
  }

  ngOnInit(): void {
    const trip = this.trip();
    if (trip) {
      this.draft = {
        ...emptyTrip(),
        ...trip,
        startsAt: this.toLocalDateTime(trip.startsAt),
        endsAt: this.toLocalDateTime(trip.endsAt),
        itinerary: trip.itinerary.map((day) => ({ ...day })),
        moreInfo: { ...trip.moreInfo },
        hotel: { ...emptyHotel(), ...trip.hotel },
        insurances: trip.insurances.map((insurance) => ({ ...insurance })),
        bus: { enabled: trip.bus.enabled, stops: trip.bus.stops.map((stop) => ({ ...stop })) },
        rooming: {
          enabled: trip.rooming?.enabled ?? false,
          single: {
            supplement: trip.rooming?.single?.supplement ?? 0,
            available: trip.rooming?.single?.available ?? 0,
          },
          shared: {
            supplement: trip.rooming?.shared?.supplement ?? 0,
            available: trip.rooming?.shared?.available ?? 0,
          },
        },
        coordinatorContact: { name: '', phone: '', email: '', ...trip.coordinatorContact },
      };
      this.selectedInsuranceIds.set(trip.insurances.map((insurance) => insurance.id));
      this.ageRangeEnabled.set(Boolean(trip.ageRange));
      this.ageMinimum = trip.ageRange?.min ?? 18;
      this.ageMaximum = trip.ageRange?.max ?? 100;
      this.interestsText = (trip.interests ?? []).join(', ');
    }
    this.onDatesChanged();
    if (trip) {
      this.maxStepReached.set(this.steps().length - 1);
      this.initialState = structuredClone(this.editState());
    }
    void this.loadCategories();
    void this.loadSeasons();
    void this.loadInsuranceOptions();
  }

  private async loadCategories(): Promise<void> {
    this.categoriesLoading.set(true);
    this.categoriesError.set('');
    try {
      this.categories.set(await firstValueFrom(this.adminApi.listTripCategories()));
    } catch (error) {
      this.categoriesError.set(this.errorMessage(error, 'No se pudieron cargar las categorías.'));
    } finally {
      this.categoriesLoading.set(false);
    }
  }

  private async loadSeasons(): Promise<void> {
    this.seasonsLoading.set(true);
    this.seasonsError.set('');
    try {
      this.seasons.set(await firstValueFrom(this.adminApi.listTripSeasons()));
    } catch (error) {
      this.seasonsError.set(this.errorMessage(error, 'No se pudieron cargar las épocas del año.'));
    } finally {
      this.seasonsLoading.set(false);
    }
  }

  private async loadInsuranceOptions(): Promise<void> {
    this.insuranceLoading.set(true);
    this.insuranceError.set('');
    try {
      this.insuranceOptions.set(await firstValueFrom(this.adminApi.listTripInsurances()));
    } catch (error) {
      this.insuranceError.set(
        this.errorMessage(error, 'No se pudieron cargar los seguros disponibles.'),
      );
    } finally {
      this.insuranceLoading.set(false);
    }
  }

  onDatesChanged(): void {
    const count = tripDayCount(this.draft.startsAt, this.draft.endsAt);
    this.dayCount.set(count);
    if (!count && (this.trip() || this.draft.linkedTripId)) return;
    this.syncItinerary();
    this.currentDayIndex.update((index) => Math.min(index, Math.max(0, count - 1)));
  }

  goToStep(index: number): void {
    if (index < 0 || index >= this.steps().length || index > this.maxStepReached()) return;
    this.error.set('');
    this.currentStepIndex.set(index);
  }

  previousStep(): void {
    if (this.currentStep()?.key === 'details' && this.currentDayIndex() > 0) {
      this.currentDayIndex.update((index) => index - 1);
      this.error.set('');
      return;
    }
    if (this.currentStepIndex() === 0) return;
    this.error.set('');
    this.currentStepIndex.update((index) => index - 1);
  }

  selectDay(index: number): void {
    if (index < 0 || index >= this.dayCount()) return;
    this.currentDayIndex.set(index);
    this.error.set('');
  }

  nextStep(): void {
    const step = this.currentStep();
    if (!step || !this.validateStep(step)) return;
    if (step.key === 'details' && this.currentDayIndex() < this.dayCount() - 1) {
      this.currentDayIndex.update((index) => index + 1);
      this.error.set('');
      return;
    }
    const next = Math.min(this.currentStepIndex() + 1, this.steps().length - 1);
    this.currentStepIndex.set(next);
    this.maxStepReached.update((reached) => Math.max(reached, next));
    this.error.set('');
  }

  onSubmit(): void {
    if (this.createdTrip() || this.submitting()) return;
    if (this.currentStepIndex() < this.steps().length - 1) {
      this.nextStep();
      return;
    }
    this.validateAndSave();
  }

  validateAndSave(): void {
    if (this.createdTrip() || this.submitting() || this.pendingImages()) return;
    const steps = this.steps();
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (!this.validateStep(step)) {
        this.currentStepIndex.set(index);
        return;
      }
    }

    void this.save();
  }

  onCardImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    void this.applyImage(file, (url) => {
      this.draft.imageUrl = url;
    });
  }

  onDetailImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    void this.applyImage(file, (url) => {
      this.draft.detailImageUrl = url;
    });
  }

  onDayImageSelected(event: Event, dayIndex: number): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    void this.applyImage(file, (url) => {
      const day = this.draft.itinerary[dayIndex];
      if (day) day.imageUrl = url;
    });
  }

  onHotelImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    void this.applyImage(file, (url) => {
      this.draft.hotel.imageUrl = url;
    });
  }

  removeCardImage(): void {
    this.draft.imageUrl = '';
  }

  removeDetailImage(): void {
    this.draft.detailImageUrl = '';
  }

  removeDayImage(dayIndex: number): void {
    const day = this.draft.itinerary[dayIndex];
    if (day) day.imageUrl = '';
  }

  removeHotelImage(): void {
    this.draft.hotel.imageUrl = '';
  }

  setHotelLocation(value: string): void {
    this.draft.hotel.location = value;
    this.draft.hotel.latitude = null;
    this.draft.hotel.longitude = null;
  }

  setHotelPlace(place: PhotonPlaceSuggestion): void {
    this.draft.hotel.location = place.address || place.name;
    this.draft.hotel.latitude = place.latitude;
    this.draft.hotel.longitude = place.longitude;
  }

  setBusLocation(value: string): void {
    this.busStopDraft.location = value;
    this.busStopDraft.latitude = null;
    this.busStopDraft.longitude = null;
  }

  setBusPlace(place: PhotonPlaceSuggestion): void {
    this.busStopDraft.location = place.address || place.name;
    this.busStopDraft.latitude = place.latitude;
    this.busStopDraft.longitude = place.longitude;
  }

  setBusEnabled(enabled: boolean): void {
    this.draft.bus.enabled = enabled;
    if (!enabled) this.draft.bus.stops = [];
  }

  addBusStop(): void {
    const stop = this.busStopDraft;
    if (!stop.province.trim() || !stop.locality.trim() || !stop.location.trim()) {
      this.error.set('Indica la provincia, la localidad y la localización de la parada.');
      return;
    }
    if (!Number.isFinite(Number(stop.price)) || Number(stop.price) < 0) {
      this.error.set('El precio de la parada debe ser un número igual o mayor que cero.');
      return;
    }
    this.draft.bus.stops = [
      ...this.draft.bus.stops,
      {
        ...stop,
        province: stop.province.trim(),
        locality: stop.locality.trim(),
        location: stop.location.trim(),
        price: Number(stop.price),
      },
    ];
    this.busStopDraft = emptyBusStop();
    this.error.set('');
  }

  removeBusStop(index: number): void {
    this.draft.bus.stops = this.draft.bus.stops.filter((_, stopIndex) => stopIndex !== index);
  }

  toggleInsurance(id: string): void {
    this.selectedInsuranceIds.update((ids) =>
      ids.includes(id) ? ids.filter((selectedId) => selectedId !== id) : [...ids, id],
    );
  }

  setAgeRangeEnabled(enabled: boolean): void {
    this.ageRangeEnabled.set(enabled);
  }

  addDeparture(): void {
    const saved = this.createdTrip();
    if (!saved || this.trip()) return;
    this.draft = { ...this.draft, linkedTripId: saved._id, startsAt: '', endsAt: '', operation: null };
    this.createdTrip.set(null);
    this.currentStepIndex.set(0);
    this.maxStepReached.set(0);
    this.currentDayIndex.set(0);
    this.dayCount.set(0);
    this.error.set('');
  }

  startAnotherTrip(): void {
    this.draft = emptyTrip();
    this.interestsText = '';
    this.busStopDraft = emptyBusStop();
    this.selectedInsuranceIds.set([]);
    this.ageRangeEnabled.set(false);
    this.ageMinimum = 18;
    this.ageMaximum = 100;
    this.dayCount.set(0);
    this.currentDayIndex.set(0);
    this.autoDayTitles = ['Día 1'];
    this.syncItinerary();
    this.createdTrip.set(null);
    this.currentStepIndex.set(0);
    this.maxStepReached.set(0);
    this.error.set('');
  }

  formatDate(value: string): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  }

  formatDateRange(): string {
    const start = this.formatDate(this.draft.startsAt);
    const end = this.formatDate(this.draft.endsAt);
    if (!start && !end) return 'Fechas pendientes';
    if (!start) return `Hasta el ${end}`;
    if (!end) return `Desde el ${start}`;
    return `${start} – ${end}`;
  }

  private syncItinerary(): void {
    const count = Math.max(1, this.dayCount());
    const existing = this.draft.itinerary;
    const autoTitles = Array.from({ length: count }, (_, index) => this.dayTitle(index));
    this.draft.itinerary = Array.from({ length: count }, (_, index) => {
      const current = existing[index];
      const previousAuto = this.autoDayTitles[index];
      const keepCustom = !!current?.title.trim() && current.title !== previousAuto;
      return {
        title: keepCustom ? current.title : autoTitles[index],
        description: current?.description ?? '',
        imageUrl: current?.imageUrl ?? '',
      };
    });
    this.autoDayTitles = autoTitles;
    this.draft.days = this.dayCount();
  }

  private dayTitle(index: number): string {
    const start = new Date(this.draft.startsAt);
    if (!this.draft.startsAt || !Number.isFinite(start.getTime())) return `Día ${index + 1}`;
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const ordinal = DAY_ORDINALS[index] ?? `${index + 1}º`;
    return `${ordinal} día, ${date.getDate()} de ${MONTHS[date.getMonth()]}`;
  }

  private validateStep(step: TripWizardStep): boolean {
    if (step.key === 'details' && this.dayCount() < 1) {
      this.error.set('Revisa las fechas en Información para calcular los días del viaje.');
      return false;
    }

    if (step.key === 'info') {
      if (!this.draft.title.trim()) {
        this.error.set('Escribe el nombre del viaje.');
        return false;
      }
      if (!this.draft.category.trim()) {
        this.error.set(
          this.categoriesError()
            ? 'No se pudieron cargar las categorías. Recarga la página o inténtalo de nuevo.'
            : this.categories().length > 0
              ? 'Selecciona una categoría para el viaje.'
              : 'Añade primero una categoría desde Gestión de viajes → Categorías → Añadir categoría.',
        );
        return false;
      }
      if (!this.draft.destination.trim()) {
        this.error.set('Indica el destino del viaje.');
        return false;
      }
      if (!richTextToPlainText(this.draft.description)) {
        this.error.set('Añade una descripción del viaje.');
        return false;
      }
      const start = new Date(this.draft.startsAt);
      const end = new Date(this.draft.endsAt);
      if (
        !this.draft.startsAt ||
        !this.draft.endsAt ||
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime())
      ) {
        this.error.set('Indica la fecha y hora de salida y de llegada.');
        return false;
      }
      if (end <= start) {
        this.error.set('La fecha de llegada debe ser posterior a la fecha de salida.');
        return false;
      }
      if (this.dayCount() < 1) {
        this.error.set('Revisa las fechas para calcular los días del viaje.');
        return false;
      }
    }

    if (step.key === 'price') {
      if (!Number.isFinite(Number(this.draft.price)) || Number(this.draft.price) < 0) {
        this.error.set('El precio debe ser un número igual o mayor que cero.');
        return false;
      }
      if (!Number.isInteger(Number(this.draft.capacity)) || Number(this.draft.capacity) < 1) {
        this.error.set('Indica al menos una plaza disponible.');
        return false;
      }
      if (this.draft.rooming?.enabled) {
        const single = this.draft.rooming.single;
        const shared = this.draft.rooming.shared;
        if (
          !Number.isFinite(Number(single.supplement)) ||
          !Number.isFinite(Number(shared.supplement)) ||
          Number(single.supplement) < 0 ||
          Number(shared.supplement) < 0 ||
          Number(single.supplement) > 100_000 ||
          Number(shared.supplement) > 100_000 ||
          !Number.isInteger(Number(single.available)) ||
          !Number.isInteger(Number(shared.available)) ||
          Number(single.available) < 0 ||
          Number(shared.available) < 0 ||
          Number(single.available) > 10_000 ||
          Number(shared.available) > 10_000 ||
          (Number(single.available) === 0 && Number(shared.available) === 0)
        ) {
          this.error.set('Revisa los suplementos y plazas disponibles de las habitaciones.');
          return false;
        }
      }
    }

    if (step.key === 'age-range' && this.ageRangeEnabled()) {
      const minimum = Number(this.ageMinimum);
      const maximum = Number(this.ageMaximum);
      if (
        !Number.isInteger(minimum) ||
        !Number.isInteger(maximum) ||
        minimum < 18 ||
        maximum > 100 ||
        minimum > maximum
      ) {
        this.error.set('Indica un rango de edad válido entre 18 y 100 años.');
        return false;
      }
    }

    if (step.key === 'bus' && this.draft.bus.enabled && this.draft.bus.stops.length === 0) {
      this.error.set('Añade al menos una parada de autobús o desactiva la opción.');
      return false;
    }

    return true;
  }

  private async save(): Promise<void> {
    if (this.trip() && this.trip()?.operation !== 'cancelled' && this.draft.operation === 'cancelled' &&
        !window.confirm('¿Cancelar esta salida y todas sus reservas y prerreservas? Se retirará la lista de espera. No se harán reembolsos automáticos.')) return;
    this.submitting.set(true);
    this.error.set('');
    try {
      const currentTrip = this.trip();
      const savedTrip = currentTrip
        ? await firstValueFrom(this.adminApi.updateTrip(currentTrip._id, this.toPayload()))
        : await firstValueFrom(this.adminApi.createTrip(this.toPayload()));
      this.createdTrip.set(savedTrip);
      if (currentTrip) this.updated.emit(savedTrip);
      else this.created.emit(savedTrip);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private toPayload(): CreateAdminTripInput {
    return {
      ...this.draft,
      title: this.draft.title.trim(),
      category: this.draft.category.trim(),
      season: this.draft.season?.trim() ?? '',
      destination: this.draft.destination.trim(),
      interests: this.parseInterests(this.interestsText),
      startsAt: new Date(this.draft.startsAt).toISOString(),
      endsAt: new Date(this.draft.endsAt).toISOString(),
      days: Math.max(1, this.dayCount()),
      price: Number(this.draft.price),
      capacity: Number(this.draft.capacity),
      itinerary: this.draft.itinerary.map((day) => ({
        title: day.title.trim(),
        description: day.description,
        imageUrl: day.imageUrl,
      })),
      hotel: {
        ...this.draft.hotel,
        name: this.draft.hotel.name.trim(),
        location: this.draft.hotel.location.trim(),
        website: this.draft.hotel.website.trim(),
      },
      insurances: this.selectedInsurances().map((insurance) => ({
        id: insurance._id,
        name: insurance.name,
        price: insurance.price,
        coverage: [...insurance.coverage],
      })),
      ageRange: this.ageRangeEnabled()
        ? { min: Number(this.ageMinimum), max: Number(this.ageMaximum) }
        : null,
      coordinatorContact: this.draft.coordinator
        ? {
            name: (this.draft.coordinatorContact?.name ?? '').trim(),
            phone: (this.draft.coordinatorContact?.phone ?? '').trim(),
            email: (this.draft.coordinatorContact?.email ?? '').trim(),
          }
        : { name: '', phone: '', email: '' },
      rooming: {
        enabled: this.draft.rooming?.enabled === true,
        single: {
          supplement: Number(this.draft.rooming?.single?.supplement) || 0,
          available: Math.max(0, Math.trunc(Number(this.draft.rooming?.single?.available) || 0)),
        },
        shared: {
          supplement: Number(this.draft.rooming?.shared?.supplement) || 0,
          available: Math.max(0, Math.trunc(Number(this.draft.rooming?.shared?.available) || 0)),
        },
      },
      bus: {
        enabled: this.draft.bus.enabled,
        stops: this.draft.bus.enabled
          ? this.draft.bus.stops.map((stop) => ({
              ...stop,
              province: stop.province.trim(),
              locality: stop.locality.trim(),
              location: stop.location.trim(),
              price: Number(stop.price),
            }))
          : [],
      },
    };
  }

  private toLocalDateTime(value: string): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 16);
  }

  private async applyImage(file: File | undefined, assign: (url: string) => void): Promise<void> {
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      this.error.set('Selecciona una imagen JPG, PNG o WebP de máximo 6 MB.');
      return;
    }
    this.pendingImages.update((count) => count + 1);
    try {
      assign(await optimizeImage(file));
      this.error.set('');
    } catch {
      this.error.set('No se pudo procesar la imagen seleccionada.');
    } finally {
      this.pendingImages.update((count) => count - 1);
    }
  }

  private parseInterests(value: string): string[] {
    return [...new Set(value.split(',').map((item) => item.trim()).filter((item) => item.length > 0 && item.length <= 40))].slice(0, 20);
  }

  private errorMessage(error: unknown, fallback = 'No se pudo añadir el viaje.'): string {
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string') {
      return error.error.message;
    }
    return fallback;
  }
}
