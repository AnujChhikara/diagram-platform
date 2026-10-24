import { describe, expect, it } from 'vitest';
import { parseCapturedDependencyIdentity } from '../src/source-bundle.ts';

const DIGEST = 'a'.repeat(43);

function validIdentity() {
  return {
    version: 1,
    persisted: true,
    entryPath: 'view.dg',
    entries: [
      { diagramId: 'view-id', originalSpace: 'u:alice', path: 'view.dg', revision: 'rev-view', version: 1, sourceDigest: DIGEST },
      { diagramId: 'model-id', originalSpace: 'u:alice', path: 'model.dg', revision: 'rev-model', version: 2, sourceDigest: DIGEST },
    ],
  };
}

const context = { diagramId: 'view-id', space: 'u:alice', revision: 'rev-view', entryPath: 'view.dg' };

describe('captured dependency identity parser', () => {
  it('accepts a canonical identity with exact context', () => {
    const parsed = parseCapturedDependencyIdentity(validIdentity(), context);
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed!)).toEqual(['version', 'persisted', 'entryPath', 'entries']);
    expect(parsed!.entries[0]).toEqual({
      diagramId: 'view-id', originalSpace: 'u:alice', path: 'view.dg', revision: 'rev-view', version: 1, sourceDigest: DIGEST,
    });
  });

  it('returns null when version is missing', () => {
    const value = validIdentity() as any;
    delete value.version;
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null for array input', () => {
    expect(parseCapturedDependencyIdentity([validIdentity().entries[0]], context)).toBeNull();
  });

  it('returns null for alias-only synonym fields', () => {
    const aliasOnly = {
      version: 1,
      persisted: true,
      entry: 'view.dg',
      dependencies: validIdentity().entries,
    };
    expect(parseCapturedDependencyIdentity(aliasOnly, context)).toBeNull();
  });

  it('returns null when an entry version is missing (no defaults)', () => {
    const value = validIdentity() as any;
    delete value.entries[1].version;
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null when persisted is false', () => {
    const value = { ...validIdentity(), persisted: false };
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null for an arbitrary digest', () => {
    const value = validIdentity() as any;
    value.entries[0].sourceDigest = 'not-a-digest';
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null on root id/revision mismatch', () => {
    expect(parseCapturedDependencyIdentity(validIdentity(), { ...context, diagramId: 'other-id' })).toBeNull();
    expect(parseCapturedDependencyIdentity(validIdentity(), { ...context, revision: 'other-rev' })).toBeNull();
  });

  it('returns null for unknown top-level keys', () => {
    const value = { ...validIdentity(), extra: true };
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null when original space does not match context', () => {
    const value = validIdentity() as any;
    value.entries[1].originalSpace = 'u:bob';
    expect(parseCapturedDependencyIdentity(value, context)).toBeNull();
  });

  it('returns null when context is missing', () => {
    expect(parseCapturedDependencyIdentity(validIdentity())).toBeNull();
  });

  it('returns null for malformed proof', () => {
    expect(parseCapturedDependencyIdentity('not-json', context)).toBeNull();
    expect(parseCapturedDependencyIdentity(null, context)).toBeNull();
    expect(parseCapturedDependencyIdentity({ foo: 1 }, context)).toBeNull();
  });
});
