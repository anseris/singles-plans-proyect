import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { AdminService } from '../../data-access/admin.service';
import { AdminNotifications } from '../../data-access/admin-notifications.service';
import type { ReportedComment, ReportedPost } from '../../models/admin-report.model';
import { UiButton } from '../../../../shared/design-system';

@Component({
  selector: 'app-post-reports',
  imports: [UiButton],
  templateUrl: './post-reports.html',
  styleUrl: './post-reports.scss',
})
export class PostReports {
  private readonly api = inject(AdminService);
  private readonly alerts = inject(AdminNotifications);
  readonly posts = rxResource({ stream: () => this.api.reportedPosts() });
  readonly comments = rxResource({ stream: () => this.api.reportedComments() });
  readonly saving = signal(false);
  readonly error = signal('');
  readonly removing = signal('');
  readonly removingComment = signal('');
  async review(post: ReportedPost, action: 'keep' | 'remove') {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.api.reviewPost(post, action));
      this.posts.reload();
      this.alerts.refresh();
    } catch {
      this.error.set('No se pudo completar la revisión. Actualiza la lista.');
    } finally {
      this.saving.set(false);
      this.removing.set('');
    }
  }

  async reviewComment(comment: ReportedComment, action: 'keep' | 'remove') {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.api.reviewComment(comment, action));
      this.comments.reload();
      this.alerts.refresh();
    } catch {
      this.error.set('No se pudo completar la revisión. Actualiza la lista.');
    } finally {
      this.saving.set(false);
      this.removingComment.set('');
    }
  }
}
