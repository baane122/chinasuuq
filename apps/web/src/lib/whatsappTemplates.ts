import { z } from "zod";

export const WHATSAPP_KEY = "templates_v1";
export const messageKinds = ["basket", "product", "support", "order"] as const;
export type MessageKind = (typeof messageKinds)[number];
export type Language = "en" | "so";

export const variables = {
  basket: ["items", "total"], product: ["product"], support: [], order: ["reference", "status"],
} as const;
type Variable = (typeof variables)[MessageKind][number];
export type WhatsAppTemplates = { version: 1 } & Record<MessageKind, Record<Language, string>>;
export const defaults: WhatsAppTemplates = {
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
  order: {
    en: "Hello from ChinaSuuq. Your order {reference} is now {status}.",
    so: "Salaan ka timid ChinaSuuq. Xaaladda dalabkaaga {reference} waa {status}.",
  },
};

export const MAX_MESSAGE = 600;
export function messageIssue(kind: MessageKind, message: string): string {
  if (!message.trim()) return "Write a message before publishing.";
  if (Array.from(message).length > MAX_MESSAGE) return "Keep this message within 600 characters.";
  for (const char of message) {
    const code = char.codePointAt(0)!;
    if ((code < 32 && ![9, 10, 13].includes(code)) || code === 127 ||
        (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069) ||
        (code >= 0xd800 && code <= 0xdfff)) return "Remove unsupported control or formatting characters.";
  }
  const allowed: readonly string[] = variables[kind];
  if (allowed.length && !message.includes("{" + allowed[0] + "}")) {
    return "Include {" + allowed[0] + "} in this message.";
  }
  const rest = message.replace(/\{([a-z]+)\}/g, (token, key) => allowed.includes(key) ? "" : token);
  return /[{}]/.test(rest) ? "Remove unknown variables or unmatched braces." : "";
}

const pair = z.object({ en: z.string(), so: z.string() }).strict();
export const draftSchema = z.object({
  version: z.literal(1), basket: pair, product: pair, support: pair, order: pair,
}).strict();
export const publishedSchema = draftSchema.refine(value => messageKinds.every(kind =>
  !messageIssue(kind, value[kind].en) && !messageIssue(kind, value[kind].so)
));

// One substitution pass leaves braces, dollar signs and other product text literal.
export function fillMessage(template: string, values: Partial<Record<Variable, string>>) {
  return template.replace(/\{([a-z]+)\}/g, (token, key: Variable) =>
    Object.hasOwn(values, key) ? values[key] ?? token : token);
}

const statuses: Record<string, string> = {
  pending: "sugaya", confirmed: "la xaqiijiyey", purchasing: "la iibsanayo", purchased: "la iibsaday",
  in_transit_china: "gudaha Shiinaha ku socda", warehouse: "bakhaarka ku jira", inspection: "la baarayo",
  consolidated: "la isu geeyey", shipped: "la diray", in_transit: "jidka ku jira", arrived_somalia: "Soomaaliya yimid",
  customs: "kastamka ku jira", ready_for_pickup: "diyaar u ah qaadista", out_for_delivery: "gaarsiin ku jira",
  delivered: "la geeyey", cancelled: "la joojiyey",
};
export function statusText(status: string, lang: Language) {
  return lang === "so" && Object.hasOwn(statuses, status) ? statuses[status] : status.replace(/_/g, " ");
}
