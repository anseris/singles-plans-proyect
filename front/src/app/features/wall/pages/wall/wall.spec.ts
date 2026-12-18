import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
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
      list: vi.fn(() =>
        of({
          plan: { title: 'Paseo', startsAt: '2026-01-01' },
          items: [post],
          next: null,
        } as PostPage),
      ),
      save: vi.fn(() => of({})),
      report: vi.fn(() => of({})),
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
});
