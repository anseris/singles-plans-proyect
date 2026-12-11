import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupsService } from '../../data-access/groups.service';
import type { GroupDetails } from '../../models/group.model';
import { GroupDetail } from './group-detail';

describe('GroupDetail membership', () => {
  it('actualiza la pertenencia y muestra los errores sin modificar el estado', async () => {
    const group = { _id: '1', name: 'Grupo', description: '', city: '' };
    const details: GroupDetails = {
      group, createdById: 'owner', createdByName: 'Owner', upcomingEvents: [], pastEvents: [],
      members: [], memberCount: 0, isMember: false,
    };
    const facade = {
      user: signal({ id: 'user', name: 'Usuario', avatarUrl: '' }),
      interestGroups: signal<typeof group[]>([]),
    };
    const api = {
      joinGroup: vi.fn(() => of({ message: 'Unido' })),
      leaveGroup: vi.fn(() => of({ message: 'Baja' })),
    };
    await TestBed.configureTestingModule({
      imports: [GroupDetail],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        { provide: GroupsService, useValue: api },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    }).overrideComponent(GroupDetail, { set: { template: '' } }).compileComponents();
    const page = TestBed.createComponent(GroupDetail).componentInstance;
    page.group.set(group);
    page.details.set(details);
    page.detailsUserId.set('user');
    await page.toggleMembership();
    expect(page.isMember()).toBe(true);
    expect(page.details()?.memberCount).toBe(1);
    expect(facade.interestGroups()).toEqual([group]);
    api.leaveGroup.mockReturnValueOnce(throwError(() => new Error('failed')));
    await page.toggleMembership();
    expect(page.isMember()).toBe(true);
    expect(page.membershipError()).toBeTruthy();
    await page.toggleMembership();
    expect(page.isMember()).toBe(false);
    expect(page.details()?.memberCount).toBe(0);
    expect(facade.interestGroups()).toEqual([]);
  });
});
