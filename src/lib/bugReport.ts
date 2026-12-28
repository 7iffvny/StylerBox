// Sends the "Report a bug" form to the report-bug function (supabase/functions/report-bug),
// which files it as a public GitHub issue. Only for people signed in to the site's own project.
import { currentAccount } from './account';
import { accountsRequired, activeConfig, getClient } from './supabaseSync';

export const BUG_TITLE_MAX = 120;
export const BUG_TEXT_MAX = 4000;

export interface BugReport {
  title: string;
  description: string;
  /** Optional, and shown publicly. */
  name?: string;
  /** Where in the app they were. */
  screen: string;
  /** The message on the crash screen, when it came from there. */
  error?: string;
}

export function canReportBugs(): boolean {
  return accountsRequired() && Boolean(currentAccount());
}

/** Files the report and returns the public issue. Throws a sentence the form can show. */
export async function sendBugReport(report: BugReport): Promise<{ url: string; number: number }> {
  const config = activeConfig();
  if (!config) throw new Error('Sign in to report a bug.');
  const supabase = await getClient(config);
  const { data, error } = await supabase.functions.invoke('report-bug', {
    body: {
      ...report,
      appVersion: `${__APP_VERSION__} (${__APP_COMMIT__})`,
      windowSize: `${window.innerWidth} x ${window.innerHeight}`,
      userAgent: navigator.userAgent,
    },
  });
  if (error) {
    // The function's own answer is in the response; without one, it was never reached.
    const response = (error as { context?: unknown }).context;
    const said = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(
      typeof said?.error === 'string'
        ? said.error
        : "The report couldn't be sent. Check your connection and try again. What you wrote is still here."
    );
  }
  return data as { url: string; number: number };
}
