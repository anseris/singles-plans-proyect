import { NgClass } from '@angular/common';
import { afterRenderEffect, Component, ElementRef, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'p-dialog',
  imports: [NgClass],
  template: `
    @if (visible()) {
      <dialog #panel class="sp-dialog-backdrop" role="dialog" [attr.aria-modal]="modal()"
        [attr.aria-label]="header() || 'Diálogo'"
        (click)="onBackdropClick()" (keydown.escape)="$event.stopPropagation(); $event.preventDefault(); onEscape()"
        (cancel)="$event.preventDefault(); onEscape()">
        <section
          class="sp-dialog"
          [ngClass]="styleClass()"
          (click)="$event.stopPropagation()"
        >
          <header class="sp-dialog-header">
            <h2>{{ header() }}</h2>
            <button
              class="sp-dialog-close"
              type="button"
              aria-label="Cerrar"
              (click)="close()"
            >
              <i class="pi pi-times" aria-hidden="true"></i>
            </button>
          </header>
          <div class="sp-dialog-content">
            <ng-content />
          </div>
        </section>
      </dialog>
    }
  `,
})
export class UiDialog {
  readonly visible = input(false);
  readonly header = input('');
  readonly styleClass = input('');
  readonly dismissableMask = input(false);
  readonly closeOnEscape = input(true);
  readonly modal = input(true);
  readonly draggable = input(false);
  readonly resizable = input(false);

  readonly visibleChange = output<boolean>();
  private readonly panel = viewChild<ElementRef<HTMLDialogElement>>('panel');

  constructor() {
    afterRenderEffect((onCleanup) => {
      const dialog = this.panel()?.nativeElement;
      if (!dialog) return;
      const previous = document.activeElement;
      if (typeof dialog.showModal !== 'function') {
        dialog.setAttribute('open', '');
        dialog.querySelector<HTMLElement>('.sp-dialog-close')?.focus();
      } else if (this.modal()) dialog.showModal();
      else dialog.show();
      onCleanup(() => {
        dialog.close?.();
        if (previous instanceof HTMLElement && previous.isConnected &&
            document.activeElement === document.body) {
          previous.focus({ preventScroll: true });
        }
      });
    });
  }

  close(): void {
    this.visibleChange.emit(false);
  }

  onBackdropClick(): void {
    if (this.dismissableMask()) this.close();
  }

  onEscape(): void {
    if (this.visible() && this.closeOnEscape()) this.close();
  }
}
