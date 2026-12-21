export const elements = ['none', 'fire', 'aqua', 'elec', 'wood', 'sword', 'wind', 'cursor', 'summon', 'plus', 'break'];
export const elementName = (key) => key[0].toUpperCase() + key.slice(1);
export const elementChoices = elements.map((key) => [key, elementName(key)]);
export const elementColours = ['#9daac6', '#ef6448', '#2281cf', '#ffca47', '#54ba74', '#a88be9',
  '#60cabe', '#d85f90', '#cb8752', '#dc76e8', '#9095a0'];

const weaknesses = {
  aqua: 'elec', fire: 'aqua', wood: 'fire', elec: 'wood',
  sword: 'break', wind: 'sword', cursor: 'wind', break: 'cursor',
};

export function elementTip(element) {
  const target = elements.find((key) => weaknesses[key] === element);
  return target
    ? 'Strong against ' + elementName(target) + '. Weak to ' + elementName(weaknesses[element]) + '.'
    : 'No built-in elemental strengths or weaknesses.';
}

export function luaElement(value) {
  // Keep the script preview available while validation reports invalid imported values.
  if (!elements.includes(value)) return 'Element.None';
  return 'Element.' + elementName(value);
}
