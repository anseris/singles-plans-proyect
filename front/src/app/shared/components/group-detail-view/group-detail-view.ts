import { Component, computed, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';
import type { GroupItem } from '../../../features/groups/models/group.model';
import { richTextToPlainText } from '../../utils/rich-text';
import { RichText } from '../rich-text/rich-text';

@Component({
  selector: 'app-group-detail-view',
  imports: [RichText],
  templateUrl: './group-detail-view.html',
  styleUrl: './group-detail-view.scss',
})
export class GroupDetailView {
  private readonly router = inject(Router);
  readonly group = input.required<GroupItem>();
  readonly createdByName = input('');
  readonly createdById = input('');
  readonly memberCount = input(0);
  readonly eventCount = input(0);
  readonly creatorSelected = output<string>();
  readonly hasDescription = computed(() => richTextToPlainText(this.group().description).length > 0);

  openCreator(): void {
    const id = this.createdById();
    if (id) this.creatorSelected.emit(id);
  }

  stars(rating: number): string {
    const rounded = Math.round(rating);
    return '★★★★★'.slice(0, rounded) + '☆☆☆☆☆'.slice(0, 5 - rounded);
  }

  ratingAverageLabel(): string {
    return (this.group().ratingAverage ?? 0).toLocaleString('es-ES', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }

  openReviews(): void {
    void this.router.navigate(['/grupos', this.group()._id, 'resenas']);
  }
}
