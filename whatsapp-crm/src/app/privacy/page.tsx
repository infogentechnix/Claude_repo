import type { Metadata } from "next";
import Link from "next/link";
import { ContactEmail, LegalPage } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: `Privacy policy · ${LEGAL.product}`,
  description: `How ${LEGAL.operator} collects, uses, stores and discloses personal information in ${LEGAL.product}.`,
};

export default function PrivacyPage() {
  const { operator, product } = LEGAL;
  return (
    <LegalPage title="Privacy policy">
      <p>
        {operator} (&quot;we&quot;, &quot;us&quot;) runs {product}, a shared WhatsApp inbox, contact list and sales
        pipeline for businesses. This policy explains what personal information we handle, why, who we share it with
        and how you can access or correct it. We handle personal information in line with the Australian Privacy
        Principles in the <em>Privacy Act 1988</em> (Cth).
      </p>

      <h2>Two kinds of information</h2>
      <ul>
        <li>
          <strong>Your account information.</strong> Details about the people who sign up and use {product}. We decide
          how this is used, and this policy covers it fully.
        </li>
        <li>
          <strong>Your customers&apos; information.</strong> The contacts, WhatsApp messages and lead details a business
          puts into its workspace. We store and process this only to provide the service to that business. The business
          decides what it collects and how it uses it, and must have its own privacy policy and a lawful basis for
          contacting people. If you are a customer of a business that uses {product}, please contact that business
          first; we will help them respond to you.
        </li>
      </ul>

      <h2>What we collect</h2>
      <h3>When you create an account and use the app</h3>
      <ul>
        <li>Your email address and password. Passwords are stored only as a one-way hash by our sign-in provider.</li>
        <li>Your workspace name, team members, their roles and the invitations you send.</li>
        <li>
          Billing details: your plan, trial dates and subscription status. Card details are entered on Stripe&apos;s
          pages and are never seen or stored by us.
        </li>
        <li>
          The WhatsApp Business account details you connect (phone number id, business account id and access token).
          Access tokens are stored encrypted.
        </li>
        <li>An activity log of important actions in your workspace, such as who changed a contact or a setting.</li>
        <li>
          Technical information needed to keep the service secure, such as your IP address, which we use to limit
          repeated sign-in, sign-up and password-reset attempts. For this we store it only as a one-way hash.
        </li>
      </ul>
      <h3>Information a business adds about its customers</h3>
      <ul>
        <li>Contact names, WhatsApp phone numbers, tags, notes, deal values, pipeline stages and lead sources.</li>
        <li>WhatsApp messages sent and received through the connected number, and their delivery status.</li>
        <li>Details people enter on a business&apos;s lead form, and the consent they gave to be contacted.</li>
        <li>Opt-outs: when someone replies STOP we record it and the app blocks further marketing messages to them.</li>
      </ul>
      <p>
        We do not use advertising or analytics trackers. The only cookies we set are the ones needed to keep you signed
        in.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To provide the service: show your inbox, send and receive WhatsApp messages, and run your pipeline.</li>
        <li>
          To manage your account, free trial and subscription, and to send service emails (confirmations, password
          resets, billing).
        </li>
        <li>To keep the service secure, prevent abuse and fix problems.</li>
        <li>To meet our legal obligations, including tax and record-keeping.</li>
      </ul>
      <p>
        We do not sell personal information, and we do not use your customers&apos; information for our own marketing or
        to train AI models.
      </p>

      <h2>Who we share it with</h2>
      <p>We use these service providers to run {product}. Each one only gets the information it needs:</p>
      <ul>
        <li>
          <strong>Supabase</strong> (database and sign-in). Data is stored in its Mumbai, India region.
        </li>
        <li>
          <strong>Cloudflare</strong> (hosting and network). Requests are processed in data centres worldwide, usually
          the one nearest you.
        </li>
        <li>
          <strong>Meta Platforms</strong> (WhatsApp Business Platform). Messages you send and receive pass through
          WhatsApp, which is subject to Meta&apos;s own terms and privacy policy.
        </li>
        <li>
          <strong>Stripe</strong> (payments). Processes subscription payments, including in the United States.
        </li>
        <li>An email delivery provider, to send account and billing emails.</li>
      </ul>
      <p>
        We may also disclose information if the law requires it, or to protect the rights, safety or property of our
        users or the public.
      </p>

      <h2>Overseas storage</h2>
      <p>
        Because of the providers above, personal information is stored in India and may be processed in the United
        States and other countries where Cloudflare operates. We choose providers that encrypt data in transit and at
        rest and that are bound by contractual privacy and security obligations. By using {product} you acknowledge
        that your information may be handled outside Australia in this way.
      </p>

      <h2>Security</h2>
      <p>
        Each business&apos;s data is kept separate by database access rules, so one workspace cannot read another&apos;s.
        Connections are encrypted, WhatsApp access tokens are encrypted at rest, sign-in attempts are rate-limited and
        incoming WhatsApp notifications are checked against Meta&apos;s signature. No system is perfectly secure; if a
        data breach is likely to cause serious harm, we will notify affected people and the Office of the Australian
        Information Commissioner (OAIC) as the Notifiable Data Breaches scheme requires.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep workspace data while the account is open. If you ask us to close your account, we delete the workspace
        and its contacts and messages within 30 days, except where we must keep records for longer by law (for example,
        billing records for tax purposes). A business can delete individual contacts and their conversations at any
        time.
      </p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>You can ask for a copy of the personal information we hold about you, and ask us to correct it.</li>
        <li>You can ask us to delete your account and workspace.</li>
        <li>You can unsubscribe from WhatsApp marketing messages from any business by replying STOP.</li>
      </ul>
      <p>
        Email <ContactEmail /> to make a request. We will reply within 30 days. We may need to confirm your identity
        first, and if we refuse a request we will tell you why.
      </p>

      <h2>Complaints</h2>
      <p>
        If you have a concern about how we handle personal information, email <ContactEmail />. We will acknowledge it
        within 7 days and try to resolve it within 30 days. If you are not satisfied with our response, you can
        complain to the OAIC at <a href="https://www.oaic.gov.au" rel="noopener noreferrer">oaic.gov.au</a> or on 1300
        363 992.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        We may update this policy as the service changes. We will show the new effective date at the top of this page
        and, for significant changes, tell account owners by email or in the app. See also our{" "}
        <Link href="/terms">terms of service</Link>.
      </p>
    </LegalPage>
  );
}
