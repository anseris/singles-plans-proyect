import { TestBed } from '@angular/core/testing';
import { PhotoPicker } from './photo-picker';

describe('PhotoPicker', () => {
  it('permite quitar una foto sin cambiar las demás', () => {
    const fixture = TestBed.createComponent(PhotoPicker);
    fixture.componentRef.setInput('photos', ['primera', 'segunda']);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Quitar foto 1"]').click();
    expect(fixture.componentInstance.photos()).toEqual(['segunda']);
  });

  it('abre el selector múltiple desde el botón Adjuntar imagen', () => {
    const fixture = TestBed.createComponent(PhotoPicker);
    fixture.componentRef.setInput('photos', []);
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type=file]');
    const open = vi.spyOn(input, 'click');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button.attach');
    expect(button.textContent).toContain('Adjuntar imagen');
    expect(input.multiple).toBe(true);
    button.click();
    expect(open).toHaveBeenCalledOnce();
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
  });

  it('conserva las fotos anteriores si falla una nueva selección', async () => {
    const fixture = TestBed.createComponent(PhotoPicker);
    fixture.componentRef.setInput('photos', ['anterior']);
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', {
      value: [new File(['prueba'], 'archivo.txt', { type: 'text/plain' })],
    });
    await fixture.componentInstance.attach(input);
    fixture.detectChanges();
    expect(fixture.componentInstance.photos()).toEqual(['anterior']);
    expect(fixture.nativeElement.querySelector('[role=alert]')).toBeTruthy();
    expect(fixture.componentInstance.busy()).toBe(false);
  });
});
