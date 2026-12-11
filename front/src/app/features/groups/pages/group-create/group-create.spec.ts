import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupsService } from '../../data-access/groups.service';
import { GroupCreatePage } from './group-create';

describe('GroupCreatePage step navigation', () => {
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
