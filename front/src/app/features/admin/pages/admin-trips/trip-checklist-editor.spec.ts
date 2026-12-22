import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TripChecklistEditor } from './trip-checklist-editor';

describe('Tareas de la salida', () => {
  it('parte de una lista vacía y guarda solo la salida seleccionada sin datos de reservas', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TripChecklistEditor);
    fixture.componentRef.setInput('tripId', 'salida-2');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const details = root.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    const path = '/api/admin/trips/salida-2/checklist';
    http.expectOne(path).flush({ revision: null, tasks: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain('No hay tareas');
    root.querySelector('button')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const [title, date] = Array.from(root.querySelectorAll('input'));
    title!.value = 'Leer el itinerario';
    title!.dispatchEvent(new Event('input'));
    date!.value = '2030-01-02';
    date!.dispatchEvent(new Event('input'));
    root.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const save = http.expectOne(path);
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ revision: null, tasks: [
      { title: 'Leer el itinerario', dueDate: '2030-01-02', documentKind: '' },
    ] });
    save.flush({ revision: 'v1', tasks: [{ ...save.request.body.tasks[0], id: 'a' }] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain('Tareas guardadas');
    http.verify();
  });
});
