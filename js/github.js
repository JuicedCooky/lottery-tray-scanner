// Reads and writes this site's own repository.

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// https://<owner>.github.io/<repo>/ says which repository the page is served from.
export function repoFromLocation({ hostname, pathname }) {
  const owner = /^([^.]+)\.github\.io$/i.exec(hostname)?.[1];
  if (!owner) return "";
  const repo = pathname.split("/").filter(Boolean)[0];
  return `${owner}/${repo && !repo.endsWith(".html") ? repo : `${owner}.github.io`}`;
}

function explain(status, detail) {
  if (status === 401) return "GitHub rejected the token. Check it in Settings.";
  if (status === 403) return `GitHub refused: ${detail} The token needs Contents: Read and write.`;
  if (status === 404) return "GitHub can't find the repository with this token. Check both in Settings.";
  return `GitHub returned an error (${status}): ${detail}`;
}

export function createStore({ repo, token }) {
  async function request(path, { method = "GET", body, accept = "application/vnd.github+json" } = {}) {
    let res;
    try {
      res = await fetch(`${API}/repos/${repo}${path}`, {
        method,
        cache: "no-store",
        headers: { Accept: accept, Authorization: `Bearer ${token}` },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new GitHubError(0, "Couldn't reach GitHub. Check the connection and try again.");
    }
    if (!res.ok) {
      const detail = await res.json().then((j) => j.message, () => res.statusText);
      throw new GitHubError(res.status, explain(res.status, detail));
    }
    return res;
  }
  const json = async (path, options) => (await request(path, options)).json();

  // With a token, read the repository directly: the published page lags a commit by a minute or so.
  async function readFile(path, ref) {
    if (token && repo) {
      try {
        const query = ref ? `?ref=${ref}` : "";
        return await request(`/contents/${path}${query}`, { accept: "application/vnd.github.raw+json" });
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    }
    const res = await fetch(path, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status}).`);
    return res;
  }

  const readJson = async (path, ref) => (await readFile(path, ref))?.json() ?? null;

  // One commit holding every file. `texts(readJson)` returns { path: string } and is called again
  // if another device commits first, so it can rebuild from the newer version.
  async function commit(message, texts, images = {}) {
    if (!token || !repo) throw new Error("Add your GitHub token and repository in Settings to save.");
    const branch = (await json("")).default_branch;
    const blobs = [];
    for (const [path, content] of Object.entries(images)) {
      const { sha } = await json("/git/blobs", { method: "POST", body: { content, encoding: "base64" } });
      blobs.push({ path, mode: "100644", type: "blob", sha });
    }
    for (let attempt = 1; ; attempt++) {
      const head = (await json(`/git/ref/heads/${branch}`)).object.sha;
      const base = (await json(`/git/commits/${head}`)).tree.sha;
      const files = await texts((path) => readJson(path, head));
      const entries = Object.entries(files).map(([path, content]) => ({
        path,
        mode: "100644",
        type: "blob",
        content,
      }));
      const tree = await json("/git/trees", {
        method: "POST",
        body: { base_tree: base, tree: [...blobs, ...entries] },
      });
      const made = await json("/git/commits", {
        method: "POST",
        body: { message, tree: tree.sha, parents: [head] },
      });
      try {
        await request(`/git/refs/heads/${branch}`, { method: "PATCH", body: { sha: made.sha, force: false } });
        return;
      } catch (error) {
        if (![409, 422].includes(error.status) || attempt === 3) throw error;
      }
    }
  }

  return { readFile, readJson, commit };
}
