import assert from "node:assert/strict";
import test from "node:test";
import { deployPagesArtifact } from "./deploy-pages.mjs";
function setup(statuses = ["deployment_in_progress", "succeed"]) {
  const requests = [],
    outputs = [],
    masked = [];
  const github = {
    async request(route, body) {
      requests.push({ route, body });
      if (route.startsWith("POST") && !route.endsWith("/cancel"))
        return { data: { id: "deploy-1", page_url: "https://example.test" } };
      if (route.endsWith("/cancel")) return { data: {} };
      const next = statuses.shift();
      if (next instanceof Error) throw next;
      return { data: { status: next } };
    },
  };
  const core = {
    getIDToken: async () => "test-oidc-token",
    setSecret: (value) => masked.push(value),
    setOutput: (...args) => outputs.push(args),
    info: () => {},
    warning: () => {},
  };
  return {
    args: {
      github,
      core,
      context: { repo: { owner: "owner", repo: "site" }, sha: "commit-sha" },
      artifactId: 123,
      sleep: async () => {},
    },
    requests,
    outputs,
    masked,
  };
}
test("deploys the exact verified artifact ID with masked OIDC authentication and polls to success", async () => {
  const s = setup();
  await deployPagesArtifact(s.args);
  assert.equal(s.requests.filter((r) => r.route.startsWith("POST")).length, 1);
  assert.deepEqual(s.requests[0].body, {
    owner: "owner",
    repo: "site",
    artifact_id: 123,
    pages_build_version: "commit-sha",
    oidc_token: "test-oidc-token",
  });
  assert.deepEqual(s.masked, ["test-oidc-token"]);
  assert.ok(
    s.outputs.some(([key, value]) => key === "status" && value === "succeed"),
  );
  assert.ok(s.requests.every((r) => !r.route.includes("/actions/artifacts")));
});
test("rejects missing or invalid IDs before deployment", async () => {
  for (const artifactId of [0, -1, NaN, "123"]) {
    const s = setup();
    await assert.rejects(deployPagesArtifact({ ...s.args, artifactId }));
    assert.equal(s.requests.length, 0);
  }
});
test("surfaces terminal deployment failures without claiming success", async () => {
  const s = setup(["deployment_content_failed"]);
  await assert.rejects(
    deployPagesArtifact(s.args),
    /deployment_content_failed/,
  );
  assert.ok(!s.outputs.some(([key]) => key === "status"));
});
test("retries transient status failures without creating duplicate deployments", async () => {
  const s = setup([new Error("temporary"), "succeed"]);
  await deployPagesArtifact(s.args);
  assert.equal(
    s.requests.filter(
      (r) => r.route === "POST /repos/{owner}/{repo}/pages/deployments",
    ).length,
    1,
  );
});
test("cancels timed-out deployments", async () => {
  const s = setup(["deployment_in_progress"]);
  await assert.rejects(
    deployPagesArtifact({ ...s.args, maxPolls: 1 }),
    /timed out/,
  );
  assert.ok(s.requests.some((r) => r.route.endsWith("/cancel")));
});
