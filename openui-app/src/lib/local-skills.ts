import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface LocalSkillSummary {
  id: string;
  name: string;
  description: string;
  source: string;
}

export interface LocalSkillContext {
  id: string;
  name: string;
  description: string;
  source: string;
  skillContent: string;
  files: string[];
}

interface SkillRoot {
  label: string;
  dir: string;
}

function getSkillRoots(): SkillRoot[] {
  const home = os.homedir();
  const cwd = process.cwd();
  const candidates: SkillRoot[] = [
    { label: "workspace", dir: path.resolve(cwd, ".agents", "skills") },
    { label: "workspace", dir: path.resolve(cwd, "..", ".agents", "skills") },
    { label: "global", dir: path.join(home, ".agents", "skills") },
    { label: "claude", dir: path.join(home, ".claude", "skills") },
    { label: "codex", dir: path.join(home, ".codex", "skills") },
    { label: "gemini", dir: path.join(home, ".gemini", "config", "skills") },
  ];

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const norm = path.normalize(c.dir).toLowerCase();
    if (seen.has(norm) || !existsSync(/*turbopackIgnore: true*/ c.dir)) return false;
    seen.add(norm);
    return true;
  });
}

function parseFrontmatter(raw: string, fallbackName: string): { name: string; description: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return { name: fallbackName, description: "" };
  }
  const fm = match[1];
  const nameMatch = fm.match(/^name:\s*["']?(.+?)["']?\s*$/m);
  const descMatch = fm.match(/^description:\s*["']?([\s\S]*?)["']?\s*(?:\r?\n[a-zA-Z_-]+:|$)/m);
  const name = nameMatch?.[1]?.trim() || fallbackName;
  const description = descMatch?.[1]?.replace(/\s+/g, " ").trim() || "";
  return { name, description };
}

async function resolveSkillDirMap(): Promise<
  Map<string, { summary: LocalSkillSummary; dir: string }>
> {
  const map = new Map<string, { summary: LocalSkillSummary; dir: string }>();
  const roots = getSkillRoots();

  for (const root of roots) {
    let entries;
    try {
      entries = await readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(root.dir, entry.name);
      const skillMdPath = path.join(skillDir, "SKILL.md");
      if (!existsSync(skillMdPath)) continue;

      try {
        const raw = await readFile(skillMdPath, "utf8");
        const { name, description } = parseFrontmatter(raw, entry.name);
        const id = `${root.label}:${entry.name}`;
        // Prefer workspace over global if same folder name exists, keep unique id
        if (!map.has(id)) {
          map.set(id, {
            dir: skillDir,
            summary: { id, name, description, source: root.label },
          });
        }
      } catch {
        // Skip unreadable skill
      }
    }
  }

  return map;
}

export async function listLocalSkills(): Promise<LocalSkillSummary[]> {
  const map = await resolveSkillDirMap();
  return Array.from(map.values())
    .map((v) => v.summary)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function readLocalSkillContext(skillId: string): Promise<LocalSkillContext> {
  const map = await resolveSkillDirMap();
  const found = map.get(skillId);
  if (!found) {
    throw new Error(`Installed skill "${skillId}" was not found.`);
  }

  const skillMdPath = path.join(found.dir, "SKILL.md");
  const raw = await readFile(skillMdPath, "utf8");
  const skillContent = raw.length > 16000 ? `${raw.slice(0, 16000)}\n\n...[truncated]` : raw;

  const files: string[] = ["SKILL.md"];
  for (const sub of ["references", "examples", "scripts", "resources"]) {
    const subDir = path.join(/*turbopackIgnore: true*/ found.dir, sub);
    if (!existsSync(/*turbopackIgnore: true*/ subDir)) continue;
    try {
      const items = await readdir(/*turbopackIgnore: true*/ subDir);
      for (const item of items.slice(0, 20)) {
        files.push(`${sub}/${item}`);
      }
    } catch {
      // Ignore unreadable subdir
    }
  }

  return {
    ...found.summary,
    skillContent,
    files,
  };
}
