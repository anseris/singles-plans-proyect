import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RichText } from '../../../../shared/components/rich-text/rich-text';
import { RichTextEditor } from '../../../../shared/components/rich-text-editor/rich-text-editor';
import { UiButton, UiDialog, UiInputText } from '../../../../shared/design-system';
import { richTextToPlainText, sanitizeRichText } from '../../../../shared/utils/rich-text';
import { AdminService } from '../../data-access/admin.service';
import type { AdminTripInsuranceInput } from '../../data-access/admin.service';
import type {
  AdminTrip,
  DepartureOption,
  AdminTripCategory,
  AdminTripInsurancePlan,
  AdminTripSeason,
} from '../../models/admin-trip.model';
import { TripChecklistEditor } from './trip-checklist-editor';
import { AdminTripCreateWizard } from './admin-trip-create/admin-trip-create';
import { departureLabel, publicationLabels } from '../../../trips/models/trip.model';

type AdminTripsPageView =
  | 'trip-manage'
  | 'trip-create'
  | 'trip-edit'
  | 'trip-list'
  | 'trip-categories'
  | 'trip-category-list'
  | 'trip-category-create'
  | 'trip-seasons'
  | 'trip-season-list'
  | 'trip-season-create'
  | 'trip-insurances'
  | 'trip-insurance-list'
  | 'trip-insurance-create';

@Component({
  selector: 'app-admin-trips',
  imports: [
    DecimalPipe,
    FormsModule,
    RouterLink,
    RichText,
    RichTextEditor,
    UiButton,
    UiDialog,
    UiInputText,
    TripChecklistEditor,
    AdminTripCreateWizard,
  ],
  templateUrl: './admin-trips.html',
  styleUrl: './admin-trips.scss',
})
export class AdminTripsPage {
  readonly publicationLabels = publicationLabels;
  readonly departureLabel = departureLabel;
  private readonly adminApi = inject(AdminService);
  private readonly router = inject(Router);

  readonly page = input.required<AdminTripsPageView>();
  readonly tripId = input<string | null>(null);
  readonly trips = signal<AdminTrip[]>([]);
  readonly departures = signal<DepartureOption[]>([]);
  readonly conversions = signal<import('../../../../features/trips/models/trip.model').TripConversion[]>([]);
  readonly conversionsLoading = signal(false);
  readonly tripToEdit = signal<AdminTrip | null>(null);
  readonly tripEditLoading = signal(false);
  readonly categories = signal<AdminTripCategory[]>([]);
  readonly seasons = signal<AdminTripSeason[]>([]);
  readonly insurances = signal<AdminTripInsurancePlan[]>([]);
  readonly loading = signal(false);
  readonly categoriesLoading = signal(false);
  readonly seasonsLoading = signal(false);
  readonly insurancesLoading = signal(false);
  readonly categoriesSaving = signal(false);
  readonly seasonsSaving = signal(false);
  readonly insurancesSaving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly insuranceDetails = signal<AdminTripInsurancePlan | null>(null);
  readonly editingCategoryId = signal<string | null>(null);
  readonly editingSeasonId = signal<string | null>(null);
  readonly editingInsuranceId = signal<string | null>(null);
  categoryDraft = '';
  categoryEditDraft = '';
  seasonDraft = '';
  seasonEditDraft = '';
  insuranceNameDraft = '';
  insuranceCoverageDraft = '';
  insurancePriceDraft: number | null = 0;

  constructor() {
    effect(() => {
      if (this.page() === 'trip-list') void this.loadTrips();
      if (this.page() === 'trip-create') void this.loadDepartures();
      const tripId = this.tripId();
      if (this.page() === 'trip-edit' && tripId) void this.loadTripForEdit(tripId);
      if (this.page() === 'trip-category-list') void this.loadCategories();
      if (this.page() === 'trip-season-list') void this.loadSeasons();
      if (this.page() === 'trip-insurance-list') void this.loadInsurances();
    });
  }

  pageTitle(): string {
    return {
      'trip-manage': 'Viajes',
      'trip-create': 'Añadir viaje',
      'trip-edit': 'Editar viaje',
      'trip-list': 'Gestionar los viajes',
      'trip-categories': 'Categorías',
      'trip-category-list': 'Categorías',
      'trip-category-create': 'Añadir categoría',
      'trip-seasons': 'Época del año',
      'trip-season-list': 'Época del año',
      'trip-season-create': 'Añadir época',
      'trip-insurances': 'Seguros',
      'trip-insurance-list': 'Seguros',
      'trip-insurance-create': 'Añadir seguro',
    }[this.page()];
  }

  pageDescription(): string {
    return {
      'trip-manage': 'Añade viajes nuevos o gestiona los que ya has creado.',
      'trip-create': 'Completa los datos del viaje para añadirlo al catálogo.',
      'trip-edit': 'Actualiza los datos del viaje seleccionado.',
      'trip-list': 'Consulta los viajes que has añadido.',
      'trip-categories': 'Consulta las categorías existentes o añade una nueva.',
      'trip-category-list': 'Edita o elimina las categorías disponibles para los viajes.',
      'trip-category-create': 'Crea una categoría para clasificar los viajes.',
      'trip-seasons': 'Consulta las épocas existentes o añade una nueva.',
      'trip-season-list': 'Edita o elimina las épocas disponibles para filtrar los viajes.',
      'trip-season-create': 'Crea una época del año para filtrar los viajes.',
      'trip-insurances': 'Consulta los seguros existentes o añade uno nuevo.',
      'trip-insurance-list': 'Consulta, edita o elimina los seguros que se ofertan en los viajes.',
      'trip-insurance-create': 'Añade un seguro con sus coberturas y precio.',
    }[this.page()];
  }

  onTripCreated(trip: AdminTrip): void {
    this.departures.update(items => [...items, trip]);
    this.error.set('');
    this.notice.set(`Viaje «${trip.title}» añadido correctamente.`);
  }

  onTripUpdated(trip: AdminTrip): void {
    this.notice.set(`Viaje «${trip.title}» actualizado correctamente.`);
    void this.router.navigate(['/administracion/viajes/listado']);
  }

  private async loadDepartures() {
    try {
      this.departures.set(await firstValueFrom(this.adminApi.departureOptions()));
    } catch {
      this.error.set('No se pudieron cargar las salidas para vincular fechas.');
    }
  }

  async loadTripForEdit(id: string): Promise<void> {
    this.tripEditLoading.set(true);
    this.error.set('');
    try {
      const trips = await firstValueFrom(this.adminApi.listTrips());
      this.departures.set(trips.filter(item => item._id !== id));
      const trip = trips.find((item) => item._id === id);
      if (!trip) {
        this.tripToEdit.set(null);
        this.error.set('No se encontró el viaje que quieres editar.');
        return;
      }
      this.tripToEdit.set(trip);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo cargar el viaje para editarlo.'));
    } finally {
      this.tripEditLoading.set(false);
    }
  }

  async loadTrips(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const trips = await firstValueFrom(this.adminApi.listTrips());
      this.trips.set(trips);
      void firstValueFrom(this.adminApi.listTripConversions())
        .then((items) => this.conversions.set(items))
        .catch(() => this.conversions.set([]));
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudieron cargar los viajes.'));
    } finally {
      this.loading.set(false);
    }
  }

  async loadCategories(): Promise<void> {
    this.categoriesLoading.set(true);
    this.error.set('');
    try {
      this.categories.set(await firstValueFrom(this.adminApi.listTripCategories()));
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudieron cargar las categorías.'));
    } finally {
      this.categoriesLoading.set(false);
    }
  }

  async loadSeasons(): Promise<void> {
    this.seasonsLoading.set(true);
    this.error.set('');
    try {
      this.seasons.set(await firstValueFrom(this.adminApi.listTripSeasons()));
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudieron cargar las épocas del año.'));
    } finally {
      this.seasonsLoading.set(false);
    }
  }

  async loadInsurances(): Promise<void> {
    this.insurancesLoading.set(true);
    this.error.set('');
    try {
      this.insurances.set(await firstValueFrom(this.adminApi.listTripInsurances()));
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudieron cargar los seguros.'));
    } finally {
      this.insurancesLoading.set(false);
    }
  }

  async createCategory(): Promise<void> {
    const name = this.categoryDraft.trim();
    if (!name) return;

    this.categoriesSaving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const category = await firstValueFrom(this.adminApi.createTripCategory(name));
      this.categories.update((items) =>
        [...items, category].sort((a, b) => a.name.localeCompare(b.name, 'es')),
      );
      this.categoryDraft = '';
      this.notice.set(`Categoría «${category.name}» añadida.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo añadir la categoría.'));
    } finally {
      this.categoriesSaving.set(false);
    }
  }

  startEditCategory(category: AdminTripCategory): void {
    this.editingCategoryId.set(category._id);
    this.categoryEditDraft = category.name;
    this.error.set('');
  }

  cancelEditCategory(): void {
    this.editingCategoryId.set(null);
    this.categoryEditDraft = '';
  }

  async saveCategory(category: AdminTripCategory): Promise<void> {
    const name = this.categoryEditDraft.trim();
    if (!name) {
      this.error.set('Escribe el nombre de la categoría.');
      return;
    }
    this.categoriesSaving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const updated = await firstValueFrom(this.adminApi.updateTripCategory(category._id, name));
      this.categories.update((items) =>
        items.map((item) => (item._id === updated._id ? updated : item)),
      );
      this.cancelEditCategory();
      this.notice.set(`Categoría «${updated.name}» actualizada.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo actualizar la categoría.'));
    } finally {
      this.categoriesSaving.set(false);
    }
  }

  async deleteCategory(category: AdminTripCategory): Promise<void> {
    if (!window.confirm(`¿Eliminar la categoría «${category.name}»?`)) return;
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.adminApi.deleteTripCategory(category._id));
      this.categories.update((items) => items.filter((item) => item._id !== category._id));
      this.notice.set(`Categoría «${category.name}» eliminada.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo eliminar la categoría.'));
    }
  }

  async createSeason(): Promise<void> {
    const name = this.seasonDraft.trim();
    if (!name) return;

    this.seasonsSaving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const season = await firstValueFrom(this.adminApi.createTripSeason(name));
      this.seasons.update((items) =>
        [...items, season].sort((a, b) => a.name.localeCompare(b.name, 'es')),
      );
      this.seasonDraft = '';
      this.notice.set(`Época «${season.name}» añadida.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo añadir la época del año.'));
    } finally {
      this.seasonsSaving.set(false);
    }
  }

  startEditSeason(season: AdminTripSeason): void {
    this.editingSeasonId.set(season._id);
    this.seasonEditDraft = season.name;
    this.error.set('');
  }

  cancelEditSeason(): void {
    this.editingSeasonId.set(null);
    this.seasonEditDraft = '';
  }

  async saveSeason(season: AdminTripSeason): Promise<void> {
    const name = this.seasonEditDraft.trim();
    if (!name) {
      this.error.set('Escribe el nombre de la época.');
      return;
    }
    this.seasonsSaving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const updated = await firstValueFrom(this.adminApi.updateTripSeason(season._id, name));
      this.seasons.update((items) =>
        items.map((item) => (item._id === updated._id ? updated : item)),
      );
      this.cancelEditSeason();
      this.notice.set(`Época «${updated.name}» actualizada.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo actualizar la época del año.'));
    } finally {
      this.seasonsSaving.set(false);
    }
  }

  async deleteSeason(season: AdminTripSeason): Promise<void> {
    if (!window.confirm(`¿Eliminar la época «${season.name}»?`)) return;
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.adminApi.deleteTripSeason(season._id));
      this.seasons.update((items) => items.filter((item) => item._id !== season._id));
      this.notice.set(`Época «${season.name}» eliminada.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo eliminar la época del año.'));
    }
  }

  startEditInsurance(insurance: AdminTripInsurancePlan): void {
    this.editingInsuranceId.set(insurance._id);
    this.insuranceNameDraft = insurance.name;
    this.insuranceCoverageDraft = insurance.coverage.map((item) => sanitizeRichText(item)).join('');
    this.insurancePriceDraft = insurance.price;
    this.error.set('');
  }

  cancelEditInsurance(): void {
    this.editingInsuranceId.set(null);
    this.clearInsuranceDraft();
  }

  showInsuranceDetails(insurance: AdminTripInsurancePlan): void {
    this.insuranceDetails.set(insurance);
  }

  closeInsuranceDetails(visible: boolean): void {
    if (!visible) this.insuranceDetails.set(null);
  }

  async saveInsurance(): Promise<void> {
    const name = this.insuranceNameDraft.trim();
    const price = Number(this.insurancePriceDraft);
    const coverage = this.coverageBlocks(this.insuranceCoverageDraft);
    if (!name) {
      this.error.set('Escribe el nombre del seguro.');
      return;
    }
    if (coverage.length > 20) {
      this.error.set('Puedes añadir un máximo de 20 bloques de cobertura.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      this.error.set('El precio debe ser un número igual o mayor que cero.');
      return;
    }

    const input: AdminTripInsuranceInput = { name, coverage, price };
    const editingId = this.editingInsuranceId();
    this.insurancesSaving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const updated = editingId
        ? await firstValueFrom(this.adminApi.updateTripInsurance(editingId, input))
        : await firstValueFrom(this.adminApi.createTripInsurance(input));
      if (editingId) {
        this.insurances.update((items) =>
          items.map((item) => (item._id === updated._id ? updated : item)),
        );
        this.notice.set(`Seguro «${updated.name}» actualizado.`);
        this.cancelEditInsurance();
      } else {
        this.clearInsuranceDraft();
        this.notice.set(`Seguro «${updated.name}» añadido.`);
      }
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo guardar el seguro.'));
    } finally {
      this.insurancesSaving.set(false);
    }
  }

  async deleteInsurance(insurance: AdminTripInsurancePlan): Promise<void> {
    if (!window.confirm(`¿Eliminar el seguro «${insurance.name}»?`)) return;
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.adminApi.deleteTripInsurance(insurance._id));
      this.insurances.update((items) => items.filter((item) => item._id !== insurance._id));
      this.notice.set(`Seguro «${insurance.name}» eliminado.`);
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo eliminar el seguro.'));
    }
  }

  async deleteTrip(trip: AdminTrip): Promise<void> {
    if (!window.confirm(`¿Eliminar el viaje «${trip.title}»?`)) return;
    this.error.set('');
    this.notice.set('');
    try {
      await firstValueFrom(this.adminApi.deleteTrip(trip._id));
      this.trips.update((items) => items.filter((item) => item._id !== trip._id));
      this.notice.set('Viaje eliminado.');
    } catch (error) {
      this.error.set(this.errorMessage(error, 'No se pudo eliminar el viaje.'));
    }
  }

  formatDate(date: string): string {
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(date));
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string') {
      return error.error.message;
    }
    return fallback;
  }

  private clearInsuranceDraft(): void {
    this.insuranceNameDraft = '';
    this.insuranceCoverageDraft = '';
    this.insurancePriceDraft = 0;
  }

  private coverageBlocks(value: string): string[] {
    const sanitized = sanitizeRichText(value);
    if (!richTextToPlainText(sanitized)) return [];
    if (typeof document === 'undefined') return [sanitized];

    const container = document.createElement('div');
    container.innerHTML = sanitized;
    return Array.from(container.childNodes)
      .map((node) =>
        node.nodeType === Node.ELEMENT_NODE
          ? (node as HTMLElement).outerHTML
          : sanitizeRichText(node.textContent),
      )
      .filter((block) => richTextToPlainText(block).length > 0);
  }
}
