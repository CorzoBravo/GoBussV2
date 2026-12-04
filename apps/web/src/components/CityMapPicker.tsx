import { useEffect, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import type LType from 'leaflet';
import { apiFetch } from '../services/api';

interface CityMapPickerProps {
  isOpen: boolean;
  cityName?: string;
  initialLat?: number | null;
  initialLng?: number | null;
  onConfirm: (coords: { latitud: number; longitud: number }) => void;
  onClose: () => void;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export const CityMapPicker = ({
  isOpen,
  cityName = '',
  initialLat = null,
  initialLng = null,
  onConfirm,
  onClose,
}: CityMapPickerProps) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const markerRef = useRef<LType.CircleMarker | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);

  const [query, setQuery] = useState(cityName);
  const [searching, setSearching] = useState(false);
  const [mapLoading, setMapLoading] = useState(true);
  const [picked, setPicked] = useState<{ latitud: number; longitud: number } | null>(() =>
    initialLat != null && initialLng != null && Number.isFinite(initialLat) && Number.isFinite(initialLng)
      ? { latitud: round4(initialLat), longitud: round4(initialLng) }
      : null
  );

  useEffect(() => {
    setQuery(cityName);
  }, [cityName]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let rafId: number | undefined;
    let observer: ResizeObserver | undefined;

    const hasInit =
      initialLat != null && initialLng != null && Number.isFinite(initialLat) && Number.isFinite(initialLng);
    setPicked(hasInit ? { latitud: round4(initialLat!), longitud: round4(initialLng!) } : null);
    setMapLoading(true);

    (async () => {
      try {
        const [leafletMod] = await Promise.all([
          import('leaflet'),
          import('leaflet/dist/leaflet.css'),
        ]);
        if (cancelled || !mapContainerRef.current) return;

        const L = ((leafletMod as unknown as { default?: typeof LType }).default ?? leafletMod) as typeof LType;
        leafletRef.current = L;

        const center: [number, number] = hasInit ? [initialLat!, initialLng!] : [-1.55, -78.5];
        const zoom = hasInit ? 12 : 7;

        const map = L.map(mapContainerRef.current, { center, zoom });
        mapRef.current = map;

        const base = import.meta.env.VITE_API_URL || '/api';
        L.tileLayer(`${base}/rutas/mapa/tiles/{z}/{x}/{y}.png`, {
          maxZoom: 18,
          attribution: '&copy; OpenStreetMap',
        }).addTo(map);

        const placeMarker = (lat: number, lng: number) => {
          const rLat = round4(lat);
          const rLng = round4(lng);
          if (markerRef.current) {
            markerRef.current.setLatLng([rLat, rLng]);
          } else {
            markerRef.current = L.circleMarker([rLat, rLng], {
              radius: 9,
              color: '#0369a1',
              fillColor: '#0284c7',
              fillOpacity: 0.9,
              weight: 2.5,
            }).addTo(map);
          }
          setPicked({ latitud: rLat, longitud: rLng });
        };

        if (hasInit) {
          placeMarker(initialLat!, initialLng!);
        }

        map.on('click', (e: LType.LeafletMouseEvent) => {
          placeMarker(e.latlng.lat, e.latlng.lng);
        });

        const refreshSize = () => {
          if (!cancelled) map.invalidateSize({ animate: false });
        };

        if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
          observer = new ResizeObserver(refreshSize);
          observer.observe(mapContainerRef.current);
        }
        rafId = requestAnimationFrame(refreshSize);
        resizeTimer = setTimeout(refreshSize, 120);
      } catch {
        if (!cancelled) {
          toast.error('No pudimos cargar el mapa interactivo.');
        }
      } finally {
        if (!cancelled) setMapLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (resizeTimer) clearTimeout(resizeTimer);
      if (rafId !== undefined) cancelAnimationFrame(rafId);
      observer?.disconnect();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [isOpen, initialLat, initialLng]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (clean.length < 2) {
      toast.info('Escribe al menos 2 caracteres para buscar una ciudad.');
      return;
    }
    setSearching(true);
    try {
      const res = await apiFetch<{ latitud: number; longitud: number }>(
        `/rutas/ciudades/geocodificar?q=${encodeURIComponent(clean)}`
      );
      const rLat = round4(res.latitud);
      const rLng = round4(res.longitud);
      setPicked({ latitud: rLat, longitud: rLng });
      const map = mapRef.current;
      const L = leafletRef.current;
      if (map && L) {
        map.setView([rLat, rLng], 13);
        if (markerRef.current) {
          markerRef.current.setLatLng([rLat, rLng]);
        } else {
          markerRef.current = L.circleMarker([rLat, rLng], {
            radius: 9,
            color: '#0369a1',
            fillColor: '#0284c7',
            fillOpacity: 0.9,
            weight: 2.5,
          }).addTo(map);
        }
      }
    } catch (err) {
      toast.info(err instanceof Error ? err.message : 'No encontramos esa ciudad en Ecuador.');
    } finally {
      setSearching(false);
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="city-map-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="rounded-2xl border border-surface-200 bg-white p-0 max-w-2xl w-[calc(100%-2rem)] shadow-2xl max-h-[92vh] overflow-y-auto backdrop:bg-surface-950/60"
    >
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-surface-200 pb-3">
          <div>
            <h2 id="city-map-dialog-title" className="text-lg font-bold text-surface-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-brand-700" aria-hidden="true" />
              Seleccionar ubicación en el mapa
            </h2>
            <p className="text-xs text-surface-600 mt-0.5">
              Busca la ciudad o haz clic directamente en el mapa para ajustar la ubicación exacta.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de mapa"
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <label htmlFor="city-map-search" className="sr-only">
              Buscar ciudad en Ecuador
            </label>
            <input
              id="city-map-search"
              type="text"
              placeholder="Ej. Loja, Baños, Santo Domingo..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="gb-input"
            />
          </div>
          <button type="submit" disabled={searching} className="gb-btn-secondary shrink-0">
            <Search className="w-4 h-4" aria-hidden="true" />
            {searching ? 'Buscando...' : 'Ubicar ciudad'}
          </button>
        </form>

        <div className="relative h-80 w-full rounded-xl border border-surface-200 overflow-hidden bg-surface-100">
          {mapLoading && (
            <div role="status" aria-live="polite" className="absolute inset-0 z-10 gb-skeleton">
              <span className="sr-only">Cargando mapa de OpenStreetMap...</span>
            </div>
          )}
          <div ref={mapContainerRef} className="h-full w-full" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-surface-700 tabular-nums">
            {picked ? (
              <span>
                Latitud: <strong>{picked.latitud}</strong> · Longitud: <strong>{picked.longitud}</strong>
              </span>
            ) : (
              <span>Haz clic en el mapa para marcar las coordenadas.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="gb-btn-secondary">
              Cancelar
            </button>
            <button
              type="button"
              disabled={!picked}
              onClick={() => {
                if (picked) onConfirm(picked);
              }}
              className="gb-btn-primary"
            >
              Usar esta ubicación
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
