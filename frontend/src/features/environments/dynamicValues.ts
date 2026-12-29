/** Made by the backend when the request is sent; the hint is an example. */
export const DYNAMIC_VALUES = [
  { name: '$guid', hint: '3f2b9c1e-8a44-4d0e-9d7a-5c2f1b6e0a13' },
  { name: '$randomUUID', hint: '9a1c7e52-0b3d-4f68-a2c4-7d8e9f10b2c3' },
  { name: '$timestamp', hint: '1798502400' },
  { name: '$isoTimestamp', hint: '2026-12-29T00:00:00.000Z' },
  { name: '$randomInt', hint: '0–1000' },
];

export const DYNAMIC_NAMES: ReadonlySet<string> = new Set(DYNAMIC_VALUES.map((item) => item.name));
