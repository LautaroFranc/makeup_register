/**
 * Búsqueda inteligente para el catálogo público de belleza, cosmética y capilar.
 *
 * Resuelve:
 * 1. Tildes, mayúsculas, signos y plurales en español ("uñas" -> "una", "esmaltes" -> "esmalte").
 * 2. Errores fonéticos/teclado frecuentes ("unias" -> "unas", "keratina" <-> "queratina", "shampu" <-> "shampoo").
 * 3. Sinónimos del rubro ("pintura" <-> "esmalte", "rimel" <-> "mascara", "pelo" <-> "cabello").
 * 4. Distancia Levenshtein acotada para errores de tipeo.
 * 5. Matcheo de categorías y ranking de productos similares / relacionados.
 */

const SPANISH_STOPWORDS = new Set([
  "de",
  "del",
  "la",
  "las",
  "el",
  "los",
  "para",
  "por",
  "con",
  "sin",
  "en",
  "y",
  "e",
  "o",
  "u",
  "a",
  "al",
  "un",
  "una",
  "unos",
  "su",
  "sus",
  "mi",
  "mis",
  "tu",
  "tus",
  "que",
  "como",
  // Nota: "unas" NO va en stopwords porque sin tilde suele escribirse por "uñas".
]);

/**
 * Grupos de sinónimos directos e intercambio conceptual del rubro belleza/insumos.
 * Cada entrada se normaliza automáticamente al inicializar.
 */
const RAW_SYNONYM_GROUPS: string[][] = [
  // Uñas: esmaltes / pinturas
  [
    "pintura",
    "pinturita",
    "esmalte",
    "esmaltado",
    "laca",
    "semipermanente",
    "gelish",
    "color",
  ],
  // Uñas: dominio general
  [
    "uñas",
    "uña",
    "unias",
    "unia",
    "manicura",
    "manicuria",
    "manicure",
    "pedicura",
    "pedicuria",
    "nail",
    "nails",
    "kapping",
    "soft gel",
    "esculpida",
    "esculpidas",
    "cuticula",
    "top coat",
    "base coat",
    "removedor",
    "acetona",
    "quitaesmalte",
    "lima",
    "cabina",
  ],
  // Pestañas / Ojos
  [
    "rimel",
    "mascara",
    "pestaña",
    "pestañas",
    "pestania",
    "pestanias",
    "arqueador",
    "rizador",
  ],
  ["delineador", "eyeliner", "lapiz", "ojo", "ojos"],
  ["sombra", "sombras", "paleta", "pigmento"],
  ["ceja", "cejas", "perfilador", "laminado"],
  // Labios
  [
    "labial",
    "labio",
    "labios",
    "gloss",
    "brillo",
    "balsamo",
    "manteca",
    "lip",
    "tinta",
  ],
  // Rostro / Maquillaje
  ["base", "foundation", "bb cream", "cc cream"],
  ["corrector", "concealer", "ojeras"],
  ["polvo", "compacto", "volatil", "traslucido", "matificante"],
  ["rubor", "blush", "colorete"],
  ["iluminador", "highlighter", "glow"],
  ["contorno", "contour", "bronzer", "bronceador"],
  ["primer", "prebase", "fijador", "bruma"],
  // Skincare / Piel
  [
    "rostro",
    "cara",
    "facial",
    "piel",
    "skincare",
    "cutis",
  ],
  [
    "crema",
    "locion",
    "emulsion",
    "serum",
    "suero",
    "hidratante",
    "humectante",
    "nutritiva",
  ],
  [
    "limpiador",
    "limpieza",
    "micelar",
    "desmaquillante",
    "tonico",
    "espuma",
    "gel",
  ],
  [
    "antiedad",
    "antiage",
    "arrugas",
    "hialuronico",
    "retinol",
    "niacinamida",
    "vitamina",
    "colageno",
  ],
  ["protector", "solar", "bloqueador", "fps", "spf"],
  // Capilar / Pelo
  ["pelo", "cabello", "capilar", "melena"],
  ["shampoo", "champu", "shampu", "lavado"],
  ["acondicionador", "crema de enjuague", "enjuague", "desenredante"],
  [
    "mascarilla",
    "bano de crema",
    "baño de crema",
    "nutricion",
    "hidratacion",
    "reparacion",
    "reconstructor",
    "ampolla",
  ],
  ["crema de peinar", "peinar", "leave in", "serum capilar", "oleo", "aceite"],
  ["keratina", "queratina", "botox", "alisado", "lacio", "frizz", "antifrizz"],
  ["rulo", "rulos", "rizo", "rizos", "ondas", "definidor"],
  // Coloración
  [
    "tintura",
    "tinte",
    "coloracion",
    "decolorante",
    "oxidante",
    "agua oxigenada",
    "matizador",
    "tonalizador",
  ],
  // Herramientas / Accesorios
  ["brocha", "brochas", "pincel", "pinceles", "esponja", "blender", "cisne"],
  ["planchita", "plancha", "secador", "buclera", "ondulador", "cepillo", "peine"],
  ["neceser", "cartuchera", "organizador", "maletin", "espejo"],
  // Fragancias / Corporal
  ["perfume", "fragancia", "colonia", "body splash", "eau", "aroma"],
  ["corporal", "cuerpo", "mano", "manos", "pie", "pies", "exfoliante", "scrub"],
];

/** Normaliza texto preservando ñ de forma diferenciada antes de fonética opcional. */
export function stripAccentsAndLower(input: string): string {
  return (input || "")
    .toLowerCase()
    .replace(/ñ/g, "n")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Clave fonética/ortográfica en español para tolerar errores comunes:
 * - "unias" -> "unas" ("ni" colapsado con "n" para igualar "ñ" -> "n")
 * - "keratina" <-> "queratina"
 * - "shampu" / "champu" -> "sampu"
 * - "v" -> "b", "z" -> "s", "ll" -> "y"
 */
export function spanishPhoneticKey(word: string): string {
  let w = stripAccentsAndLower(word).replace(/\s+/g, "");
  if (!w) return "";
  w = w
    .replace(/ni(?=[aeiou])/g, "n")
    .replace(/ny(?=[aeiou])/g, "n")
    .replace(/qu/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c(?=[aoukrl])/g, "k")
    .replace(/sh/g, "s")
    .replace(/ch/g, "s")
    .replace(/ll/g, "y")
    .replace(/v/g, "b")
    .replace(/z/g, "s")
    .replace(/(^h|(?<=[aeiou])h)/g, "")
    .replace(/(.)\1+/g, "$1"); // colapsa letras repetidas ("esmaltte" -> "esmalte", "shampoo" -> "sampo")
  return w;
}

/** Lematización liviana de plurales/variantes simples en español. */
export function simpleSpanishStem(word: string): string {
  const w = stripAccentsAndLower(word).replace(/\s+/g, "");
  if (w.length <= 3) return w;
  if (w.endsWith("ces") && w.length > 4) return `${w.slice(0, -3)}z`;
  if (w.endsWith("es") && w.length > 4) {
    const beforeEs = w[w.length - 3];
    if ("lrndzjsc".includes(beforeEs)) {
      return w.slice(0, -2);
    }
  }
  if (w.endsWith("s") && w.length > 3) return w.slice(0, -1);
  return w;
}

/** Extrae tokens significativos (sin stopwords). */
export function tokenizeSearch(text: string): string[] {
  const clean = stripAccentsAndLower(text);
  if (!clean) return [];
  const rawTokens = clean.split(" ").filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !SPANISH_STOPWORDS.has(t));
  // Si todo eran stopwords, conservamos los tokens originales
  return meaningful.length > 0 ? meaningful : rawTokens;
}

// Mapa precompilado: token/stem normalizado -> Set de sinónimos normalizados
const SYNONYM_MAP: Map<string, Set<string>> = (() => {
  const map = new Map<string, Set<string>>();

  const addEntry = (key: string, groupTerms: Set<string>) => {
    if (!key) return;
    let existing = map.get(key);
    if (!existing) {
      existing = new Set<string>();
      map.set(key, existing);
    }
    for (const term of groupTerms) {
      existing.add(term);
    }
  };

  for (const rawGroup of RAW_SYNONYM_GROUPS) {
    const expandedTerms = new Set<string>();
    for (const item of rawGroup) {
      const clean = stripAccentsAndLower(item);
      if (!clean) continue;
      expandedTerms.add(clean);
      expandedTerms.add(simpleSpanishStem(clean));
      for (const part of clean.split(" ")) {
        if (part.length >= 2 && !SPANISH_STOPWORDS.has(part)) {
          expandedTerms.add(part);
          expandedTerms.add(simpleSpanishStem(part));
        }
      }
    }
    for (const term of expandedTerms) {
      addEntry(term, expandedTerms);
      addEntry(spanishPhoneticKey(term), expandedTerms);
    }
  }

  return map;
})();

/** Expande un token con sus sinónimos y variantes fonéticas/stem. */
export function getSynonymsForToken(token: string): string[] {
  const clean = stripAccentsAndLower(token);
  const stem = simpleSpanishStem(clean);
  const phon = spanishPhoneticKey(clean);

  const out = new Set<string>();
  for (const candidate of [clean, stem, phon]) {
    const group = SYNONYM_MAP.get(candidate);
    if (group) {
      for (const syn of group) out.add(syn);
    }
  }
  out.delete(clean);
  out.delete(stem);
  return Array.from(out);
}

/** Distancia de Levenshtein rápida para strings cortos. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return Math.abs(a.length - b.length);

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

interface PreparedQueryToken {
  raw: string;
  stem: string;
  phonetic: string;
  synonyms: Set<string>;
  synonymStems: Set<string>;
  synonymPhonetics: Set<string>;
}

function prepareQueryTokens(query: string): PreparedQueryToken[] {
  const tokens = tokenizeSearch(query);
  return tokens.map((raw) => {
    const stem = simpleSpanishStem(raw);
    const phonetic = spanishPhoneticKey(stem);
    const syns = getSynonymsForToken(raw);
    return {
      raw,
      stem,
      phonetic,
      synonyms: new Set(syns),
      synonymStems: new Set(syns.map(simpleSpanishStem)),
      synonymPhonetics: new Set(syns.map(spanishPhoneticKey)),
    };
  });
}

/**
 * Calcula similitud [0..1] entre un token de búsqueda preparado y un texto objetivo.
 */
function scoreTokenAgainstText(
  qt: PreparedQueryToken,
  targetRaw: string
): { score: number; viaSynonym: boolean } {
  const targetClean = stripAccentsAndLower(targetRaw);
  if (!targetClean) return { score: 0, viaSynonym: false };

  const targetWords = targetClean.split(" ").filter(Boolean);
  let bestScore = 0;
  let viaSynonym = false;

  // Chequeo rápido de frase/subcadena exacta
  if (targetClean.includes(qt.raw) || (qt.stem.length >= 3 && targetClean.includes(qt.stem))) {
    bestScore = Math.max(bestScore, 1.0);
  }

  for (const w of targetWords) {
    const wStem = simpleSpanishStem(w);
    const wPhon = spanishPhoneticKey(wStem);

    if (w === qt.raw || wStem === qt.stem) {
      return { score: 1.0, viaSynonym: false };
    }

    if (qt.phonetic && wPhon === qt.phonetic) {
      if (0.95 > bestScore) {
        bestScore = 0.95;
        viaSynonym = false;
      }
      continue;
    }

    if (
      (w.startsWith(qt.stem) || qt.stem.startsWith(wStem)) &&
      Math.min(wStem.length, qt.stem.length) >= 4
    ) {
      if (0.88 > bestScore) {
        bestScore = 0.88;
        viaSynonym = false;
      }
      continue;
    }

    // Sinónimo exacto o fonético
    if (
      qt.synonyms.has(w) ||
      qt.synonymStems.has(wStem) ||
      (wPhon && qt.synonymPhonetics.has(wPhon))
    ) {
      if (0.84 > bestScore) {
        bestScore = 0.84;
        viaSynonym = true;
      }
      continue;
    }

    // Distancia Levenshtein sobre palabra normalizada y clave fonética
    const maxLen = Math.max(qt.stem.length, wStem.length);
    if (maxLen >= 4) {
      const dist = levenshtein(qt.stem, wStem);
      if (dist === 1 && 0.78 > bestScore) {
        bestScore = 0.78;
        viaSynonym = false;
      } else if (dist === 2 && maxLen >= 6 && 0.65 > bestScore) {
        bestScore = 0.65;
        viaSynonym = false;
      } else if (qt.phonetic.length >= 4 && wPhon.length >= 4) {
        const phonDist = levenshtein(qt.phonetic, wPhon);
        if (phonDist === 1 && 0.74 > bestScore) {
          bestScore = 0.74;
          viaSynonym = false;
        }
      }
    }
  }

  return { score: bestScore, viaSynonym };
}

/** Aplana valores de `attributes` (incluyendo JSON de colores). */
function extractAttributeText(attributes: unknown): string {
  if (!attributes || typeof attributes !== "object") return "";
  const parts: string[] = [];
  for (const rawValues of Object.values(attributes as Record<string, unknown>)) {
    const arr = Array.isArray(rawValues) ? rawValues : [rawValues];
    for (const item of arr) {
      if (typeof item !== "string") continue;
      try {
        const parsed = JSON.parse(item);
        if (parsed && typeof parsed.name === "string") {
          parts.push(parsed.name);
          continue;
        }
      } catch {
        // valor string plano
      }
      parts.push(item);
    }
  }
  return parts.join(" ");
}

export interface ScoredCategory<T> {
  category: T;
  score: number;
}

/** Ranquea categorías activas según su relación directa, fonética o por sinónimo con la búsqueda. */
export function rankCategoriesBySearch<
  T extends { name: string; description?: string; slug?: string }
>(categories: T[], query: string): ScoredCategory<T>[] {
  const prepared = prepareQueryTokens(query);
  if (!prepared.length || !categories.length) return [];

  const scored: ScoredCategory<T>[] = [];

  for (const cat of categories) {
    const nameText = cat.name || "";
    const descText = `${cat.description || ""} ${(cat.slug || "").replace(/-/g, " ")}`;

    let totalScore = 0;
    let matchedTokens = 0;

    for (const qt of prepared) {
      const nameHit = scoreTokenAgainstText(qt, nameText);
      const descHit = scoreTokenAgainstText(qt, descText);
      const best = Math.max(nameHit.score * 1.5, descHit.score * 0.9);
      if (best >= 0.6) {
        totalScore += best;
        matchedTokens += 1;
      }
    }

    if (matchedTokens > 0) {
      const coverage = matchedTokens / prepared.length;
      const finalScore = Number((totalScore * (0.6 + 0.4 * coverage)).toFixed(3));
      if (finalScore >= 0.75) {
        scored.push({ category: cat, score: finalScore });
      }
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

export interface ScoredItem<T> {
  item: T;
  score: number;
  matchedInPrimaryFields: boolean;
  matchedTokens: number;
}

/**
 * Ranquea productos (o combos) por similitud con la búsqueda usando pesos por campo,
 * fonética, stemming, sinónimos y Levenshtein.
 */
export function rankProductsBySearch<
  T extends {
    name?: string;
    brand?: string;
    category?: string;
    description?: string;
    attributes?: unknown;
    sections?: { title?: string; content?: string }[];
    stock?: number;
  }
>(items: T[], query: string): ScoredItem<T>[] {
  const prepared = prepareQueryTokens(query);
  if (!prepared.length || !items.length) return [];

  const fullCleanQuery = stripAccentsAndLower(query);
  const results: ScoredItem<T>[] = [];

  for (const item of items) {
    const nameText = item.name || "";
    const brandText = item.brand || "";
    const categoryText = item.category || "";
    const attrText = extractAttributeText(item.attributes);
    const sectionsText = Array.isArray(item.sections)
      ? item.sections.map((s) => `${s.title || ""} ${s.content || ""}`).join(" ")
      : "";
    const descText = `${item.description || ""} ${sectionsText}`;

    let score = 0;
    let matchedTokens = 0;
    let matchedInPrimaryFields = false;

    // Bonus por coincidencia de frase normalizada completa
    if (
      fullCleanQuery.length >= 3 &&
      stripAccentsAndLower(nameText).includes(fullCleanQuery)
    ) {
      score += 4.0;
      matchedInPrimaryFields = true;
    }

    for (const qt of prepared) {
      const nameHit = scoreTokenAgainstText(qt, nameText);
      const brandHit = scoreTokenAgainstText(qt, brandText);
      const categoryHit = scoreTokenAgainstText(qt, categoryText);
      const attrHit = scoreTokenAgainstText(qt, attrText);
      const descHit = scoreTokenAgainstText(qt, descText);

      const primaryScore = Math.max(
        nameHit.score * 3.0,
        brandHit.score * 2.1,
        attrHit.score * 1.8
      );
      const categoryScore = categoryHit.score * 2.0;
      const secondaryScore = descHit.score * 1.0;

      const tokenScore = Math.max(primaryScore, categoryScore, secondaryScore);

      if (tokenScore >= 0.75) {
        score += tokenScore;
        matchedTokens += 1;
        if (primaryScore >= 1.5 || secondaryScore >= 0.75) {
          matchedInPrimaryFields = true;
        }
      }
    }

    if (matchedTokens === 0) continue;

    // Factor de cobertura: premiar productos que coinciden con más palabras de la búsqueda
    const coverage = matchedTokens / prepared.length;
    const stockBoost = (item.stock ?? 0) > 0 ? 1.08 : 0.88;
    const finalScore = Number(
      (score * (0.55 + 0.45 * coverage) * stockBoost).toFixed(3)
    );

    if (finalScore >= 0.9) {
      results.push({
        item,
        score: finalScore,
        matchedInPrimaryFields,
        matchedTokens,
      });
    }
  }

  return results.sort((a, b) => {
    if (b.matchedTokens !== a.matchedTokens) return b.matchedTokens - a.matchedTokens;
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.stock ?? 0) - (a.item.stock ?? 0);
  });
}

/** Construye lista legible de términos expandidos para mostrar en `searchInsights`. */
export function getAppliedSearchTerms(query: string): string[] {
  const tokens = tokenizeSearch(query);
  const terms = new Set<string>(tokens);
  for (const t of tokens) {
    for (const syn of getSynonymsForToken(t).slice(0, 5)) {
      terms.add(syn);
    }
  }
  return Array.from(terms).slice(0, 15);
}
