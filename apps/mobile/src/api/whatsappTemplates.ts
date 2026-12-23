import { z } from "zod";

const localized = (tokens: string[], required?: string) => {
  const text = z.string().refine((value) =>
    value.trim().length > 0 && [...value].length <= 600 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value) &&
    (!required || value.includes(required)) &&
    !/[{}]/.test(value.replace(/\{[a-z]+\}/g, (token) => tokens.includes(token) ? "" : token))
  );
  return z.object({ en: text, so: text });
};

// Strip the staff-only order template. Customer contact links have a fixed recipient.
export const templatesSchema = z.object({
  version: z.literal(1),
  basket: localized(["{items}", "{total}"], "{items}"),
  product: localized(["{product}"], "{product}"),
  support: localized([]),
});

export type Templates = z.infer<typeof templatesSchema>;
export const defaultTemplates: Templates = {
  version: 1,
  basket: {
    en: "Hello ChinaSuuq, please review my basket.\n\n{items}",
    so: "Salaan ChinaSuuq, fadlan hubi dalabkayga.\n\n{items}",
  },
  product: {
    en: "Hello ChinaSuuq, please quote this item.\n\n{product}",
    so: "Salaan ChinaSuuq, waxaan rabaa qiimaha alaabtan.\n\n{product}",
  },
  support: {
    en: "Hello ChinaSuuq, I need help with my order.",
    so: "Salaan ChinaSuuq, waxaan u baahanahay caawimaad ku saabsan dalabkayga.",
  },
};

// Replace only tokens in the original template. Treat product and basket text
// literally, including currency signs, braces and replacement-string syntax.
export function basketText(template: string, items: string, total: string) {
  return template.replace(/\{items\}|\{total\}/g, (key) => key === "{items}" ? items : total);
}

export function productText(template: string, product: string) {
  return template.replace(/\{product\}/g, () => product);
}
