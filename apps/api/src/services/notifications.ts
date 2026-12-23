import type { AppConfig } from '../config.js';
import type { Db } from '../lib/db.js';
import { newId } from '../lib/security.js';
import type { Realtime } from '../realtime.js';

export interface NotifyInput {
  title: string;
  body: string;
  type?: string;
  data?: Record<string, unknown>;
  whatsapp?: boolean;
}

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly realtime: Realtime,
  ) {}

  get whatsappEnabled(): boolean {
    return Boolean(this.config.whatsapp.token && this.config.whatsapp.phoneNumberId);
  }

  get twilioEnabled(): boolean {
    return Boolean(this.config.twilio.accountSid && this.config.twilio.authToken && this.config.twilio.fromNumber);
  }

  /** Creates an in-app notification and best-effort delivers via WhatsApp when configured. */
  async notify(userId: string, input: NotifyInput): Promise<void> {
    const id = newId();
    const type = input.type || 'system';
    const data = input.data || {};
    try {
      await this.db.query(
        `INSERT INTO notifications (id, user_id, title, body, type, data, channel, delivery_status)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,'in_app','in_app')`,
        [id, userId, input.title, input.body, type, JSON.stringify(data)],
      );
      this.realtime.emitToUser(userId, 'notification', { id, title: input.title, body: input.body, type, data, created_at: new Date().toISOString() });
    } catch (err) {
      console.error('[notify] failed to persist notification', { userId, type, error: (err as Error).message });
      return;
    }

    if (input.whatsapp !== false && this.whatsappEnabled) {
      try {
        const user = await this.db.query<{ phone: string | null }>('SELECT phone FROM users WHERE id = $1', [userId]);
        const phone = user.rows[0]?.phone;
        if (phone) {
          const status = await this.sendWhatsApp(phone, `${input.title}\n\n${input.body}`);
          await this.db.query('UPDATE notifications SET channel = $1, delivery_status = $2 WHERE id = $3', ['whatsapp', status, id]);
        }
      } catch (err) {
        console.error('[notify] WhatsApp delivery failed', (err as Error).message);
        await this.db.query("UPDATE notifications SET channel = 'whatsapp', delivery_status = 'failed' WHERE id = $1", [id]).catch(() => undefined);
      }
    }
  }

  /**
   * Sends an OTP. In non-production with DEV_ECHO_OTP=true the code is returned for local testing.
   * In production this requires WhatsApp Cloud API or Twilio credentials; it never pretends to send.
   */
  async sendOtp(phone: string, code: string, purpose: string): Promise<{ channel: string; devCode?: string }> {
    if (this.config.devEchoOtp) {
      console.log(`[otp:dev] ${purpose} code for ${phone}: ${code}`);
      return { channel: 'dev', devCode: code };
    }
    const message = `Your Zimbabwe Super App verification code is ${code}. It expires in 10 minutes. Never share it.`;
    if (this.whatsappEnabled) {
      const status = await this.sendWhatsApp(phone, message, { otp: true, code });
      if (status === 'sent') return { channel: 'whatsapp' };
      throw new Error(`WhatsApp OTP delivery failed: ${status}`);
    }
    if (this.twilioEnabled) {
      const status = await this.sendTwilioSms(phone, message);
      if (status === 'sent') return { channel: 'sms' };
      throw new Error(`SMS OTP delivery failed: ${status}`);
    }
    throw new Error('OTP delivery is not configured. Set WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID or TWILIO_* credentials.');
  }

  private async sendWhatsApp(to: string, text: string, opts: { otp?: boolean; code?: string } = {}): Promise<string> {
    const { token, phoneNumberId, otpTemplate, notifyTemplate, apiVersion } = this.config.whatsapp;
    if (!token || !phoneNumberId) return 'skipped';
    const url = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;
    let payload: Record<string, unknown>;
    if (opts.otp && otpTemplate) {
      payload = {
        messaging_product: 'whatsapp',
        to: to.replace('+', ''),
        type: 'template',
        template: {
          name: otpTemplate,
          language: { code: 'en_US' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: opts.code || '' }] }],
        },
      };
    } else {
      payload = { messaging_product: 'whatsapp', to: to.replace('+', ''), type: 'text', text: { preview_url: false, body: text } };
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`WhatsApp API ${res.status}: ${body.slice(0, 200)}`);
    }
    return 'sent';
  }

  private async sendTwilioSms(to: string, body: string): Promise<string> {
    const { accountSid, authToken, fromNumber } = this.config.twilio;
    if (!accountSid || !authToken || !fromNumber) return 'skipped';
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: fromNumber, Body: body }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Twilio API ${res.status}: ${text.slice(0, 200)}`);
    }
    return 'sent';
  }
}
