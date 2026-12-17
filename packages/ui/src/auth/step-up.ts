/**
 * Step-up (docs/SECURITY.md, S2). A sensitive action the API refuses with STEP_UP_REQUIRED is
 * held while the panel asks for an emailed code, then sent again. StepUpProvider registers the
 * prompt; concurrent refusals share one prompt.
 */
export type StepUpPrompt = () => Promise<boolean>;

let prompt: StepUpPrompt | null = null;
let pending: Promise<boolean> | null = null;

/** Registers the panel's prompt; returns the unregister function. */
export function setStepUpPrompt(p: StepUpPrompt): () => void {
  prompt = p;
  return () => {
    if (prompt === p) prompt = null;
  };
}

/** True once the user has entered a valid code; false if they cancelled or there is no prompt. */
export function confirmStepUp(): Promise<boolean> {
  if (!prompt) return Promise.resolve(false);
  pending ??= prompt().finally(() => {
    pending = null;
  });
  return pending;
}
