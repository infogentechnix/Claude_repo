"use client";

import { sendReply, sendTemplate } from "@/app/actions/inbox";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/styles";

export function Composer({
  conversationId,
  contactId,
  windowOpen,
  windowLabel,
  optedOut,
}: {
  conversationId: string;
  contactId: string;
  windowOpen: boolean;
  windowLabel: string;
  optedOut: boolean;
}) {
  if (optedOut) {
    return (
      <p className="border-t bg-red-50 p-3 text-sm text-red-700">
        This contact replied STOP. Messaging is blocked until they send START.
      </p>
    );
  }
  return (
    <div className="space-y-2 border-t bg-white p-3">
      {windowOpen ? (
        <ActionForm action={sendReply} className="space-y-1">
          <input type="hidden" name="conversationId" value={conversationId} />
          <div className="flex gap-2">
            <textarea
              name="body"
              required
              maxLength={4096}
              rows={2}
              placeholder="Type a reply…"
              className={inputClass}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <SubmitButton>Send</SubmitButton>
          </div>
          <p className="text-xs text-slate-500">Reply window: {windowLabel} left · Enter to send, Shift+Enter for a new line</p>
        </ActionForm>
      ) : (
        <p className="text-xs text-amber-700">
          The 24-hour reply window is closed. WhatsApp only allows an approved template until the customer writes again.
        </p>
      )}
      <details open={!windowOpen}>
        <summary className="cursor-pointer text-xs text-slate-600">Send an approved template</summary>
        <TemplateForm contactId={contactId} />
      </details>
    </div>
  );
}

export function TemplateForm({ contactId }: { contactId: string }) {
  return (
    <ActionForm action={sendTemplate} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
      <input type="hidden" name="contactId" value={contactId} />
      <input name="name" required placeholder="template_name" className={inputClass} />
      <input name="language" defaultValue="en" placeholder="en_US" className={inputClass} />
      <input name="params" placeholder="Values for {{1}}|{{2}}" className={inputClass} />
      <SubmitButton variant="ghost">Send template</SubmitButton>
    </ActionForm>
  );
}
