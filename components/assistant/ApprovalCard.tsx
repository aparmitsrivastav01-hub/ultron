"use client";

import { ShieldAlert } from "lucide-react";
import type { ApprovalRequest } from "@/lib/assistant/types";

interface ApprovalCardProps {
  request: ApprovalRequest;
  busy?: boolean;
  onDecide: (decision: "approve" | "decline") => void;
}

/**
 * Elevated dark confirmation card for actions that could mutate a website.
 * Nothing executes until the user explicitly chooses Approve or Decline.
 */
export default function ApprovalCard({
  request,
  busy = false,
  onDecide,
}: ApprovalCardProps) {
  return (
    <section
      aria-label="Approval needed"
      className="my-4 rounded-2xl border border-[#0B0B0C]/25 bg-[#F7F7F5] p-4 shadow-[0_12px_36px_rgba(11,11,12,0.06)] sm:p-5"
    >
      <div className="flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[#0B0B0C]">
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
        Approval required
      </div>

      <p className="mt-2.5 text-[0.9rem] leading-relaxed text-[#0B0B0C]">
        {request.reason}
      </p>

      <dl className="mt-3 space-y-1.5 rounded-xl border border-[#E5E5E2] bg-[#FFFFFF] p-3 text-[0.78rem]">
        {request.preview ? (
          <>
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-medium text-[#6C6C72]">Action</dt>
              <dd className="text-[#0B0B0C]">{request.preview.action}</dd>
            </div>
            {request.preview.to ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">To</dt>
                <dd className="min-w-0 break-all text-[#0B0B0C]">{request.preview.to}</dd>
              </div>
            ) : null}
            {request.preview.cc ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Cc</dt>
                <dd className="min-w-0 break-all text-[#2B2B2F]">{request.preview.cc}</dd>
              </div>
            ) : null}
            {request.preview.bcc ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Bcc</dt>
                <dd className="min-w-0 break-all text-[#2B2B2F]">{request.preview.bcc}</dd>
              </div>
            ) : null}
            {request.preview.subject ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Subject</dt>
                <dd className="min-w-0 break-words font-medium text-[#0B0B0C]">{request.preview.subject}</dd>
              </div>
            ) : null}
            {request.preview.count ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Messages</dt>
                <dd className="text-[#0B0B0C]">{request.preview.count}</dd>
              </div>
            ) : null}
            {request.preview.body ? (
              <div className="pt-1.5">
                <dt className="mb-1 font-medium text-[#6C6C72]">Message body</dt>
                <dd className="assistant-scroll max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] p-2.5 text-[0.8rem] leading-relaxed text-[#2B2B2F]">
                  {request.preview.body}
                </dd>
              </div>
            ) : null}
          </>
        ) : (
          <>
            {request.goal ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Goal</dt>
                <dd className="min-w-0 break-words text-[#2B2B2F]">{request.goal}</dd>
              </div>
            ) : null}
            {request.url ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-medium text-[#6C6C72]">Website</dt>
                <dd className="min-w-0 break-all font-mono text-[0.74rem] text-[#0B0B0C]">
                  {request.url}
                </dd>
              </div>
            ) : null}
          </>
        )}
      </dl>

      <p className="mt-3 text-[0.74rem] leading-relaxed text-[#6C6C72]">
        Nothing has been submitted or changed yet. Approving runs this single action only.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecide("approve")}
          className="inline-flex h-9 items-center rounded-lg bg-[#0B0B0C] px-4 text-[0.8rem] font-medium text-white transition-colors hover:bg-[#2B2B2F] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Approve and run
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecide("decline")}
          className="inline-flex h-9 items-center rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-4 text-[0.8rem] font-medium text-[#2B2B2F] transition-colors hover:border-[#0B0B0C]/30 hover:bg-[#EFEFED] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Decline
        </button>
      </div>
    </section>
  );
}
