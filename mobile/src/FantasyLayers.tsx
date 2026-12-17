import React from 'react';
import Mapbox from '@rnmapbox/maps';
import { photoPlace } from './photo-model';
import type { PhotoPlace } from './photo-model';
type FilterExpression = NonNullable<React.ComponentProps<typeof Mapbox.SymbolLayer>['filter']>;
type Expression = FilterExpression;

export const FANTASY_IMAGES = {
  'dq-grass': require('../assets/map/atlas/terrain/grass.png'),
  'dq-canopy': require('../assets/map/atlas/terrain/canopy.png'),
  'dq-forest': require('../assets/map/atlas/terrain/forest.png'),
  'dq-water': require('../assets/map/atlas/terrain/water.png'),
  'dq-snow': require('../assets/map/atlas/terrain/snow.png'),
  'dq-farmland': require('../assets/map/atlas/terrain/farmland.png'),
  'dq-sand': require('../assets/map/atlas/terrain/sand.png'),
  'dq-camp': require('../assets/map/atlas/landmarks/camp.png'),
  'dq-castle': require('../assets/map/atlas/landmarks/castle.png'),
  'dq-tavern': require('../assets/map/atlas/landmarks/tavern.png'),
  'dq-cafe': require('../assets/map/atlas/landmarks/cafe.png'),
  'dq-ruins': require('../assets/map/atlas/landmarks/ruins.png'),
  'dq-village': require('../assets/map/atlas/landmarks/village.png'),
  'dq-guild': require('../assets/map/atlas/landmarks/guild.png'),
  'dq-windmill': require('../assets/map/atlas/landmarks/windmill.png'),
  'dq-mountain': require('../assets/map/atlas/landmarks/mountain.png'),
  'dq-grove': require('../assets/map/atlas/landmarks/grove.png'),
  'dq-pines': require('../assets/map/atlas/landmarks/pines.png'),
  'dq-cherry': require('../assets/map/atlas/landmarks/cherry.png'),
  'dq-lighthouse': require('../assets/map/v1/landmarks/lighthouse.png'),
};
const isClass = (...classes: string[]): FilterExpression => ['in', ['get', 'class'], ['literal', classes]];
const NAME: Expression = ['coalesce', ['get', 'name_en'], ['get', 'name'], ''];
const POI_FILTER: FilterExpression = ['all', ['has', 'name'], isClass('historic', 'landmark', 'park_like', 'lodging', 'food_and_drink', 'arts_and_entertainment')];
const variation: Expression = ['%', ['+', ['to-number', ['id'], 0], ['length', NAME]], 4];
// Honor the specific place type before varying generic category artwork.
const POI_ICON: Expression = ['match', ['coalesce', ['get','maki_beta'], ['get','maki'], ''],
  'cafe', 'dq-cafe', 'garden', 'dq-cherry', 'museum', 'dq-ruins',
  'castle', 'dq-castle', 'lighthouse', 'dq-lighthouse', 'park', 'dq-camp',
  ['restaurant','bar','pub'], 'dq-tavern',
  ['match', ['get', 'class'],
    'park_like', ['match', variation, 0, 'dq-pines', 1, 'dq-windmill', 'dq-camp'],
    'historic', 'dq-ruins', 'lodging', 'dq-village',
    'food_and_drink', ['match', variation, 0, 'dq-cafe', 1, 'dq-village', 2, 'dq-windmill', 'dq-tavern'],
    'arts_and_entertainment', ['match', variation, 0, 'dq-castle', 1, 'dq-ruins', 'dq-guild'], 'dq-castle'],
];

// The same footprint keeps its illustration across pans and photo selections.
const DISTRICT_ICON: Expression = ['match', ['%', ['to-number', ['id'], 0], 11],
  0, 'dq-windmill', [1, 2], 'dq-cherry', [3, 4, 5], 'dq-grove', 6, 'dq-pines', 'dq-village'];

export function FantasyLayers({ photoMap, onPlace }: { photoMap: boolean; onPlace: (place: PhotoPlace) => void }) {
  const decorationOpacity = photoMap ? 0.68 : 0.86;
  return <>
    <Mapbox.Images images={FANTASY_IMAGES} />
    <Mapbox.BackgroundLayer id="dq-meadow" belowLayerID="cover" style={{
      backgroundPattern: 'dq-canopy',
      backgroundOpacity: ['interpolate', ['linear'], ['zoom'],
        7, 0.2, 11, 0.38, 14, photoMap ? 0.37 : 0.46, 16, photoMap ? 0.31 : 0.39, 19, 0.14],
    }} />
    <Mapbox.VectorSource id="terrain" existing>
      <Mapbox.FillLayer id="dq-cover-grass" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('grass', 'scrub')} minZoomLevel={6} style={{ fillPattern: 'dq-grass', fillOpacity: 0.39 }} />
      <Mapbox.FillLayer id="dq-cover-forest" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('wood')} minZoomLevel={6} style={{ fillPattern: 'dq-forest', fillOpacity: 0.5 }} />
      <Mapbox.FillLayer id="dq-cover-crop" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('crop')} minZoomLevel={7} style={{ fillPattern: 'dq-farmland', fillOpacity: 0.46 }} />
      <Mapbox.FillLayer id="dq-cover-snow" sourceLayerID="landcover" belowLayerID="landuse" filter={isClass('snow')} minZoomLevel={7} style={{ fillPattern: 'dq-snow', fillOpacity: 0.46 }} />
    </Mapbox.VectorSource>
    <Mapbox.VectorSource id="streets" existing hitbox={{ width: 36, height: 36 }} onPress={event => {
      const feature = event.features?.find(f => typeof f.properties?.name === 'string' &&
        ['historic', 'landmark', 'park_like', 'lodging', 'food_and_drink', 'arts_and_entertainment'].includes(String(f.properties?.class)));
      if (feature?.geometry?.type === 'Point') {
        const place = photoPlace(String(feature.properties?.name_en || feature.properties?.name), feature.geometry.coordinates);
        if (place) onPlace(place);
      }
    }}>
      <Mapbox.FillLayer id="dq-park-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('park', 'grass', 'pitch', 'cemetery')} minZoomLevel={9} style={{ fillPattern: 'dq-canopy', fillOpacity: 0.45 }} />
      <Mapbox.FillLayer id="dq-wood-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('wood')} minZoomLevel={9} style={{ fillPattern: 'dq-forest', fillOpacity: 0.5 }} />
      <Mapbox.FillLayer id="dq-sand-texture" sourceLayerID="landuse" belowLayerID="hill-shadow" filter={isClass('sand')} minZoomLevel={9} style={{ fillPattern: 'dq-sand', fillOpacity: 0.41 }} />
      <Mapbox.FillLayer id="dq-water-texture" sourceLayerID="water" belowLayerID="shore-lagoon" style={{ fillPattern: 'dq-water', fillOpacity: 0.48 }} />
      {/* Place scenery before landmarks so it yields to street names and tappable places. */}
      <Mapbox.SymbolLayer id="dq-hamlets" sourceLayerID="building" belowLayerID="road-major-labels"
        minZoomLevel={13} maxZoomLevel={17} style={{
          iconImage: DISTRICT_ICON, iconSize: ['interpolate', ['linear'], ['zoom'], 13, 0.1, 15, 0.135, 17, 0.16],
          iconOpacity: ['interpolate', ['linear'], ['zoom'], 13, 0, 14, decorationOpacity, 16, decorationOpacity, 17, 0],
          iconPadding: 37, iconAnchor: 'center', iconAllowOverlap: false,
        }} />
      <Mapbox.SymbolLayer id="dq-orchards" sourceLayerID="landuse" belowLayerID="road-major-labels" minZoomLevel={11}
        filter={isClass('park','wood','grass','agriculture')} style={{
          iconImage: ['match', ['get','class'], 'wood','dq-pines','park','dq-cherry','agriculture','dq-windmill','dq-grove'],
          iconSize: ['interpolate', ['linear'], ['zoom'], 11, 0.11, 16, 0.17],
          iconOpacity: decorationOpacity, iconPadding: 32, iconAnchor: 'center', iconAllowOverlap: false,
        }} />
      <Mapbox.SymbolLayer id="dq-fantasy-pois" sourceLayerID="poi_label" belowLayerID="road-major-labels" filter={POI_FILTER} minZoomLevel={12} style={{
        visibility: photoMap ? 'none' : 'visible',
        iconImage: POI_ICON, iconSize: ['interpolate', ['linear'], ['zoom'], 12, 0.13, 14, 0.19, 16, 0.21, 18, 0.24],
        iconAnchor: 'bottom', iconOffset: [0, 56], iconPadding: 30,
        iconAllowOverlap: false, iconIgnorePlacement: false,
        textField: ['step', ['zoom'], '', 15, NAME], textFont: ['Open Sans Bold', 'Arial Unicode MS Regular'],
        textSize: 10.5, textAnchor: 'top', textOffset: [0, 0.45], textMaxWidth: 10,
        textColor: '#24463d', textHaloColor: '#ffefc7', textHaloWidth: 1.7,
        textOptional: true,
      }} />
      <Mapbox.SymbolLayer id="dq-mountain-decoration" sourceLayerID="natural_label" filter={['==', ['get', 'maki'], 'mountain']} minZoomLevel={9} maxZoomLevel={13} style={{
        iconImage: 'dq-mountain', iconOpacity: decorationOpacity, iconSize: 0.23, iconAnchor: 'bottom', iconOffset: [0, 25], iconPadding: 36,
      }} />
    </Mapbox.VectorSource>
  </>;
}
