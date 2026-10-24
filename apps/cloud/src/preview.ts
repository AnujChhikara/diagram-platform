import { z } from 'zod';
import { compile, editSource, EditError, findPreset, layout, paletteOf, qualityPreview, qualityReport, resolvePreset, toSvg, RENDERER_VERSION, dependencyDigest, renderIdentityHash, type EditOperation, type QualityTarget } from '@dg/core/portable';
import { operationSchema } from './edit-contract.ts';
import { access, documentDiff, readSource, RevisionConflictError, sourceRevision } from './diagrams.ts';
import { dependencyFiles } from './source-bundle.ts';
import type { Env, User } from './env.ts';
import { HttpError } from './http.ts';
import { workspaceStamp } from './render-cache.ts';

export const previewSchema = z.object({
 expectedRevision: z.string().min(1).max(200),
 operations: z.array(operationSchema).min(1).max(100).optional(),
 source: z.string().max(256 * 1024).optional(),
 preset: z.string().max(80).default('google-docs'),
 theme: z.enum(['light','dark']).default('light'),
}).strict().refine((value) => (value.operations !== undefined) !== (value.source !== undefined), { message: 'Supply either operations or source, but not both.' });
export type PreviewRequest = z.input<typeof previewSchema>;

/** A pure preview: no saved source, R2 writes, allowance charge or publication. */
export async function previewChanges(env: Env, user: User, id: string, body: unknown) {
 const row = await access(env, user, id, 'read');
 const parsed = previewSchema.safeParse(body);
 if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
 const input = parsed.data;
 if (input.expectedRevision !== sourceRevision(row)) throw new RevisionConflictError(sourceRevision(row), row.version, undefined);
 const preset = findPreset(input.preset);
 if (!preset) throw new HttpError(400, 'Unknown destination preset.');
 const stamp = await workspaceStamp(env, row.space);
 const beforeFiles = await dependencyFiles(env, row);
 const original = beforeFiles[row.name];
 if (original === undefined) throw new HttpError(404, 'Diagram not found.');
 let source: string;
 try { source = input.source ?? editSource(original, input.operations as EditOperation[]); }
 catch (error) { if (error instanceof EditError) throw new HttpError(400, error.message); throw error; }
 readSource(source);
 const files = await dependencyFiles(env, row, { [row.name]: source });
 const before = compile(beforeFiles, row.name);
 const after = compile(files, row.name);
 const diagnostics = after.diagnostics.map((item) => ({ ...item, fix: item.fix?.text }));
 if (!after.ok) return { ok: false as const, saved: false as const, baseRevision: sourceRevision(row), diagnostics };
 if (after.doc.nodes.length + after.used.nodes.length > 500) throw new HttpError(413, 'Quality preview source bundle exceeds 500 declared nodes (entry and imported declarations). Split the diagram into smaller views.');
 const scene = await layout(after);
 if (scene.items.length > 5000) throw new HttpError(413, 'This diagram is too complex for a bounded quality preview.');
 const settings = resolvePreset(preset, 'svg', { theme: input.theme, source: false });
 const targetWidth = Math.max(1, (preset.width ?? scene.width) - preset.margins.left - preset.margins.right);
 const targetHeight = preset.height === undefined ? undefined : Math.max(1, preset.height - preset.margins.top - preset.margins.bottom);
 const target: QualityTarget = preset.id.startsWith('github') ? 'github' : preset.id.startsWith('confluence') ? 'confluence' : preset.id.startsWith('notion') ? 'notion' : preset.id.startsWith('slides') ? 'slides' : preset.id.startsWith('letter') ? 'letter' : preset.id.startsWith('a4') ? 'a4' : 'docs';
 const report = qualityReport(scene, after.doc.colors, { target, targetWidth, ...(targetHeight ? { targetHeight } : {}), minFont: preset.minTextSize, theme: input.theme });
 const svg = toSvg(scene, input.theme, { background: settings.background, embedFonts: true, palette: paletteOf(after.doc.colors) });
 if (new TextEncoder().encode(svg).length > 8 * 1024 * 1024) throw new HttpError(413, 'The preview SVG exceeds the 8 MiB response budget.');
 if (stamp !== await workspaceStamp(env, row.space)) throw new HttpError(409, 'The workspace changed while previewing; reload and retry.');
 const identity = await renderIdentityHash({ diagramId: id, revision: sourceRevision(row), dependencyDigest: (await dependencyDigest(files, row.name))!, rendererVersion: RENDERER_VERSION, presetId: preset.id, theme: input.theme, format: 'svg', options: { source: false, fonts: true, background: settings.background } });
 return { ok: true as const, saved: false as const, baseRevision: sourceRevision(row), source, changed: source !== original, diff: before.ok ? documentDiff(before.doc, after.doc) : null, diagnostics, qualityReport: report, exportPreview: qualityPreview(scene, settings), renderIdentity: identity, svg, width: scene.width, height: scene.height };
}
