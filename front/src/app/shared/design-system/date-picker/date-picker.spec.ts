import { TestBed } from '@angular/core/testing';
import { DatePicker } from './date-picker';

describe('Calendario de Plandeando', () => {
  function setup(type: string, value: string) {
    const fixture = TestBed.createComponent(DatePicker);
    fixture.detectChanges();
    const field = document.createElement('input');
    field.type = type;
    field.value = value;
    const host: HTMLElement = fixture.nativeElement;
    host.append(field);
    const panel = host.querySelector('dialog')!;
    // jsdom no implementa los métodos de HTMLDialogElement.
    panel.showModal ??= () => {
      panel.open = true;
    };
    panel.close ??= () => {
      panel.open = false;
    };
    const day = (n: number) => panel.querySelectorAll<HTMLButtonElement>('.days button')[n - 1];
    return { field, panel, day, fixture };
  }

  it('respeta el máximo, incluye el 29 de febrero y comunica la selección', () => {
    const { field, panel, day } = setup('date', '2024-02-14');
    field.max = '2024-02-28';
    const events: string[] = [];
    for (const name of ['input', 'change']) field.addEventListener(name, () => events.push(name));
    field.click();
    expect(panel.open).toBe(true);
    expect(day(29).disabled).toBe(true);
    day(28).click();
    expect(field.value).toBe('2024-02-28');
    expect(events).toEqual(['input', 'change']);
    expect(panel.open).toBe(false);
  });

  it('cambia de año y espera la confirmación para actualizar fecha y hora', () => {
    const { field, panel, day, fixture } = setup('datetime-local', '2026-12-30T09:45');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    panel.querySelector<HTMLButtonElement>('[aria-label="Mes siguiente"]')!.click();
    fixture.detectChanges();
    day(2).click();
    fixture.detectChanges();
    expect(field.value).toBe('2026-12-30T09:45');
    const minutes = panel.querySelector<HTMLSelectElement>('[aria-label="Minutos"]')!;
    minutes.value = '15';
    minutes.dispatchEvent(new Event('change'));
    panel.querySelector<HTMLButtonElement>('.confirm')!.click();
    expect(field.value).toBe('2027-01-02T09:15');
  });
});
