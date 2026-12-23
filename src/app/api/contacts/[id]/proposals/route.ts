import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveProposal } from "@/db/repositories";
import { handleApiError } from "@/lib/http";

const ResolveProposalSchema = z.object({
  proposalId: z.string().min(1),
  decision: z.enum(["accepted", "rejected"]),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { proposalId, decision } = ResolveProposalSchema.parse(body);
    const resolved = await resolveProposal(proposalId, decision);
    if (!resolved) {
      return NextResponse.json({ error: "提案不存在" }, { status: 404 });
    }
    return NextResponse.json({ proposal: resolved });
  } catch (err) {
    return handleApiError(err);
  }
}
