// A message with a support code; the code shows on its own muted line under the text.
export type Coded = { readonly text: string; readonly code: string };
export type Message = string | Coded;
export const coded = (text: string, code: string): Coded => ({ text, code });
