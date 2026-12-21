import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, HostListener, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import type { GroupDetails, GroupItem } from '../../models/group.model';
import type { EventItem } from '../../../events/models/event.model';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupsService } from '../../data-access/groups.service';
import { MessagesService } from '../../../messages/data-access/messages.service';
import { TripsService } from '../../../trips/data-access/trips.service';
import type { RecommendedTrip } from '../../../trips/models/trip.model';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { GroupDetailView } from '../../../../shared/components/group-detail-view/group-detail-view';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { EventCard } from '../../../events/components/event-card/event-card';

@Component({
  selector: 'app-group-detail',
  imports: [UiButton, UiDialog, RouterLink, EventCard, UserAvatar, GroupDetailView, UserInfo, RichText],
  templateUrl: './group-detail.html',
  styleUrl: './group-detail.scss'
})
export class GroupDetail {
  readonly group = signal<GroupItem | null>(null);
  readonly canCreateEvent = signal(false);
  readonly canManageGroup = computed(() => {
    const details = this.details();
    return !!details && (
      this.vm.isAdmin || this.vm.user()?.id === details.createdById
    );
  });
  readonly managedEvents = computed(() => {
    const group = this.group();
    if (!group) return [];
    return this.vm.myEvents().filter((event) => this.eventGroupId(event) === group._id);
  });
  readonly isCancelled = computed(() => this.group()?.status === 'cancelled');
  readonly actionsMenuOpen = signal(false);
  readonly membershipLoading = signal(false);
  readonly membershipError = signal('');
  readonly membershipNotice = signal('');
  readonly detailsUserId = signal<string | null>(null);
  readonly isMember = computed(() => {
    const user = this.vm.user();
    if (!user) return false;
    if (this.detailsUserId() === user.id) return !!this.details()?.isMember;
    return this.vm.interestGroups().some((group) => group._id === this.group()?._id);
  });
  readonly deleteDialogOpen = signal(false);
  readonly deleteLoading = signal(false);
  readonly deleteError = signal('');
  readonly cancelDialogOpen = signal(false);
  readonly cancelLoading = signal(false);
  readonly cancelError = signal('');
  readonly activeTab = signal<'about' | 'events' | 'members'>('about');
  readonly eventsTab = signal<'upcoming' | 'past' | 'managed'>('upcoming');
  readonly selectedUserId = signal('');
  readonly details = signal<GroupDetails | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly recommendedTrips = signal<RecommendedTrip[]>([]);
  readonly recommendationsLoading = signal(false);
  readonly interestSavingTripId = signal<string | null>(null);
  readonly recommendationNotice = signal('');
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly groupsApi = inject(GroupsService);
  private readonly messages = inject(MessagesService);
  private readonly tripsApi = inject(TripsService);
  readonly openingChat = signal(false);

  async openChat(groupId: string) {
    if (this.openingChat()) return;
    this.openingChat.set(true);
    this.membershipError.set('');
    try {
      const id = this.details()?.chatId ?? (await firstValueFrom(this.messages.openGroup(groupId))).id;
      await this.router.navigate(['/mensajes'], {
        queryParams: { conversacion: id, origen: '/grupos/' + groupId },
      });
    } catch {
      this.membershipError.set('No se pudo abrir el chat del grupo.');
    } finally {
      this.openingChat.set(false);
    }
  }
  readonly vm = inject(SinglesPlansFacade);

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.loading.set(false);
      this.error.set('No se encontró el grupo.');
      return;
    }
    try {
      const requestUserId = this.vm.user()?.id ?? null;
      const details = await firstValueFrom(this.groupsApi.groupDetails(id));
      this.details.set(details);
      this.detailsUserId.set(requestUserId);
      this.group.set(details.group);
      this.canCreateEvent.set(
        this.vm.isAdmin ||
        this.vm.user()?.id === details.createdById ||
        this.vm.myGroups().some((group) => group._id === details.group._id)
      );
      void this.loadRecommendations();
    } catch {
      this.error.set('No se pudieron cargar los detalles del grupo. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  private async loadRecommendations(): Promise<void> {
    const group = this.group();
    const user = this.vm.user();
    if (!group || !user || group.status !== 'active' || !this.isMember()) {
      this.recommendedTrips.set([]);
      return;
    }
    this.recommendationsLoading.set(true);
    try {
      const trips = await firstValueFrom(this.tripsApi.recommended());
      const groupInterests = new Set((group.interests ?? []).map((interest) => interest.trim().toLocaleLowerCase('es')));
      const filtered = trips.filter((trip) =>
        trip.matchedInterests.some((interest) => groupInterests.has(interest.trim().toLocaleLowerCase('es'))),
      );
      this.recommendedTrips.set(filtered.length ? filtered : trips);
    } catch {
      this.recommendedTrips.set([]);
    } finally {
      this.recommendationsLoading.set(false);
    }
  }

  private eventGroupId(event: EventItem): string {
    return event.groupId ?? event.group?._id ?? '';
  }

  openUserInfo(id: string): void {
    this.selectedUserId.set(id);
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeActionsMenu(): void {
    this.actionsMenuOpen.set(false);
  }

  async toggleMembership(): Promise<void> {
    const group = this.group();
    const details = this.details();
    const user = this.vm.user();
    if (!group || !details || this.membershipLoading()) return;
    if (!user) {
      this.vm.openAuth('login');
      return;
    }
    const leaving = this.isMember();
    if (!leaving && this.isCancelled()) return;
    this.membershipLoading.set(true);
    this.membershipError.set('');
    this.membershipNotice.set('');
    try {
      const result = await firstValueFrom(
        leaving ? this.groupsApi.leaveGroup(group._id) : this.groupsApi.joinGroup(group._id),
      );
      this.vm.interestGroups.update((groups) => leaving
        ? groups.filter((item) => item._id !== group._id)
        : groups.some((item) => item._id === group._id) ? groups : [...groups, group]);
      this.details.update((current) => {
        if (!current) return current;
        const members = current.members.filter((member) => member.id !== user.id);
        if (!leaving) members.push({ id: user.id, name: user.name, avatarUrl: user.avatarUrl });
        return { ...current, chatId: undefined, isMember: !leaving, members, memberCount: members.length };
      });
      this.detailsUserId.set(user.id);
      this.membershipNotice.set(result.message);
      void this.loadRecommendations();
    } catch (error) {
      this.membershipError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo actualizar tu pertenencia al grupo. Inténtalo de nuevo.',
      );
    } finally {
      this.membershipLoading.set(false);
    }
  }

  createEvent(group: GroupItem): void {
    void this.router.navigate(['/eventos/crear'], { queryParams: { grupo: group._id } });
  }

  editGroup(group: GroupItem): void {
    void this.router.navigate(['/grupos/crear'], { queryParams: { editar: group._id } });
  }

  async toggleTripInterest(trip: RecommendedTrip): Promise<void> {
    if (this.interestSavingTripId()) return;
    this.interestSavingTripId.set(trip._id);
    this.recommendationNotice.set('');
    try {
      if (trip.interested) {
        await firstValueFrom(this.tripsApi.removeInterest(trip._id));
        this.recommendedTrips.update((items) => items.map((item) => item._id === trip._id ? { ...item, interested: false } : item));
        this.recommendationNotice.set('Hemos quitado tu interés en esta escapada.');
      } else {
        await firstValueFrom(this.tripsApi.expressInterest(trip._id));
        this.recommendedTrips.update((items) => items.map((item) => item._id === trip._id ? { ...item, interested: true } : item));
        this.recommendationNotice.set('Guardado. Te lo mostraremos como escapada de interés (sin avisos por correo).');
      }
    } catch {
      this.recommendationNotice.set('No se pudo actualizar tu interés. Inténtalo de nuevo.');
    } finally {
      this.interestSavingTripId.set(null);
    }
  }

  async cancelGroup(): Promise<void> {
    const group = this.group();
    if (!group || !this.canManageGroup() || this.isCancelled()) return;
    this.cancelLoading.set(true);
    this.cancelError.set('');
    try {
      const updated = await firstValueFrom(this.groupsApi.cancelGroup(group._id));
      this.group.set(updated);
      this.details.update((details) => details ? { ...details, group: updated } : details);
      this.cancelDialogOpen.set(false);
      await this.vm.loadEvents();
      this.vm.notice.set('El grupo se ha cancelado y seguirá apareciendo con el sello «Cancelado».');
    } catch (error) {
      this.cancelError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo cancelar el grupo. Inténtalo de nuevo.',
      );
    } finally {
      this.cancelLoading.set(false);
    }
  }

  async deleteGroup(): Promise<void> {
    const group = this.group();
    if (!group || !this.canManageGroup()) return;
    this.deleteLoading.set(true);
    this.deleteError.set('');
    try {
      await firstValueFrom(this.groupsApi.deleteGroup(group._id));
      this.deleteDialogOpen.set(false);
      await this.vm.loadEvents();
      void this.router.navigate([this.vm.adminView() ? '/administracion' : this.vm.organizerView() ? '/organizador' : '/eventos']);
    } catch (error) {
      this.deleteError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo eliminar el grupo. Inténtalo de nuevo.',
      );
    } finally {
      this.deleteLoading.set(false);
    }
  }

}
