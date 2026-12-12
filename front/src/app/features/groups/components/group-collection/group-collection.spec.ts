import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { GroupCollection } from './group-collection';

describe('GroupCollection', () => {
  it('filtra los grupos públicos del carrusel sin iniciar sesión', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(GroupCollection);
    fixture.componentRef.setInput('authenticated', false);
    fixture.componentRef.setInput('myGroups', []);
    fixture.componentRef.setInput('allGroups', ['Música', 'Senderismo'].map((name) => ({
      _id: name, name, city: 'Madrid', description: '',
    })));
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.community-group-card')).toHaveLength(2);
    const search = root.querySelector('.group-search input') as HTMLInputElement;
    search.value = 'musica';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelectorAll('.community-group-card')).toHaveLength(1);
    expect(root.querySelector('.group-card-main')?.textContent).toContain('Música');
  });
});
