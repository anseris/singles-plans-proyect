import { TestBed } from '@angular/core/testing';
import { UiDialog } from './dialog';

describe('UiDialog', () => {
  it('lleva el foco al diálogo, respeta closeOnEscape y devuelve el foco al cerrar', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    try {
      trigger.focus();
      const fixture = TestBed.createComponent(UiDialog);
      fixture.componentRef.setInput('header', 'Preferencias');
      fixture.componentRef.setInput('visible', true);
      fixture.componentRef.setInput('closeOnEscape', false);
      fixture.componentInstance.visibleChange.subscribe(value =>
        fixture.componentRef.setInput('visible', value),
      );
      fixture.detectChanges();
      const panel = fixture.nativeElement.querySelector('dialog[open]');
      expect(panel.getAttribute('aria-label')).toBe('Preferencias');
      expect(panel.contains(document.activeElement)).toBe(true);
      const escape = () => document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      escape();
      fixture.detectChanges();
      expect(panel.isConnected).toBe(true);
      fixture.componentRef.setInput('closeOnEscape', true);
      fixture.detectChanges();
      escape();
      fixture.detectChanges();
      expect(panel.isConnected).toBe(false);
      expect(document.activeElement).toBe(trigger);
    } finally {
      trigger.remove();
    }
  });
});
