export const zoneAliases: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Etc/UTC": "UTC",
  "Europe/Kiev": "Europe/Kyiv",
  GMT: "UTC",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};
export const zones = [
  ...new Set([
    "UTC",
    "Etc/GMT-3",
    "Asia/Kolkata",
    ...Intl.supportedValuesOf("timeZone").map((z) => zoneAliases[z] ?? z),
  ]),
];
const validZones = new Set(zones);
export function normalizeZone(value?: string | null): string | null {
  if (!value) return null;
  const canonical = zoneAliases[value] ?? value;
  return validZones.has(canonical) ? canonical : null;
}
export function calendar(zone: string) {
  const safe = normalizeZone(zone) ?? zone;
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: safe,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (seconds: number) => format.format(seconds * 1000);
}
export function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
