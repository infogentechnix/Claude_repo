import type { Metadata } from "next";
import Link from "next/link";
import { ContactEmail, LegalPage } from "@/components/legal-page";
import { PLANS, TRIAL_DAYS, formatAud, type PaidPlan } from "@/lib/billing";
import { getPlanPrices } from "@/lib/plan-prices";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: `Terms of service · ${LEGAL.product}`,
  description: `The terms for using ${LEGAL.product}, run by ${LEGAL.operator}.`,
};


export default async function TermsPage() {
  const prices = await getPlanPrices();
  const PRICE_LIST = (Object.keys(PLANS) as PaidPlan[]).map((p) => `${PLANS[p].name} ${formatAud(prices[p])}`).join(", ");
  const { operator, product, governingState } = LEGAL;
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms are an agreement between {operator} (&quot;we&quot;, &quot;us&quot;) and the business that creates
        a {product} workspace (&quot;you&quot;). By creating an account or using the service you agree to them. If you
        accept on behalf of a business, you confirm you are authorised to do so. Our{" "}
        <Link href="/privacy">privacy policy</Link> explains how we handle personal information.
      </p>

      <h2>1. The service</h2>
      <p>
        {product} gives your team a shared WhatsApp inbox, contacts, a sales pipeline, lead-capture links and
        auto-replies, using your own WhatsApp Business account on Meta&apos;s WhatsApp Business Platform. We may improve
        or change features over time. {product} is not made, endorsed or supported by Meta.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>Give accurate details and keep your password secure. You are responsible for activity in your workspace.</li>
        <li>Owners and admins decide who joins the workspace and what role they have.</li>
        <li>
          Tell us promptly at <ContactEmail /> if you think your account has been misused.
        </li>
      </ul>

      <h2>3. Free trial, plans and payment</h2>
      <ul>
        <li>
          New workspaces get a {TRIAL_DAYS}-day free trial. No card is needed, and the trial does not turn into a paid
          plan unless you choose one.
        </li>
        <li>
          Paid plans are billed monthly in Australian dollars, and prices include GST: {PRICE_LIST}. Each plan&apos;s
          user and lead-link limits are shown on the billing page.
        </li>
        <li>Payments are processed by Stripe. A subscription renews automatically each month until you cancel it.</li>
        <li>
          You can cancel at any time from the billing page. Your plan stays active until the end of the period you have
          paid for, and is not renewed after that.
        </li>
        <li>
          We do not give refunds for part of a month or for change of mind, but nothing in these terms limits a refund
          you are entitled to under the Australian Consumer Law.
        </li>
        <li>
          We may change prices with at least 30 days&apos; notice. The new price applies from your first billing period
          after the notice ends, and you can cancel before then.
        </li>
        <li>
          If a trial ends or a payment fails, sending messages and adding team members or lead links may be paused until
          a plan is active. Your data is not deleted because of this.
        </li>
      </ul>

      <h2>4. Your responsibilities when messaging people</h2>
      <p>You are responsible for how you use {product} to contact people. In particular, you must:</p>
      <ul>
        <li>
          Only send commercial messages to people who have consented, and identify your business and offer a way to
          unsubscribe, as the <em>Spam Act 2003</em> (Cth) requires. Honour opt-outs; the app blocks marketing messages
          to contacts who reply STOP.
        </li>
        <li>Follow Meta&apos;s WhatsApp Business terms, Business Messaging Policy and Commerce Policy.</li>
        <li>
          Have your own privacy policy and handle your customers&apos; personal information lawfully, including under the{" "}
          <em>Privacy Act 1988</em> (Cth) where it applies to you.
        </li>
        <li>
          Not use the service to send spam, harass anyone, mislead or deceive, infringe anyone&apos;s rights, or send
          unlawful, harmful or sexually explicit material.
        </li>
        <li>
          Not try to access other workspaces, test or bypass our security, overload the service, or resell it without
          our written permission.
        </li>
      </ul>
      <p>
        Meta may restrict or ban a WhatsApp number that breaks its rules. That is between you and Meta, and we cannot
        reverse it.
      </p>

      <h2>5. Your data</h2>
      <ul>
        <li>
          You own the contacts, messages and other content you put into your workspace. You give us permission to store
          and process it only as needed to provide, secure and support the service.
        </li>
        <li>
          You can delete contacts and conversations at any time. If you close your account we delete your workspace
          data within 30 days, as set out in the privacy policy. Copy anything you need before then.
        </li>
        <li>
          We may use anonymous, aggregated usage figures (for example, total messages sent) to run and improve the
          service.
        </li>
      </ul>

      <h2>6. Availability and support</h2>
      <p>
        We work to keep {product} available and secure, but it depends on third parties such as Meta, Cloudflare,
        Supabase and Stripe, and we do not promise it will always be uninterrupted or error-free. We may carry out
        maintenance, and we will try to give notice of planned downtime. Support is by email at <ContactEmail />.
      </p>

      <h2>7. Suspension and ending these terms</h2>
      <ul>
        <li>You can stop using the service and cancel your plan at any time.</li>
        <li>
          We may suspend or close a workspace if you seriously or repeatedly break these terms, if your use puts other
          users or the service at risk, or if the law requires it. Where it is reasonable, we will tell you first and
          give you a chance to fix the problem.
        </li>
        <li>
          We may stop offering the service with at least 60 days&apos; notice, and will refund any amount paid for time
          after it ends.
        </li>
      </ul>

      <h2>8. Australian Consumer Law</h2>
      <p>
        Our services come with guarantees that cannot be excluded under the Australian Consumer Law. Nothing in these
        terms excludes, restricts or changes any right or remedy you have under that law or any other law that cannot
        be excluded.
      </p>

      <h2>9. Limitation of liability</h2>
      <p>
        To the extent the law allows: we are not liable for indirect or consequential loss, such as lost profits, lost
        revenue or lost data; and our total liability to you for any claim arising from the service is limited to the
        fees you paid us in the 12 months before the claim arose. Where the Australian Consumer Law lets us limit our
        liability for a failure to meet a consumer guarantee, our liability is limited to supplying the services again
        or paying the cost of having them supplied again.
      </p>
      <p>
        You agree to compensate us for any claim brought against us by a third party, such as a person you messaged,
        that arises from your breach of these terms or of the law, except to the extent we caused or contributed to it.
      </p>

      <h2>10. Changes to these terms</h2>
      <p>
        We may update these terms. We will show the new effective date at the top of this page, and give account owners
        at least 30 days&apos; notice of changes that reduce your rights. If you keep using the service after a change
        takes effect, the new terms apply; if you do not agree, you can cancel before then.
      </p>

      <h2>11. General</h2>
      <p>
        These terms are governed by the laws of {governingState}, Australia, and the courts of {governingState} have
        jurisdiction. If part of these terms is unenforceable, the rest still applies. Notices to us go to{" "}
        <ContactEmail />; notices to you go to the account owner&apos;s email address.
      </p>
    </LegalPage>
  );
}
