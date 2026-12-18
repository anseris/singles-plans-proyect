import { Component, model, signal } from '@angular/core';
import { preparePhoto } from '../../utils/photo';

@Component({
  selector: 'app-photo-picker',
  templateUrl: './photo-picker.html',
  styleUrl: './photo-picker.scss',
})
export class PhotoPicker {
  readonly photos = model.required<string[]>();
  readonly busy = model(false);
  readonly error = signal('');

  remove(index: number) {
    this.photos.update((photos) => photos.filter((_, i) => i !== index));
    this.error.set('');
  }

  async attach(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.error.set('');
    this.busy.set(true);
    try {
      const photos = [...this.photos()];
      for (const file of files) {
        photos.push(await preparePhoto(file));
        if (photos.reduce((size, photo) => size + photo.length, 0) > 4_000_000) {
          this.error.set('No se añadieron las fotos. Elige menos imágenes o reduce el tamaño.');
          return;
        }
      }
      this.photos.set(photos);
    } catch {
      this.error.set('No se añadieron las fotos. Comprueba que sean JPG, PNG o WebP válidas.');
    } finally {
      this.busy.set(false);
    }
  }
}
