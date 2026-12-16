import type { AppSettings, DistributionConfig } from './types.ts';

export const DEFAULT_SETTINGS: AppSettings = {
  userName: 'Commander',
  startupOnBoot: false,
  language: 'English (US)',
  defaultAgent: 'main',
  notifications: true,
  theme: 'dark',
  accentColor: '#22c55e',
  fontSize: 'md',
  reduceMotion: false,
  avatarMode: 'persona',
  provider: 'gemini',
  model: 'gemini-4-hydrogen',
  thinkingLevel: 'MEDIUM',
  ollamaUrl: 'http://localhost:11434',
  customEndpointUrl: '',
  customInstruction: 'Be concise, direct, and helpful. Format technical answers clearly.',
  memoryEnabled: true,
  offlineMode: false,
  voiceName: 'Default System Voice',
  voiceSpeed: 1.0,
  wakeWordEnabled: false,
  continuousVoice: false,
  emergencyStop: false,
};

export const DEFAULT_DISTRIBUTION_CONFIG: DistributionConfig = {
  capitalExeUrl: 'https://www.mediafire.com/file/y3ynvesrpof5tyi/irnix-shut-windows-x64.zip/file',
  capitalVersion: '2.0.0',
  capitalSizeLabel: '',
  capitalSha256: '',
  capitalReleaseNotes:
    'IRNIX CAPITAL for Windows 10/11 (x64): Desktop AI Assistant, Neural-Core, System Automation, and Device Connector.',
  rivalriApkUrl: 'https://github.com/yathgamingh-lang/IRNIX-SHUT/releases/tag/v1.0.0',
  rivalriVersion: '1.0.0',
  rivalriSizeLabel: '',
  rivalriSha256: '',
  rivalriReleaseNotes:
    'IRNIX RIVALRI for Android 10+ (API 29+): Mobile AI Companion, Live Screen Share (MediaProjection), Remote Control, and Smart Call Screening.',
  updatedAt: null,
  updatedBy: null,
};
