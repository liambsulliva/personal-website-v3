# personal-website-v3

liambsullivan.com. The global rules in `~/.dotagents/AGENTS.md` apply. This file adds what is specific to this repo, and wins where the two differ. The README covers content, routes and environment variables; this file covers how the code fits together and what to keep in mind before changing it.

# 1. Project Stack

- Astro 7.4 with `@astrojs/node` in standalone mode, React 18 islands, Svelte 5 for the HERL book only, Tailwind 4 and MDX write-ups. These versions win over the global defaults.
- This repo holds the site's source only. Hosting, deploy and image-service files live elsewhere and never come into this repo.

# 2. Build + Test Commands

- `npm run build` runs `astro check`, `svelte-check` and `astro build`. `astro check` skips `.svelte` files, so `svelte-check` checks those. `npm run test:build` builds, then runs every test, including `tests/build`, which reads `dist/` and starts `server.ts` against it. Plain `npx vitest run` skips `tests/build` when there is no build.
- Builds and the full suite go to the Mac with `mac-run`. `tests/components` and `tests/lib` are light enough to run where you are.
- A local `npm run dev` shows photos only with `PHOTO_INDEX_FILE` set to a copy of the photo index, and `/img` URLs don't resolve locally. Use the `tail-serve` skill for a preview Liam can open.

# 3. Code Style

- Most existing files are not Prettier-formatted, and many lines run past 200 characters. Format only what you write. `prettier --write` on an existing file rewraps the whole file and buries the change.
- Comments say why the code is the way it is. They never name hosts, paths, services, containers or deploy steps.

# 4. Architecture

- `server.ts` wraps Astro's handler. Node runs it without a build step, so it and what it imports use only TypeScript that Node can strip. It answers `/healthz` with `{ok, sha}`, sends `www` and `http://` to `https://liambsullivan.com` with HSTS, and serves the legacy v2 redirects (`src/lib/redirects.ts`). It trusts `X-Forwarded-Proto` from the proxy in front of it.
- Photos and site images are same-origin `/img` URLs in Cloudinary's transform format (`/img/upload/<transform>/v<version>/<id>.<ext>`). The image service can answer `503 Busy` under load, so client code must handle a failed image (`ProgressiveImage` retries).
- The site reads a photo index from disk (`PHOTO_INDEX_FILE`). `src/lib/photo-model` (`albums.ts`, `index.ts`) turns it into photos and albums, and the image service shares that code, so keep it free of dependencies, apart from `index.ts`'s file reads. Node runs it without a build step, so it uses only TypeScript that Node can strip.
- Names that say Cloudinary (`src/lib/cloudinary.ts`, `/api/cloudinary/*`, `src/data/cloudinary-manifest.json`) are the current image pipeline under old names. Other systems call those routes, so don't rename them.
- The manifest holds the size of each site image. The dashboard writes it; when you add a site image by hand, add its size too, or the image renders as a skeleton.
- `/photography` and its JSON routes answer `private, no-cache`. `/writing` and `/img/*` are cached at the edge per their `Cache-Control`.
- `src/pages/maintenance.astro` is the page visitors see while the site is down. A copy of it is served from elsewhere, so a header or footer change needs that copy refreshed; tell Liam when you change either.
- Media the site serves (PDFs, images, fonts) isn't in this repo. `.gitignore` covers its paths; never commit a file there. A build and the tests need those files in place.
- Content comes from the cms-dashboard repo, which commits `src/content/` and the manifest. A schema change in `src/content.config.ts` needs the matching change there.

## Interactive components in write-ups

- The dashboard refuses to publish a write-up with `import`, `export` or a `{…}` expression, because MDX runs those when the site builds. A tag's props must be plain values: strings, numbers, booleans, and arrays or objects of those (`items={[{ label: "…" }]}`, `aspectRatio={16 / 9}`).
- So a write-up never imports a component. Every component a write-up uses is registered in `mdxComponents` in `src/components/writeup/index.ts`, and the write-up uses the bare tag.
- To add an interactive component, in this order:
  1. Write the React island in `src/components/islands/`.
  2. Add a wrapper `src/components/writeup/<Name>.astro` that renders the island with `client:visible` and passes `Astro.props` through, then register it in `mdxComponents`. Astro ignores `client:*` on a registered component, so the wrapper does the hydrating and the write-up never writes `client:visible`. Push this before any write-up uses the tag, or the build fails on an unknown component.
  3. In cms-dashboard, add the name to `SITE_ISLANDS` in `app/utils/mdxSnippets.ts`, so the editor accepts the tag and the write-up preview shows a placeholder for it. A static component the preview can render goes in `KNOWN_COMPONENTS` and the preview's components instead. Add an entry to `MDX_SNIPPETS` too if it belongs in the editor's insert menu.
  4. Use the tag in a write-up through the dashboard.
- Work that has to run, such as fetching photos or reading `src/data/`, goes in the wrapper, never in the write-up. `BrandingPhotoAlbum.astro` takes a plain `{ id, alt }` list and calls `albumPhotos` itself.
- Keep the wrapper's CSS small and scoped. A registered wrapper's CSS ships with every write-up, not only the ones that use it.

# 5. Deployment

- A push to `main` is a production deploy, live about 10 minutes later. A failed build or check leaves the previous version serving.
- `staging` is a second site at staging.liambsullivan.com, behind Cloudflare Access. Never merge `staging` into `main`, because it holds test content.
- After a push, poll https://liambsullivan.com/healthz until its `sha` is the new commit, then check the pages the change touched on the live site.

# 6. Boundaries (Never-Touch Rules)

- Keep hosting details out of this repo: hostnames other than the public ones, paths, service and container names, ports, deploy scripts and steps, and anything about the machines the site runs on. That goes for code, comments, docs, tests and commit messages.
- Secrets and Cloudflare ids stay out of the repo. Use the `t3-vault` skill.

# 7. Git Workflow

- `main` is production, `staging` is staging, and `env/*` branches hold earlier work. Work on a topic branch and merge it into `main` yourself. The push needs Liam's OK, because it deploys.
