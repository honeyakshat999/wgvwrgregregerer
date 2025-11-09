const core = require('@actions/core');
const github = require('@actions/github');
const fs = require('fs').promises;

async function putJsonOctokit(octokit, method, params) {
  // wrapper for octokit.request
  return octokit.request(method, params);
}

async function main() {
  try {
    const enableDependabot = core.getInput('enable_dependabot') === 'true';
    const enableCodeScanning = core.getInput('enable_code_scanning') === 'true';
    const enableSecretScanning = core.getInput('enable_secret_scanning') === 'true';

    const token = process.env.GITHUB_TOKEN || core.getInput('github_token');
    if (!token) throw new Error('GITHUB_TOKEN or github_token input required');

    const octokit = github.getOctokit(token);
    const { owner, repo } = github.context.repo;

    // 1) Enable vulnerability alerts + automated security fixes
    // Note: These are separate endpoints.
    await octokit.request('PUT /repos/{owner}/{repo}/vulnerability-alerts', { owner, repo });
    core.info('Enabled vulnerability alerts (if supported).');

    await octokit.request('PUT /repos/{owner}/{repo}/automated-security-fixes', { owner, repo });
    core.info('Enabled automated security fixes (if supported).');

    // 2) Update security_and_analysis to enable secret scanning push protection and others
    // Build security_and_analysis payload according to preferences
    const security_and_analysis = {};
    if (enableSecretScanning) {
      security_and_analysis.secret_scanning = { status: 'enabled' };
      security_and_analysis.secret_scanning_push_protection = { status: 'enabled' };
    }

    // If nothing to set here skip patch
    if (Object.keys(security_and_analysis).length > 0) {
      await octokit.request('PATCH /repos/{owner}/{repo}', {
        owner, repo,
        security_and_analysis
      });
      core.info('Updated repository security_and_analysis.');
    }

    // 3) Add dependabot.yml if requested
    if (enableDependabot) {
      const dependabotYml = `
version: 2
updates:
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
`;
      // Create a commit: use the contents API to create/update .github/dependabot.yml
      // Get the current ref to create a blob+commit quickly or use octokit.repos.createOrUpdateFileContents
      await octokit.repos.createOrUpdateFileContents({
        owner, repo, path: '.github/dependabot.yml',
        message: 'chore: add dependabot config (scaffolded)',
        content: Buffer.from(dependabotYml).toString('base64'),
        committer: { name: "Backstage", email: "backstage@example.com" },
        author: { name: "Backstage", email: "backstage@example.com" },
      });
      core.info('Created .github/dependabot.yml');
    }

    // 4) Enable CodeQL default setup via API if requested (onboards repo to CodeQL)
    // See: PATCH /repos/{owner}/{repo}/code-scanning/default-setup
    if (enableCodeScanning) {
      // Set the default setup state to configured
      await octokit.request('PATCH /repos/{owner}/{repo}/code-scanning/default-setup', {
        owner, repo, state: 'configured'
      });
      core.info('Requested CodeQL default-setup configuration.');
    }

    core.setOutput('success', 'true');
  } catch (err) {
    core.setFailed(err.message);
  }
}

main();
