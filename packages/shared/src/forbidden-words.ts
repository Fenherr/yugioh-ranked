// Mots interdits dans les pseudos : insultes et propos haineux (langues de l'interface), usurpation
// de rôle et marques. Les admins peuvent en ajouter (table forbidden_word), qui s'ajoutent à cette liste.
//
// Détection : le pseudo est normalisé (minuscules, accents retirés, chiffres et symboles lus comme des
// lettres : « c0nn4rd » → « connard », lettres répétées réduites : « connnard » → « conard »). Un mot de
// 5 lettres ou plus est cherché partout dans le pseudo ; un mot plus court doit correspondre à un
// segment entier (séparé par « _ », « . » ou « - ») pour éviter les faux positifs (« con » dans « Conan »).

/** Usurpation de rôle ou du site, et marques (comptes faussement officiels). */
const IMPERSONATION = [
  "admin",
  "administrateur",
  "administrator",
  "moderateur",
  "moderator",
  "modo",
  "mod",
  "staff",
  "support",
  "officiel",
  "official",
  "offiziell",
  "oficial",
  "ufficiale",
  "arbitre",
  "judge",
  "referee",
  "duelarena",
  "systeme",
  "system",
  "konami",
  "root",
];

/** Insultes et termes haineux courants (français, anglais, allemand, espagnol, italien, portugais, néerlandais, polonais). */
const INSULTS = [
  // français
  "connard", "connasse", "conasse", "salope", "salaud", "encule", "enculer", "batard", "pute", "putain", "merde",
  "niquer", "ntm", "fdp", "pd", "pede", "tapette", "gouine", "negre", "bougnoule", "youpin", "bicot",
  "triso", "mongol", "abruti", "debile", "fils de pute", "ta mere",
  // anglais
  "fuck", "fucker", "shit", "bitch", "cunt", "dick", "cock", "pussy", "whore", "slut", "bastard", "asshole",
  "nigger", "nigga", "faggot", "fag", "retarded", "tranny", "kike", "spic", "chink", "wetback", "rape",
  // allemand
  "arschloch", "fotze", "hure", "wichser", "schlampe", "missgeburt", "spast", "kanake", "schwuchtel",
  // espagnol
  "puta", "puto", "cabron", "gilipollas", "maricon", "pendejo", "mierda", "zorra", "cono", "follar", "joder",
  // italien
  "cazzo", "stronzo", "vaffanculo", "puttana", "frocio", "coglione", "minchia", "bastardo",
  // portugais
  "caralho", "porra", "foder", "viado", "buceta", "filho da puta", "cuzao", "merda",
  // néerlandais
  "kanker", "kut", "lul", "hoer", "klootzak", "mongool", "flikker",
  // polonais
  "kurwa", "chuj", "pierdol", "jebac", "pizda", "skurwysyn", "pedal", "cwel",
  // haine
  "nazi", "hitler", "heil", "sieg heil", "kkk", "isis", "daesh", "genocide", "holocaust", "white power",
];

export const BUILTIN_FORBIDDEN_WORDS: readonly string[] = [...IMPERSONATION, ...INSULTS];

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "9": "g",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "i",
};

/** Minuscules, sans accents, chiffres et symboles lus comme des lettres, lettres répétées réduites. */
export function normalizeWord(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[0-9@$!|]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1+/g, "$1");
}

/** Le mot interdit trouvé dans le pseudo, ou null. `extra` : mots ajoutés par les admins. */
export function findForbiddenWord(username: string, extra: readonly string[] = []): string | null {
  const whole = normalizeWord(username);
  const segments = new Set(username.split(/[_.\-\s]+/).map(normalizeWord).filter(Boolean));
  for (const word of [...BUILTIN_FORBIDDEN_WORDS, ...extra]) {
    const target = normalizeWord(word);
    if (!target) continue;
    if (target.length >= 5 ? whole.includes(target) : whole === target || segments.has(target)) return word;
  }
  return null;
}
