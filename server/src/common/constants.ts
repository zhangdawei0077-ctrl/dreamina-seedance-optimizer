export const DREAMINA_DOM_ONLY = "AND (platform <> 'dreamina' OR COALESCE(LOWER(source), '') = 'dom')";
export const DREAMINA_DOM_ONLY_CH = "AND (ch.platform <> 'dreamina' OR COALESCE(LOWER(ch.source), '') = 'dom')";
export const PLATFORM_CREDIT_TYPE_KEYS: Record<string, string> = {
  dreamina: 'credit_type_dreamina',
  libtv: 'credit_type_libtv',
  lovart: 'credit_type_lovart',
};
export const VALID_CREDIT_TYPES = new Set(['video', 'image']);
