import React from 'react';
import Mapbox from '@rnmapbox/maps';
type FilterExpression = NonNullable<React.ComponentProps<typeof Mapbox.SymbolLayer>['filter']>;
type Expression = FilterExpression;

export const FANTASY_IMAGES = {
  'dq-grass': require('../assets/map/v1/terrain/grass.png'),
  'dq-forest': require('../assets/map/v1/terrain/forest.png'),
  'dq-water': require('../assets/map/v1/terrain/water.png'),
  'dq-snow': require('../assets/map/v1/terrain/snow.png'),
  'dq-farmland': require('../assets/map/v1/terrain/farmland.png'),
  'dq-sand': require('../assets/map/v1/terrain/sand.png'),
  'dq-camp': require('../assets/map/v1/landmarks/camp.png'),
  'dq-castle': require('../assets/map/v1/landmarks/castle.png'),
  'dq-tavern': require('../assets/map/v1/landmarks/tavern.png'),
  'dq-cafe': require('../assets/map/v1/landmarks/cafe.png'),
  'dq-ruins': require('../assets/map/v1/landmarks/ruins.png'),
  'dq-lighthouse': require('../assets/map/v1/landmarks/lighthouse.png'),
  'dq-mountain': require('../assets/map/v1/decorations/mountain.png'),
};
const isClass = (...classes: string[]): FilterExpression => ['in', ['get', 'class'], ['literal', classes]];
const NAME: Expression = ['coalesce', ['get', 'name_en'], ['get', 'name'], ''];
const POI_FILTER: FilterExpression = ['all', ['has', 'name'], isClass('historic', 'landmark', 'park_like', 'lodging', 'food_and_drink', 'arts_and_entertainment')];
const POI_ICON: Expression = ['case',
  ['==', ['get', 'maki'], 'cafe'], 'dq-cafe',
  ['==', ['coalesce', ['get', 'maki_beta'], ['get', 'maki']], 'lighthouse'], 'dq-lighthouse',
  ['==', ['get', 'maki'], 'castle'], 'dq-castle',
  ['match', ['get', 'class'], 'park_like', 'dq-camp', 'historic', 'dq-ruins', 'lodging', 'dq-tavern', 'food_and_drink', 'dq-tavern', 'dq-castle'],
];
export type FantasyPlace = { name: string };

export function FantasyLayers({ onPlace }: { onPlace: (place: FantasyPlace) => void }) {
  return <>
    <Mapbox.Images images={FANTASY_IMAGES} />
    <Mapbox.VectorSource id="terrain" existing>
      <Mapbox.FillLayer id="dq-cover-grass" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('grass', 'scrub')} minZoomLevel={8} style={{ fillPattern: 'dq-grass', fillOpacity: 0.34 }} />
      <Mapbox.FillLayer id="dq-cover-forest" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('wood')} minZoomLevel={8} style={{ fillPattern: 'dq-forest', fillOpacity: 0.38 }} />
      <Mapbox.FillLayer id="dq-cover-crop" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('crop')} minZoomLevel={9} style={{ fillPattern: 'dq-farmland', fillOpacity: 0.22 }} />
      <Mapbox.FillLayer id="dq-cover-snow" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('snow')} minZoomLevel={8} style={{ fillPattern: 'dq-snow', fillOpacity: 0.25 }} />
    </Mapbox.VectorSource>
    <Mapbox.VectorSource id="streets" existing hitbox={{ width: 36, height: 36 }} onPress={event => {
      const feature = event.features?.find(f => typeof f.properties?.name === 'string' &&
        ['historic', 'landmark', 'park_like', 'lodging', 'food_and_drink', 'arts_and_entertainment'].includes(String(f.properties?.class)));
      if (feature) onPlace({ name: String(feature.properties?.name_en ?? feature.properties?.name) });
    }}>
      <Mapbox.FillLayer id="dq-park-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('park', 'grass', 'pitch', 'cemetery')} minZoomLevel={10} style={{ fillPattern: 'dq-grass', fillOpacity: 0.3 }} />
      <Mapbox.FillLayer id="dq-wood-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('wood')} minZoomLevel={10} style={{ fillPattern: 'dq-forest', fillOpacity: 0.4 }} />
      <Mapbox.FillLayer id="dq-sand-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('sand')} minZoomLevel={10} style={{ fillPattern: 'dq-sand', fillOpacity: 0.38 }} />
      <Mapbox.FillLayer id="dq-water-texture" sourceLayerID="water" belowLayerID="waterways" minZoomLevel={8} style={{ fillPattern: 'dq-water', fillOpacity: 0.35 }} />
      <Mapbox.SymbolLayer id="dq-fantasy-pois" sourceLayerID="poi_label" filter={POI_FILTER} minZoomLevel={13} style={{
        iconImage: POI_ICON, iconSize: ['interpolate', ['linear'], ['zoom'], 13, 0.10, 16, 0.17, 18, 0.20],
        iconAnchor: 'bottom', iconOffset: [0, 18], iconPadding: 9,
        iconAllowOverlap: false, iconIgnorePlacement: false,
        textField: NAME, textFont: ['Open Sans Regular', 'Arial Unicode MS Regular'],
        textSize: 10, textAnchor: 'top', textOffset: [0, 0.25], textMaxWidth: 10,
        textColor: '#31543f', textHaloColor: '#fff8df', textHaloWidth: 1.5,
        textOptional: true,
      }} />
      <Mapbox.SymbolLayer id="dq-mountain-decoration" sourceLayerID="natural_label" filter={['==', ['get', 'maki'], 'mountain']} minZoomLevel={9} maxZoomLevel={13} style={{
        iconImage: 'dq-mountain', iconSize: 0.16, iconAnchor: 'bottom', iconOffset: [0, -10], iconPadding: 8,
      }} />
    </Mapbox.VectorSource>
  </>;
}
