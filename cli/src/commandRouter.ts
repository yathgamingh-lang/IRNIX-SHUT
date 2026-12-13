export type SlashCommand = {
  name: string;
  args: string[];
};

/**
 * Only slash-prefixed input is treated as a terminal command.
 * Plain text must continue to the connected IRNIX AI assistant unchanged.
 */
export function parseSlashCommand(input: string): SlashCommand | null {
  const value = input.trim();
  if (!value.startsWith('/')) return null;

  const [rawName, ...args] = value.slice(1).split(/\s+/);
  const name = (rawName || '').toLowerCase();
  const supported = new Set(['os', 'login', 'logout', 'help', 'status', 'agent', 'build']);
  if (!supported.has(name)) return null;

  return { name, args };
}
