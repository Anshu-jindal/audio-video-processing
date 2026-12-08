/**
 * FFmpeg filtergraph strings have two levels of escaping (see `ffmpeg-filters(1)`, "Notes on
 * filtergraph escaping"):
 *
 *   1. option values      – `\`, `'` and `:` must be escaped (`:` separates options)
 *   2. filtergraph syntax – `\`, `'`, `[`, `]`, `,` and `;` must be escaped
 *
 * This matters for Windows paths such as `C:\media\file.bin`, whose `:` would otherwise
 * be parsed as an option separator.
 */
export function escapeFilterOptionValue(value: string): string {
  const optionLevel = value.replace(/[\\':]/g, (char) => `\\${char}`);

  return optionLevel.replace(/[\\'[\],;]/g, (char) => `\\${char}`);
}

/** Build `name=key1=value1:key2=value2` with every value safely escaped. */
export function buildFilter(
  name: string,
  options: Record<string, string | number | boolean>,
): string {
  const serialized = Object.entries(options)
    .map(([key, value]) => `${key}=${escapeFilterOptionValue(String(value))}`)
    .join(':');

  return serialized ? `${name}=${serialized}` : name;
}
