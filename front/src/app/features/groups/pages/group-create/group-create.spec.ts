import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupsService } from '../../data-access/groups.service';
import { GroupCreatePage } from './group-create';

describe('GroupCreatePage step navigation', () => {
  it('permite saltar a cualquier paso y guardar desde la ciudad durante la edición', async () => {
    const group = { _id: 'g1', name: 'Rutas', city: 'Madrid', description: 'Salidas en grupo' };
    const updateGroup = vi.fn(() => of(group));
    const navigate = vi.fn();
    const facade = {
      groupStep: signal(1), groupStepLabels: ['Nombre', 'Ciudad', 'Imagen', 'Intereses', 'Descripción', 'Plan', 'Vista previa'],
      newGroup: { ...group }, error: signal(''), user: signal({ id: 'a1' }),
      availableGroupInterests: signal([]), newGroupInterestOptions: signal([]),
      groups: signal([group]), myGroups: signal([group]), allGroups: signal([group]),
      groupsNeedRefresh: signal(false), adminView: signal(false), organizerView: signal(false),
    };
    TestBed.configureTestingModule({
      imports: [GroupCreatePage],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => group._id } } } },
        { provide: Router, useValue: { navigate } },
        { provide: GroupsService, useValue: {
          groupDetails: () => of({ group, createdById: 'a1' }), allInterests: () => of([]), updateGroup,
        } },
      ],
    });
    const fixture = TestBed.createComponent(GroupCreatePage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.editingId()).toBe('g1'));
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const steps = root.querySelectorAll<HTMLButtonElement>('.wizard-progress button');
    expect(steps).toHaveLength(7);
    expect(Array.from(steps).every(step => !step.disabled)).toBe(true);
    steps[6].click();
    expect(facade.groupStep()).toBe(7);
    steps[1].click();
    fixture.detectChanges();
    await fixture.whenStable();
    const city = root.querySelector<HTMLInputElement>('input[name="city"]')!;
    city.value = 'Sevilla';
    city.dispatchEvent(new Event('input'));
    const save = root.querySelector<HTMLButtonElement>('.wizard-actions button')!;
    expect(save.textContent).toContain('Guardar cambios');
    save.click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/grupos/g1']));
    await fixture.whenStable();
    expect(updateGroup).toHaveBeenCalledWith('g1', expect.objectContaining({ city: 'Sevilla', name: 'Rutas' }));
  });

  it('permite volver a pasos visitados, pero valida de nuevo antes de avanzar', async () => {
    const facade = {
      groupStep: signal(1),
      error: signal(''),
      nextGroupStep: vi.fn(),
      skipGroupStep: vi.fn(),
    };
    facade.nextGroupStep.mockImplementation(() => facade.groupStep.update((step) => step + 1));
    facade.skipGroupStep.mockImplementation(() => facade.groupStep.update((step) => step + 1));
    await TestBed.configureTestingModule({
      imports: [GroupCreatePage],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: GroupsService, useValue: {} },
      ],
    }).overrideComponent(GroupCreatePage, { set: { template: '' } }).compileComponents();
    const page = TestBed.createComponent(GroupCreatePage).componentInstance;
    page.goToStep(2);
    expect(facade.groupStep()).toBe(1);
    page.nextStep();
    page.nextStep(true);
    page.goToStep(1);
    facade.nextGroupStep.mockImplementation(() => {});
    page.goToStep(3);
    expect(facade.groupStep()).toBe(1);
    facade.nextGroupStep.mockImplementation(() => facade.groupStep.update((step) => step + 1));
    page.goToStep(3);
    expect(facade.groupStep()).toBe(3);
    page.createdGroup.set({ _id: '1', name: 'Grupo', city: '', description: '' });
    page.goToStep(1);
    expect(facade.groupStep()).toBe(3);
  });
});
