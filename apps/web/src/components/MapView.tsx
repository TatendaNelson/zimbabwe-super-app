import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  kind: 'restaurant' | 'home' | 'driver' | 'dropoff' | 'pickup';
  label?: string;
  emoji?: string;
}

export interface MapViewProps {
  markers: MapMarker[];
  className?: string;
  fit?: boolean;
  onClick?: (lat: number, lng: number) => void;
  center?: [number, number];
  zoom?: number;
}

const DEFAULT_EMOJI: Record<MapMarker['kind'], string> = {
  restaurant: '🍽️',
  home: '🏠',
  driver: '🛵',
  dropoff: '📍',
  pickup: '🍽️',
};

function pinIcon(marker: MapMarker): L.DivIcon {
  const emoji = marker.emoji || DEFAULT_EMOJI[marker.kind];
  const cls = marker.kind === 'driver' ? 'zaieats-pin--driver' : marker.kind === 'home' || marker.kind === 'dropoff' ? 'zaieats-pin--home' : '';
  return L.divIcon({
    className: '',
    html: `<div class="zaieats-pin ${cls}" style="width:36px;height:36px">${emoji}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    tooltipAnchor: [0, -20],
  });
}

export default function MapView({ markers, className = 'h-64 w-full', fit = true, onClick, center, zoom = 13 }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initialCenter: [number, number] = center || (markers[0] ? [markers[0].lat, markers[0].lng] : [-17.8252, 31.0335]);
    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom,
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      clickRef.current?.(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    for (const marker of markers) {
      if (!Number.isFinite(marker.lat) || !Number.isFinite(marker.lng)) continue;
      const m = L.marker([marker.lat, marker.lng], { icon: pinIcon(marker), interactive: true, zIndexOffset: marker.kind === 'driver' ? 500 : 0 });
      if (marker.label) {
        m.bindTooltip(marker.label, { direction: 'top', offset: [0, -14], opacity: 0.95, className: 'font-sans text-xs font-semibold' });
      }
      m.addTo(layer);
    }
    if (markers.length > 1 && fit) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [42, 42], maxZoom: 15 });
    } else if (markers.length === 1) {
      map.setView([markers[0].lat, markers[0].lng], Math.max(map.getZoom(), zoom), { animate: false });
    } else if (center) {
      map.setView(center, zoom, { animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(markers), fit]);

  return <div ref={containerRef} className={`${className} z-0 overflow-hidden`} aria-label="Map" role="application" />;
}
