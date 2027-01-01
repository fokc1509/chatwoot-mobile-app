export type Tone = 'ambar' | 'ardosia' | 'iris' | 'verde' | 'azul' | 'vermelho';

/** Classes written in full. Text on step 950: the lower steps miss 4.5:1 over the background. */
export const TONES: Record<Tone, { fundo: string; texto: string; ponto: string; borda: string }> = {
  ambar: {
    fundo: 'bg-amber-100',
    texto: 'text-amber-950',
    ponto: 'bg-amber-700',
    borda: 'border-amber-400',
  },
  ardosia: {
    fundo: 'bg-slate-100',
    texto: 'text-slate-950',
    ponto: 'bg-slate-700',
    borda: 'border-slate-400',
  },
  iris: {
    fundo: 'bg-iris-100',
    texto: 'text-iris-950',
    ponto: 'bg-iris-700',
    borda: 'border-iris-400',
  },
  verde: {
    fundo: 'bg-teal-100',
    texto: 'text-teal-950',
    ponto: 'bg-teal-700',
    borda: 'border-teal-400',
  },
  azul: {
    fundo: 'bg-blue-100',
    texto: 'text-blue-950',
    ponto: 'bg-blue-700',
    borda: 'border-blue-400',
  },
  // Only for the deadline and the late visit: no group is red.
  vermelho: {
    fundo: 'bg-ruby-100',
    texto: 'text-ruby-950',
    ponto: 'bg-ruby-700',
    borda: 'border-ruby-400',
  },
};

const TOM_DA_COLUNA: Record<string, Tone> = {
  precisam: 'ambar',
  atendimento: 'ardosia',
  visita: 'iris',
  pos_visita: 'verde',
  proposta: 'verde',
  com_ia: 'azul',
  parados: 'ardosia',
};

/** The tone of a group; one this version does not know is neutral. */
export const tomDaColuna = (coluna: string): Tone => TOM_DA_COLUNA[coluna] ?? 'ardosia';
