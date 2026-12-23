import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { PostsService } from '../../data-access/posts.service';
import type { PostPage } from '../../models/post.model';
import { WallPage } from './wall';

describe('Muro de experiencias', () => {
  function render() {
    const user = signal<{ id: string } | null>({ id: 'yo' });
    const post = {
      _id: 'p',
      author: { _id: 'otro', name: 'Persona de prueba' },
      photos: [],
      text: 'Una experiencia',
      audience: 'followers',
      experience: '',
      experienceTitle: '',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };
    const api = {
      read: vi.fn(() => of({ count: 1 })),
      list: vi.fn(() =>
        of({
          plan: { title: 'Paseo', startsAt: '2026-01-01' },
          items: [post],
          next: null,
        } as PostPage),
      ),
      setReunionPreference: vi.fn((_id: string, enabled: boolean) => of({ enabled })),
      save: vi.fn(() => of({})),
      report: vi.fn(() => of({})),
      interactions: vi.fn(() => of({
        comments: [], counts: { like: 0, love: 0, funny: 0 }, mine: null,
      })),
      comment: vi.fn((_id: string, _text: string, _requestId: string) => of({})),
      react: vi.fn(() => of({})),
    };
    TestBed.configureTestingModule({
      imports: [WallPage],
      providers: [
        provideRouter([]),
        { provide: SinglesPlansFacade, useValue: { user } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({})),
            snapshot: { data: { kind: 'event' } },
            paramMap: of(convertToParamMap({ id: '123' })),
          },
        },
        { provide: PostsService, useValue: api },
      ],
    });
    const fixture = TestBed.createComponent(WallPage);
    fixture.detectChanges();
    return { fixture, wall: fixture.componentInstance, api, user, post };
  }

  it('marca solo las publicaciones no leídas de la página visible', async () => {
    const { wall, api, fixture, post } = render();
    await fixture.whenStable();
    api.list.mockReturnValueOnce(of({ plan: wall.plan()!, items: [
      { ...post, _id: 'nueva', unread: true }, { ...post, _id: 'leida', unread: false },
    ], next: null }));
    await wall.load();
    expect(api.read).toHaveBeenCalledExactlyOnceWith('event:123', ['nueva']);
  });

  it('limpia el muro y el borrador cuando caduca la sesión al consultar interacciones', async () => {
    const { wall, api, fixture, post } = render();
    await fixture.whenStable();
    await vi.waitFor(() => expect(wall.interactions()[post._id]).toBeDefined());
    wall.edit(post);
    api.interactions.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 401 })));
    await wall.loadInteractions(post._id);
    expect(wall.posts()).toEqual([]);
    expect(wall.interactions()).toEqual({});
    expect(wall.editing()).toBeNull();
    expect(wall.text).toBe('');
    expect(wall.plan()).toBeNull();
  });

  it('ofrece al creador una nueva quedada desde el muro sin copiar publicaciones', async () => {
    const { fixture, wall } = render();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('a[href*="quedada"]')).toBeNull();
    wall.plan.update((plan) => plan && { ...plan, isCreator: true });
    fixture.detectChanges();
    const link = root.querySelector<HTMLAnchorElement>('a[href*="quedada"]');
    expect(link?.pathname).toBe('/eventos/crear');
    expect(link?.search).toBe('?duplicar=123&quedada=1');
  });

  it('solo activa los avisos al marcar la casilla y permite retirarlos', async () => {
    const { fixture, api } = render();
    await fixture.whenStable();
    fixture.detectChanges();
    const box: HTMLInputElement = fixture.nativeElement.querySelector('.reunion-option input');
    expect(box.checked).toBe(false);
    expect(api.setReunionPreference).not.toHaveBeenCalled();
    for (const enabled of [true, false]) {
      box.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(api.setReunionPreference).toHaveBeenLastCalledWith('123', enabled);
      expect(box.checked).toBe(enabled);
    }
  });

  it('pide audiencia y permite publicar texto sin fotos', async () => {
    const { fixture, wall, api } = render();
    await fixture.whenStable();
    wall.edit();
    wall.text = ' Nueva experiencia ';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type=submit]').disabled).toBe(true);
    wall.audience = 'attendees';
    await wall.submit();
    expect(api.save).toHaveBeenCalledWith(
      { audience: 'attendees', text: 'Nueva experiencia', experience: 'event:123', photos: [] },
      undefined,
    );
    expect(wall.notice()).toContain('publicada');
  });

  it('ofrece denuncia en publicaciones ajenas y envía el motivo', async () => {
    const { fixture, wall, api } = render();
    await fixture.whenStable();
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('article');
    expect(card.textContent).not.toContain('Editar');
    card.querySelector('button').click();
    wall.reason = 'Motivo de prueba';
    await wall.submit();
    expect(api.report).toHaveBeenCalledWith('p', 'Motivo de prueba');
  });

  it('no marca publicaciones al resolver una carga después de abandonar el muro', async () => {
    const { fixture, wall, api, post } = render();
    await fixture.whenStable();
    const result = new Subject<PostPage>();
    api.list.mockReturnValue(result);
    const pending = wall.load('cursor');
    fixture.destroy();
    result.next({ plan: { title: 'Paseo', startsAt: '2026-01-01' }, items: [{ ...post, unread: true }], next: null });
    await pending;
    expect(api.read).not.toHaveBeenCalled();
  });

  it('descarta respuestas pendientes al salir de la cuenta', async () => {
    const { fixture, wall, api, user, post } = render();
    await fixture.whenStable();
    const result = new Subject<PostPage>();
    api.list.mockReturnValue(result);
    const pending = wall.load('cursor');
    user.set(null);
    fixture.detectChanges();
    result.next({ plan: { title: 'Paseo', startsAt: '2026-01-01' }, items: [post], next: null });
    await pending;
    expect(wall.posts()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Inicia sesión');
  });

  it('reutiliza el identificador al reintentar un comentario y permite reaccionar', async () => {
    const { fixture, wall, api } = render();
    await fixture.whenStable();
    await wall.loadInteractions('p');
    wall.commentText['p'] = 'Comentario';
    api.comment.mockReturnValueOnce(throwError(() => new Error('red')));
    await wall.interact('p', 'comment');
    expect(wall.interactionError()).toBeTruthy();
    await wall.interact('p', 'comment');
    expect(api.comment.mock.calls[0][2]).toBe(api.comment.mock.calls[1][2]);
    expect(wall.commentText['p']).toBe('');
    await wall.interact('p', 'react', 'love');
    expect(api.react).toHaveBeenCalledWith('p', 'love');
  });

  it('carga las interacciones directamente y muestra emoticonos accesibles', async () => {
    const { fixture, api } = render();
    await fixture.whenStable();
    expect(api.interactions).toHaveBeenCalledWith('p');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.reaction').length).toBe(3);
    });
    expect(fixture.nativeElement.textContent).not.toContain('Ver comentarios y reacciones');
    const buttons: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('.reaction'));
    expect(buttons.map(button => button.dataset['tooltip'])).toEqual([
      'Me gusta', 'Me encanta', 'Me divierte',
    ]);
    expect(buttons[0].getAttribute('aria-label')).toBe('Me gusta: 0');
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[0].textContent).toContain('👍');
    buttons[1].click();
    await fixture.whenStable();
    expect(api.react).toHaveBeenCalledWith('p', 'love');
  });

  it('permite reintentar la carga automática si falla', async () => {
    const { fixture, wall, api } = render();
    await fixture.whenStable();
    api.interactions.mockReturnValueOnce(throwError(() => new Error('red')));
    await wall.load();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.interactions [role=alert]').textContent)
      .toContain('No se pudieron cargar');
    fixture.nativeElement.querySelector('.interactions button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.reaction').length).toBe(3);
  });
});
