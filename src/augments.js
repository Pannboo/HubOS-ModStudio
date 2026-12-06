export const augmentModes = { block: 'Customizer block', drive: 'Switch Drive', both: 'Block and Switch Drive' };
export const driveSlots = ['Head', 'Body', 'Arms', 'Legs'];
export const blockColors = ['red', 'green', 'blue', 'pink', 'yellow', 'orange', 'white'];

export const augmentStats = [
  ['health_boost', 'Max HP', -9999, 9999],
  ['attack_boost', 'Buster attack level', -5, 5],
  ['rapid_boost', 'Buster rapid level', -5, 5],
  ['charge_boost', 'Charge level', -5, 5],
  ['mega_boost', 'Mega chip limit', -128, 127],
  ['giga_boost', 'Giga chip limit', -128, 127],
  ['dark_boost', 'Dark chip limit', -128, 127],
  ['deck_boost', 'Folder size', -128, 127],
  ['hand_size_boost', 'Chip hand size', -128, 127],
  ['max_hand_size_boost', 'Maximum chip hand size', -128, 127],
];

export const packageTags = (source) => [...new Set(source.split(',').map((tag) => tag.trim()).filter(Boolean))];
export const byproductIds = (source) => [...new Set(source.split(/[\s,]+/).filter(Boolean))];

export function centeredBlock() {
  return Array.from({ length: 7 }, (_, row) => Array.from({ length: 7 }, (_, col) => Number(row === 3 && col === 3)));
}

export function newAugment() {
  return {
    equipMode: 'block', driveSlot: 'Arms', colors: ['white'], shapes: [centeredBlock()], flat: true, blockLimit: 9,
    tags: '', visibleTags: '', priority: false, byproducts: '', preventByproducts: false,
    ...Object.fromEntries(augmentStats.map(([key]) => [key, 0])),
  };
}

const validGrid = (shape) => Array.isArray(shape) && shape.length === 7 && shape.every((row) =>
  Array.isArray(row) && row.length === 7 && row.every((cell) => cell === 0 || cell === 1),
);

export function normalizeAugment(project, source) {
  // Preserve empty grids so unfinished work can be saved and reopened.
  if (Array.isArray(source.colors)) project.colors = source.colors.filter((color) => blockColors.includes(color));
  if (Array.isArray(source.shapes)) {
    if (!source.shapes.every(validGrid)) throw new Error('This project has a block shape that is not a 7 × 7 grid.');
    project.shapes = source.shapes;
  }
}

export const equipAsBlock = (project) => project.equipMode === 'block' || project.equipMode === 'both';
export const equipAsDrive = (project) => project.equipMode === 'drive' || project.equipMode === 'both';

export function inspectAugment(project) {
  const errors = [];
  const warnings = [];
  if (!Object.hasOwn(augmentModes, project.equipMode)) errors.push('Equipment type · Choose a block, a Switch Drive, or both.');
  for (const [key, label, min, max] of augmentStats) {
    if (!Number.isInteger(project[key]) || project[key] < min || project[key] > max) {
      errors.push(label + ' · Enter a whole number from ' + min + ' to ' + max + '.');
    }
  }
  if (equipAsDrive(project) && !driveSlots.includes(project.driveSlot)) errors.push('Switch Drive slot · Choose a body slot.');
  if (equipAsBlock(project)) {
    if (!project.colors.length || project.colors.some((color) => !blockColors.includes(color))) errors.push('Block colours · Choose at least one colour.');
    if (!project.shapes.length) errors.push('Block artwork · Add a shape.');
    project.shapes.forEach((shape, index) => {
      if (!validGrid(shape) || !shape.some((row) => row.includes(1))) {
        errors.push('Block shape ' + (index + 1) + ' · Fill at least one square.');
      }
    });
    if (!Number.isInteger(project.blockLimit) || project.blockLimit < 1 || project.blockLimit > 99) {
      errors.push('Block copies · Enter a whole number from 1 to 99.');
    }
    if (byproductIds(project.byproducts).some((id) => !/^[A-Za-z0-9_@.#-]+$/.test(id) || id === project.id)) {
      errors.push('Byproducts · Enter other augment package IDs, separated by commas.');
    }
  }
  if (!project.customLua && augmentStats.every(([key]) => project[key] === 0)) {
    warnings.push('Stat changes · This augment currently makes no stat changes.');
  }
  return { errors, warnings };
}

export function augmentManifest(project) {
  const block = equipAsBlock(project);
  const byproducts = block ? byproductIds(project.byproducts) : [];
  return {
    metadata: {
      ...Object.fromEntries(augmentStats.map(([key]) => [key, project[key]])),
      ...(equipAsDrive(project) && { slot: project.driveSlot }),
      ...(block && {
        shapes: project.shapes, colors: [...new Set(project.colors)], flat: project.flat, limit: project.blockLimit,
        byproducts, prevent_byproducts: project.preventByproducts,
      }),
      priority: project.priority, tags: packageTags(project.tags), visible_to_tagged: packageTags(project.visibleTags),
    },
    byproducts,
  };
}
