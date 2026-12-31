import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { ResetPassword } from './reset-password';

it('actualiza los requisitos y la coincidencia al escribir o borrar en el restablecimiento', async () => {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AuthService, useValue: {} }],
  });
  const fixture = TestBed.createComponent(ResetPassword);
  fixture.detectChanges();
  await fixture.whenStable();
  const page = fixture.componentInstance;
  page.token.set('enlace');
  page.setCaptchaToken('verificado');
  const root: HTMLElement = fixture.nativeElement;
  const type = (id: string, value: string) => {
    const field = root.querySelector<HTMLInputElement>('#' + id)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return root.querySelectorAll('#reset-password-checks .met').length;
  };
  expect(type('reset-password', 'abcdefgh')).toBe(1);
  expect(type('reset-password', 'Ñbcdefgh')).toBe(2);
  expect(type('reset-password', 'Ñbcdefg1')).toBe(3);
  expect(page.formValid()).toBe(false);
  expect(type('reset-confirm-password', 'Ñbcdefg1')).toBe(4);
  expect(page.formValid()).toBe(true);
  expect(type('reset-password', 'Ñbcdefg')).toBe(1);
  expect(page.formValid()).toBe(false);
});
