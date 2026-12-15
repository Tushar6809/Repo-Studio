import { monidFetch } from "@/lib/monid";

export const runtime = "nodejs";

export async function GET() {
  try {
    const { ok, status, data } = await monidFetch("/v1/wallet/balance", {
      method: "GET",
    });

    return Response.json(data, { status: ok ? 200 : status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wallet balance request failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
