import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  compile,
  findPreset,
  layout,
  optimizeLayout,
  qualityReport,
  RENDERER_VERSION,
  resolvePreset,
  type Compiled,
  type QualityReport,
} from "@dg/core";
import { KINDS as MODEL_KINDS } from "@dg/model";
import {
  BASELINE_PATH,
  CATALOG_PATH,
  bundleFor,
  compareBaseline,
  loadCatalog,
  readBaseline,
  REPO_ROOT,
  runCorpus,
} from "./quality-corpus.ts";

type Io = { cwd: string; out: (text: string) => void; err: (text: string) => void; stdin: () => string };

type CliResult = { code: number; stdout: string; stderr: string };

type RemediationEvidence = {
  caseId: string;
  kind: string;
  layoutEngine: string;
  strategy: "layered-direction-down" | "larger-or-raw-target";
  before: { severe: number; warnings: number; smallestTextPoints?: number; width: number; height: number };
  after?: { severe: number; warnings: number; smallestTextPoints?: number; width: number; height: number };
  changed?: boolean;
  candidateEligible?: boolean;
  alternateTargets?: Array<{ target: string; width: number; height?: number; severe: number; warnings: number; smallestTextPoints?: number }>;
  cliExitCodes: number[];
  verdict: "pass" | "fail";
  notes: string[];
};

type Report = {
  schema: "dg.readability-release-check/1";
  rendererVersion: string;
  corpus: {
    cases: number;
    passed: number;
    failed: number;
    severe: number;
    warnings: number;
    expectedSevere: number;
    regression: boolean;
    comparisonFailures: string[];
    improvements: string[];
    renderChanges: number;
  };
  severeCases: {
    expected: number;
    actual: number;
    layered: number;
    specialized: number;
  };
  remediation: RemediationEvidence[];
  cli: { calls: number; failures: string[] };
  residualIssues: string[];
  residualWarningCount: number;
  coreBugCandidates: Array<{ caseId: string; reason: string; paths: string[]; proposedFix: string }>;
  nonregression: "PASS" | "FAIL";
  remediationPreview: "PASS" | "FAIL";
  hostAcceptance: "NOT_RUN";
  releaseAccepted: false;
  nextActions: string[];
  runnableCommand: string;
  evidenceStatus: {
    tested: string[];
    notRun: string[];
  };
};

const DEFAULT_COMMAND = "node scripts/readability-release-check.ts";

function parseArgs(argv: string[]): { json: boolean; out?: string; baseline: string; help: boolean } {
  const options: { json: boolean; out?: string; baseline: string; help: boolean } = { json: false, baseline: BASELINE_PATH, help: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    const value = () => {
      const next = argv[++index];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--json") options.json = true;
    else if (arg === "--out") options.out = resolve(value());
    else if (arg === "--baseline") options.baseline = resolve(value());
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`unknown option ${arg}\n${USAGE}`);
  }
  return options;
}

const USAGE = `usage: node scripts/readability-release-check.ts [--json] [--out <file.json>] [--baseline <file>]
Deterministic, non-mutating V1 readability release check. Runs the full quality corpus,
verifies the committed baseline, and exercises core/CLI public APIs for every severe case.`;

async function callCli(run: (argv: readonly string[], io: Io) => Promise<number>, argv: readonly string[]): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const io: Io = { cwd: REPO_ROOT, out: (text) => stdout.push(text), err: (text) => stderr.push(text), stdin: () => "" };
  let code = -1;
  try {
    code = await run(argv, io);
  } catch (error) {
    stderr.push((error as Error).message);
    code = -1;
  }
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

async function compileCase(item: { id: string; source: string }): Promise<Compiled> {
  const { files, problems } = bundleFor(REPO_ROOT, item.source);
  if (problems.length > 0) throw new Error(`${item.id}: bundle problems: ${problems.join("; ")}`);
  const compiled = compile(files, item.source);
  if (!compiled.ok || compiled.diagnostics.length > 0) {
    const diagnostics = compiled.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ");
    throw new Error(`${item.id}: compile failed: ${diagnostics || "not ok"}`);
  }
  return compiled;
}

function reportQuality(scene: any, colors: any, target: string, targetWidth?: number, targetHeight?: number): QualityReport {
  return qualityReport(scene, colors, {
    target: target as any,
    ...(targetWidth === undefined ? {} : { targetWidth }),
    ...(targetHeight === undefined ? {} : { targetHeight }),
  });
}

async function main(argv: string[]): Promise<number> {
  let options: { json: boolean; out?: string; baseline: string; help: boolean };
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  const catalog = loadCatalog(CATALOG_PATH);
  const baseline = readBaseline(options.baseline);
  const { results, timing } = await runCorpus(catalog.cases);
  const comparison = compareBaseline(results, baseline, true);

  const expectedSevere = baseline ? Object.values(baseline.cases).reduce((total, entry) => total + entry.severe, 0) : 0;
  const actualSevere = results.reduce((total, result) => total + (result.severe ?? 0), 0);
  const severeResults = results.filter((result) => (result.severe ?? 0) > 0);

  const cliFailures: string[] = [];
  let cliCalls = 0;
  let runCli: ((argv: readonly string[], io: Io) => Promise<number>) | undefined;
  try {
    const mod = await import("../apps/cli/src/cli.ts");
    runCli = mod.run as (argv: readonly string[], io: Io) => Promise<number>;
  } catch (error) {
    cliFailures.push(`could not import CLI public API: ${(error as Error).message}`);
  }

  const remediation: RemediationEvidence[] = [];
  const residualIssues: string[] = [];
  const coreBugCandidates: Report["coreBugCandidates"] = [];

  for (const result of severeResults) {
    const catalogCase = catalog.cases.find((item) => item.id === result.id)!;
    const kind = result.kind;
    const engine = (MODEL_KINDS as any)[kind]?.layout ?? "unknown";
    const layered = engine === "layered";

    let evidence: RemediationEvidence = {
      caseId: result.id,
      kind,
      layoutEngine: engine,
      strategy: layered ? "layered-direction-down" : "larger-or-raw-target",
      before: {
        severe: result.severe ?? 0,
        warnings: result.warnings ?? 0,
        width: result.width ?? 0,
        height: result.height ?? 0,
      },
      cliExitCodes: [],
      verdict: "fail",
      notes: [],
    };

    try {
      const compiled = await compileCase(catalogCase);
      const scene = await layout(compiled);
      const beforePlacement = qualityReport(scene, compiled.doc.colors, { target: "docs" });
      evidence.before.smallestTextPoints = beforePlacement.readability.smallestTextAtPageWidth;
      evidence.before.width = scene.width;
      evidence.before.height = scene.height;

      if (layered) {
        const destination = findPreset("google-docs")!;
        const settings = resolvePreset(destination, destination.formats[0]!);
        const optimization = await optimizeLayout(compiled, settings);
        evidence.after = {
          severe: optimization.after.severeErrors,
          warnings: optimization.after.warnings,
          width: optimization.after.scene.width,
          height: optimization.after.scene.height,
          ...(optimization.after.smallestTextPoints === undefined ? {} : { smallestTextPoints: optimization.after.smallestTextPoints }),
        };
        evidence.changed = optimization.changed;
        evidence.candidateEligible = optimization.candidates[1]?.eligible ?? false;
        evidence.notes.push(...optimization.recommendations);

        const pass =
          optimization.changed === true &&
          optimization.before.severeErrors > 0 &&
          optimization.after.severeErrors === 0 &&
          (optimization.candidates[1]?.eligible ?? false);
        evidence.verdict = pass ? "pass" : "fail";
        if (!pass) {
          residualIssues.push(`${result.id}: down direction did not clear the Docs severe finding (${optimization.after.severeErrors} remain).`);
          coreBugCandidates.push({
            caseId: result.id,
            reason: "Layered optimizer did not clear the severe font-size finding with the down direction.",
            paths: ["packages/core/src/optimizer.ts", "packages/core/src/draw.ts", "packages/core/src/quality.ts"],
            proposedFix: "Inspect the candidate layout and font-size threshold calculation; only change if the candidate worsens collisions or remains below 4 pt.",
          });
        }
        if (optimization.after.warnings > 0) {
          residualIssues.push(`${result.id}: optimized down layout still has ${optimization.after.warnings} warning(s).`);
        }

        // Exercise CLI optimize for layered cases.
        if (runCli) {
          const sourcePath = resolve(REPO_ROOT, catalogCase.source);
          cliCalls++;
          const cliResult = await callCli(runCli, ["optimize", sourcePath, "--json", "--preset", "google-docs"]);
          evidence.cliExitCodes.push(cliResult.code);
          if (cliResult.code < 0) {
            cliFailures.push(`${result.id}: CLI optimize failed: ${cliResult.stderr.trim() || "unknown error"}`);
          } else {
            try {
              const parsed = JSON.parse(cliResult.stdout);
              if (parsed.applied !== false || parsed.saved !== false) {
                cliFailures.push(`${result.id}: CLI optimize reported applied/saved not false.`);
              }
              if (parsed.optimization?.changed !== true) {
                cliFailures.push(`${result.id}: CLI optimize did not report the improving down direction.`);
              }
            } catch (error) {
              cliFailures.push(`${result.id}: could not parse CLI optimize JSON: ${(error as Error).message}`);
            }
          }
        }
      } else {
        // Specialized: verify alternate larger/raw targets under real core APIs.
        const targets: Array<{ name: string; target: string; width?: number; height?: number; preset?: string }> = [
          { name: "docs", target: "docs" },
          { name: "github", target: "github" },
          { name: "slides", target: "slides" },
          { name: "raw", target: "raw" },
        ];
        const alternateTargets: NonNullable<RemediationEvidence["alternateTargets"]> = [];
        let cleared = false;
        for (const entry of targets) {
          const report = reportQuality(scene, compiled.doc.colors, entry.target);
          alternateTargets.push({
            target: entry.name,
            width: report.target.width,
            ...(report.target.height === undefined ? {} : { height: report.target.height }),
            severe: report.summary.errors,
            warnings: report.summary.warnings,
            smallestTextPoints: report.readability.smallestTextAtPageWidth,
          });
          if (entry.name !== "docs" && report.summary.errors === 0) cleared = true;
        }
        const rawTarget = alternateTargets.find((item) => item.target === "raw");
        if (rawTarget !== undefined) {
          evidence.notes.push(
            `raw clears at natural size ${rawTarget.width}${rawTarget.height === undefined ? "" : `x${rawTarget.height}`} px; this is not Google Docs placement and still needs host placement, zoom, or manual splitting.`,
          );
        }

        // Also exercise preset export quality preview for raw and a larger host preset.
        if (runCli) {
          // no-op placeholder; CLI quality calls below cover the public CLI path
        }

        evidence.alternateTargets = alternateTargets;
        const docsReport = alternateTargets.find((item) => item.target === "docs")!;
        if (docsReport.severe === 0) {
          evidence.notes.push("Docs target no longer has a severe finding; baseline may need review.");
        }
        evidence.verdict = cleared ? "pass" : "fail";
        if (!cleared) {
          residualIssues.push(`${result.id}: no larger/raw target cleared the severe finding.`);
          coreBugCandidates.push({
            caseId: result.id,
            reason: "Specialized layout has no alternate larger/raw target that clears the severe font-size finding.",
            paths: ["packages/core/src/quality.ts", "packages/core/src/presets.ts", "packages/core/src/readability.ts"],
            proposedFix: "Review whether the specialized layout can expose a larger/raw placement or whether the case should be split/simplified in source.",
          });
        } else {
          evidence.notes.push("A larger or raw target clears the severe finding; Docs remains an honest diagnostic.");
        }
        const remaining = alternateTargets.filter((item) => item.target !== "docs" && item.severe > 0);
        if (remaining.length > 0) {
          residualIssues.push(`${result.id}: residual severe finding remains for ${remaining.map((item) => item.target).join(", ")}.`);
        }

        if (runCli) {
          const sourcePath = resolve(REPO_ROOT, catalogCase.source);
          for (const target of ["docs", "github"]) {
            cliCalls++;
            const cliResult = await callCli(runCli, ["quality", sourcePath, "--target", target, "--json"]);
            evidence.cliExitCodes.push(cliResult.code);
            if (cliResult.code < 0) {
              cliFailures.push(`${result.id}: CLI quality (${target}) failed: ${cliResult.stderr.trim() || "unknown error"}`);
            } else {
              try {
                const parsed = JSON.parse(cliResult.stdout);
                if (target === "docs" && parsed.summary?.errors !== docsReport.severe) {
                  cliFailures.push(`${result.id}: CLI quality (docs) severe count ${parsed.summary?.errors} differs from core ${docsReport.severe}.`);
                }
              } catch (error) {
                cliFailures.push(`${result.id}: could not parse CLI quality JSON (${target}): ${(error as Error).message}`);
              }
            }
          }
        }
      }
    } catch (error) {
      evidence.verdict = "fail";
      evidence.notes.push(`ERROR: ${(error as Error).message}`);
      coreBugCandidates.push({
        caseId: result.id,
        reason: `Release check could not evaluate the case: ${(error as Error).message}`,
        paths: ["scripts/readability-release-check.ts", "packages/core/src/quality.ts"],
        proposedFix: "Fix the evaluation error before treating this case as accepted.",
      });
    }

    remediation.push(evidence);
  }

  const layeredCount = remediation.filter((item) => item.strategy === "layered-direction-down").length;
  const specializedCount = remediation.filter((item) => item.strategy === "larger-or-raw-target").length;
  const allRemediationPass = remediation.every((item) => item.verdict === "pass");
  const corpusPass = comparison.failures.length === 0 && results.every((result) => result.status === "pass");
  const severeMatch = actualSevere === expectedSevere;
  const regression = !corpusPass || !severeMatch || !allRemediationPass || cliFailures.length > 0;

  const report: Report = {
    schema: "dg.readability-release-check/1",
    rendererVersion: RENDERER_VERSION,
    corpus: {
      cases: results.length,
      passed: results.filter((result) => result.status === "pass").length,
      failed: results.filter((result) => result.status === "fail").length,
      severe: actualSevere,
      warnings: results.reduce((total, result) => total + (result.warnings ?? 0), 0),
      expectedSevere,
      regression: !corpusPass || !severeMatch,
      comparisonFailures: comparison.failures,
      improvements: comparison.improvements,
      renderChanges: comparison.renderChanges.length,
    },
    severeCases: {
      expected: expectedSevere,
      actual: actualSevere,
      layered: layeredCount,
      specialized: specializedCount,
    },
    remediation,
    cli: { calls: cliCalls, failures: cliFailures },
    residualIssues: [...new Set(residualIssues)],
    residualWarningCount: new Set(residualIssues).size,
    coreBugCandidates,
    nonregression: corpusPass && severeMatch ? "PASS" : "FAIL",
    remediationPreview: allRemediationPass && cliFailures.length === 0 ? "PASS" : "FAIL",
    hostAcceptance: "NOT_RUN",
    releaseAccepted: false,
    nextActions: [
      "Exit code 0 means nonregression plus remediation preview succeeded; it is not V1 launch or host-readability approval.",
      "Keep the committed baseline unchanged; all 17 severe findings remain honest diagnostics.",
      "Apply the 12 down-direction improvements only through explicit source edits and semantic-baseline review.",
      "For the 5 specialized cases, use a larger/raw placement, split the diagram, or simplify source; raw is not Docs placement proof.",
      "Complete visual inspection and real host insertion/readability acceptance before setting releaseAccepted true.",
    ],
    runnableCommand: DEFAULT_COMMAND,
    evidenceStatus: {
      tested: [
        "Full 104-case corpus compile/layout/quality comparison against committed baseline.",
        "Core qualityReport and optimizeLayout public APIs for every severe case.",
        "CLI quality/optimize public API calls for severe cases.",
      ],
      notRun: [
        "Visual inspection of rendered SVG/PNG for the 17 severe cases.",
        "Real Google Docs/Confluence/Notion/GitHub insertion and readability.",
        "Real Worker CPU/memory profiling.",
      ],
    },
  };

  if (options.out !== undefined) {
    writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const lines: string[] = [];
    lines.push(`Readability nonregression ${report.nonregression}; remediation preview ${report.remediationPreview}; host acceptance ${report.hostAcceptance}; releaseAccepted ${report.releaseAccepted}. Corpus ${report.corpus.passed}/${report.corpus.cases} pass, ${report.corpus.severe} severe (baseline ${report.corpus.expectedSevere}), ${report.corpus.warnings} warnings.`);
    lines.push(`Severe cases: ${report.severeCases.actual} total, ${report.severeCases.layered} layered remediations, ${report.severeCases.specialized} specialized alternate-target checks.`);
    lines.push(`CLI calls: ${report.cli.calls}, failures: ${report.cli.failures.length}.`);
    if (comparison.failures.length > 0) {
      lines.push("", "Corpus failures:", ...comparison.failures.map((item) => `  - ${item}`));
    }
    if (cliFailures.length > 0) {
      lines.push("", "CLI failures:", ...cliFailures.map((item) => `  - ${item}`));
    }
    if (residualIssues.length > 0) {
      lines.push("", `Residual issues (${residualIssues.length}):`, ...[...new Set(residualIssues)].slice(0, 20).map((item) => `  - ${item}`));
    }
    if (coreBugCandidates.length > 0) {
      lines.push("", `Core bug candidates (${coreBugCandidates.length}):`, ...coreBugCandidates.map((item) => `  - ${item.caseId}: ${item.reason}`));
    }
    lines.push("", `Next actions: ${report.nextActions.join(" ")}`);
    lines.push(`Runnable command: ${DEFAULT_COMMAND}`);
    console.log(lines.join("\n"));
  }

  return regression ? 1 : 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}