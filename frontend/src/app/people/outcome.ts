import {type PeopleResult, type SendOutput} from './people.service';

/** What an invite or a resend came to, to show under the form or the person. */
export interface Outcome {
  ok: boolean;
  /** One sentence for the owner. */
  message: string;
  /** The CLI's lines, or the draft email; empty when there are none to copy. */
  output: string[];
}

export const COPIED_MS = 2000;

/** An invite or resend that came back, in the owner's words. */
export function describe(result: PeopleResult<SendOutput>, done: string): Outcome {
  switch (result.kind) {
    case 'ok':
      return {ok: true, message: done, output: result.data.output};
    case 'failed':
      return {ok: false, message: result.message, output: result.output};
    case 'not-enabled':
      return {ok: false, message: 'People service not enabled.', output: []};
    case 'unreachable':
      return {
        ok: false,
        message: 'Could not reach the dashboard. Check the list before trying again.',
        output: [],
      };
  }
}

/** Writes the lines to the clipboard; false when there is none (insecure origin, denied). */
export function copyLines(output: string[]): Promise<boolean> {
  return navigator.clipboard.writeText(output.join('\n')).then(
    () => true,
    () => false
  );
}
