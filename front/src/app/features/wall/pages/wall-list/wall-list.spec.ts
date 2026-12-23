import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError, type Observable } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { PostsService } from '../../data-access/posts.service';
import type { WallFilter, WallSummaryPage } from '../../models/post.model';
import { WallListPage } from './wall-list';

describe('Mis muros', () => {
  const event = {
    kind: 'event' as const,
    id: 'a',
    uid: 'event:a',
    title: 'Parque',
    startsAt: '2020-01-01',
    lastPostAt: '2026-01-01',
    unreadCount: 2,
  };
  const trip = {
    ...event,
    kind: 'trip' as const,
    id: 'b',
    uid: 'trip:b',
    title: 'Lisboa',
    lastPostAt: null,
    unreadCount: 0,
  };

  function setup() {
    const user = signal<{ id: string } | null>({ id: 'm' });
    const summary = vi.fn((filter: WallFilter, before?: string): Observable<WallSummaryPage> =>
      of(
        filter === 'unread'
          ? { items: [], next: null }
          : before
            ? { items: [trip], next: null }
            : { items: [event], next: 'cursor' },
      ),
    );
    TestBed.configureTestingModule({
      imports: [WallListPage],
      providers: [
        provideRouter([]),
        { provide: SinglesPlansFacade, useValue: { user } },
        { provide: PostsService, useValue: { summary } },
      ],
    });
    const fixture = TestBed.createComponent(WallListPage);
    const root: HTMLElement = fixture.nativeElement;
    const render = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, root, user, summary, render };
  }

  it('enlaza ambos tipos, pagina y reinicia la página al filtrar', async () => {
    const { root, summary, render } = setup();
    await render();
    expect(root.querySelector('li a')?.getAttribute('href')).toBe('/eventos/detalles/a/muro');
    expect(root.textContent).toContain('2 publicaciones sin leer');
    root.querySelector<HTMLButtonElement>('nav button')!.click();
    await render();
    expect(summary).toHaveBeenLastCalledWith('all', 'cursor');
    expect(root.querySelector('li a')?.getAttribute('href')).toBe('/viajes/detalles/b/muro');
    expect(root.textContent).toContain('Aún sin publicaciones');
    expect(root.textContent).toContain('Anterior');
    root.querySelectorAll<HTMLButtonElement>('.filters button')[1].click();
    await render();
    expect(summary).toHaveBeenLastCalledWith('unread', undefined);
    expect(root.textContent).toContain('Estás al día');
    expect(root.querySelector('nav')).toBeNull();
    expect(root.textContent).not.toContain('Lisboa');
  });

  it('distingue una cuenta sin experiencias de un fallo temporal', async () => {
    const { root, summary, render, fixture } = setup();
    summary.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })));
    await render();
    expect(root.textContent).toContain('Reintentar');
    summary.mockReturnValueOnce(of({ items: [], next: null }));
    fixture.componentInstance.page.reload();
    await render();
    expect(root.textContent).toContain('Todavía no tienes muros');
  });

  it.each([401, 403])('retira los datos si se pierde la sesión al paginar (%i)', async (status) => {
    const { root, summary, render, user } = setup();
    await render();
    summary.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
    root.querySelector<HTMLButtonElement>('nav button')!.click();
    await render();
    expect(root.textContent).toContain('Inicia sesión');
    expect(root.textContent).not.toContain('Parque');
    expect(root.querySelector('nav')).toBeNull();
    user.set({ id: 'm' });
    await render();
    expect(root.textContent).toContain('Lisboa');
  });

  it('descarta la carga anterior al cerrar sesión y no conserva filtros ni cursores entre cuentas', async () => {
    const { user, summary, render, root, fixture } = setup();
    await render();
    const pending = new Subject<WallSummaryPage>();
    summary.mockReturnValueOnce(pending);
    fixture.componentInstance.filter.set('unread');
    fixture.detectChanges();
    await vi.waitFor(() => expect(pending.observed).toBe(true));
    user.set(null);
    fixture.detectChanges();
    pending.next({ items: [trip], next: null });
    await render();
    expect(root.textContent).toContain('Inicia sesión');
    expect(root.textContent).not.toContain('Lisboa');
    user.set({ id: 'otra' });
    await render();
    expect(summary).toHaveBeenLastCalledWith('all', undefined);
  });
});
