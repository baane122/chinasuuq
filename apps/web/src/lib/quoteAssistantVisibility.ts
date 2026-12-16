/**
 * The AI quote assistant is an entry point, not a persistent panel.
 *
 * QuoteForm used to gate it on `!state`, but `state` starts as the string
 * `"idle"` — which is truthy — so the assistant never rendered. Keeping the
 * decision in a pure module makes the rule executable by the unit suite and
 * stops the JSX condition drifting again.
 */
export type QuoteSubmissionState = "idle" | "submitting" | "success" | "error";

export function shouldShowQuoteAssistant(
  state: QuoteSubmissionState,
  aiItems: readonly unknown[] | null
): boolean {
  return state === "idle" && aiItems === null;
}
