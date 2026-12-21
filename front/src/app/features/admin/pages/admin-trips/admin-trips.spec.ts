import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AdminService } from '../../data-access/admin.service';
import type { AdminTrip } from '../../models/admin-trip.model';
import { AdminTripsPage } from './admin-trips';

const sampleTrip: AdminTrip = {
  _id: 'trip-1',
  title: 'Escapada a Lisboa',
  description: 'Tres días en la ciudad.',
  category: 'Ciudades',
  destination: 'Lisboa',
  startsAt: '2027-02-01T10:00:00.000Z',
  endsAt: '2027-02-03T18:00:00.000Z',
  days: 3,
  price: 180,
  capacity: 20,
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

describe('AdminTripsPage', () => {
  it('renders the multi-step trip creation wizard without requiring a group', () => {
    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: vi.fn(() => of(sampleTrip)),
            updateTrip: vi.fn(() => of(sampleTrip)),
            listTrips: () => of([]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([{ _id: 'cat-1', name: 'Ciudades' }]),
            listTripInsurances: () => of([]),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTripsPage);
    fixture.componentRef.setInput('page', 'trip-create');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-admin-trip-create')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[name="groupId"]')).toBeNull();

    fixture.componentInstance.onTripCreated(sampleTrip);
    expect(fixture.componentInstance.notice()).toBe('Viaje «Escapada a Lisboa» añadido correctamente.');
  });

  it('loads added trips into the administration list', async () => {
    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: () => of(sampleTrip),
            listTrips: () => of([sampleTrip]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([]),
            listTripInsurances: () => of([]),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTripsPage);
    fixture.componentRef.setInput('page', 'trip-list');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Escapada a Lisboa');
    expect(fixture.nativeElement.textContent).toContain('Lisboa');
    expect(fixture.nativeElement.querySelector('[aria-label="Ver viaje Escapada a Lisboa"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Editar viaje Escapada a Lisboa"]')).not.toBeNull();
  });

  it('creates categories from the add-category view', async () => {
    const created = { _id: 'cat-2', name: 'Playas' };
    const createTripCategory = vi.fn(() => of(created));
    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: () => of(sampleTrip),
            listTrips: () => of([]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([]),
            listTripInsurances: () => of([]),
            createTripCategory,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTripsPage);
    fixture.componentRef.setInput('page', 'trip-category-create');
    fixture.detectChanges();
    await fixture.whenStable();

    fixture.componentInstance.categoryDraft = 'Playas';
    await fixture.componentInstance.createCategory();
    fixture.detectChanges();

    expect(createTripCategory).toHaveBeenCalledWith('Playas');
    expect(fixture.componentInstance.categories().map((category) => category.name)).toContain('Playas');
  });

  it('loads categories in their dedicated list view', async () => {
    const updateTripCategory = vi.fn(() => of({ _id: 'cat-1', name: 'Ciudades y pueblos' }));
    const deleteTripCategory = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: () => of(sampleTrip),
            listTrips: () => of([]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([{ _id: 'cat-1', name: 'Ciudades' }]),
            listTripInsurances: () => of([]),
            updateTripCategory,
            deleteTripCategory,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTripsPage);
    fixture.componentRef.setInput('page', 'trip-category-list');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Ciudades');
    expect(fixture.nativeElement.querySelector('[aria-label="Editar categoría Ciudades"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Eliminar categoría Ciudades"]')).not.toBeNull();

    fixture.componentInstance.startEditCategory({ _id: 'cat-1', name: 'Ciudades' });
    fixture.componentInstance.categoryEditDraft = 'Ciudades y pueblos';
    await fixture.componentInstance.saveCategory({ _id: 'cat-1', name: 'Ciudades' });
    expect(updateTripCategory).toHaveBeenCalledWith('cat-1', 'Ciudades y pueblos');
    expect(fixture.componentInstance.categories()[0].name).toBe('Ciudades y pueblos');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await fixture.componentInstance.deleteCategory({ _id: 'cat-1', name: 'Ciudades y pueblos' });
    expect(deleteTripCategory).toHaveBeenCalledWith('cat-1');
    expect(fixture.componentInstance.categories()).toHaveLength(0);
  });

  it('creates, lists, edits and deletes seasons of the year', async () => {
    const season = { _id: 'season-1', name: 'Primavera' };
    const createTripSeason = vi.fn(() => of(season));
    const updateTripSeason = vi.fn(() => of({ _id: 'season-1', name: 'Verano' }));
    const deleteTripSeason = vi.fn(() => of(undefined));

    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: () => of(sampleTrip),
            listTrips: () => of([]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([]),
            listTripSeasons: () => of([season]),
            listTripInsurances: () => of([]),
            createTripSeason,
            updateTripSeason,
            deleteTripSeason,
          },
        },
      ],
    });

    const createFixture = TestBed.createComponent(AdminTripsPage);
    createFixture.componentRef.setInput('page', 'trip-season-create');
    createFixture.detectChanges();
    createFixture.componentInstance.seasonDraft = 'Primavera';
    await createFixture.componentInstance.createSeason();
    expect(createTripSeason).toHaveBeenCalledWith('Primavera');
    expect(createFixture.componentInstance.seasons().map((item) => item.name)).toContain('Primavera');

    const listFixture = TestBed.createComponent(AdminTripsPage);
    listFixture.componentRef.setInput('page', 'trip-season-list');
    listFixture.detectChanges();
    await listFixture.whenStable();
    listFixture.detectChanges();
    expect(listFixture.nativeElement.textContent).toContain('Primavera');
    expect(listFixture.nativeElement.querySelector('[aria-label="Editar época Primavera"]')).not.toBeNull();

    const page = listFixture.componentInstance;
    page.startEditSeason(season);
    page.seasonEditDraft = 'Verano';
    await page.saveSeason(season);
    expect(updateTripSeason).toHaveBeenCalledWith('season-1', 'Verano');
    expect(page.seasons()[0].name).toBe('Verano');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await page.deleteSeason({ _id: 'season-1', name: 'Verano' });
    expect(deleteTripSeason).toHaveBeenCalledWith('season-1');
    expect(page.seasons()).toHaveLength(0);
  });

  it('creates, views, edits and deletes insurance plans', async () => {
    const insurance = {
      _id: 'insurance-1',
      name: 'Asistencia',
      coverage: ['Asistencia médica'],
      price: 19.5,
    };
    const createTripInsurance = vi.fn(() => of(insurance));
    const updateTripInsurance = vi.fn(() => of({ ...insurance, name: 'Asistencia Plus' }));
    const deleteTripInsurance = vi.fn(() => of(undefined));

    TestBed.configureTestingModule({
      imports: [AdminTripsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: {
            createTrip: () => of(sampleTrip),
            listTrips: () => of([]),
            listTripConversions: () => of([]),
            deleteTrip: () => of(undefined),
            listTripCategories: () => of([]),
            listTripInsurances: () => of([]),
            createTripInsurance,
            updateTripInsurance,
            deleteTripInsurance,
          },
        },
      ],
    });

    const createFixture = TestBed.createComponent(AdminTripsPage);
    createFixture.componentRef.setInput('page', 'trip-insurance-create');
    createFixture.detectChanges();
    const createPage = createFixture.componentInstance;
    createPage.insuranceNameDraft = 'Asistencia';
    createPage.insuranceCoverageDraft = 'Asistencia médica\nEquipaje';
    createPage.insurancePriceDraft = 19.5;
    await createPage.saveInsurance();

    expect(createTripInsurance).toHaveBeenCalledWith({
      name: 'Asistencia',
      coverage: ['<p>Asistencia médica</p>', '<p>Equipaje</p>'],
      price: 19.5,
    });
    createPage.insuranceNameDraft = 'Cobertura extensa';
    createPage.insuranceCoverageDraft = Array.from({ length: 21 }, (_, index) => `<p>Bloque ${index + 1}</p>`).join('');
    await createPage.saveInsurance();
    expect(createTripInsurance).toHaveBeenCalledTimes(1);
    expect(createPage.error()).toContain('máximo de 20');

    const listFixture = TestBed.createComponent(AdminTripsPage);
    listFixture.componentRef.setInput('page', 'trip-insurance-list');
    listFixture.detectChanges();
    await listFixture.whenStable();
    listFixture.detectChanges();
    const listPage = listFixture.componentInstance;
    listPage.showInsuranceDetails(insurance);
    expect(listPage.insuranceDetails()).toEqual(insurance);
    listPage.startEditInsurance(insurance);
    listPage.insuranceNameDraft = 'Asistencia Plus';
    await listPage.saveInsurance();
    expect(updateTripInsurance).toHaveBeenCalledWith('insurance-1', {
      name: 'Asistencia Plus',
      coverage: ['<p>Asistencia médica</p>'],
      price: 19.5,
    });

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await listPage.deleteInsurance({ ...insurance, name: 'Asistencia Plus' });
    expect(deleteTripInsurance).toHaveBeenCalledWith('insurance-1');
    expect(listPage.insurances()).toHaveLength(0);
  });
});
