import { Component, input } from '@angular/core';
import type { passwordChecks } from '../../../core/auth/password-checks';

@Component({
  selector: 'app-password-checks',
  templateUrl: './password-checks.html',
  styleUrl: './password-checks.scss',
})
export class PasswordChecks {
  readonly checks = input.required<ReturnType<typeof passwordChecks>>();
}
