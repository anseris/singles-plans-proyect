import { Component, HostListener, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { UiButton, UiCheckbox, UiDialog, UiInputText, UiPassword } from './shared/design-system';
import { SiteHeader } from './layout/site-header/site-header';
import { SinglesPlansFacade } from './core/application/singles-plans.facade';
import { SiteFooter } from './shared/components/site-footer/site-footer';
import { TurnstileWidget } from './shared/components/turnstile-widget/turnstile-widget';

@Component({
  selector: 'app-root',
  imports: [
    FormsModule,
    RouterOutlet,
    SiteHeader,
    SiteFooter,
    TurnstileWidget,
    UiButton,
    UiCheckbox,
    UiDialog,
    UiInputText,
    UiPassword,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  readonly vm = inject(SinglesPlansFacade);
  readonly showBackToTop = signal(false);
  private readonly captcha = viewChild(TurnstileWidget);

  ngOnInit(): void {
    void this.vm.initialize();
  }

  @HostListener('window:scroll')
  updateBackToTopVisibility(): void {
    this.showBackToTop.set(window.scrollY > 360);
  }

  scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async submitAuth(): Promise<void> {
    await this.vm.submitAuth();
    if (this.vm.error() || !this.vm.dialogOpen()) this.captcha()?.reset();
  }

  async requestPasswordReset(): Promise<void> {
    await this.vm.requestPasswordReset();
    if (this.vm.error() || !this.vm.dialogOpen()) this.captcha()?.reset();
  }
}
