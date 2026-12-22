import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AdminService } from '../../../data-access/admin.service';
import type { AdminTrip } from '../../../models/admin-trip.model';
import { AdminTripCreateWizard } from './admin-trip-create';

const createdTrip: AdminTrip = {
  _id: 'trip-2',
  title: 'Ruta por los Pirineos',
  description: '<p>Una ruta inolvidable.</p>',
  category: 'Aventura',
  destination: 'Pirineos',
  startsAt: '2027-12-31T09:00:00.000Z',
  endsAt: '2028-01-02T18:00:00.000Z',
  days: 3,
  price: 240,
  capacity: 18,
  imageUrl: '',
  detailImageUrl: '',
  itinerary: [],
  moreInfo: { offers: '', includes: '', excludes: '' },
  hotel: {
    name: '',
    description: '',
    imageUrl: '',
    location: '',
    latitude: null,
    longitude: null,
    website: '',
  },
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
  createdAt: '2026-12-01T10:00:00.000Z',
};

describe('AdminTripCreateWizard', () => {
  function setup(trip: AdminTrip | null = null) {
    const createTrip = vi.fn(() => of(createdTrip));
    const updateTrip = vi.fn(() => of(createdTrip));
    TestBed.configureTestingModule({
      imports: [AdminTripCreateWizard],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip,
            updateTrip,
            listTrips: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([{ _id: 'cat-1', name: 'Aventura' }]),
            listTripSeasons: () => of([
              { _id: 'season-1', name: 'Invierno' },
              { _id: 'season-2', name: 'Verano' },
            ]),
            listTripInsurances: () => of([
              { _id: 'insurance-basic', name: 'Seguro básico', price: 15, coverage: ['Asistencia médica'] },
              { _id: 'insurance-plus', name: 'Seguro plus', price: 25, coverage: ['Equipaje'] },
            ]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(AdminTripCreateWizard);
    if (trip) fixture.componentRef.setInput('trip', trip);
    fixture.detectChanges();
    return { fixture, wizard: fixture.componentInstance, createTrip, updateTrip };
  }

  it('salta al precio y guarda desde ese paso sin perder otros días', async () => {
    const itinerary = ['Llegada', 'Excursión', 'Vuelta'].map((title) => ({
      title, description: '<p>Programa de ' + title + '</p>', imageUrl: '',
    }));
    const { fixture, wizard, updateTrip } = setup({ ...createdTrip, itinerary });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const steps = root.querySelectorAll<HTMLButtonElement>('.trip-wizard-progress button');
    expect(Array.from(steps).every((button) => !button.disabled)).toBe(true);
    steps[9].querySelector('span')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(wizard.currentStep().key).toBe('price');
    const save = () => Array.from(root.querySelectorAll('button')).find(
      (button) => button.textContent.trim() === 'Guardar cambios',
    );
    expect(save()).toBeUndefined();
    const price = root.querySelector<HTMLInputElement>('input[name="price"]')!;
    price.value = '275';
    price.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save()!.click();
    await fixture.whenStable();
    expect(updateTrip).toHaveBeenCalledWith(
      createdTrip._id, expect.objectContaining({ price: 275, itinerary }),
    );
    expect(updateTrip).toHaveBeenCalledTimes(1);
  });

  it('detecta cambios y reversiones y señala el primer paso inválido al guardar', () => {
    const { wizard, updateTrip } = setup(createdTrip);
    wizard.toggleInsurance('insurance-basic');
    expect(wizard.hasChanges()).toBe(true);
    wizard.toggleInsurance('insurance-basic');
    expect(wizard.hasChanges()).toBe(false);
    wizard.draft.title = '';
    wizard.goToStep(6);
    wizard.validateAndSave();
    expect(wizard.currentStep().key).toBe('info');
    expect(wizard.error()).toContain('nombre');
    expect(updateTrip).not.toHaveBeenCalled();
  });

  it('prepara otra salida vinculada sin heredar fechas ni confirmación operativa', () => {
    const { wizard } = setup();
    wizard.draft = { ...createdTrip, operation: 'confirmed' };
    wizard.createdTrip.set(createdTrip);
    wizard.addDeparture();
    expect(wizard.draft.linkedTripId).toBe(createdTrip._id);
    expect(wizard.draft.operation).toBeNull();
    expect(wizard.draft.startsAt).toBe('');
    expect(wizard.draft.endsAt).toBe('');
    expect(wizard.createdTrip()).toBeNull();
  });

  it('mantiene el avance secuencial al crear un viaje', () => {
    const { wizard } = setup();
    wizard.goToStep(9);
    expect(wizard.currentStepIndex()).toBe(0);
    expect(wizard.hasChanges()).toBe(false);
  });

  it('calculates the days and prefills each itinerary day from the dates', () => {
    const { wizard } = setup();
    wizard.draft.startsAt = '2027-12-31T09:00';
    wizard.draft.endsAt = '2028-01-02T18:00';

    wizard.onDatesChanged();

    expect(wizard.dayCount()).toBe(3);
    expect(wizard.draft.itinerary).toHaveLength(3);
    expect(wizard.draft.itinerary[0].title).toBe('Primer día, 31 de diciembre');
    expect(wizard.draft.itinerary[1].title).toBe('Segundo día, 1 de enero');
    expect(wizard.draft.itinerary[2].title).toBe('Tercer día, 2 de enero');
    expect(wizard.steps().map((step) => step.label)).toContain('Detalle del viaje');
    expect(wizard.steps().map((step) => step.label)).not.toContain('Día 3');
    expect(wizard.daySubsteps().map((step) => step.title)).toHaveLength(3);
    expect(wizard.daySubsteps()[2].title).toContain('2 de enero');
  });

  it('creates a trip with the full wizard data', async () => {
    const { fixture, wizard, createTrip } = setup();
    wizard.draft.title = 'Ruta por los Pirineos';
    wizard.draft.category = 'Aventura';
    wizard.draft.destination = 'Pirineos';
    wizard.draft.description = '<p>Una ruta inolvidable.</p>';
    wizard.draft.startsAt = '2027-12-31T09:00';
    wizard.draft.endsAt = '2028-01-02T18:00';
    wizard.draft.price = 240;
    wizard.draft.capacity = 18;
    wizard.onDatesChanged();
    wizard.draft.itinerary[0].description = '<p>Primera jornada.</p>';
    wizard.toggleInsurance('insurance-basic');
    wizard.toggleInsurance('insurance-plus');
    wizard.ageRangeEnabled.set(true);
    wizard.ageMinimum = 25;
    wizard.ageMaximum = 40;
    wizard.draft.moreInfo.offers = '<p>Paisajes únicos.</p>';
    wizard.currentStepIndex.set(wizard.steps().length - 1);
    wizard.maxStepReached.set(wizard.steps().length - 1);

    await fixture.whenStable();
    wizard.onSubmit();
    await fixture.whenStable();

    expect(createTrip).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Ruta por los Pirineos',
      category: 'Aventura',
      destination: 'Pirineos',
      days: 3,
      price: 240,
      capacity: 18,
      insurances: [
        expect.objectContaining({ id: 'insurance-basic' }),
        expect.objectContaining({ id: 'insurance-plus' }),
      ],
      ageRange: { min: 25, max: 40 },
    }));
    expect(wizard.createdTrip()?._id).toBe('trip-2');
  });

  it('shows the season select after the category and sends it with the trip', async () => {
    const { fixture, wizard, createTrip } = setup();
    await fixture.whenStable();
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const selectNames = Array.from(root.querySelectorAll<HTMLSelectElement>('select')).map(
      (select) => select.name,
    );
    expect(selectNames.indexOf('season')).toBe(selectNames.indexOf('category') + 1);
    expect(root.querySelector<HTMLSelectElement>('select[name="season"]')?.options.length).toBe(3);

    wizard.draft.title = 'Ruta por los Pirineos';
    wizard.draft.category = 'Aventura';
    wizard.draft.season = 'Invierno';
    wizard.draft.destination = 'Pirineos';
    wizard.draft.description = '<p>Una ruta inolvidable.</p>';
    wizard.draft.startsAt = '2027-12-31T09:00';
    wizard.draft.endsAt = '2028-01-02T18:00';
    wizard.onDatesChanged();
    wizard.currentStepIndex.set(wizard.steps().length - 1);
    wizard.maxStepReached.set(wizard.steps().length - 1);

    wizard.onSubmit();
    await fixture.whenStable();

    expect(createTrip).toHaveBeenCalledWith(expect.objectContaining({ season: 'Invierno' }));
  });

  it('requires a category before creating the trip', () => {
    const { wizard, createTrip } = setup();
    wizard.draft.title = 'Viaje sin categoría';
    wizard.draft.destination = 'Roma';
    wizard.draft.description = '<p>Descripción.</p>';
    wizard.draft.startsAt = '2027-03-01T10:00';
    wizard.draft.endsAt = '2027-03-03T10:00';
    wizard.onDatesChanged();

    wizard.onSubmit();

    expect(createTrip).not.toHaveBeenCalled();
    expect(wizard.error()).toContain('categoría');
  });

  it('blocks the wizard when the arrival date is before the departure date', () => {
    const { wizard, createTrip } = setup();
    wizard.draft.title = 'Viaje imposible';
    wizard.draft.category = 'Aventura';
    wizard.draft.destination = 'Roma';
    wizard.draft.description = '<p>Descripción.</p>';
    wizard.draft.startsAt = '2027-03-03T10:00';
    wizard.draft.endsAt = '2027-03-01T10:00';
    wizard.onDatesChanged();

    wizard.onSubmit();

    expect(createTrip).not.toHaveBeenCalled();
    expect(wizard.error()).toContain('posterior');
  });

  it('preloads an existing trip and updates it instead of creating a new one', async () => {
    const { fixture, wizard, createTrip, updateTrip } = setup({
      ...createdTrip,
      startsAt: '2027-12-31T09:00:00.000Z',
      endsAt: '2028-01-02T18:00:00.000Z',
      itinerary: [{ title: 'Día de llegada', description: '<p>Visita guiada.</p>', imageUrl: '' }],
      ageRange: { min: 25, max: 45 },
      insurances: [{ id: 'legacy-insurance', name: 'Seguro anterior', price: 12, coverage: ['Cobertura'] }],
      bus: { enabled: true, stops: [{ province: 'Madrid', locality: 'Madrid', location: 'Atocha', latitude: null, longitude: null, price: 10 }] },
    });

    expect(wizard.draft.title).toBe(createdTrip.title);
    expect(wizard.draft.itinerary[0].title).toBe('Día de llegada');
    expect(wizard.draft.bus.stops[0].locality).toBe('Madrid');
    expect(wizard.ageRangeEnabled()).toBe(true);
    expect(wizard.selectedInsurances()[0]).toMatchObject({ _id: 'legacy-insurance' });

    wizard.currentStepIndex.set(wizard.steps().length - 1);
    wizard.maxStepReached.set(wizard.steps().length - 1);
    await fixture.whenStable();
    wizard.onSubmit();
    await fixture.whenStable();

    expect(updateTrip).toHaveBeenCalledWith(createdTrip._id, expect.objectContaining({
      title: createdTrip.title,
      ageRange: { min: 25, max: 45 },
      bus: expect.objectContaining({ enabled: true }),
    }));
    expect(createTrip).not.toHaveBeenCalled();
  });
});
