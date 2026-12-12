import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { EventItem } from '../../models/event.model';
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
      providers: [provideRouter([])],
    }).compileComponents();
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
    favorites?.click();
    expect(selectView).toHaveBeenCalledWith('saved');
    expect(scrollToPlans).toHaveBeenCalledOnce();

    const savedTab = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.event-view-tabs [role="tab"]',
      ) as NodeListOf<HTMLButtonElement>,
    ).find((tab) => tab.textContent?.includes('Eventos guardados'));
    expect(savedTab?.textContent).toContain('0');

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
});
