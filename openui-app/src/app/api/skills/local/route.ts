import { listLocalSkills } from "@/lib/local-skills";

export const runtime = "nodejs";

export async function GET() {
  try {
    const skills = await listLocalSkills();
    return Response.json({ skills });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to scan local skills.";
    return Response.json({ error: message }, { status: 500 });
  }
}
