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
const GOLD = '\x1b[38;2;198;160;82m';
const GOLD_BRIGHT = '\x1b[38;2;228;199;131m';
const GOLD_MUTED = '\x1b[38;2;143;117;69m';
const IVORY = '\x1b[38;2;244;240;231m';
const MUTED = '\x1b[38;2;166;163;155m';

const G1 = GOLD_MUTED;
const G2 = GOLD;
const G3 = GOLD_BRIGHT;
const G4 = GOLD;
const G5 = GOLD_MUTED;

/**
 * Original IRNIX SHUT pixel-art block crest (neural nexus monolith),
 * executive obsidian and champagne gold gradient.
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
    `${BOLD}${GOLD_BRIGHT}IRNIX SHUT CLI ${opts.version}${RESET}`,
    `${opts.accountEmail ? IVORY : MUTED}${accountLine}${RESET}`,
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
  return `${BOLD}${GOLD}IRNIX >${RESET} `;
}
