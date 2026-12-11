import React, { useState } from 'react';
import { CheckCircle2, Download, FolderOpen, Monitor, ShieldCheck, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface SetupWizardModalProps {
  open: boolean;
  onClose: () => void;
}

export const SetupWizardModal: React.FC<SetupWizardModalProps> = ({ open, onClose }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [scope, setScope] = useState<'user' | 'machine'>('user');
  const [installPath, setInstallPath] = useState('C:\\Users\\Commander\\AppData\\Local\\Programs\\IRNIX-SHUT-AI');
  const [createDesktopShortcut, setCreateDesktopShortcut] = useState(true);

  if (!open) return null;

  const handleScopeChange = (next: 'user' | 'machine') => {
    setScope(next);
    setInstallPath(
      next === 'user'
        ? 'C:\\Users\\Commander\\AppData\\Local\\Programs\\IRNIX-SHUT-AI'
        : 'C:\\Program Files\\IRNIX-SHUT-AI'
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="IRNIX SHUT Windows Installation Wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-emerald-500/30 bg-[#0b120e] text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-emerald-500/20 bg-[#060908] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={24} />
            <span className="font-display text-sm font-semibold">IRNIX SHUT AI Setup Wizard</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-emerald-500/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3">
          <div className="flex flex-col justify-between border-b border-emerald-500/15 bg-[#08100c] p-5 md:border-r md:border-b-0">
            <div>
              <p className="text-xs font-medium text-emerald-400">Windows 10 &amp; 11 (64-bit)</p>
              <h3 className="mt-2 font-display text-lg font-bold text-white">IRNIX SHUT 2.0.0</h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                Includes native Electron runtime, SQLite local store, DPAPI key protection, and PowerShell setup script.
              </p>
            </div>
            <div className="mt-6 space-y-2 text-xs text-zinc-400">
              <div className={step === 1 ? 'font-semibold text-emerald-400' : ''}>1. Install Scope</div>
              <div className={step === 2 ? 'font-semibold text-emerald-400' : ''}>2. Destination Folder</div>
              <div className={step === 3 ? 'font-semibold text-emerald-400' : ''}>3. Download Package</div>
            </div>
          </div>

          <div className="p-6 md:col-span-2">
            {step === 1 && (
              <div className="space-y-4">
                <h4 className="font-display text-base font-semibold text-white">Choose Installation Options</h4>
                <p className="text-xs text-zinc-400">
                  Select who should have access to IRNIX SHUT AI on your Windows workstation.
                </p>
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-emerald-500/20 bg-[#060908] p-3 hover:border-emerald-400/50">
                    <input
                      type="radio"
                      name="installScope"
                      checked={scope === 'user'}
                      onChange={() => handleScopeChange('user')}
                      className="mt-1 accent-emerald-500"
                    />
                    <div>
                      <div className="text-sm font-medium text-white">Only for me (Recommended)</div>
                      <div className="text-xs text-zinc-400">Installs in LocalAppData without requiring UAC elevation.</div>
                    </div>
                  </label>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-emerald-500/20 bg-[#060908] p-3 hover:border-emerald-400/50">
                    <input
                      type="radio"
                      name="installScope"
                      checked={scope === 'machine'}
                      onChange={() => handleScopeChange('machine')}
                      className="mt-1 accent-emerald-500"
                    />
                    <div>
                      <div className="text-sm font-medium text-white">Anyone who uses this computer (All users)</div>
                      <div className="text-xs text-zinc-400">Installs to Program Files with shared Start Menu shortcuts.</div>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <h4 className="font-display text-base font-semibold text-white">Destination &amp; Shortcuts</h4>
                <div>
                  <label htmlFor="wizard-path" className="block text-xs font-medium text-zinc-400">
                    Destination Folder
                  </label>
                  <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-[#060908] px-3 py-2">
                    <FolderOpen className="h-4 w-4 text-emerald-400" />
                    <input
                      id="wizard-path"
                      type="text"
                      value={installPath}
                      onChange={(e) => setInstallPath(e.target.value)}
                      className="w-full bg-transparent font-mono text-xs text-zinc-200 focus:outline-none"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={createDesktopShortcut}
                    onChange={(e) => setCreateDesktopShortcut(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Create Desktop &amp; Start Menu shortcuts</span>
                </label>
                <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3 font-mono text-xs text-zinc-400">
                  Space required: 600 MB · Target: Windows 10/11 x64
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                  <h4 className="font-display text-base font-semibold text-white">Ready to Download</h4>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  Download the Desktop Setup Bundle, Full Source + CLI + GitHub Actions CI Archive, or PowerShell setup scripts. Pre-compiled Windows <code className="font-mono text-emerald-300">.exe</code> binaries (<code className="font-mono text-emerald-300">IRNIX-SHUT-Setup-x64.exe</code>, <code className="font-mono text-emerald-300">IRNIX-SHUT-CLI-Setup-x64.exe</code>) are compiled via <code className="font-mono text-emerald-300">.github/workflows/windows-build.yml</code> on <code className="font-mono text-emerald-300">windows-latest</code>.
                </p>
                <div className="space-y-2.5">
                  <a
                    href="/api/download/windows-installer"
                    download="IRNIX-SHUT-Windows-Setup-2.0.0.zip"
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Desktop Setup Bundle (.zip)</span>
                  </a>
                  <a
                    href="/api/download/source-zip"
                    download="IRNIX-SHUT-Source.zip"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-[#060908] px-4 py-2 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/10"
                  >
                    <Monitor className="h-4 w-4" />
                    <span>Download Full Source + CLI + CI Bundle (.zip)</span>
                  </a>
                  <a
                    href="/api/download/setup-script"
                    download="IRNIX-SHUT-Setup.ps1"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#060908] px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-emerald-500/30"
                  >
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    <span>Download Desktop Setup Script (.ps1)</span>
                  </a>
                  <a
                    href="/api/download/cli-setup-script"
                    download="IRNIX-SHUT-CLI-Install.ps1"
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 bg-[#060908] px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-emerald-500/30"
                  >
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    <span>Download Terminal CLI Installer (.ps1)</span>
                  </a>
                </div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-emerald-500/15 pt-4">
              <button
                type="button"
                onClick={() => (step > 1 ? setStep((step - 1) as 1 | 2) : onClose())}
                className="rounded-lg border border-zinc-800 px-4 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700"
              >
                {step === 1 ? 'Cancel' : 'Back'}
              </button>
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep((step + 1) as 2 | 3)}
                  className="rounded-lg bg-emerald-500 px-5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-zinc-800 px-5 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
                >
                  Finish
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
