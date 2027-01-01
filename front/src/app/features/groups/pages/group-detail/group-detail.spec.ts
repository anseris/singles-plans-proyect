import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupsService } from '../../data-access/groups.service';
import type { GroupDetails } from '../../models/group.model';
import { GroupDetail } from './group-detail';
import { MessagesService } from '../../../messages/data-access/messages.service';

describe('GroupDetail membership', () => {
  it('actualiza la pertenencia y muestra los errores sin modificar el estado', async () => {
    const group = { _id: '1', name: 'Grupo', description: '', city: '' };
    const details: GroupDetails = {
      group, createdById: 'owner', createdByName: 'Owner', upcomingEvents: [], pastEvents: [],
      members: [], memberCount: 0, isMember: false,
    };
    const facade = {
      user: signal({ id: 'user', name: 'Usuario', avatarUrl: '' }),
      notice: signal(''),
      loadEvents: vi.fn(),
      interestGroups: signal<typeof group[]>([]),
    };
    const api = {
      groupDetails: vi.fn(() => of({ ...details, group: { ...group, status: 'active' }, isMember: true })),
      activateGroup: vi.fn(() => of({ ...group, status: 'active' })),
      joinGroup: vi.fn(() => of({ message: 'Unido' })),
      leaveGroup: vi.fn(() => of({ message: 'Baja' })),
    };
    const navigate = vi.fn();
    await TestBed.configureTestingModule({
      imports: [GroupDetail],
      providers: [
        { provide: SinglesPlansFacade, useValue: facade },
        { provide: GroupsService, useValue: api },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: { navigate } },
        { provide: MessagesService, useValue: { openGroup: () => of({ id: 'group-abc' }) } },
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
    page.group.set({ ...group, status: 'cancelled' });
    await page.changeGroupStatus();
    expect(api.activateGroup).not.toHaveBeenCalled();
    facade.user.set({ ...facade.user(), id: 'owner' });
    page.detailsUserId.set('owner');
    page.details.set({ ...details, isMember: true });
    await page.changeGroupStatus();
    expect(api.activateGroup).toHaveBeenCalledWith(group._id);
    expect(api.groupDetails).toHaveBeenCalledWith(group._id);
    expect(page.isCancelled()).toBe(false);
    expect(page.details()?.group.status).toBe('active');
    expect(facade.loadEvents).toHaveBeenCalled();
    api.leaveGroup.mockClear();
    await page.toggleMembership();
    expect(api.leaveGroup).not.toHaveBeenCalled();
    expect(page.isMember()).toBe(true);
    await page.openChat(group._id);
    expect(navigate).toHaveBeenCalledWith(['/mensajes'], {
      queryParams: { conversacion: 'group-abc', origen: '/grupos/1' },
    });
  });
});
