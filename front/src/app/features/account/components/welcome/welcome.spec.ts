import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/auth.service';
import { Welcome } from './welcome';

describe('Bienvenida', () => {
  const url = '/api/auth/me/preferences';
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const auth = TestBed.inject(AuthService);
    const user = {
      id: 'demo',
      email: 'demo@example.test',
      name: 'Demo',
      role: 'user' as const,
      location: 'Ciudad inicial',
      interests: ['Cine'],
      availability: ['sat-morning'],
      welcomePending: true,
    };
    auth.user.set(user);
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Welcome);
    fixture.componentRef.setInput('catalog', ['Cine', 'Viajes']);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const root = fixture.nativeElement as HTMLElement;
    const click = (selector: string) => {
      root.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    return { fixture, page, root, auth, http, user, click };
  }

  it('precarga el perfil y completa los tres pasos con una sola petición', async () => {
    const { fixture, root, auth, user, http, click } = setup();
    const city = root.querySelector<HTMLInputElement>('#welcome-city')!;
    expect(city.value).toBe(user.location);
    city.value = ' Otra ciudad ';
    city.dispatchEvent(new Event('input'));
    click('footer .sp-button');
    click('.choices button:nth-child(2)');
    click('footer .sp-button');
    expect(root.querySelectorAll('.slots button')).toHaveLength(21);
    click('[aria-label="Martes, Tarde"]');
    click('footer .sp-button');
    const req = http.expectOne({ method: 'PATCH', url });
    expect(req.request.body).toEqual({
      location: 'Otra ciudad',
      interests: ['Cine', 'Viajes'],
      availability: ['sat-morning', 'tue-afternoon'],
    });
    req.flush({ ...user, ...req.request.body, welcomePending: false });
    await fixture.whenStable();
    expect(auth.user()?.welcomePending).toBe(false);
    expect(auth.user()?.location).toBe('Otra ciudad');
    http.verify();
  });

  it('al volver y saltar descarta los cambios de ese paso, incluso con ciudad inválida', async () => {
    const { page, http, user } = setup();
    page.location.set('X');
    await page.next();
    expect(page.step()).toBe(0);
    await page.next(true);
    page.toggle('Viajes');
    await page.next();
    page.back();
    await page.next(true);
    const done = page.next(true);
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({});
    req.flush({ ...user, welcomePending: false });
    await done;
    http.verify();
  });

  it('al cerrar recuerda la decisión y ante un fallo permite salir', async () => {
    const { page, http, fixture } = setup();
    let closed = false;
    page.closed.subscribe(() => (closed = true));
    page.close();
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({});
    req.flush({}, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    expect(page.error()).toContain('caducado');
    page.close();
    expect(closed).toBe(true);
    http.verify();
  });

  it('no sustituye la sesión si cambia la cuenta durante el guardado', async () => {
    const { auth, page, user, http } = setup();
    const done = page.finish({});
    auth.user.set(null);
    http.expectOne(url).flush({ ...user, welcomePending: false });
    await done;
    expect(auth.user()).toBeNull();
  });
});
