import {
  Component,
  ElementRef,
  inject,
  OnDestroy,
  Renderer2,
  viewChild,
  ChangeDetectorRef,
} from '@angular/core';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) =>
  [String(d.getFullYear()).padStart(4, '0'), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const fullDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' });

@Component({
  selector: 'app-date-picker',
  templateUrl: './date-picker.html',
  styleUrl: './date-picker.scss',
})
export class DatePicker implements OnDestroy {
  private readonly panel = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  private readonly change = inject(ChangeDetectorRef);
  private field?: HTMLInputElement;
  readonly months = Array.from({ length: 12 }, (_, i) =>
    new Date(2020, i, 1).toLocaleString('es-ES', { month: 'long' }),
  );
  readonly weekdays = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
  readonly hours = Array.from({ length: 24 }, (_, i) => pad(i));
  readonly minutes = Array.from({ length: 60 }, (_, i) => pad(i));
  days: { value: string; label: string; number: number }[] = [];
  offset = 1;
  year = 0;
  month = 0;
  selected = '';
  today = '';
  timed = false;
  hour = '';
  minute = '';

  // Captura también los campos dentro de diálogos que detienen la propagación.
  private readonly renderer = inject(Renderer2);
  private readonly listeners = ['click', 'keydown'].map((name) =>
    this.renderer.listen(
      'document',
      name,
      (event: Event) => {
        const field = event.target;
        if (
          !(field instanceof HTMLInputElement) ||
          !['date', 'datetime-local'].includes(field.type) ||
          field.readOnly ||
          field.disabled ||
          event.defaultPrevented
        )
          return;
        if (
          event instanceof KeyboardEvent &&
          !['Enter', ' ', 'F4'].includes(event.key) &&
          !(event.altKey && event.key === 'ArrowDown')
        )
          return;
        event.preventDefault();
        this.open(field);
      },
      { capture: true },
    ),
  );

  ngOnDestroy() {
    this.listeners.forEach((remove) => remove());
  }

  private open(field: HTMLInputElement) {
    this.field = field;
    this.today = iso(new Date());
    this.selected = field.value.slice(0, 10);
    this.timed = field.type === 'datetime-local';
    this.hour = field.value.slice(11, 13) || '12';
    this.minute = field.value.slice(14, 16) || '00';
    const initial =
      this.selected ||
      (this.allowed(this.today)
        ? this.today
        : (field.max && field.max < this.today ? field.max : field.min).slice(0, 10));
    this.show(+initial.slice(0, 4), +initial.slice(5, 7) - 1);
    this.change.detectChanges();
    const dialog = this.panel().nativeElement;
    dialog.showModal();
    const focus =
      dialog.querySelector<HTMLButtonElement>('.selected:enabled') ??
      dialog.querySelector<HTMLButtonElement>('.today:enabled') ??
      dialog.querySelector<HTMLButtonElement>('.days button:enabled');
    focus?.focus();
  }

  allowed(day: string) {
    const min = this.field?.min.slice(0, 10);
    const max = this.field?.max.slice(0, 10);
    return !!day && (!min || day >= min) && (!max || day <= max);
  }

  show(year: number, month: number) {
    const first = new Date(year, month, 1);
    if (!Number.isInteger(year) || first.getFullYear() < 1000 || first.getFullYear() > 9999) return;
    this.year = first.getFullYear();
    this.month = first.getMonth();
    this.offset = ((first.getDay() + 6) % 7) + 1;
    this.days = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
      const date = new Date(year, month, i + 1);
      return { value: iso(date), label: fullDate.format(date), number: i + 1 };
    });
  }

  choose(day: string) {
    this.selected = day;
    if (!this.timed) this.apply();
    else this.show(+day.slice(0, 4), +day.slice(5, 7) - 1);
  }

  apply(clear = false) {
    const field = this.field;
    if (!field || (!clear && !this.allowed(this.selected))) return;
    const value = clear
      ? ''
      : this.selected + (this.timed ? 'T' + this.hour + ':' + this.minute : '');
    this.panel().nativeElement.close();
    if (field.value === value) return;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
