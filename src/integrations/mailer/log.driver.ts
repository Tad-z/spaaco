import { config } from '../../config/env.js';
import { logger } from '../../core/logger.js';
import type { IMailer, SentMail } from '../../interfaces/integrations/mailer.interface.js';

/**
 * The credential-free default: mail goes to the log.
 *
 * Neither the recipient nor the body is logged. An acknowledgement goes to the
 * person who submitted the form, so its address *is* personal data — logging
 * it would break the first rule in `.claude/rules/submissions.md` in the one
 * driver that runs by default. The subject already carries the reference,
 * which is what a developer needs to see that mail is flowing.
 */
export interface AccountLinkMail {
  readonly to: string;
  readonly subject: string;
  readonly link: string;
  readonly sentAt: string;
}

/** The last invite and reset links, newest first, for the test mailbox (ADR-146). */
const recent: AccountLinkMail[] = [];

export const recentAccountLinks = (): readonly AccountLinkMail[] => recent;

export const logMailer: IMailer = {
  name: 'log',

  send(mail: SentMail): Promise<void> {
    logger.info(
      {
        subject: mail.subject,
        recipientDomain: domainOf(mail.to),
        bytes: mail.text.length,
        // Outside production, invite and reset links are logged so they can be
        // tested before email is switched on (ADR-145). They carry no PII.
        ...(config.NODE_ENV !== 'production' ? accountLinks(mail.text) : {}),
      },
      'email sent (log driver)'
    );

    if (config.NODE_ENV !== 'production') {
      for (const link of accountLinks(mail.text).links ?? []) {
        recent.unshift({
          to: mail.to,
          subject: mail.subject,
          link,
          sentAt: new Date().toISOString(),
        });
      }
      recent.splice(20);
    }

    return Promise.resolve();
  },
};

const accountLinks = (text: string): { links?: string[] } => {
  const links = text.match(/https?:\/\/\S*\/(?:set-password|reset-password)\?token=[^\s"<]+/g);
  return links === null ? {} : { links };
};

/** Enough to tell the firm's own notifications from a submitter's copy. */
const domainOf = (address: string): string => address.split('@').pop() ?? 'unknown';
