import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { of } from 'rxjs';
import type { EventItem } from '../../models/event.model';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { TripItem } from '../../../trips/models/trip.model';
import { EventsPage } from './events-page';

registerLocaleData(localeEs, 'es-ES');

function event(): EventItem {
  return {
    _id: 'event-1',
    title: 'Quedada en Madrid',
    description: 'Un plan para compartir.',
    type: 'event',
    location: 'Madrid',
    startsAt: new Date(Date.now() + 86400000).toISOString(),
    endsAt: new Date(Date.now() + 90000000).toISOString(),
    price: 0,
    capacity: 10,
    imageUrl: '',
    status: 'published',
  };
}

describe('EventsPage', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [provideRouter([]), { provide: TripsService, useValue: { bookingFor: () => undefined } }],
    }).compileComponents();
  });

  it('actualiza destinos, tipos y rangos mientras se elige la época', () => {
    const fixture = TestBed.createComponent(EventsPage);
    const page = fixture.componentInstance;
    const trips = [
      { ...event(), destination: 'Lisboa', season: 'Invierno', category: 'Escapadas', price: 250, days: 3 },
      { ...event(), destination: 'Menorca', season: 'Verano', category: 'Nacional', price: 600, days: 7, coordinator: true },
    ];
    fixture.componentRef.setInput('trips', trips);
    fixture.componentRef.setInput('filteredTrips', trips);
    page.setTripDraft('season', 'Invierno');
    expect(page.tripDestinations()).toEqual(['Lisboa']);
    expect(page.tripCategories()).toEqual(['Escapadas']);
    expect(page.tripSeasons()).toEqual(['Invierno', 'Verano']);
    expect(page.tripRanges().map(r => r.range)).toEqual([{ min: 250, max: 250 }, { min: 3, max: 3 }]);
    expect(page.tripFeatures().coordinator).toBe(false);
    expect(page.visibleTrips()).toHaveLength(2);
    page.setTripDraft('destination', 'Lisboa');
    page.setTripDraft('season', '');
    expect(page.tripSeasons()).toEqual(['Invierno']);
    page.clearTripFilters();
    expect(page.tripDestinations()).toEqual(['Lisboa', 'Menorca']);
    page.setTripDraft('onlyCoordinator', true);
    expect(page.tripDestinations()).toEqual(['Menorca']);
    page.applyTripFilters();
    expect(page.visibleTrips()).toEqual([trips[1]]);
  });

  it('ajusta los rangos al catálogo y elimina límites obsoletos al renovarlo', () => {
    const fixture = TestBed.createComponent(EventsPage);
    const page = fixture.componentInstance;
    expect(page.tripRanges()).toEqual([]);
    const trips = [
      { price: 99.95, days: 3, ageRange: { min: 32, max: 48 } },
      { price: 241.5, days: 8, ageRange: { min: 25, max: 55 } },
      { price: 150, days: 4, ageRange: null },
      { price: 120, days: 7, ageRange: null },
    ];
    fixture.componentRef.setInput('trips', trips);
    expect(page.tripRanges().map(({ min, max }) => [min, max])).toEqual([
      [25, 55], [99.95, 241.5], [3, 8],
    ]);
    page.setTripRangeBound('age', 'min', 40);
    page.setTripRangeBound('price', 'max', 130.5);
    page.setTripRangeBound('days', 'min', 6);
    expect(page.draftTripFilterCount()).toBe(3);
    page.setTripRangeBound('price', 'max', 241.5);
    expect(page.draftTripFilterCount()).toBe(2);
    page.applyTripFilters();
    fixture.componentRef.setInput('trips', [trips[2]]);
    expect(page.activeTripFilterCount()).toBe(0);
    expect(page.tripRanges().map(({ min, max }) => [min, max])).toEqual([
      [150, 150], [4, 4],
    ]);
  });

  it('muestra el contador de guardados y abre las opciones de compartir', () => {
    const fixture = TestBed.createComponent(EventsPage);
    const plan = event();
    fixture.componentRef.setInput('activeSection', 'events');
    fixture.componentRef.setInput('myGroups', []);
    fixture.componentRef.setInput('allGroups', []);
    fixture.componentRef.setInput('authenticated', true);
    fixture.componentRef.setInput('events', [plan]);
    fixture.componentRef.setInput('filteredEvents', [plan]);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('searchTerm', '');
    fixture.componentRef.setInput('adminView', false);
    fixture.componentRef.setInput('favoriteEvents', []);
    fixture.componentRef.setInput('upcomingPlans', [plan]);
    fixture.componentRef.setInput('myJoinedEventsCount', 1);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-card-large')).not.toBeNull();

    const next = fixture.nativeElement.querySelector('.personal-highlights a') as HTMLAnchorElement;
    expect(next.pathname).toBe('/eventos/detalles/event-1');
    const selectView = vi.fn();
    const scrollToPlans = vi.fn();
    fixture.componentInstance.eventListViewSelected.subscribe(selectView);
    fixture.componentInstance.plansRequested.subscribe(scrollToPlans);
    const summary = fixture.nativeElement.querySelector('.plan-summary') as HTMLElement;
    const favorites = summary.querySelector('.pi-heart-fill')?.closest('button');
    expect(favorites?.textContent).toContain('Favoritos');
    expect(favorites?.disabled).toBe(true);
    const tabs = () => fixture.nativeElement.querySelectorAll('.event-view-tabs [role="tab"]');
    expect(tabs()).toHaveLength(1);
    expect(tabs()[0].textContent).toContain('Eventos que asistiré');
    fixture.componentRef.setInput('myJoinedEventsCount', 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-view-tabs')).toBeNull();
    expect(fixture.nativeElement.querySelector('.all-events-link')).not.toBeNull();
    fixture.componentRef.setInput('favoriteEvents', [plan]);
    fixture.componentRef.setInput('waitingEventsCount', 1);
    fixture.detectChanges();
    expect(tabs()).toHaveLength(2);
    favorites?.click();
    expect(selectView).toHaveBeenCalledWith('saved');
    expect(scrollToPlans).toHaveBeenCalledOnce();

    const savedTab = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.event-view-tabs [role="tab"]',
      ) as NodeListOf<HTMLButtonElement>,
    ).find((tab) => tab.textContent?.includes('Eventos guardados'));
    expect(savedTab?.textContent).toContain('1');

    const waitingTab = Array.from(summary.ownerDocument.querySelectorAll('button[role="tab"]'))
      .find((tab) => tab.textContent?.includes('En lista de espera')) as HTMLButtonElement;
    waitingTab.click();
    expect(selectView).toHaveBeenCalledWith('waiting');
    fixture.componentRef.setInput('favoriteEvents', []);
    fixture.componentRef.setInput('filteredEvents', [{ ...plan, isWaitlisted: true, isEnrolled: false }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.attendance-overlay.waiting')?.textContent)
      .toContain('En lista de espera');
    const past = { ...plan, startsAt: '2020-01-01T10:00Z', endsAt: '2020-01-01T12:00Z', isEnrolled: true };
    fixture.componentRef.setInput('eventListView', 'attended');
    fixture.componentRef.setInput('attendedEventsCount', 1);
    fixture.componentRef.setInput('filteredEvents', [past]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.attendance-overlay.attended')).toBeNull();
    expect(fixture.nativeElement.querySelector('.event-card-attendance a')).toBeNull();
    fixture.componentRef.setInput('filteredEvents', [{ ...past, checkedIn: true }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.attendance-overlay.attended')?.textContent)
      .toContain('Has asistido');
    expect(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]').textContent)
      .toContain('Has asistido');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.nativeElement.querySelector('.event-card-open').click();
    expect(navigate).toHaveBeenCalledWith(['/eventos/detalles', 'event-1']);
    navigate.mockRestore();
    expect(fixture.nativeElement.querySelector('.event-day-group h3').textContent).toContain('2020');
    fixture.componentRef.setInput('eventListView', 'groups');
    fixture.componentRef.setInput('filteredEvents', [plan]);
    fixture.detectChanges();

    const favoriteClicked = vi.fn();
    fixture.componentInstance.favoriteToggleRequested.subscribe(favoriteClicked);
    const favoriteButton = fixture.nativeElement.querySelector(
      '.event-card-action[aria-label="Guardar en eventos guardados"]',
    ) as HTMLButtonElement;
    favoriteButton.click();
    expect(favoriteClicked).toHaveBeenCalledWith(plan);

    const shareButton = fixture.nativeElement.querySelector(
      '.event-card-action[aria-label="Compartir Quedada en Madrid"]',
    ) as HTMLButtonElement;
    shareButton.click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('WhatsApp');
    expect(dialog.textContent).toContain('Telegram');
    expect(dialog.textContent).toContain('Correo');
    expect((dialog.querySelector('.event-share-link input') as HTMLInputElement).value).toBe(
      `${window.location.origin}/eventos/detalles/event-1`,
    );

    const emailOption = Array.from(
      dialog.querySelectorAll('.event-share-options button'),
    ).find((option) => option.textContent?.includes('Correo')) as HTMLButtonElement | undefined;
    expect(emailOption).toBeTruthy();
    emailOption?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-share-email input')).not.toBeNull();
  });

  it('separa los viajes por periodo y conserva los favoritos del resumen', async () => {
    const trip: TripItem = {
      _id: 'trip-1', title: 'Viaje de prueba', description: 'Prueba', category: 'Naturaleza',
      destination: 'Destino', startsAt: '2030-01-01T10:00:00Z', endsAt: '2030-01-02T10:00:00Z',
      days: 2, price: 100, capacity: 10, imageUrl: '', detailImageUrl: '', itinerary: [],
      moreInfo: { offers: '', includes: '', excludes: '' },
      hotel: { name: '', description: '', imageUrl: '', location: '', latitude: null, longitude: null, website: '' },
      insurances: [], ageRange: null, cancellationPolicy: '', bus: { enabled: false, stops: [] },
      coordinator: false, createdAt: '2029-01-01T00:00:00Z',
    };
    const fixture = TestBed.createComponent(EventsPage);
    for (const [name, value] of Object.entries({
      activeSection: 'trips', myGroups: [], allGroups: [], authenticated: true,
      events: [], filteredEvents: [], trips: [trip], filteredTrips: [trip], favoriteTrips: [trip],
      reservationCount: 2, loading: false, error: '', notice: '', searchTerm: '', adminView: false,
    })) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    TestBed.inject(TripsService).myTripCounts = () => of({ upcoming: 2, past: 0 });
    fixture.componentRef.setInput('travelerId', 'user-1');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const tabs = root.querySelectorAll<HTMLButtonElement>('[aria-label="Vistas de viajes"] button');
    expect(Array.from(tabs, tab => tab.textContent?.trim())).toEqual([
      'Próximos viajes 1', 'Viajes a los que asistiré 2', 'Viajes a los que he asistido 0', 'Viajes guardados 1',
    ]);
    TestBed.inject(TripsService).myTrips = period => of([{ ...trip, title: period }]);
    for (const [index, title] of ['Viaje de prueba', 'upcoming', 'past'].entries()) {
      tabs[index].click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.querySelector('.trip-card h3')?.textContent).toBe(title);
    }
    expect(root.querySelector('.trip-summary-cards a')?.getAttribute('href')).toBe('/cuenta/reservas');
    expect(root.querySelector('.trip-summary-cards a')?.textContent).toContain('2');
    const favoriteCard = root.querySelector<HTMLButtonElement>('.trip-summary-cards button')!;
    expect(favoriteCard.textContent).toContain('1');
    favoriteCard.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.tripView()).toBe('favorites');
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');
    tabs[0].click();
    fixture.detectChanges();
    tabs[3].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.visibleTrips()).toEqual([trip]);
    expect(root.querySelector('.trip-card-category')?.textContent).toContain('Naturaleza');
    expect(root.querySelector('.trip-card .event-card-action[aria-pressed="true"]')).not.toBeNull();
    const toggle = vi.fn();
    fixture.componentInstance.favoriteTripToggleRequested.subscribe(toggle);
    root.querySelector<HTMLButtonElement>('.trip-card .event-card-action[aria-pressed]')!.click();
    expect(toggle).toHaveBeenCalledWith(trip);

    root.querySelector<HTMLButtonElement>('button[title="Compartir viaje"]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain('Compartir viaje');
    expect((root.querySelector('.event-share-link input') as HTMLInputElement).value)
      .toBe(`${window.location.origin}/viajes/detalles/trip-1`);
    fixture.componentRef.setInput('favoriteTrips', []);
    fixture.detectChanges();
    expect(root.querySelector('[aria-label="Vistas de viajes"]')?.textContent).not.toContain('Viajes guardados');
    expect(fixture.componentInstance.tripView()).toBe('all');
    expect(favoriteCard.disabled).toBe(true);
    fixture.componentRef.setInput('favoriteTrips', [trip]);
    fixture.detectChanges();
    expect(root.querySelector('[aria-label="Vistas de viajes"]')?.textContent).toContain('Viajes guardados');
  });

  it('muestra los eventos de cada día en un carrusel horizontal con controles de desplazamiento', () => {
    const fixture = TestBed.createComponent(EventsPage);
    const sameDay = new Date(Date.now() + 86400000).toISOString();
    const events = [
      { ...event(), _id: 'event-earlier', title: 'Día anterior', startsAt: '2026-12-10T10:00:00Z' },
      ...Array.from({ length: 6 }, (_, index) => ({
        ...event(),
        _id: `event-${index}`,
        title: `Plan ${index}`,
        startsAt: sameDay,
        isEnrolled: index >= 4,
      })),
    ];
    fixture.componentRef.setInput('activeSection', 'events');
    fixture.componentRef.setInput('myGroups', []);
    fixture.componentRef.setInput('allGroups', []);
    fixture.componentRef.setInput('authenticated', true);
    fixture.componentRef.setInput('events', events);
    fixture.componentRef.setInput('filteredEvents', events);
    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('notice', '');
    fixture.componentRef.setInput('searchTerm', '');
    fixture.componentRef.setInput('adminView', false);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const dayGroups = root.querySelectorAll('.event-day-group');
    expect(dayGroups).toHaveLength(2);
    expect(dayGroups[0].textContent).not.toContain('Día anterior');
    const dayGroup = dayGroups[0];
    expect(dayGroup.querySelector('.plan-grid')).toBeNull();
    const track = dayGroup.querySelector<HTMLElement>('.event-day-carousel-track')!;
    expect(track.querySelectorAll('app-event-card')).toHaveLength(6);
    const titles = Array.from(track.querySelectorAll('app-event-card')).map((card) =>
      card.textContent?.trim(),
    );
    expect(titles[0]).toContain('Plan 4');
    expect(titles[1]).toContain('Plan 5');
    expect(dayGroups[1].textContent).toContain('Día anterior');
    expect(dayGroup.querySelector('.event-day-carousel.has-many-events')).not.toBeNull();
    const scrollBy = vi.fn();
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 1000 });
    Object.defineProperty(track, 'scrollBy', { configurable: true, value: scrollBy });
    (dayGroup.querySelector<HTMLButtonElement>('button[aria-label="Ver más eventos"]')!).click();
    expect(scrollBy).toHaveBeenCalledWith({ left: 800, behavior: 'smooth' });
  });
});
