# Releasing fraktul to npm

The package on npm is JavaScript: `scripts/build-package.ts` writes it to `package/` (Node does not strip TypeScript
inside node_modules). CI installs that package into an empty project and maps the example with it on every branch.

1. In a pull request, bump `version` in `package.json` (a prerelease is `1.1.0-rc.1`) and add its section to
   `CHANGELOG.md`. Merge it into `main` once CI is green.
2. Run:

   ```bash
   npm run release
   ```

That's all. It checks that CI passed on `origin/main`, pushes the tag `v<version>`, waits for `release.yml` to
publish it and for npm to serve it, and prints the link. `npm run release -- --dry-run` shows the steps and does
nothing. It needs `gh` logged in and permission to push `v*` tags (admins only).

`release.yml` checks the tag is on main, runs the tests, builds the package and publishes it: a stable version under
`latest`, a prerelease under the dist-tag named by its identifier (`rc`), never `latest`. It also creates the GitHub
release. A version already on npm is skipped, so a rerun of the job is safe.

## The first release

`release.yml` publishes with npm's OIDC trusted publishing, like Bascik's packages, so there is no npm token. But npm
lets only a package that exists trust a workflow. When `fraktul` is not on npm yet, `npm run release` does that setup
first, in the same run:

1. It asks you to log in to npm (`npm login`; npm 11.15 or later, two-factor auth on the account) unless you are.
2. It builds the package from `origin/main` in a temporary worktree and publishes it by hand as
   `0.0.0-placeholder`, under the dist-tag `placeholder`. npm asks for a one-time code.
3. It runs `npm trust github fraktul --repo fraktul/fraktul --file release.yml --allow-publish`, which trusts the
   release workflow. npm may ask for a code again.
4. It pushes the tag and waits, as for any release. CI publishes the real version with provenance.
5. It deprecates the placeholder and removes its dist-tag.

A trust setting expires if no publish uses it within two days; the steps run minutes apart, so that only matters if
a run stops in the middle. Running `npm run release` again picks up where it stopped: with only the placeholder on
npm, it skips the publish, trusts the workflow if `npm trust list fraktul` doesn't show it, and reuses a tag that is
already pushed. An expired setting shows in `npm trust list fraktul`; `npm trust revoke --id <id> fraktul` removes
it, and the next run adds it again.

## Before a release

- `CHANGELOG.md` has a section for the version.
- CI is green on `main`: it runs the tests, installs the package into an empty project and builds a map with it.
- fraktul.dev's install instructions name the package, so publish soon after the site deploys.

## Making the repository public

The repository's protections are written down in `.github/scripts/secure-repo.sh`. GitHub refuses some of them on a
private repository of a free organization, so the order matters:

1. Check what will become visible: every commit (author names and email addresses included), every past Actions
   log, every issue and pull request with its comments, and the Preview URLs in those comments.
2. Make the repository public (Settings, Danger Zone).
3. Straight away, run `.github/scripts/secure-repo.sh`. It adds what it had to skip: the rulesets on `main` and on
   `v*` tags, secret scanning with push protection, private vulnerability reporting, and approval for workflows on
   outside contributors' pull requests. It should end with "Every setting is applied."
4. Open a pull request from a fork (or ask someone to) and confirm it runs the tests, waits for approval first, and
   does not deploy.

What the protections are:

| Protects | How |
|---|---|
| `main` | No deletion or force push. Changes arrive by pull request, with an approval from a code owner (`.github/CODEOWNERS`) and a passing `Test` check. Admins can bypass, so a sole maintainer can merge their own work. |
| Releases | Only an admin can create, move or delete a `v*` tag, and `release.yml` refuses a tag that is not on `main`. npm trusts only that workflow (trusted publishing): there is no npm token to steal. |
| Secrets | The Cloudflare token is used only by the deploy job, which runs only for pushes to this repository. Pull requests from forks run the tests with a read-only token and no secrets, after a maintainer approves the run. |
| Workflows | Only GitHub's own actions are allowed. The workflow token is read-only unless a job asks for more. CodeQL scans the workflows and the code. |
| Dependencies | Dependabot opens weekly, grouped updates after a seven-day cooldown, and security updates as they come. |
