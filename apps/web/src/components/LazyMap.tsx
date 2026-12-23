import { lazy, Suspense } from 'react';
import type { MapViewProps } from './MapView';
import { cx } from './ui';

export type { MapMarker } from './MapView';

// Leaflet is only downloaded when a screen actually shows a map — keeps the first load light.
const MapView = lazy(() => import('./MapView'));

export default function LazyMap(props: MapViewProps) {
  return (
    <Suspense fallback={<div className={cx('skeleton', props.className || 'h-64 w-full')} />}>
      <MapView {...props} />
    </Suspense>
  );
}
