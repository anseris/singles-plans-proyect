import { EventInvitations } from '../../components/event-invitations/event-invitations';
import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { UiButton, UiDialog, UiInputText } from '../../../../shared/design-system';
import { firstValueFrom } from 'rxjs';
import { PhotonPlaceAutocompleteDirective } from '../../directives/photon-place-autocomplete.directive';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventDetailView } from '../../../../shared/components/event-detail-view/event-detail-view';
import { RichTextEditor } from '../../../../shared/components/rich-text-editor/rich-text-editor';
import { EventsService } from '../../data-access/events.service';
import type { EventItem } from '../../models/event.model';

@Component({
  selector: 'app-event-create',
  imports: [
    FormsModule,
    EventInvitations,
    UiButton,
    UiInputText,
    UiDialog,
    PhotonPlaceAutocompleteDirective,
    EventDetailView,
    RichTextEditor,
  ],
  templateUrl: './event-create.html',
  styleUrl: './event-create.scss',
})
export class EventCreatePage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly eventsApi = inject(EventsService);
  readonly eventConfirmationOpen = signal(false);
  readonly standardPlanDialogOpen = signal(false);
  readonly loadingEdit = signal(false);
  readonly furthestStep = signal(1);
  readonly confirmationMessage = signal('');
  readonly selectedGroup = computed(
    () => this.vm.groups().find((group) => group._id === this.vm.newEvent.groupId) ?? null,
  );
  readonly standardFreeEventsRemaining = computed(() =>
    this.vm.standardFreeEventsRemaining(this.vm.newEvent.groupId),
  );
  freeEventsAfterCreation(): string {
    const remaining = Math.max(0, this.standardFreeEventsRemaining() - 1);
    return remaining === 1 ? 'le quedará 1 evento gratis' : `le quedarán ${remaining} eventos gratis`;
  }
  readonly standardEventPriceLabel = computed(() =>
    new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(
      this.vm.planSettings().standardPrice,
    ),
  );
  eventInterestDraft = '';

  readonly previewEvent = computed<EventItem>(() => {
    const draft = this.vm.newEvent;
    const group = this.vm.groups().find((item) => item._id === draft.groupId) ?? null;
    const user = this.vm.user();
    return {
      ...draft,
      _id: this.vm.editingId() || 'vista-previa',
      group,
      status: 'published',
      enrolledCount: 0,
      createdBy: {
        _id: user?.id ?? '',
        name: user?.name ?? 'Comunidad Plandeando',
        avatarUrl: user?.avatarUrl ?? '',
      },
    };
  });

  ngOnInit(): void {
    const editingId = this.route.snapshot.queryParamMap.get('editar');
    if (editingId) {
      if (this.vm.editingId() === editingId && this.vm.editingEventStatus() !== 'draft') return;
      void this.loadEventForEdit(editingId);
      return;
    }
    const duplicateId = this.route.snapshot.queryParamMap.get('duplicar');
    if (duplicateId) {
      void this.loadEventForDuplicate(duplicateId);
      return;
    }
    if (this.route.snapshot.queryParamMap.get('continuarPago') === 'true') {
      this.furthestStep.set(this.vm.eventStep());
      return;
    }
    const groupId = this.route.snapshot.queryParamMap.get('grupo');
    if (groupId) {
      this.vm.createEventForGroupId(groupId);
    } else {
      this.vm.openCreateEvent();
    }
  }

  nextStep(skip = false): void {
    if (skip) this.vm.skipEventStep();
    else this.vm.nextEventStep();
    this.furthestStep.update((step) => Math.max(step, this.vm.eventStep()));
  }

  goToStep(target: number): void {
    if (this.loadingEdit() || target < 1 || target > this.furthestStep()) return;
    if (target < this.vm.eventStep()) {
      this.vm.error.set('');
      this.vm.eventStep.set(target);
      return;
    }
    while (this.vm.eventStep() < target) {
      const previous = this.vm.eventStep();
      this.nextStep();
      if (this.vm.eventStep() === previous) break;
    }
  }

  async submit(): Promise<void> {
    if (this.loadingEdit()) return;
    const editingId = this.vm.editingId();
    if (!editingId && this.selectedGroup()?.plan === 'standard') {
      this.standardPlanDialogOpen.set(true);
      return;
    }

    await this.publishEvent();
  }

  async saveDraft(): Promise<void> {
    if (this.loadingEdit()) return;
    const event = await this.vm.submitEvent({ saveAsDraft: true });
    if (!event) return;
    this.confirmationMessage.set('Borrador guardado. Solo tú puedes verlo hasta que lo publiques.');
    this.eventConfirmationOpen.set(true);
  }

  async createEventWithFreeSlot(): Promise<void> {
    if (this.standardFreeEventsRemaining() <= 0 || this.loadingEdit()) return;
    this.standardPlanDialogOpen.set(false);
    await this.publishEvent();
  }

  payForStandardEvent(): void {
    if (this.standardFreeEventsRemaining() > 0 || this.loadingEdit()) return;
    this.standardPlanDialogOpen.set(false);
    void this.router.navigate(['/eventos/crear/pago']);
  }

  cancelStandardPlanDialog(): void {
    this.standardPlanDialogOpen.set(false);
    void this.router.navigate(['/organizador']);
  }

  private async publishEvent(): Promise<void> {
    const editingId = this.vm.editingId();
    const wasDraft = this.vm.editingEventStatus() === 'draft';
    const event = await this.vm.submitEvent();
    if (!event) return;
    if (editingId) {
      if (wasDraft) {
        this.confirmationMessage.set(
          event.status === 'pending'
            ? 'Tu evento se ha enviado y está pendiente de aprobación por Plandeando.'
            : 'Tu evento ya está publicado en Plandeando.',
        );
        this.eventConfirmationOpen.set(true);
        return;
      }
      void this.router.navigate(
        this.vm.isAdmin
          ? ['/administracion']
          : this.vm.organizerView()
            ? ['/organizador']
            : ['/eventos/detalles', editingId],
      );
      return;
    }
    this.confirmationMessage.set(
      event.status === 'pending'
        ? 'Tu evento se ha enviado y está pendiente de aprobación por Plandeando.'
        : 'Tu evento ya está publicado en Plandeando.',
    );
    this.eventConfirmationOpen.set(true);
  }

  backToEvents(): void {
    this.eventConfirmationOpen.set(false);
    if (this.vm.isAdmin) void this.router.navigate(['/administracion']);
    else if (this.vm.organizerView()) void this.router.navigate(['/organizador']);
    else void this.router.navigate(['/eventos']);
  }

  addEventInterest(): void {
    if (this.vm.addEventInterest(this.eventInterestDraft)) this.eventInterestDraft = '';
  }

  addEnrollmentQuestion(): void {
    const questions = this.vm.newEvent.enrollmentQuestions ?? [];
    if (questions.length >= 5) return;
    this.vm.newEvent.enrollmentQuestions = [...questions, { label: '', required: false, type: 'text' }];
  }

  removeEnrollmentQuestion(index: number): void {
    const questions = this.vm.newEvent.enrollmentQuestions ?? [];
    this.vm.newEvent.enrollmentQuestions = questions.filter((_, i) => i !== index);
  }

  cancel(): void {
    const editingId = this.vm.editingId();
    void this.router.navigate(
      editingId
        ? ['/eventos/detalles', editingId]
        : [this.vm.organizerView() ? '/organizador' : '/eventos'],
    );
  }

  private async loadEventForDuplicate(id: string): Promise<void> {
    this.loadingEdit.set(true);
    this.vm.error.set('');
    try {
      const event = await firstValueFrom(this.eventsApi.eventDetails(id));
      if (!event.isCreator && !this.vm.isAdmin) {
        void this.router.navigate(['/eventos/detalles', id]);
        return;
      }
      const reunion = this.route.snapshot.queryParamMap.get('quedada') === '1';
      if (reunion && (event.status !== 'published' || !(Date.parse(event.endsAt) <= Date.now()))) {
        void this.router.navigate(['/eventos/detalles', id]);
        return;
      }
      this.vm.prepareEventDuplicate(event, reunion);
      this.furthestStep.set(this.vm.eventStepLabels.length);
      this.vm.eventStep.set(7);
      this.vm.notice.set('Revisa los datos copiados y elige una nueva fecha para el evento.');
    } catch (error) {
      this.vm.error.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo cargar el evento para duplicarlo.',
      );
      void this.router.navigate(['/eventos']);
    } finally {
      this.loadingEdit.set(false);
    }
  }

  private async loadEventForEdit(id: string): Promise<void> {
    this.loadingEdit.set(true);
    this.vm.error.set('');
    try {
      const event = await firstValueFrom(this.eventsApi.eventDetails(id));
      if (!event.isCreator && !this.vm.isAdmin) {
        void this.router.navigate(['/eventos/detalles', id]);
        return;
      }
      this.vm.prepareEventEdit(event);
    } catch (error) {
      this.vm.error.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo cargar el evento para editarlo.',
      );
      void this.router.navigate(['/eventos']);
    } finally {
      this.loadingEdit.set(false);
    }
  }
}
