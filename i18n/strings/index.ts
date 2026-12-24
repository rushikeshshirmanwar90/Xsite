import common from './common.ts';
import units from './units.ts';
import shops from './shops.ts';
import homes from './homes.ts';
import materials from './materials.ts';
import money from './money.ts';
import people from './people.ts';
import projects from './projects.ts';
import type { StringTable } from '../translate.ts';

/** If the same English text is in two files, the earlier file wins. */
export const STRINGS: StringTable = {
  ...projects,
  ...people,
  ...money,
  ...materials,
  ...homes,
  ...shops,
  ...units,
  ...common,
};

export const UNIT_WORDS: readonly string[] = Object.keys(units);
