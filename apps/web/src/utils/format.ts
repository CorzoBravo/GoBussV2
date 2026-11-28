const currencyFormatter = new Intl.NumberFormat('es-EC', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const shortDateFormatter = new Intl.DateTimeFormat('es-EC', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Guayaquil',
});

const dayMonthFormatter = new Intl.DateTimeFormat('es-EC', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Guayaquil',
});

export function formatCurrencyEC(amount: number): string {
  return currencyFormatter.format(Number.isFinite(amount) ? amount : 0);
}

export function formatTripDateShort(fechaIso: string): string {
  if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) return fechaIso;
  const dt = new Date(`${fechaIso}T12:00:00-05:00`);
  return shortDateFormatter.format(dt).replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
}

export function formatDayMonth(fechaIso: string): string {
  if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) return fechaIso;
  const dt = new Date(`${fechaIso}T12:00:00-05:00`);
  return dayMonthFormatter.format(dt).replace(/[.,]/g, '').trim();
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}
