import { TestBed } from '@angular/core/testing';
import { PhotoPicker } from './photo-picker';

describe('PhotoPicker', () => {
  it('permite quitar una foto sin cambiar las demás', () => {
    const fixture = TestBed.createComponent(PhotoPicker);
    fixture.componentRef.setInput('photos', ['primera', 'segunda']);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button').click();
    expect(fixture.componentInstance.photos()).toEqual(['segunda']);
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
