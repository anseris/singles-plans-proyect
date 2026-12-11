import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { GroupDetailView } from './group-detail-view';

@Component({
  imports: [GroupDetailView],
  template: `
    <app-group-detail-view [group]="group">
      @if (showMenu()) {
        <div group-actions-menu><button type="button">Opciones</button></div>
      }
      <button type="button">Unirme</button>
    </app-group-detail-view>
  `,
})
class Host {
  readonly group = { _id: '1', name: 'Grupo', description: '', city: '' };
  readonly showMenu = signal(true);
}

describe('GroupDetailView', () => {
  it('proyecta el menú condicional dentro del contenido del grupo', async () => {
    await TestBed.configureTestingModule({ imports: [Host], providers: [provideRouter([])] }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const content = fixture.nativeElement.querySelector('.group-detail-content') as HTMLElement;
    expect(content.querySelector('[group-actions-menu]')?.textContent).toContain('Opciones');
    expect(content.textContent).toContain('Unirme');
    fixture.componentInstance.showMenu.set(false);
    fixture.detectChanges();
    expect(content.querySelector('[group-actions-menu]')).toBeNull();
  });
});
