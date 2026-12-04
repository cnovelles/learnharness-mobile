/**
 * Builds the desktop lesson engine for the phone (issue 12) from the fork's
 * source: one file, .cache/solo-engine/engine.js (not in git). Desktop-only
 * files get the phone versions in src/solo/engine/. A Node module that the
 * phone does not have makes the build fail, so a fork update cannot bring one
 * in without notice.
 */
/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const ENGINE = path.join(ROOT, "src/solo/engine");
const OUT = path.join(ROOT, ".cache/solo-engine");

/** Fork files (in src/agent, or the fork root) that the phone replaces. */
const REPLACED =
	/(^config|^src\/agent\/(models|prompt-segments|provider-events|background-capture|tools\/(read|ls|find|grep|learner-image|pdf-figure|fs-shared)))\.ts$/;
/** Prompt parts about tools that the phone does not have. */
const NO_PROMPT =
	/^(shared\/(30-learner-files|35-side-conversations)|teacher\/(40-jobs|50-demos|55-images))\.md$/;
const PHONE_PROMPT =
	"## This session runs on a phone\n\n" +
	"You have no tools for files, web research, PDFs, images, demos, figures or background agents. " +
	"Where these instructions mention one, work from your own " +
	"knowledge and from this session. Never offer or promise one. Plain text, math and Mermaid diagrams work.";

/** The prompt parts of each agent, in the order of the desktop's own rules. */
function prompts(esbuild, fork) {
	const out = path.join(OUT, "prompts.cjs");
	esbuild.buildSync({
		entryPoints: [path.join(fork, "src/agent/prompt-segments.ts")],
		bundle: true,
		platform: "node",
		format: "cjs",
		outfile: out,
		define: { "import.meta.url": JSON.stringify(`file://${fork}/config.ts`) },
		logLevel: "error",
	});
	delete require.cache[out];
	const { effectivePromptSegments } = require(out);
	return Object.fromEntries(
		["prober", "teacher", "practice"].map((agent) => {
			const parts = effectivePromptSegments(agent, {})
				.filter((s) => !NO_PROMPT.test(s.path))
				.map((s) => ({ path: s.path, text: s.sourceText }));
			if (parts.length < 4 || parts.some((p) => !p.text.trim()))
				throw new Error(`solo engine: the ${agent} prompt is not complete`);
			return [agent, [...parts, { path: "phone.md", text: PHONE_PROMPT }]];
		}),
	);
}

/** Builds the bundle and gives its path. */
exports.buildSoloEngine = function buildSoloEngine(forkRoot) {
	const fork = fs.realpathSync(forkRoot);
	const esbuild = require(path.join(fork, "node_modules/esbuild"));
	fs.mkdirSync(OUT, { recursive: true });
	const outfile = path.join(OUT, "engine.js");
	const shared = path.join(ENGINE, "replacements.ts");
	const options = {
		entryPoints: [path.join(ENGINE, "entry.ts")],
		bundle: true,
		outfile,
		format: "cjs",
		platform: "neutral",
		target: "es2022",
		// Hermes has no async generators.
		supported: { "async-generator": false, "for-await": false },
		mainFields: ["module", "main"],
		conditions: ["import", "default"],
		nodePaths: [path.join(fork, "node_modules")],
		define: {
			__PROMPTS__: JSON.stringify(prompts(esbuild, fork)),
			// The engine skips the graph and the summaries under tests. The phone's tests need them.
			"process.env.NODE_ENV": '"production"',
		},
		alias: {
			"node:crypto": path.join(ROOT, "src/shims/node-crypto.ts"),
			"lh-model-catalog": path.join(
				fork,
				"node_modules/@earendil-works/pi-ai/dist/models.generated.js",
			),
		},
		// Each request that does not name its own fetch is for Google (D-025).
		inject: [path.join(ENGINE, "google-fetch.ts")],
		logLevel: "error",
		metafile: true,
	};
	// esbuild's sync API has no plugins, so a child process runs the build.
	require("node:child_process").execFileSync(
		process.execPath,
		[__filename, JSON.stringify({ fork, shared, options })],
		{ stdio: ["ignore", "ignore", "inherit"] },
	);
	return outfile;
};

if (require.main === module) {
	const { fork, shared, options } = JSON.parse(process.argv[2]);
	const esbuild = require(path.join(fork, "node_modules/esbuild"));
	const replace = {
		name: "phone-versions",
		setup(build) {
			build.onResolve({ filter: /^@lh\// }, (a) => ({
				path: path.join(fork, `${a.path.slice("@lh/".length)}.ts`),
			}));
			build.onResolve({ filter: /^\./ }, (a) => {
				const file = path.resolve(a.resolveDir, a.path);
				const name = path.relative(fork, file);
				// The Anthropic package reads sign-in files with these. The phone has only keys.
				if (/@anthropic-ai\/sdk\/.*\/node\.mjs$/.test(file))
					return { path: path.join(path.dirname(shared), "no-node.ts") };
				if (
					REPLACED.test(name) ||
					/pi-ai\/dist\/(utils\/provider-env|env-api-keys)\.js$/.test(file)
				)
					return { path: shared };
				if (name === "src/agent/chatgpt-bridge.ts")
					return { path: path.join(path.dirname(shared), "chatgpt-bridge.ts") };
			});
		},
	};
	esbuild.build({ ...options, plugins: [replace] }).then(
		(r) => {
			if (process.env.SOLO_ENGINE_META)
				fs.writeFileSync(process.env.SOLO_ENGINE_META, JSON.stringify(r.metafile));
		},
		() => process.exit(1),
	);
}
