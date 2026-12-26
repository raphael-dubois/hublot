/**
 * Communes du backend simulé (contrat, section 4.15) : une cinquantaine, dont celles
 * autour de Lyon, de Grenoble et de Rennes. Mêmes règles que le vrai (`hublot-core`,
 * `job_search/towns.rs`), qui les connaît toutes.
 */
import { http, type HttpHandler } from 'msw';
import type { JobCriteria, Town } from '../../api/types';
import { plainTownName } from '../../lib/townName';
import { authed, json } from '../toolkit';

const MAX_SUGGESTIONS = 8;
const DEFAULT_RADIUS = 30;

interface KnownTown extends Town {
  latitude: number;
  longitude: number;
  /** Son nom, tel que `plainTownName` l'écrit. */
  key: string;
}

/** Des plus peuplées aux moins peuplées. Latitude et longitude en millièmes de degré. */
const TOWNS: readonly KnownTown[] = `
75056;Paris;75001|75002|75003|75004|75005|75006|75007|75008|75009|75010|75011|75012|75013|75014|75015|75016|75017|75018|75019|75020|75116;48859;2347;2103778;Paris;75
13055;Marseille;13001|13002|13003|13004|13005|13006|13007|13008|13009|13010|13011|13012|13013|13014|13015|13016;43280;5381;886040;Bouches-du-Rhône;13
69123;Lyon;69001|69002|69003|69004|69005|69006|69007|69008|69009;45758;4835;519127;Rhône;69
31555;Toulouse;31000|31100|31200|31300|31400|31500;43601;1433;514819;Haute-Garonne;31
06088;Nice;06000|06100|06200|06300;43703;7253;357737;Alpes-Maritimes;06
44109;Nantes;44000|44100|44200|44300;47238;-1560;327734;Loire-Atlantique;44
34172;Montpellier;34000|34070|34080|34090;43610;3874;310240;Hérault;34
67482;Strasbourg;67000|67100|67200;48569;7762;293771;Bas-Rhin;67
33063;Bordeaux;33000|33100|33200|33300|33800;44862;-585;267991;Gironde;33
59350;Lille;59000|59160|59260|59777|59800;50631;3047;238246;Nord;59
35238;Rennes;35000|35200|35700;48116;-1688;230890;Ille-et-Vilaine;35
75115;Paris 15e;75015;48842;2294;229713;Paris;75
42218;Saint-Étienne;42000|42100|42230;45424;4367;173136;Loire;42
69266;Villeurbanne;69100;45772;4890;163684;Rhône;69
38185;Grenoble;38000|38100;45184;5716;156140;Isère;38
97411;Saint-Denis;97400|97417|97490;-20943;55444;155634;La Réunion;974
13001;Aix-en-Provence;13080|13090|13100|13290|13540;43536;5388;149695;Bouches-du-Rhône;13
93066;Saint-Denis;93200|93210|93380;48938;2366;149077;Seine-Saint-Denis;93
29019;Brest;29200;48409;-4500;142346;Finistère;29
75111;Paris 11e;75011;48860;2382;138170;Paris;75
92012;Boulogne-Billancourt;92100;48838;2243;119019;Hauts-de-Seine;92
69383;Lyon 3e;69003;45751;4869;100679;Rhône;69
69259;Vénissieux;69200;45701;4881;65502;Rhône;69
73065;Chambéry;73000;45582;5906;59964;Savoie;73
69256;Vaulx-en-Velin;69120;45778;4925;53069;Rhône;69
69290;Saint-Priest;69800;45701;4947;49229;Rhône;69
35288;Saint-Malo;35400;48647;-2007;47439;Ille-et-Vilaine;35
69034;Caluire-et-Cuire;69300;45799;4849;43597;Rhône;69
69029;Bron;69500;45736;4912;42982;Rhône;69
69149;Oullins-Pierre-Bénite;69310|69600;45708;4811;38168;Rhône;69
38421;Saint-Martin-d'Hères;38400;45178;5765;37695;Isère;38
38151;Échirolles;38130;45144;5715;37491;Isère;38
69282;Meyzieu;69330;45779;5011;36687;Rhône;69
69264;Villefranche-sur-Saône;69400;45984;4726;36172;Rhône;69
38544;Vienne;38200;45522;4880;31778;Isère;38
69286;Rillieux-la-Pape;69140;45827;4895;31389;Rhône;69
38053;Bourgoin-Jallieu;38300;45603;5275;30151;Isère;38
38169;Fontaine;38600;45194;5676;22020;Isère;38
38563;Voiron;38500;45381;5587;21847;Isère;38
69091;Givors;69700;45585;4756;21379;Rhône;69
35360;Vitré;35500;48111;-1197;19365;Ille-et-Vilaine;35
38229;Meylan;38240;45215;5787;18770;Isère;38
35051;Cesson-Sévigné;35510;48124;-1594;18761;Ille-et-Vilaine;35
35281;Saint-Jacques-de-la-Lande;35136;48078;-1725;13800;Ille-et-Vilaine;35
38140;Crolles;38920;45282;5885;8609;Isère;38
69009;Anse;69480;45945;4705;8206;Rhône;69
35196;Mordelles;35310;48085;-1852;7911;Ille-et-Vilaine;35
38239;Moirans;38430;45323;5568;7818;Isère;38
35068;Châteaubourg;35220;48120;-1403;7533;Ille-et-Vilaine;35
38562;Vizille;38220;45073;5781;7292;Isère;38
38337;Rives;38140;45361;5485;6549;Isère;38
69010;L'Arbresle;69210;45835;4610;6537;Rhône;69
35253;Saint-Aubin-du-Cormier;35140;48256;-1424;4203;Ille-et-Vilaine;35
90019;Bretagne;90130;47591;6997;319;Territoire de Belfort;90
`
  .trim()
  .split('\n')
  .map((line) => {
    const [code = '', name = '', codes = '', latitude, longitude, , department = '', area = ''] =
      line.split(';');
    return {
      code,
      name,
      postal_codes: codes.split('|'),
      department,
      department_code: area,
      latitude: Number(latitude) / 1000,
      longitude: Number(longitude) / 1000,
      key: plainTownName(name),
    };
  });

const letters = (text: string) => text.replaceAll(' ', '');

/** Un nom, un début de code postal, ou les deux : « 69003 Lyon ». */
function read(text: string): { name: string; digits: string } {
  const words = plainTownName(text).split(' ');
  const isCode = (word: string) =>
    /^\d{3,}$/.test(word) || (words.length === 1 && /^\d+$/.test(word));
  return {
    name: words.filter((word) => !isCode(word)).join(' '),
    digits: words.find(isCode) ?? '',
  };
}

/** Un arrondissement appartient à une ville : « Paris 11e » à Paris. */
const isDistrict = (town: KnownTown) => /\d+(er|e)$/.test(town.name);
const cityOf = (town: KnownTown) =>
  TOWNS.find((city) => isDistrict(town) && town.key.startsWith(`${city.key} `)) ?? town;

/** 0 : désignée exactement ; 1 : son nom commence ainsi ; 2 : un de ses mots. */
function rankOf(town: KnownTown, { name, digits }: ReturnType<typeof read>): number | null {
  if (digits && !town.postal_codes.some((code) => code.startsWith(digits))) return null;
  const whole = digits.length === 5;
  if (!name) return whole ? 0 : 1;
  if (letters(town.key) === letters(name) || (whole && cityOf(town).key === name)) return 0;
  if (letters(town.key).startsWith(letters(name))) return 1;
  const words = town.key.split(' ');
  return words.some((_, i) => words.slice(i).join('').startsWith(letters(name))) ? 2 : null;
}

function find(text: string): { rank: number; town: KnownTown }[] {
  const typed = read(text);
  // Un code postal entier désigne un arrondissement plutôt que sa ville.
  const after = (town: KnownTown) => Number(typed.digits.length === 5 && !isDistrict(town));
  return TOWNS.flatMap((town) => {
    const rank = rankOf(town, typed);
    return rank === null ? [] : [{ rank, town }];
  }).toSorted((a, b) => a.rank - b.rank || after(a.town) - after(b.town));
}

const REGION = /rhone alpes|bretagne|ile de france|provence|occitanie|^france$/;

/** Commune que ce texte désigne, s'il n'en nomme qu'une : « Lyon, Rhône-Alpes ». */
function designated(text: string): KnownTown | undefined {
  const parts = text
    .split(/[,;/]|\s(?:ou|et)\s/)
    .filter((part) => !REGION.test(plainTownName(part)));
  const best = parts.length === 1 && plainTownName(parts[0]!) ? find(parts[0]!)[0] : undefined;
  return best?.rank === 0 ? best.town : undefined;
}

export const isTown = (code: string) => TOWNS.some((town) => town.code === code);

/** Communes proposées pour ce texte, huit au plus. */
function suggest(text: string): KnownTown[] {
  if (letters(plainTownName(text)).length < 2) return [];
  const found = find(text);
  if (found.length > 0) return found.slice(0, MAX_SUGGESTIONS).map(({ town }) => town);
  // « Lyon, Rhône-Alpes », le lieu d'un profil : la commune qu'il désigne.
  const town = designated(text);
  return town ? [town] : [];
}

/** Complète le lieu d'une recherche : la commune choisie, ou celle que le texte désigne. */
export function locate(
  place: string | null,
  code: string | null,
  radius: number | null,
): Pick<JobCriteria, 'place' | 'town_code' | 'radius_km'> {
  const town =
    TOWNS.find((known) => known.code === code) ?? (place ? designated(place) : undefined);
  if (!town) return { place, town_code: null, radius_km: null };
  return { place: town.name, town_code: town.code, radius_km: radius ?? DEFAULT_RADIUS };
}

function distance(a: KnownTown, b: KnownTown): number {
  const half = (from: number, to: number) => Math.sin(((to - from) * Math.PI) / 360) ** 2;
  const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
  const h =
    half(a.latitude, b.latitude) +
    cos(a.latitude) * cos(b.latitude) * half(a.longitude, b.longitude);
  return Math.round(12_742 * Math.asin(Math.sqrt(h)));
}

/** La plus grande commune à cette distance d'une autre ; à défaut, la commune elle-même. */
export function neighbour(code: string, [near, far]: readonly [number, number]) {
  const center = cityOf(TOWNS.find((town) => town.code === code) ?? TOWNS[0]!);
  const found = TOWNS.find((town) => {
    const away = distance(center, town);
    return !isDistrict(town) && away >= near && away <= far;
  });
  return found
    ? { name: found.name, distance_km: distance(center, found) }
    : { name: center.name, distance_km: 0 };
}

export const townHandlers: HttpHandler[] = [
  http.get(
    '/api/towns',
    authed(({ request }) => {
      const text = new URL(request.url).searchParams.get('q') ?? '';
      const items = suggest(text).map(
        ({ latitude: _latitude, longitude: _longitude, key: _key, ...town }): Town => town,
      );
      return json({ items });
    }),
  ),
];
