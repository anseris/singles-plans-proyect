import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { EventItem } from '../../models/event.model';
import { PublicEventsHome } from './public-events-home';

function event(id: string): EventItem {
  return {
    _id: id,
    title: `Plan ${id}`,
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

describe('PublicEventsHome', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PublicEventsHome],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders each event collection in a horizontal carousel', () => {
    const fixture = TestBed.createComponent(PublicEventsHome);
    fixture.componentRef.setInput('nearbyEvents', [event('nearby-1'), event('nearby-2')]);
    fixture.componentRef.setInput('featuredEvents', [event('featured-1'), event('featured-2')]);
    fixture.componentRef.setInput('locationName', 'Madrid');
    fixture.componentRef.setInput('locationLoading', false);
    fixture.componentRef.setInput('locationError', '');
    fixture.componentRef.setInput('eventsLoading', false);
    fixture.detectChanges();

    const carousels = fixture.nativeElement.querySelectorAll(
      '.public-home-event-carousel',
    ) as NodeListOf<HTMLElement>;
    const links = fixture.nativeElement.querySelectorAll('.intro-links a') as NodeListOf<HTMLAnchorElement>;
    expect(Array.from(links, (link) => link.pathname)).toEqual([
      '/eventos/todos',
      '/viajes',
      '/seguidos/recibidas/aceptadas',
    ]);
    expect(carousels.length).toBe(2);
    expect(carousels[0].querySelectorAll('app-event-card').length).toBe(2);
    expect(carousels[1].querySelectorAll('app-event-card').length).toBe(2);

    const scroll = vi.fn();
    Object.defineProperty(carousels[0], 'clientWidth', { configurable: true, value: 1000 });
    Object.defineProperty(carousels[0], 'scrollBy', { configurable: true, value: scroll });
    (
      fixture.nativeElement.querySelector(
        '[aria-label="Ver más eventos cercanos"]',
      ) as HTMLButtonElement
    ).click();
    expect(scroll).toHaveBeenCalledWith({ left: 800, behavior: 'smooth' });

    const catalogLink = fixture.nativeElement.querySelector(
      '.public-home-catalog-link',
    ) as HTMLAnchorElement;
    expect(catalogLink.getAttribute('href')).toBe('/eventos/todos');
    expect(catalogLink.textContent).toContain('Ver todos los eventos');
    expect(catalogLink.closest('.public-home-section')?.getAttribute('aria-labelledby')).toBe(
      'featured-events-title',
    );
  });
});
