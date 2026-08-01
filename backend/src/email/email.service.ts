import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend = new Resend(process.env.RESEND_API_KEY);
  private readonly from = process.env.EMAIL_FROM ?? 'onboarding@resend.dev';

  async sendVerificationEmail(to: string, verifyUrl: string) {
    await this.send(
      to,
      'Verify your email',
      `<p>Click the link below to verify your email and submit your access request:</p>
       <p><a href="${verifyUrl}">${verifyUrl}</a></p>
       <p>This link expires in 24 hours. If you didn't request this, you can ignore it.</p>`,
    );
  }

  async sendAdminApprovalNotice(adminEmails: string[], applicantEmail: string, adminPanelUrl: string) {
    if (adminEmails.length === 0) return;
    await Promise.all(
      adminEmails.map((to) =>
        this.send(
          to,
          'New access request awaiting approval',
          `<p><strong>${applicantEmail}</strong> verified their email and is requesting access.</p>
           <p><a href="${adminPanelUrl}">Review in User Management</a></p>`,
        ),
      ),
    );
  }

  // Failures here shouldn't fail the calling request (e.g. registration
  // already succeeded — the user just won't get the email until retried) —
  // logged instead so a Resend outage or sandbox-mode recipient restriction
  // doesn't surface as an opaque 500 to the end user.
  private async send(to: string, subject: string, html: string) {
    try {
      await this.resend.emails.send({ from: this.from, to, subject, html });
    } catch (err) {
      this.logger.warn(`Failed to send "${subject}" to ${to}: ${err instanceof Error ? err.message : err}`);
    }
  }
}
