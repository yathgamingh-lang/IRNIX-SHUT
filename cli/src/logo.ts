export interface BannerOptions {
  version: string;
  accountEmail: string | null;
  quotaLabel?: string;
  model: string;
  thinkingLevel: string;
  cwd: string;
}

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const BLUE = '\x1b[38;2;59;130;246m';
const MUTED = '\x1b[38;2;156;163;175m';

const G1 = '\x1b[38;2;16;185;129m';
const G2 = '\x1b[38;2;52;211;153m';
const G3 = '\x1b[38;2;74;222;128m';
const G4 = '\x1b[38;2;6;182;212m';
const G5 = '\x1b[38;2;20;184;166m';

/**
 * Original IRNIX SHUT pixel-art block crest (neural nexus monolith),
 * distinct emerald-teal gradient without third-party branding.
 */
const PIXEL_LOGO_LINES = [
  `    ${G2}████${G3}████${RESET}    `,
  `  ${G1}██${G2}██${G3}██${G4}██${G5}██${RESET}  `,
  `  ${G1}██${RESET}  ${G3}████${RESET}  ${G5}██${RESET}`,
  `  ${G1}██${G2}██${G3}████${G4}██${G5}██${RESET}`,
  `  ${G1}██${RESET}  ${G3}████${RESET}  ${G5}██${RESET}`,
  `  ${G1}██${G2}██${G3}██${G4}██${G5}██${RESET}  `,
  `    ${G1}████${G5}████${RESET}    `,
];

export function renderStartupBanner(opts: BannerOptions): string {
  const normalizedCwd = opts.cwd.replace(/\\/g, '/');
  const accountLine = opts.accountEmail
    ? opts.accountEmail
    : "Not signed in — run 'irnix login'";

  const rightLines = [
    '',
    `${BOLD}${BLUE}IRNIX SHUT CLI ${opts.version}${RESET}`,
    `${MUTED}${accountLine}${RESET}`,
    `${MUTED}${opts.model} (${opts.thinkingLevel})${RESET}`,
    `${MUTED}${normalizedCwd}${RESET}`,
    '',
    '',
  ];

  const rows: string[] = [];
  for (let i = 0; i < PIXEL_LOGO_LINES.length; i++) {
    rows.push(`  ${PIXEL_LOGO_LINES[i]}   ${rightLines[i] ?? ''}`);
  }
  return `\n${rows.join('\n')}\n`;
}

export function getCliPrompt(): string {
  return `${BOLD}${G3}IRNIX >${RESET} `;
}
