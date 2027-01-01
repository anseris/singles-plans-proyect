import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventsService } from '../../data-access/events.service';
import type { EventItem } from '../../models/event.model';
import { AllEventsPage } from './all-events';

it('combina los filtros de eventos y recupera las alternativas al borrar una selección', () => {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: EventsService, useValue: {} }, { provide: SinglesPlansFacade, useValue: {} }],
  });
  const page = TestBed.createComponent(AllEventsPage).componentInstance;
  page.events.set([
    { location: 'Madrid', group: { name: 'Arte' }, meetingPoint: { name: 'Sol' }, price: 10,
      interests: ['Cine'], startsAt: '2027-02-01', timeOfDay: 'night', capacity: 2, enrolledCount: 2 },
    { location: 'Sevilla', group: { name: 'Rutas' }, meetingPoint: { name: 'Centro' }, price: 30,
      interests: ['Deporte'], startsAt: '2027-03-01', capacity: 5 },
  ] as EventItem[]);
  page.setDraft('location', 'Madrid');
  expect(page.availableLocations()).toEqual(['Madrid', 'Sevilla']);
  expect(page.availableGroups()).toEqual(['Arte']);
  expect(page.availableMeetingPoints()).toEqual(['Sol']);
  expect(page.availableInterests()).toEqual(['Cine']);
  expect([...page.availableTimes()]).toEqual(['night']);
  expect(page.hasAvailable()).toBe(false);
  expect(page.priceBounds()).toEqual({ min: 10, max: 10 });
  expect(page.filteredEvents()).toHaveLength(2);
  page.toggleInterest('Cine');
  page.setDraft('location', '');
  expect(page.availableLocations()).toEqual(['Madrid']);
  page.toggleInterest('Cine');
  page.setDraft('onlyAvailable', true);
  expect(page.availableLocations()).toEqual(['Sevilla']);
  expect([...page.availableTimes()]).toEqual(['afternoon']);
});
