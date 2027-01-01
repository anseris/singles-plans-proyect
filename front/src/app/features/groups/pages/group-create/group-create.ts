import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiInputText } from '../../../../shared/design-system';
import { CurrencyPipe } from '@angular/common';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { GroupDetailView } from '../../../../shared/components/group-detail-view/group-detail-view';
import { RichTextEditor } from '../../../../shared/components/rich-text-editor/rich-text-editor';
import { getProBillingOptions, proBillingDiscount, type GroupItem, type ProBillingPeriod } from '../../models/group.model';
import { GroupsService } from '../../data-access/groups.service';
import { sanitizeRichText } from '../../../../shared/utils/rich-text';

@Component({
  selector: 'app-group-create',
  imports: [FormsModule, UiButton, UiInputText, CurrencyPipe, RichTextEditor, GroupDetailView],
  templateUrl: './group-create.html',
  styleUrl: './group-create.scss',
})
export class GroupCreatePage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly groupsApi = inject(GroupsService);
  previewGroup(): GroupItem {
    return { ...this.vm.newGroup, _id: this.editingId() ?? 'vista-previa' };
  }
  readonly createdGroup = signal<GroupItem | null>(null);
  readonly editingId = signal<string | null>(null);
  readonly loadingEdit = signal(false);
  readonly savingEdit = signal(false);
  readonly furthestStep = signal(1);
  readonly proBillingOptions = computed(() => getProBillingOptions(this.vm.planSettings()));
  interestDraft = '';

  proDiscount(period: ProBillingPeriod): number {
    return proBillingDiscount(period, this.vm.planSettings());
  }

  selectProBilling(period: ProBillingPeriod): void {
    this.vm.newGroup.proBillingPeriod = period;
  }

  ngOnInit(): void {
    const editingId = this.route.snapshot.queryParamMap.get('editar');
    if (editingId) {
      void this.loadGroupForEdit(editingId);
      return;
    }
    if (!this.vm.newGroup.name.trim()) {
      this.vm.openCreateGroup();
    } else {
      this.vm.groupOpen.set(true);
      this.vm.error.set('');
      this.furthestStep.set(this.vm.groupStep());
    }
  }

  nextStep(skip = false): void {
    if (skip) this.vm.skipGroupStep();
    else this.vm.nextGroupStep();
    this.furthestStep.update((step) => Math.max(step, this.vm.groupStep()));
  }

  canGoToStep(target: number): boolean {
    const last = this.editingId() ? this.vm.groupStepLabels.length : this.furthestStep();
    return !this.loadingEdit() && !this.savingEdit() && !this.createdGroup() && target >= 1 && target <= last;
  }

  goToStep(target: number): void {
    if (!this.canGoToStep(target)) return;
    if (this.editingId() || target < this.vm.groupStep()) {
      this.vm.error.set('');
      this.vm.groupStep.set(target);
      return;
    }
    while (this.vm.groupStep() < target) {
      const previous = this.vm.groupStep();
      this.nextStep();
      if (this.vm.groupStep() === previous) break;
    }
  }

  async submit(): Promise<void> {
    if (this.createdGroup() || this.loadingEdit() || this.savingEdit()) return;
    const editingId = this.editingId();
    if (editingId) {
      if (!this.vm.newGroup.name.trim()) {
        this.goToStep(1);
        this.vm.error.set('Escribe el nombre del grupo.');
        return;
      }
      const description = sanitizeRichText(this.vm.newGroup.description);
      if (!description.trim()) {
        this.goToStep(5);
        this.vm.error.set('Escribe la descripción del grupo.');
        return;
      }
      this.savingEdit.set(true);
      this.vm.error.set('');
      try {
        const group = await firstValueFrom(
          this.groupsApi.updateGroup(editingId, {
            ...this.vm.newGroup,
            name: this.vm.newGroup.name.trim(),
            description,
            city: this.vm.newGroup.city.trim(),
          }),
        );
        this.vm.groups.update((groups) => groups.map((item) => item._id === group._id ? group : item));
        this.vm.myGroups.update((groups) => groups.map((item) => item._id === group._id ? group : item));
        this.vm.allGroups.update((groups) => groups.map((item) => item._id === group._id ? group : item));
        this.vm.groupsNeedRefresh.set(true);
        void this.router.navigate([
          this.vm.adminView()
            ? '/administracion'
            : this.vm.organizerView()
              ? '/organizador'
              : '/grupos/' + group._id,
        ]);
      } catch (error) {
        this.vm.error.set(
          error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
            ? error.error.message
            : 'No se pudo guardar el grupo. Inténtalo de nuevo.',
        );
      } finally {
        this.savingEdit.set(false);
      }
      return;
    }
    if (this.vm.newGroup.plan === 'pro') {
      this.vm.error.set('');
      void this.router.navigate(['/grupos/crear/pago']);
      return;
    }
    const group = await this.vm.submitGroup();
    if (group) this.createdGroup.set(group);
  }

  private async loadGroupForEdit(id: string): Promise<void> {
    this.loadingEdit.set(true);
    this.vm.error.set('');
    try {
      const [details, interests] = await Promise.all([
        firstValueFrom(this.groupsApi.groupDetails(id)),
        firstValueFrom(this.groupsApi.allInterests()),
      ]);
      if (!this.vm.isAdmin && this.vm.user()?.id !== details.createdById) {
        void this.router.navigate(['/grupos', id]);
        return;
      }
      this.editingId.set(id);
      this.vm.newGroup = {
        ...details.group,
        imageUrl: details.group.imageUrl ?? '',
        interests: details.group.interests ?? [],
        plan: details.group.plan ?? 'standard',
        proBillingPeriod: details.group.proBillingPeriod ?? 'monthly',
      };
      this.vm.availableGroupInterests.set(interests);
      this.vm.newGroupInterestOptions.set(
        this.vm.newGroup.interests.filter(
          (interest) => !interests.some((available) => available.name === interest),
        ),
      );
      this.vm.groupStep.set(1);
    } catch (error) {
      this.vm.error.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo cargar el grupo para editarlo.',
      );
      void this.router.navigate(['/eventos']);
    } finally {
      this.loadingEdit.set(false);
    }
  }

  async createInterest(): Promise<void> {
    const name = this.interestDraft.trim();
    if (!name) return;
    this.vm.addGroupInterest(name);
    this.interestDraft = '';
  }

  createEvent(): void {
    const group = this.createdGroup();
    if (!group) return;
    void this.router.navigate(['/eventos/crear'], { queryParams: { grupo: group._id } });
  }

  cancel(): void {
    const groupId = this.editingId();
    void this.router.navigate(
      groupId
        ? ['/grupos', groupId]
        : [this.vm.organizerView() || this.vm.isSuperusuario ? '/organizador' : '/eventos'],
    );
  }
}
