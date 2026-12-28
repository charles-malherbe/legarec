import { describe, expect, it } from 'vitest';
import samples from '../../src-tauri/core/wire.json';
import { wire } from './wire';

/**
 * The file is written by the Rust tests (src-tauri/core/src/wire.rs), from what serde really sends; the schemas let no
 * unknown field through. A field renamed on one side alone fails here, or there.
 */
describe('what the native side says, as it writes it', () => {
  it('has a schema for each sample, and a sample for each schema', () => {
    expect(Object.keys(samples).sort()).toEqual(Object.keys(wire).sort());
  });

  it.each(Object.entries(samples))('reads « %s »', (name, said) => {
    expect(said.length).toBeGreaterThan(0);
    for (const sample of said) {
      const read = wire[name as keyof typeof wire].safeParse(sample);
      expect(read.error?.issues ?? [], JSON.stringify(sample)).toEqual([]);
    }
  });

  it('says who may be signed in under the name the screens read', () => {
    // 28/12/2026: read as `signed_in`, it was never found, and a session kept by « Rester connecté » was asked again.
    expect(samples.about.map((about) => wire.about.parse(about).signedIn)).toEqual([true, false]);
  });
});
