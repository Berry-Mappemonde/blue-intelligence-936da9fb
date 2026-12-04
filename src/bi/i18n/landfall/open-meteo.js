/** EN/FR credit for panels that display Open-Meteo data. CC BY 4.0. */
export const OPEN_METEO_URL = "https://open-meteo.com/";

export const openMeteoAttributionStrings = {
  en: {
    attribution: "Weather data by Open-Meteo.com",
    licence: "CC BY 4.0",
  },
  fr: {
    attribution: "Données météo par Open-Meteo.com",
    licence: "CC BY 4.0",
  },
};

export function openMeteoAttributionCopy(lang) {
  return lang === "fr" ? openMeteoAttributionStrings.fr : openMeteoAttributionStrings.en;
}
