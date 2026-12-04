import { AfterViewInit, Directive, ElementRef, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import type { PhotonFeature, PhotonPlaceSuggestion, PhotonSearchResponse } from '../models/photon.types';

const PHOTON_API_URL = 'https://photon.komoot.io/api/';
const MIN_QUERY_LENGTH = 3;
const DEBOUNCE_MS = 400;

let suggestionListId = 0;

@Directive({
  selector: '[appPhotonPlaceAutocomplete]',
  standalone: true,
})
export class PhotonPlaceAutocompleteDirective implements AfterViewInit, OnDestroy {
  @Input() placeSearchContext = '';
  @Output() readonly placeSelected = new EventEmitter<{
    name: string;
    address: string;
    placeId: string;
    latitude: number | null;
    longitude: number | null;
  }>();
  @Output() readonly placeError = new EventEmitter<string>();

  private readonly input: HTMLInputElement;
  private readonly suggestions: HTMLDivElement;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private activeRequest: AbortController | null = null;
  private requestId = 0;
  private activeSuggestion = -1;
  private predictions: PhotonPlaceSuggestion[] = [];
  private suppressNextSearch = false;

  constructor(host: ElementRef<HTMLInputElement>) {
    this.input = host.nativeElement;
    this.suggestions = document.createElement('div');
    this.suggestions.id = `place-suggestions-${++suggestionListId}`;
    this.suggestions.className = 'place-suggestions';
    this.suggestions.setAttribute('role', 'listbox');
    this.suggestions.hidden = true;
    this.input.setAttribute('aria-autocomplete', 'list');
    this.input.setAttribute('aria-controls', this.suggestions.id);
    this.input.setAttribute('aria-expanded', 'false');
    this.input.parentElement?.append(this.suggestions);
    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('keydown', this.onKeydown);
    this.suggestions.addEventListener('click', this.onSuggestionClick);
  }

  ngAfterViewInit(): void {
    this.onInput();
  }

  ngOnDestroy(): void {
    clearTimeout(this.debounceTimer);
    this.activeRequest?.abort();
    this.input.removeEventListener('input', this.onInput);
    this.input.removeEventListener('keydown', this.onKeydown);
    this.suggestions.removeEventListener('click', this.onSuggestionClick);
    this.suggestions.remove();
  }

  private readonly onInput = (): void => {
    if (this.suppressNextSearch) {
      this.suppressNextSearch = false;
      this.closeSuggestions();
      return;
    }
    const query = this.input.value.trim();
    const requestId = ++this.requestId;
    clearTimeout(this.debounceTimer);
    this.activeRequest?.abort();
    this.activeRequest = null;

    if (query.length < MIN_QUERY_LENGTH) {
      this.closeSuggestions();
      return;
    }

    this.debounceTimer = setTimeout(() => void this.fetchSuggestions(query, requestId), DEBOUNCE_MS);
  };

  private readonly onKeydown = (event: KeyboardEvent): void => {
    const options = this.suggestions.querySelectorAll<HTMLButtonElement>('[role="option"]');
    if (event.key === 'Escape') {
      this.closeSuggestions();
      return;
    }
    if (options.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      this.activeSuggestion =
        this.activeSuggestion < 0
          ? direction === 1
            ? 0
            : options.length - 1
          : (this.activeSuggestion + direction + options.length) % options.length;
      options.forEach((option, index) =>
        option.setAttribute('aria-selected', String(index === this.activeSuggestion)),
      );
    } else if (event.key === 'Enter' && !this.suggestions.hidden) {
      event.preventDefault();
      options[this.activeSuggestion >= 0 ? this.activeSuggestion : 0]?.click();
    }
  };

  private readonly onSuggestionClick = (event: MouseEvent): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-suggestion-index]');
    if (!button) return;
    const prediction = this.predictions[Number(button.dataset['suggestionIndex'])];
    if (prediction) this.selectPrediction(prediction);
  };

  private async fetchSuggestions(query: string, requestId: number): Promise<void> {
    const controller = new AbortController();
    this.activeRequest = controller;
    const url = new URL(PHOTON_API_URL);
    const searchContext = this.placeSearchContext.trim();
    url.searchParams.set('q', [query, searchContext].filter(Boolean).join(', '));
    url.searchParams.set('limit', '5');

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`Photon respondió con el estado ${response.status}.`);
      const results = (await response.json()) as PhotonSearchResponse;
      if (requestId !== this.requestId || query !== this.input.value.trim()) return;
      this.predictions = (results.features ?? [])
        .map((feature) => this.toSuggestion(feature))
        .filter((suggestion): suggestion is PhotonPlaceSuggestion => suggestion !== null);
      this.renderSuggestions();
    } catch {
      if (!controller.signal.aborted && requestId === this.requestId) {
        this.closeSuggestions();
        this.placeError.emit('No se pudieron cargar sugerencias de lugares. Puedes escribir el punto manualmente.');
      }
    } finally {
      if (this.activeRequest === controller) this.activeRequest = null;
    }
  }

  private toSuggestion(feature: PhotonFeature): PhotonPlaceSuggestion | null {
    const properties = feature.properties;
    if (!properties) return null;

    const street = [properties.street, properties.housenumber].filter(Boolean).join(' ');
    const address = [
      street,
      properties.postcode,
      properties.city,
      properties.district,
      properties.state,
      properties.country,
    ]
      .filter((part, index, parts): part is string => !!part && parts.indexOf(part) === index)
      .join(', ');
    const name = properties.name?.trim() || street || properties.city || address;
    if (!name || !address) return null;

    const [longitude, latitude] = feature.geometry?.coordinates ?? [];
    const placeId =
      properties.osm_id !== undefined
        ? `osm:${properties.osm_type ?? 'place'}:${properties.osm_id}`
        : '';

    return {
      name,
      address,
      placeId,
      latitude: typeof latitude === 'number' ? latitude : null,
      longitude: typeof longitude === 'number' ? longitude : null,
    };
  }

  private renderSuggestions(): void {
    this.suggestions.replaceChildren();
    this.activeSuggestion = -1;
    this.predictions.forEach((prediction, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'place-suggestion';
      button.dataset['suggestionIndex'] = String(index);
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', 'false');
      const mainText = document.createElement('strong');
      mainText.textContent = prediction.name;
      button.append(mainText);
      if (prediction.address !== prediction.name) {
        const secondaryText = document.createElement('small');
        secondaryText.textContent = prediction.address;
        button.append(secondaryText);
      }
      this.suggestions.append(button);
    });
    this.suggestions.hidden = this.predictions.length === 0;
    this.input.setAttribute('aria-expanded', String(!this.suggestions.hidden));
  }

  private selectPrediction(prediction: PhotonPlaceSuggestion): void {
    this.suppressNextSearch = true;
    this.input.value = prediction.name;
    this.input.dispatchEvent(new Event('input', { bubbles: true }));
    this.placeSelected.emit(prediction);
    this.closeSuggestions();
  }

  private closeSuggestions(): void {
    this.suggestions.hidden = true;
    this.suggestions.replaceChildren();
    this.predictions = [];
    this.activeSuggestion = -1;
    this.input.setAttribute('aria-expanded', 'false');
  }
}
