/**
 * What ships inside the program besides its own code, summed up for Settings,
 * under About. THIRD-PARTY.md names every piece with its licence; it is
 * written by `npm run licences`, and credits.node.test.ts checks that every
 * licence it holds is named here and every font is listed.
 */

/** The faces that ship inside the program, one for each @fontsource package. */
export const FONTS = ['Bebas Neue', 'Montserrat', 'Inter', 'JetBrains Mono', 'Literata', 'Space Grotesk'] as const

export interface Credit {
  what: string
  licence: string
  /** The licences named, as THIRD-PARTY.md writes them (SPDX). */
  spdx: readonly string[]
}

export const MADE_WITH: readonly Credit[] = [
  // A licence's name never breaks across lines: its spaces and hyphen are the kind that hold.
  { what: `The fonts: ${FONTS.slice(0, -1).join(', ')} and ${FONTS.at(-1)}`, licence: 'SIL Open Font Licence 1.1', spdx: ['OFL-1.1'] },
  { what: 'React, Radix and CodeMirror', licence: 'MIT', spdx: ['MIT'] },
  { what: 'Lucide, the icons', licence: 'ISC. Those it took from Feather are MIT', spdx: ['ISC', 'MIT'] },
  { what: 'class-variance-authority', licence: 'Apache 2.0', spdx: ['Apache-2.0'] },
  { what: 'tslib', licence: '0BSD', spdx: ['0BSD'] },
  {
    what: 'Tauri and the Rust libraries under it',
    licence: 'MIT or Apache 2.0. A few are under Unicode 3.0, MPL 2.0, BSD 3‑Clause, Zlib or CC0 1.0',
    spdx: ['MIT', 'Apache-2.0', 'Unicode-3.0', 'MPL-2.0', 'BSD-3-Clause', 'Zlib', 'CC0-1.0'],
  },
]
