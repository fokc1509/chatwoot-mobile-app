import en from '../en.json';
import ptBR from '../pt_BR.json';

type Tree = { [key: string]: string | Tree };

const leaves = (tree: Tree, path: string[] = []): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[[...path, key].join('.'), value] as [string, string]]
      : leaves(value, [...path, key]),
  );

// i18n-js replaces both `{{name}}` and `%{name}`; the syntax is part of the comparison.
const placeholders = (text: string) =>
  [...new Set(text.match(/\{\{.*?\}\}|%?\{.*?\}/g) ?? [])].sort();

const english = leaves(en as Tree);
const portuguese = new Map(leaves(ptBR as Tree));

describe('Brazilian Portuguese texts', () => {
  it('cover every English key', () => {
    expect(english.map(([key]) => key).filter(key => !portuguese.has(key))).toEqual([]);
  });

  it('use the same interpolation placeholders as the English texts', () => {
    const mismatches = english
      .filter(([key]) => portuguese.has(key))
      .map(([key, text]) => ({
        key,
        en: placeholders(text),
        ptBR: placeholders(portuguese.get(key) as string),
      }))
      .filter(item => item.en.join() !== item.ptBR.join());
    expect(mismatches).toEqual([]);
  });
});
