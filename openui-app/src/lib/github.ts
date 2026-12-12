export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
}

export interface RepoContext {
  owner: string;
  repo: string;
  url: string;
  description: string;
  language: string | null;
  stars: number;
  topics: string[];
  defaultBranch: string;
  files: string[];
  skillContent: string | null;
  readmeContent: string | null;
  packageJsonContent: string | null;
}

const NOISE_PATH_RE =
  /(^|\/)(node_modules|\.git|dist|build|\.next|coverage|__pycache__|\.venv|vendor)(\/|$)|\.(lock|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|eot|mp4|webm|pdf|zip|map)$/i;

export function parseGitHubUrl(input: string): ParsedGitHubRepo | null {
  const trimmed = input.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!trimmed) return null;

  // Handle owner/repo shorthand
  if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    const [owner, repo] = trimmed.split("/");
    return { owner, repo };
  }

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return { owner: parts[0], repo: parts[1] };
  } catch {
    return null;
  }
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "openui-repo-studio",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

async function fetchRawFile(
  owner: string,
  repo: string,
  branch: string,
  path: string,
  maxChars = 14000,
): Promise<string | null> {
  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo,
  )}/${encodeURIComponent(branch)}/${path}`;
  try {
    const res = await fetch(rawUrl, { headers: { "User-Agent": "openui-repo-studio" } });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n\n...[truncated]` : text;
  } catch {
    return null;
  }
}

export async function fetchGitHubRepoContext(repoInput: string): Promise<RepoContext> {
  const parsed = parseGitHubUrl(repoInput);
  if (!parsed) {
    throw new Error("Enter a valid GitHub repository URL (e.g. https://github.com/bangtutorial/bang-motion).");
  }

  const { owner, repo } = parsed;
  const repoRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers: githubHeaders() },
  );

  if (!repoRes.ok) {
    if (repoRes.status === 404) {
      throw new Error(`Repository "${owner}/${repo}" was not found (or is private).`);
    }
    if (repoRes.status === 403) {
      throw new Error("GitHub API rate limit reached. Try again shortly or set GITHUB_TOKEN.");
    }
    throw new Error(`GitHub API error (${repoRes.status}) while reading ${owner}/${repo}.`);
  }

  const meta = (await repoRes.json()) as {
    description?: string | null;
    language?: string | null;
    stargazers_count?: number;
    topics?: string[];
    default_branch?: string;
    html_url?: string;
  };

  const defaultBranch = meta.default_branch || "main";

  // Fetch file tree
  let files: string[] = [];
  try {
    const treeRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo,
      )}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
      { headers: githubHeaders() },
    );
    if (treeRes.ok) {
      const treeData = (await treeRes.json()) as {
        tree?: Array<{ path?: string; type?: string }>;
      };
      files = (treeData.tree ?? [])
        .filter((item) => item.type === "blob" && item.path && !NOISE_PATH_RE.test(item.path))
        .map((item) => item.path!)
        .slice(0, 120);
    }
  } catch {
    // Ignore tree failure; README/SKILL still work
  }

  // Locate SKILL.md (root or nested), README.md, and package.json
  const skillPath =
    files.find((f) => /^skill\.md$/i.test(f)) ??
    files.find((f) => /\/skill\.md$/i.test(f)) ??
    "SKILL.md";
  const readmePath =
    files.find((f) => /^readme\.md$/i.test(f)) ??
    files.find((f) => /\/readme\.md$/i.test(f)) ??
    "README.md";

  const [skillContent, readmeContent, packageJsonContent] = await Promise.all([
    fetchRawFile(owner, repo, defaultBranch, skillPath, 16000),
    fetchRawFile(owner, repo, defaultBranch, readmePath, 10000),
    fetchRawFile(owner, repo, defaultBranch, "package.json", 4000),
  ]);

  return {
    owner,
    repo,
    url: meta.html_url ?? `https://github.com/${owner}/${repo}`,
    description: meta.description ?? "",
    language: meta.language ?? null,
    stars: meta.stargazers_count ?? 0,
    topics: meta.topics ?? [],
    defaultBranch,
    files,
    skillContent,
    readmeContent,
    packageJsonContent,
  };
}
