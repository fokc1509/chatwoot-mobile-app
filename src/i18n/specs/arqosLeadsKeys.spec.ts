import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import en from '../en.json';
import ptBR from '../pt_BR.json';

// Every text of the leads screens used in the code exists in both languages, and none is left over.

const SRC = join(__dirname, '../..');
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter(path => /\.tsx?$/.test(path) && !path.includes('specs'))
  .map(path => ({ path, code: readFileSync(join(SRC, path), 'utf8') }))
  .filter(({ code }) => code.includes('ARQOS_LEADS.'));

const under = (group: string, codes: string) => codes.split(' ').map(code => `${group}.${code}`);

/**
 * The keys built in the code, as written there, with what may fill them: the codes the server sends,
 * or, as a pattern, the place in the same file that holds the names.
 */
const COMPOSED: Record<string, string[] | RegExp> = {
  '${grupo}.${codigo.toUpperCase()}': [
    ...under('ETAPA', 'ATENDIMENTO VISITA_MARCADA VISITOU PROPOSTA VENDA'),
    ...under('ETAPA', 'SIMULACAO RESERVA ANALISE_CREDITO'),
    ...under('MOTIVO', 'RESPONDER PRIMEIRO_CONTATO CONFIRMAR_VISITA REMARCAR_VISITA'),
    ...under('MOTIVO', 'VISITA_PASSOU RETOMAR_CONTATO VISITA_SEM_DATA LEMBRETE'),
    ...under('SUBGRUPO', 'LEMBRAR_DEPOIS ADIADOS AGUARDANDO_LANCAMENTO FORA_CHATWOOT'),
  ],
  '${tipo}.${id.toUpperCase()}': [
    ...under('COLUNA', 'PRECISAM ATENDIMENTO VISITA POS_VISITA PROPOSTA COM_IA PARADOS OUTROS'),
    ...under('SUBGRUPO', 'LEMBRAR_DEPOIS ADIADOS AGUARDANDO_LANCAMENTO FORA_CHATWOOT OUTROS'),
  ],
  'PRAZO.${retomar.destino.toUpperCase()}': [
    'IA',
    'IA_VENCIDO',
    'SUPERVISAO',
    'SUPERVISAO_VENCIDO',
  ],
  'DIA.SEMANA.${SEMANA[spParts(em).weekday]}': /const SEMANA = \[([^\]]*)\]/g,
  'ACAO.${rotuloKey}': /rotuloKey: ([^},]*)/g,
  'AVISO.${avisoKey}': /avisoKey = ([^;]*);/g,
  'LEMBRAR.OPCAO.${opcao.id}': ['HOJE', 'AMANHA', 'TRES_DIAS'],
  'LEMBRAR.QUADRO.${key}': /\bt\(([^)]*)\)/g,
  'FICHA.${key}': /\btexto\(([^)`]*)\)/g,
  'FICHA.ETAPA.${etapa.toUpperCase()}': [
    ...['PRECO', 'IMAGENS', 'PLANTAS', 'LOCALIZACAO', 'VISITAR', 'VISITAAGENDADA'],
    ...['VISITAREALIZADA', 'SIMULACAO', 'PRECADASTRO', 'RESERVA'],
  ],
};

const names = (code: string, place: RegExp): string[] =>
  [...code.matchAll(place)].flatMap(([, held]) =>
    [...held.matchAll(/'([A-Z_]+)'/g)].map(([, name]) => name),
  );

const used = new Set<string>();
const unknown: string[] = [];
for (const { path, code } of sources) {
  for (const [, key] of code.matchAll(/'ARQOS_LEADS\.([^']+)'/g)) used.add(key);
  const templates = [...code.matchAll(/`ARQOS_LEADS\.([^`]+)`/g)].map(([, template]) => template);
  // The Ficha adds its own prefix.
  for (const [, template] of code.matchAll(/\btexto\(`([^`]+)`/g))
    templates.push(`FICHA.${template}`);
  for (const template of templates) {
    const fill = COMPOSED[template];
    const codes = fill instanceof RegExp ? names(code, fill) : (fill ?? []);
    if (!codes.length) unknown.push(`${path}: ${template}`);
    const prefix = template.slice(0, template.indexOf('${'));
    codes.forEach(name => used.add(prefix + name));
  }
}

/** The path of each text; a plural counts as one. */
const pathsOf = (value: object, path = ''): string[] =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'string' || 'other' in child ? [path + key] : pathsOf(child, `${path}${key}.`),
  );

it('knows how each key built in the code is filled', () => {
  expect(sources.length).toBeGreaterThan(15);
  expect(unknown).toEqual([]);
});

it.each([
  ['pt-BR', ptBR],
  ['en', en],
])('%s has every text used, and only those', (_, texts) => {
  expect(pathsOf(texts.ARQOS_LEADS).sort()).toEqual([...used].sort());
});
