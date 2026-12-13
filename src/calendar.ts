export const zones = [
  ...new Set([
    "UTC",
    "Etc/GMT-3",
    "Asia/Kolkata",
    ...Intl.supportedValuesOf("timeZone"),
  ]),
];
export function calendar(zone: string) {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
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
