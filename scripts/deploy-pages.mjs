/** Deploy a REST-verified artifact ID without a second Actions artifact-service lookup. */
export async function deployPagesArtifact({
  github,
  core,
  context,
  artifactId,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxPolls = 120,
}) {
  if (!Number.isSafeInteger(artifactId) || artifactId <= 0)
    throw new Error("A verified Pages artifact ID is required.");
  const idToken = await core.getIDToken();
  core.setSecret(idToken);
  const { data: deployment } = await github.request(
    "POST /repos/{owner}/{repo}/pages/deployments",
    {
      ...context.repo,
      artifact_id: artifactId,
      pages_build_version: context.sha,
      oidc_token: idToken,
    },
  );
  const deploymentId = deployment.id || deployment.status_url?.split("/").pop();
  if (!deploymentId)
    throw new Error("GitHub did not return a Pages deployment ID.");
  core.setOutput("page_url", deployment.page_url || "");
  core.info(
    `Created Pages deployment ${deploymentId} from artifact ${artifactId}.`,
  );
  const finalErrors = new Set([
    "deployment_failed",
    "deployment_perms_error",
    "deployment_content_failed",
    "deployment_cancelled",
    "deployment_lost",
  ]);
  let errors = 0;
  const cancel = async () => {
    try {
      await github.request(
        "POST /repos/{owner}/{repo}/pages/deployments/{deploymentId}/cancel",
        { ...context.repo, deploymentId },
      );
    } catch {
      core.warning("Could not cancel the incomplete Pages deployment.");
    }
  };
  const deadline = Date.now() + 600000;
  for (let poll = 0; poll < maxPolls && Date.now() < deadline; poll++) {
    await sleep(5000);
    let status;
    try {
      const { data } = await github.request(
        "GET /repos/{owner}/{repo}/pages/deployments/{deploymentId}",
        { ...context.repo, deploymentId },
      );
      status = data.status;
      errors = 0;
    } catch {
      if (++errors >= 10) {
        await cancel();
        throw new Error(
          "Pages status could not be read after 10 consecutive attempts.",
        );
      }
      core.warning(
        "Pages status is temporarily unavailable; retrying the status read.",
      );
      continue;
    }
    if (status === "succeed") {
      core.setOutput("status", "succeed");
      core.info("Pages deployment succeeded.");
      return deployment;
    }
    if (finalErrors.has(status))
      throw new Error(`Pages deployment ended with status: ${status}.`);
    core.info(`Pages deployment status: ${status || "unknown"}.`);
  }
  await cancel();
  throw new Error("Pages deployment timed out after 10 minutes.");
}
