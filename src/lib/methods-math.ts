// Equations use the same symbols and SI constants in both language editions.
import { FAIR_BUNDLE_PATHS } from "./fair-bundle-paths";

export type MethodAnchor = "tsunami" | `m${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;
type Language = "en" | "fr";
type Translation = Record<Language, string>;
type Reference = { label: string; href: string };

interface MethodSpec {
  equations: string[];
  parameters: Translation;
  limits: Translation;
  references: Reference[];
}

function doi(label: string, id: string): Reference {
  return { label, href: `https://doi.org/${id}` };
}

const ar6 = doi("IPCC AR6 / FACTS", "10.5281/zenodo.6382554");
const etopo = doi("NOAA ETOPO 2022", "10.25921/fd45-gt74");
const specs: Record<MethodAnchor, MethodSpec> = {
  tsunami: {
    equations: [
      "u_z = [−U₁ Ch(ss) − U₂ Ch(ds) + U₃ Ch(tf)] / (2π)",
      "log₁₀(L/km, W/km) = (−2.42 + 0.58 Mw, −1.61 + 0.41 Mw)   [Wells & Coppersmith]",
      "log₁₀(L/km, W/km) = (−2.28 + 0.55 Mw, −1.80 + 0.45 Mw)   [Blaser]",
      "M₀ = 10^(1.5 Mw + 9.1) N·m     U = M₀/(μ L W)",
      "b = log₁₀(e)/(mean(Mw) − Mc + ΔM/2)     ΔM = 0.1",
      "S(r) = 1  (r ≤ L/2),  √(L/(2r))  (r > L/2)     ηoffshore = S(r) ηref",
      "c = √(gh)     ηref = η₀ (hsrc/href)^(1/4)     P(T) = 1 − exp(−λT)",
    ],
    parameters: {
      en: "Ch takes the signed sum at the four corners of the Okada rectangle for strike slip, dip slip and opening. Use L and W in metres for slip, ν = 0.25, μ = 30 GPa and g = 9.81 m/s². Dijkstra minimizes travel time over connected water cells. Green’s shoaling factor uses href = 10 or 50 m before cylindrical spreading over distance r. The catalogue fit uses magnitudes at or above completeness Mc. λ is the annual exceedance rate and T is 50 or 100 years.",
      fr: "Ch somme avec leurs signes les quatre coins du rectangle d’Okada pour le décrochement, le glissement suivant le pendage et l’ouverture. Pour le glissement, L et W sont en mètres, ν = 0.25, μ = 30 GPa et g = 9.81 m/s². Dijkstra minimise le temps de trajet entre cellules marines connectées. Le facteur de Green utilise href = 10 ou 50 m avant étalement cylindrique sur la distance r. L’ajustement utilise les magnitudes atteignant le seuil de complétude Mc. λ est le taux annuel de dépassement et T vaut 50 ou 100 ans.",
    },
    limits: {
      en: "A missing Slab2 node prevents constructing that source. Without local ETOPO depth the source depth is labelled as given. Without a connected ocean path travel time is null. DART observations older than 12 h are stale. NEAMTHM18 gives independent regional context.",
      fr: "Une cellule Slab2 manquante empêche de construire cette source. Sans profondeur ETOPO locale, la profondeur conserve sa référence d’origine. Sans trajet marin continu, le temps est null. Les observations DART de plus de 12 h sont périmées. NEAMTHM18 fournit une référence régionale indépendante.",
    },
    references: [
      doi("Okada (1985)", "10.1785/BSSA0750041135"),
      doi("Wells & Coppersmith (1994)", "10.1785/BSSA0840040974"),
      doi("Blaser et al. (2010)", "10.1785/0120100111"),
      doi("USGS Slab2", "10.5066/F7PV6JNV"),
      etopo,
      doi("NEAMTHM18", "10.13127/tsunami/neamthm18"),
    ],
  },
  m1: {
    equations: [
      "RSL(t) = ΔSLR_AR6(t) − (v_up/1000)(t − 2005)",
      "HTF − MHHW = 0.04 GT + 0.50 m",
      "y = −ln(1 − 1/T)     z_T = μ + (σ/ξ)(y^(−ξ) − 1)",
      "|ξ| < 10⁻⁸ ⇒ z_T = μ − σ ln(y)",
    ],
    parameters: {
      en: "EarthScope GNSS vertical velocity is an OLS slope in mm/year over ≥ 3 years and ≥ 100 epochs. Use station projections for 2050 and 2100 under SSP2-4.5 and SSP5-8.5. Sweet et al. (2018) use great diurnal range GT in metres. Fit annual maxima by GEV maximum likelihood (Nelder–Mead) for T = 10, 50 and 100 years.",
      fr: "La vitesse verticale GNSS EarthScope est la pente des moindres carrés en mm/an sur ≥ 3 ans et ≥ 100 époques. Utiliser les projections par station pour 2050 et 2100 sous SSP2-4.5 et SSP5-8.5. Sweet et al. (2018) utilisent le grand marnage diurne GT en mètres. Ajuster la GEV aux maxima annuels par maximum de vraisemblance (Nelder–Mead) pour T = 10, 50 et 100 ans.",
    },
    limits: {
      en: "Fewer than 30 usable annual maxima give SERIES_TOO_SHORT. A failed fit gives FIT_FAILED. Missing GNSS, station projections or tidal datums leave the dependent estimate null. ETOPO_FORBIDDEN excludes terrain elevations as a flood-level input.",
      fr: "Moins de 30 maxima annuels exploitables donnent SERIES_TOO_SHORT. Un échec d’ajustement donne FIT_FAILED. Sans GNSS, projection locale ou référence de marée, l’estimation correspondante reste null. La règle ETOPO_FORBIDDEN exclut les altitudes du terrain du calcul du niveau d’eau.",
    },
    references: [
      ar6,
      doi("Sweet et al. (2018) · NOAA NOS CO-OPS 086", "10.7289/V5/TR-NOS-COOPS-086"),
    ],
  },
  m2: {
    equations: [
      "x = (Rmax/r)^B     V² = (B/ρa) x Δp exp(−x)",
      "ηIB = Δp [1 − exp(−x)]/(ρw g)     CD = min(0.0025, (0.8 + 0.065 V) × 10⁻³)",
      "τ = ρa CD |V| V     u = sign(τ∥) √(|τ∥|/(ρw Cb))",
      "Δηwind = [fu/g + τ⊥/(ρw g heff)] Δx     ηtotal = ηIB + Σ Δηwind",
    ],
    parameters: {
      en: "Holland (1980) uses B = 1.5, tested over [1.0, 2.5], ρa = 1.15 kg/m³, ρw = 1025 kg/m³, g = 9.80665 m/s² and central deficit Δp in Pa. Use Wu (1982) drag, Cb = 0.0025 and effective depth ≥ 1 m along the ETOPO shelf. Assumed Rmax is 25 km at ≥ 96 kt, 40 km at 64–95 kt, otherwise 60 km. Track rounding gives about ±5.56 km at closest approach.",
      fr: "Holland (1980) utilise B = 1.5, testé sur [1.0, 2.5], ρa = 1.15 kg/m³, ρw = 1025 kg/m³, g = 9.80665 m/s² et le déficit central Δp en Pa. La traînée suit Wu (1982), avec Cb = 0.0025 et une profondeur effective ≥ 1 m le long du plateau ETOPO. Rmax supposé vaut 25 km à ≥ 96 kt, 40 km entre 64–95 kt, sinon 60 km. L’arrondi de la trajectoire donne environ ±5.56 km au passage le plus proche.",
    },
    limits: {
      en: "Without a shelf transect the wind setup and total are unavailable. The sensitivity envelope varies B and the assumed radius. Breaking-wave setup and overland inundation are outside the model.",
      fr: "Sans profil du plateau, la surcote due au vent et le total restent indisponibles. L’enveloppe de sensibilité fait varier B et le rayon supposé. Le modèle exclut le déferlement et l’inondation des terres.",
    },
    references: [
      etopo,
      doi("Holland (1980)", "10.1175/1520-0493(1980)108%3C1212:AAMOTW%3E2.0.CO%3B2"),
      doi("Wu (1982)", "10.1029/JC087iC12p09704"),
      { label: "NHC HURDAT2", href: "https://www.nhc.noaa.gov/data/hurdat/" },
    ],
  },
  m3: {
    equations: [
      "I = (SST − μ)/(P90 − μ)     HotSpot = max(0, SST − MMM)",
      "DHW = Σᵢ₌₁⁸⁴ HotSpotᵢ × 𝟙(HotSpotᵢ ≥ 1 °C) / 7",
    ],
    parameters: {
      en: "Pool an 11-day window around each calendar day for the seasonal mean μ and P90. Identify runs above P90. Merge across fully observed gaps ≤ 2 days, then retain events spanning ≥ 5 days. Categories I–IV begin at 1×, 2×, 3× and 4× the seasonal threshold anomaly. MMM is maximum monthly mean SST. CRW stress thresholds are 4 and 8 °C·weeks.",
      fr: "Regrouper les observations dans une fenêtre de 11 jours autour du jour calendaire pour la moyenne saisonnière μ et P90. Repérer les séries au-dessus de P90. Les réunir si l’intervalle entièrement observé dure ≤ 2 jours, puis retenir les épisodes qui couvrent ≥ 5 jours. Les catégories I–IV commencent à 1×, 2×, 3× et 4× l’anomalie du seuil saisonnier. MMM est la moyenne mensuelle maximale de température de surface. Les seuils CRW sont 4 et 8 °C·semaines.",
    },
    limits: {
      en: "A missing HotSpot on any of the 84 consecutive days leaves DHW null. Virtual-station products require distance ≤ 250 km. Satellite surface temperatures cannot establish mortality.",
      fr: "Toute lacune de HotSpot sur les 84 jours consécutifs laisse les DHW à null. Les produits de station virtuelle exigent une distance ≤ 250 km. La température de surface satellitaire ne permet pas d’établir la mortalité.",
    },
    references: [
      doi("Hobday et al. (2016)", "10.1016/j.pocean.2015.12.014"),
      doi("Hobday et al. (2018)", "10.5670/oceanog.2018.205"),
      { label: "NOAA Coral Reef Watch", href: "https://coralreefwatch.noaa.gov/" },
    ],
  },
  m4: {
    equations: [
      "v = ucurrent + α U₁₀     ω = (vE/(R cos φ), vN/R)",
      "k₁ = ω(t, x)     x′ = x + Δt ω(t + Δt/2, x + Δt k₁/2)",
      "p(d) = Narrived(d) / Nseeded",
    ],
    parameters: {
      en: "Integrate longitude and latitude in angular units (radians above) by spherical midpoint RK2. Use R = 6371008.8 m, α ∈ [0, 0.05], Δt = 3600 s over 168 h. Seed ≤ 250 AFAI particles and count coastal-cell arrivals by days 3, 5 and 7.",
      fr: "Intégrer longitude et latitude en unités angulaires (radians ci-dessus) par RK2 au point milieu sur la sphère. Utiliser R = 6371008.8 m, α ∈ [0, 0.05], Δt = 3600 s sur 168 h. Initialiser ≤ 250 particules AFAI et compter les arrivées en cellule côtière aux jours 3, 5 et 7.",
    },
    limits: {
      en: "Any missing required forcing node makes that step unresolved and leaves its position unchanged. At α = 0 only current is required. With no seeds the fraction is null. Arrival gives neither stranded mass nor a beaching forecast.",
      fr: "Un nœud de forçage requis manquant rend le pas indéterminé (unresolved) et laisse la position inchangée. Pour α = 0 seul le courant est requis. Sans particule, la fraction reste null. L’arrivée ne mesure ni la masse échouée ni la probabilité d’échouage sur une plage.",
    },
    references: [
      doi("Wang & Hu (2016) · AFAI", "10.1016/j.rse.2016.04.019"),
      { label: "Open-Meteo Marine", href: "https://open-meteo.com/en/docs/marine-weather-api" },
    ],
  },
  m5: {
    equations: [
      "Q [m³/s] = 0.0283168 Q [ft³/s]     h = (n − 1) × 0.90",
      "P90 = x⌊h⌋ + (h − ⌊h⌋)(x⌈h⌉ − x⌊h⌋)     ΔX = X − mean(Xpre)",
      "r(τ) = corr(Q(d), X(d + τ))     z = atanh(r)",
      "CI₉₅ ≈ tanh(z ± 1.959964/√(n − 3))",
    ],
    parameters: {
      en: "USGS 00060 discharge must exceed the site’s P90 (Hyndman–Fan type 7, sorted, zero-based indices, n ≥ 10). For VIIRS Chl-a and Kd(490), subtract each product’s mean of ≥ 3 pre-peak samples during [0, +10] days after the peak. Pearson lags τ = 0…10 days require ≥ 4 unique UTC day pairs. Both median anomalies must exceed 0 for favourable HAB conditions.",
      fr: "Le débit USGS 00060 doit dépasser le P90 du site (Hyndman–Fan de type 7, indices triés à partir de zéro, n ≥ 10). Pour Chl-a et Kd(490) de VIIRS, soustraire la moyenne propre au produit sur ≥ 3 observations antérieures au pic dans la fenêtre de [0, +10] jours suivant le pic. Aux décalages τ = 0…10 jours, Pearson exige ≥ 4 paires uniques de jours UTC. Les deux anomalies médianes doivent dépasser 0 pour des conditions favorables aux efflorescences.",
    },
    limits: {
      en: "Discard ambiguous UTC days with multiple valid samples instead of averaging within the day. Zero variance makes r null, and |r| = 1 leaves the Fisher interval null. A missing peak or baseline prevents assessment of HAB conditions.",
      fr: "Écarter les jours UTC comportant plusieurs observations valides, sans effectuer de moyenne intrajournalière. Une variance nulle rend r indisponible et |r| = 1 laisse l’intervalle de Fisher à null. Un pic ou une référence manquants empêchent l’évaluation des conditions d’efflorescence.",
    },
    references: [
      doi("Hyndman & Fan (1996)", "10.1080/00031305.1996.10473566"),
      { label: "USGS Water Data", href: "https://waterdata.usgs.gov/" },
      { label: "NOAA CoastWatch", href: "https://coastwatch.noaa.gov/" },
    ],
  },
  m6: {
    equations: ["measured < computed < user_input", "rank(x) = 1 + count(xⱼ > x)"],
    parameters: {
      en: "Select a finite number before text, then apply the displayed priority and the smallest fact ID. Rank a group only when ≥ 2 measured headlines share a unit, in descending order with equal ranks for ties. Flag stale when age > 7 days. Limit the Watch Briefing to 1500 UTF-8 bytes.",
      fr: "Choisir un nombre fini avant le texte, puis appliquer la priorité indiquée et retenir le plus petit identifiant de fait. Classer un groupe si ≥ 2 mesures retenues partagent une unité, par ordre décroissant avec le même rang pour les ex æquo. Signaler stale pour un âge > 7 jours. Limiter le bulletin de veille à 1500 octets UTF-8.",
    },
    limits: {
      en: "Reject sentinels such as −999, MM, NaN and empty values. An unknown timestamp cannot establish staleness. Both modules must be present for a cited pathway: surge–river flow, heat–hypoxia, plume–hypoxia, sargassum decay–hypoxia or surge–intrusion. The synthesis produces no weighted score.",
      fr: "Écarter les sentinelles telles que −999, MM, NaN et les valeurs vides. Une date inconnue ne permet pas d’établir la péremption. Chaque mécanisme cité exige la présence des deux modules associés : surcote–débit, chaleur–hypoxie, panache–hypoxie, décomposition des sargasses–hypoxie ou surcote–intrusion. La synthèse ne calcule aucun score pondéré.",
    },
    references: [
      doi("Moftakhari et al. (2017)", "10.1073/pnas.1620325114"),
      doi("Breitburg et al. (2018)", "10.1126/science.aam7240"),
      doi("Rabalais et al. (2010)", "10.5194/bg-7-585-2010"),
      doi("van Tussenbroek et al. (2017)", "10.1016/j.marpolbul.2017.06.057"),
      doi("Barlow & Reichard (2010)", "10.1007/s10040-009-0514-3"),
    ],
  },
  m7: {
    equations: [
      "S = Σᵢ [aᵢ + bᵢ(T − 15)/(1 + 0.0162(T − 15))] Rt^(i/2)",
      "Rt = (C/42.914) / Σⱼ cⱼ Tʲ     (P = 0 dbar)",
      "a = [0.0080, −0.1692, 25.3851, 14.0941, −7.0261, 2.7081]",
      "b = [0.0005, −0.0056, −0.0066, −0.0375, 0.0636, −0.0144]",
      "c = [0.6766097, 0.0200564, 0.0001104259, −6.9698×10⁻⁷, 1.0031×10⁻⁹]",
      "z = ρf h/(ρs − ρf) = 40 h     log₁₀ C₂₅ = a_fit + b_fit log₁₀ Q",
    ],
    parameters: {
      en: "PSS-78 (UNESCO, 1983) evaluates USGS conductance at 25 °C and 0 dbar. C(35,15,0) = 42.914 mS/cm. Polynomial indices begin at 0. The ideal hydrostatic interface assumes ρf = 1000 and ρs = 1025 kg/m³. The log fit uses positive paired Q (m³/s) and C₂₅ (µS/cm), n ≥ 3.",
      fr: "La PSS-78 de l’UNESCO (1983) utilise la conductivité USGS à 25 °C et 0 dbar. C(35,15,0) = 42.914 mS/cm. Les indices des polynômes commencent à 0. L’interface hydrostatique idéale suppose ρf = 1000 et ρs = 1025 kg/m³. La régression utilise les paires positives Q (m³/s) et C₂₅ (µS/cm), n ≥ 3.",
    },
    limits: {
      en: "Flag S outside [2, 42]. Reject nonpositive conductance. The interface requires h > 0 on a verified MSL datum link between well metadata and NOAA CO-OPS. Otherwise z is null. Constant discharge prevents fitting. Locating a front requires gauges in the same estuary bracketing the chosen salinity.",
      fr: "Signaler S hors de [2, 42]. Rejeter la conductivité non positive. L’interface exige h > 0 et un rattachement vérifié au niveau moyen de la mer entre les métadonnées du puits et NOAA CO-OPS. Sinon z reste null. Un débit constant empêche la régression. La localisation du front exige des stations du même estuaire encadrant la salinité choisie.",
    },
    references: [
      doi("UNESCO (1983) · Technical Papers in Marine Science 44", "10.25607/OBP-1450"),
      { label: "NOAA CO-OPS", href: "https://tidesandcurrents.noaa.gov/" },
    ],
  },
  m8: {
    equations: [
      "P = ρ g² Hs² Te/(64π)     Qs = 0.0864 Q SSC     Π = Turb × Q",
      "Qv = K P sin(αb) cos(αb) / [(ρs − ρ) g (1 − n)]",
    ],
    parameters: {
      en: "Deep-water power P is in W/m, with Hs in m, the reported period used as Te in s, ρ = 1025 kg/m³ and g = 9.81 m/s². Discharge Q in m³/s and measured SSC in mg/L yield t/day. Parametric CERC gives m³/s assuming K = 0.39, ρs = 2650 kg/m³ and porosity n = 0.40.",
      fr: "La puissance P en eau profonde s’exprime en W/m, avec Hs en m, la période publiée utilisée comme Te en s, ρ = 1025 kg/m³ et g = 9.81 m/s². Le débit Q en m³/s et la concentration SSC mesurée en mg/L donnent des t/jour. Le modèle paramétrique CERC donne des m³/s pour K = 0.39, ρs = 2650 kg/m³ et une porosité n = 0.40.",
    },
    limits: {
      en: "Without measured SSC, load stays null. Turbidity supplies only the separate proxy Π. CERC requires the user’s breaker angle αb, wave power and a finite K. Shoreline change stays null.",
      fr: "Sans SSC mesurée, la charge reste null. La turbidité alimente uniquement l’indicateur distinct Π. Le calcul CERC exige l’angle de déferlement αb saisi, la puissance des vagues et un K fini. Le déplacement du trait de côte reste null.",
    },
    references: [
      {
        label: "USACE · Coastal Engineering Manual",
        href: "https://www.publications.usace.army.mil/USACE-Publications/Engineer-Manuals/",
      },
      { label: "NOAA NDBC", href: "https://www.ndbc.noaa.gov/" },
    ],
  },
  m9: {
    equations: [
      "K = T + 273.15",
      "A = −139.34411 + 1.575701×10⁵/K − 6.642308×10⁷/K² + 1.243800×10¹⁰/K³ − 8.621949×10¹¹/K⁴ − S(0.017674 − 10.754/K + 2140.7/K²)",
      "pᵥ = exp(11.8571 − 3840.70/K − 216961/K²)     θ = 0.000975 − 1.426×10⁻⁵ T + 6.436×10⁻⁸ T²",
      "DOsat = exp(A) (P − pᵥ)(1 − θP) / [(1 − pᵥ)(1 − θ)]",
    ],
    parameters: {
      en: "Benson & Krause (1984) give saturation in mg/L for T ∈ [0, 40] °C, practical salinity S ∈ [0, 40] and P ∈ [0.5, 1.1] atm. The panel labels its 1 atm assumption. Measured DO < 2 mg/L indicates hypoxia and < 3 mg/L indicates oxygen stress at that sensor.",
      fr: "Benson et Krause (1984) donnent la saturation en mg/L pour T ∈ [0, 40] °C, la salinité pratique S ∈ [0, 40] et P ∈ [0.5, 1.1] atm. Le panneau précise son hypothèse de 1 atm. Une mesure d’oxygène dissous < 2 mg/L indique une hypoxie et < 3 mg/L un stress au niveau du capteur.",
    },
    limits: {
      en: "Outside the domain, saturation is null. A missing value or gap > 2 × median sampling interval breaks a low-oxygen run. Duration only accumulates between consecutive below-threshold observations.",
      fr: "Hors domaine, la saturation reste null. Une valeur manquante ou un intervalle > 2 × le pas médian interrompt l’épisode. La durée cumule seulement les intervalles entre observations consécutives sous le seuil.",
    },
    references: [doi("Benson & Krause (1984)", "10.4319/lo.1984.29.3.0620")],
  },
  m10: {
    equations: ["AOD₄₄₀ ≥ 0.40 ∧ α₄₄₀–₈₇₀ ≤ 0.20", "Fdry = CCAMS vd     mFe = 0.035 mdust"],
    parameters: {
      en: "Apply both AERONET optical thresholds to the same observation. CAMS model dust in µg/m³ times user-assumed deposition velocity in m/s yields µg/(m²·s). Iron is an assumed 3.5% of dust mass. Published deposition uncertainty is about 10×, a caveat rather than an applied multiplier.",
      fr: "Appliquer les deux seuils optiques AERONET à la même observation. La concentration de poussière modélisée CAMS en µg/m³ multipliée par la vitesse de dépôt saisie en m/s donne des µg/(m²·s). La fraction massique supposée de fer vaut 3.5 %. L’incertitude publiée sur le dépôt est de l’ordre de 10× et ne modifie pas le calcul.",
    },
    limits: {
      en: "Missing optical inputs leave the episode unclassified. Flux stays null until the concentration is available and the user sets a finite, nonnegative vd. Missing dust mass gives no iron estimate.",
      fr: "Des entrées optiques manquantes empêchent la classification. Le flux reste null jusqu’à obtention de la concentration et saisie d’une vitesse vd finie, positive ou nulle. Sans masse de poussière, le fer reste indisponible.",
    },
    references: [
      doi("Kim et al. (2011)", "10.5194/acp-11-10733-2011"),
      doi("Duce & Tindale (1991)", "10.4319/lo.1991.36.8.1715"),
      doi("Jickells et al. (2005)", "10.1126/science.1105959"),
    ],
  },
  m11: {
    equations: [
      "Zquay,STND = Zquay + Zdatum,STND",
      "F(t) = Zquay,STND − [HAT + ηT + ΔSLR_AR6(t) − (v_up/1000)(t − 2005)]",
    ],
    parameters: {
      en: "Evaluate freeboard in metres for 2026, 2050 and 2100 where a station AR6 projection exists. Convert the user’s quay elevation to the station datum STND using the published NOAA CO-OPS plane. HAT is highest astronomical tide, ηT is a tide-free anomaly and GNSS Up is in mm/year.",
      fr: "Calculer le franc-bord en mètres en 2026, 2050 et 2100 si une projection AR6 existe pour la station. Ramener la cote saisie du quai au zéro de station STND avec le plan de référence publié par NOAA CO-OPS. HAT est la plus haute marée astronomique, ηT une anomalie hors marée et la vitesse verticale GNSS est en mm/an.",
    },
    limits: {
      en: "Quay elevation and its named datum are mandatory. A missing datum tie, HAT, anomaly, GNSS or AR6 slice leaves freeboard null. ETOPO_FORBIDDEN excludes relief grids for port access. This result gives no channel depth or under-keel clearance.",
      fr: "La cote de quai et son référentiel nommé sont obligatoires. Sans rattachement vertical, HAT, anomalie, GNSS ou projection AR6, le franc-bord reste null. ETOPO_FORBIDDEN exclut les grilles de relief pour l’accès portuaire. Ce calcul ne fournit ni profondeur de chenal ni marge sous quille.",
    },
    references: [
      ar6,
      {
        label: "NOAA CO-OPS · Datums",
        href: "https://tidesandcurrents.noaa.gov/datum_options.html",
      },
    ],
  },
  m12: {
    equations: [
      "ZIP method = 0 (STORE)",
      "CRC-32/IEEE 802.3: polyᵣ = 0xEDB88320, init = xorout = 0xFFFFFFFF",
    ],
    parameters: {
      en: "Identical place, ledger and generation timestamp produce identical uncompressed ZIP bytes. The exporter verifies the exact ordered file manifest, sizes, file contents and CRC-32 of every entry after reading the archive back.",
      fr: "Un lieu, un registre et un horodatage de génération identiques produisent les mêmes octets ZIP sans compression. Après relecture, l’exportateur vérifie le manifeste ordonné exact, les tailles, les contenus et le CRC-32 de chaque entrée.",
    },
    limits: {
      en: "Absent and sentinel values leave empty CSV cells. Keep user input and per-row licences identifiable. Reject archive mismatches. Copy only recorded source DOIs. Exporting does not mint a DOI.",
      fr: "Les données absentes et sentinelles laissent les cellules CSV vides. Les saisies et licences par ligne restent identifiables. Toute incohérence de l’archive est rejetée. Seuls les DOI des sources consignées sont repris. L’export n’attribue aucun DOI.",
    },
    references: [
      {
        label: "PKWARE · ZIP APPNOTE",
        href: "https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT",
      },
    ],
  },
};

export function methodDetails(anchor: MethodAnchor, lang: Language) {
  const spec = specs[anchor];
  return {
    anchor,
    formula: {
      equations: spec.equations,
      parameters: spec.parameters[lang],
      limits: spec.limits[lang],
      manifest: anchor === "m12" ? FAIR_BUNDLE_PATHS : undefined,
    },
    links: spec.references,
  };
}
