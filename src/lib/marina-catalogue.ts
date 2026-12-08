/**
 * Source of truth for the world marina count.
 *
 * The published collection is the GET https://blueintelligence.online/api/marinas
 * observed on 2026-12-07. That response had 31,780 features. The relay and the
 * bundled snapshot both count a marina only after isHarbourOfficeMarinaName
 * rejects harbour offices that were tagged leisure=marina. 31,780 − 16 = 31,764.
 *
 * The bundled file previously announced 31,779. That figure was 31,780 minus only
 * node/10276709962, the one harbour office that happened to sit inside the
 * truncated slice. The other 15 offices were outside that slice and stayed in
 * the announced total. The cloud snapshot rebuilt at 2026-12-07T06:19:59.506Z
 * already reports 31,764.
 */
export const MARINA_CATALOGUE_SOURCE_URL = "https://blueintelligence.online/api/marinas";
export const MARINA_CATALOGUE_OBSERVED_AT = "2026-12-07T06:47:00Z";
export const MARINA_PUBLISHED_FEATURE_COUNT = 31_780;

export const MARINA_HARBOUR_OFFICE_EXCLUSIONS = [
  { id: "node/9531683061", name: "Accueil capitainerie", lat: -20.5789455, lon: 164.2740463 },
  { id: "node/2093615690", name: "Autorités portuaires", lat: 17.8978372, lon: -62.8499514 },
  { id: "node/1762417555", name: "Capitainerie", lat: 49.3072919, lon: -1.2380254 },
  { id: "node/10276709962", name: "Capitainerie", lat: 47.6233299, lon: -2.7783271 },
  { id: "way/207085734", name: "Capitainerie", lat: 49.6455184, lon: -1.6240511 },
  { id: "node/2313637532", name: "Capitainerie", lat: 43.1701305, lon: 0.8877146 },
  { id: "node/7862426488", name: "Capitainerie", lat: 43.4468182, lon: 3.6610294 },
  { id: "way/171109401", name: "Capitainerie du Crouesty", lat: 47.542834, lon: -2.894694 },
  { id: "way/248032511", name: "Capitainerie du port de Foleux", lat: 47.576244, lon: -2.2842084 },
  { id: "node/4073763894", name: "Hafenmeister / Capitainerie", lat: 46.95858, lon: 7.0148015 },
  { id: "node/7217170767", name: "Harbor Master Office", lat: 44.2095588, lon: -69.0641434 },
  {
    id: "node/7745703918",
    name: "Harbour Authority of North Sydney Ballast Grounds",
    lat: 46.2063443,
    lon: -60.2477982,
  },
  { id: "node/4539460077", name: "Harbour Office", lat: 50.7508315, lon: -1.2906381 },
  {
    id: "node/3833688648",
    name: "Philippine Port Authority Culasi Ajuy Seaport Terminal",
    lat: 11.0765369,
    lon: 122.9883813,
  },
  { id: "way/896303702", name: "Rockland Harbor Master Office", lat: 44.1004414, lon: -69.1070378 },
  { id: "relation/2571490", name: "Tsehum Harbour Authority", lat: 48.6674243, lon: -123.4079024 },
] as const;

/** The one office already subtracted when the bundled total moved from 31,780 to 31,779. */
export const MARINA_HARBOUR_OFFICE_ALREADY_UNCOUNTED = "node/10276709962";

export const MARINA_WORLD_TOTAL =
  MARINA_PUBLISHED_FEATURE_COUNT - MARINA_HARBOUR_OFFICE_EXCLUSIONS.length;
