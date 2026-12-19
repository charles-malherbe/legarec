import type { FieldValue, RecordInput } from '../model/fields';
import type { Source } from './source';

/**
 * The same source in two stages: the second time only for the records whose SIREN was learned in between (a site names its
 * company in its legal notice). Nothing is asked twice for the same SIREN.
 */
export function secondChance(source: Source): [Source, Source] {
  const before = new WeakMap<RecordInput, FieldValue | null>();
  const { id, provides } = source;
  return [
    {
      id,
      provides,
      applies: (context) => source.applies(context),
      run: async (context) => {
        try {
          await source.run(context);
        } finally {
          before.set(context.record, context.known('siren'));
        }
      },
    },
    {
      id,
      provides,
      applies: (context) => context.known('siren') !== null && before.get(context.record) !== context.known('siren') && source.applies(context),
      run: (context) => source.run(context),
    },
  ];
}
