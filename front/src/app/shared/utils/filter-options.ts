// Cada control ofrece las alternativas compatibles con los demás, sin limitarse a su propio valor.
export function filterOptions<Item, Filters extends object>(
  items: readonly Item[],
  draft: Filters,
  defaults: Filters,
  filter: (items: readonly Item[], filters: Filters) => Item[],
) {
  const matches = filter(items, draft);
  function except(...keys: (keyof Filters)[]) {
    if (keys.every(key => {
      const value = draft[key];
      return Array.isArray(value) ? !value.length : value === defaults[key];
    })) return matches;
    const remaining = { ...draft };
    for (const key of keys) remaining[key] = defaults[key];
    return filter(items, remaining);
  }
  return { matches, except };
}

// Mantener accesibles los extremos ya seleccionados aunque otro filtro reduzca el rango.
export function filterBounds(range: { min: number; max: number }, low: number | null, high: number | null) {
  return {
    min: Math.min(range.min, low ?? range.min, high ?? range.min),
    max: Math.max(range.max, low ?? range.max, high ?? range.max),
  };
}
