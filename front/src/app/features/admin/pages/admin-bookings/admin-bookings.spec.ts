import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AdminService } from '../../data-access/admin.service';
import { AdminBookings } from './admin-bookings';

registerLocaleData(localeEs, 'es-ES');

describe('Documentos de reservas', () => {
  it('permite adjuntar y subir un archivo, y limpia la selección al cerrar', async () => {
    const api = {
      listBookings: vi.fn().mockReturnValue(of({ items: [], total: 0, pages: 0 })),
      bookingDetails: vi.fn().mockReturnValue(of({
        _id: 'r1',
        status: 'active',
        totalPrice: 100,
        personalData: { fullName: 'Persona de prueba', birthDate: '2000-01-01' },
        insurances: [],
        documents: [],
      })),
      uploadBookingDocument: vi.fn().mockReturnValue(of({})),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AdminService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
    });
    const fixture = TestBed.createComponent(AdminBookings);
    fixture.detectChanges();
    fixture.componentInstance.open('r1');
    await fixture.whenStable();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('#booking-file') as HTMLInputElement;
    const file = new File(['pdf de prueba'], 'bono.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    fixture.componentInstance.documentName = 'Bono';
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('bono.pdf');
    expect(fixture.nativeElement.querySelector('label[for="booking-file"]').textContent).toContain('Adjuntar archivo');

    await fixture.componentInstance.uploadDocument('r1');
    expect(api.uploadBookingDocument).toHaveBeenCalledWith('r1', file, 'voucher', 'Bono');
    expect(fixture.componentInstance.documentFile).toBeNull();
    fixture.componentInstance.documentFile = file;
    fixture.componentInstance.close();
    expect(fixture.componentInstance.documentFile).toBeNull();
  });
});
