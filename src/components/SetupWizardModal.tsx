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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[rgba(198,160,82,0.28)] bg-[#101112] text-[#F4F0E7] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        <div className="flex items-center justify-between border-b border-[rgba(198,160,82,0.18)] bg-[#080909] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={24} />
            <span className="font-display text-sm font-semibold">IRNIX SHUT AI Setup Wizard</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="rounded-lg p-1.5 text-[#A6A39B] transition-colors hover:bg-[#171819] hover:text-[#F4F0E7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3">
          <div className="flex flex-col justify-between border-b border-[rgba(198,160,82,0.16)] bg-[#080909] p-5 md:border-r md:border-b-0">
            <div>
              <p className="font-mono text-[11px] font-medium text-[#C6A052]">Windows 10 &amp; 11 (64-bit)</p>
              <h3 className="mt-2 font-editorial text-xl font-semibold text-[#F4F0E7]">IRNIX SHUT 2.0.0</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">
                Includes native Electron runtime, SQLite local store, DPAPI key protection, and PowerShell setup script.
              </p>
            </div>
            <div className="mt-6 space-y-2 text-xs text-[#A6A39B]">
              <div className={step === 1 ? 'font-semibold text-[#E4C783]' : ''}>1. Install Scope</div>
              <div className={step === 2 ? 'font-semibold text-[#E4C783]' : ''}>2. Destination Folder</div>
              <div className={step === 3 ? 'font-semibold text-[#E4C783]' : ''}>3. Download Package</div>
            </div>
          </div>

          <div className="p-6 md:col-span-2">
            {step === 1 && (
              <div className="space-y-4">
                <h4 className="font-display text-base font-semibold text-[#F4F0E7]">Choose Installation Options</h4>
                <p className="text-xs text-[#A6A39B]">
                  Select who should have access to IRNIX SHUT AI on your Windows workstation.
                </p>
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] p-3 hover:border-[#C6A052]/55">
                    <input
                      type="radio"
                      name="installScope"
                      checked={scope === 'user'}
                      onChange={() => handleScopeChange('user')}
                      className="mt-1 accent-[#C6A052]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#F4F0E7]">Only for me (Recommended)</div>
                      <div className="text-xs text-[#A6A39B]">Installs in LocalAppData without requiring UAC elevation.</div>
                    </div>
                  </label>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[rgba(198,160,82,0.20)] bg-[#171819] p-3 hover:border-[#C6A052]/55">
                    <input
                      type="radio"
                      name="installScope"
                      checked={scope === 'machine'}
                      onChange={() => handleScopeChange('machine')}
                      className="mt-1 accent-[#C6A052]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#F4F0E7]">Anyone who uses this computer (All users)</div>
                      <div className="text-xs text-[#A6A39B]">Installs to Program Files with shared Start Menu shortcuts.</div>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <h4 className="font-display text-base font-semibold text-[#F4F0E7]">Destination &amp; Shortcuts</h4>
                <div>
                  <label htmlFor="wizard-path" className="block text-xs font-medium text-[#A6A39B]">
                    Destination Folder
                  </label>
                  <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-[rgba(198,160,82,0.24)] bg-[#171819] px-3 py-2">
                    <FolderOpen className="h-4 w-4 text-[#C6A052]" />
                    <input
                      id="wizard-path"
                      type="text"
                      value={installPath}
                      onChange={(e) => setInstallPath(e.target.value)}
                      className="w-full bg-transparent font-mono text-xs text-[#F4F0E7] focus:outline-none"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-sm text-[#F4F0E7]">
                  <input
                    type="checkbox"
                    checked={createDesktopShortcut}
                    onChange={(e) => setCreateDesktopShortcut(e.target.checked)}
                    className="accent-[#C6A052]"
                  />
                  <span>Create Desktop &amp; Start Menu shortcuts</span>
                </label>
                <div className="rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] p-3 font-mono text-xs text-[#A6A39B]">
                  Space required: 600 MB · Target: Windows 10/11 x64
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[#34D399]">
                  <CheckCircle2 className="h-5 w-5" />
                  <h4 className="font-display text-base font-semibold text-[#F4F0E7]">Ready to Download</h4>
                </div>
                <p className="text-xs leading-relaxed text-[#A6A39B]">
                  Download the Desktop Setup Bundle, Full Source + CLI + GitHub Actions CI Archive, or PowerShell setup scripts. Pre-compiled Windows <code className="font-mono text-[#E4C783]">.exe</code> binaries (<code className="font-mono text-[#E4C783]">IRNIX-CAPITAL-Setup-x64.exe</code>, <code className="font-mono text-[#E4C783]">IRNIX-SHUT-CLI-Setup-x64.exe</code>) are compiled via <code className="font-mono text-[#E4C783]">.github/workflows/windows-build.yml</code> on <code className="font-mono text-[#E4C783]">windows-latest</code>.
                </p>
                <div className="space-y-2.5">
                  <a
                    href="/api/download/windows-installer"
                    download="IRNIX-SHUT-Windows-Setup-2.0.0.zip"
                    className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2.5 text-sm font-semibold text-[#080909] hover:bg-[#E4C783]"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Desktop Setup Bundle (.zip)</span>
                  </a>
                  <a
                    href="/api/download/source-zip"
                    download="IRNIX-SHUT-Source.zip"
                    className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.32)] bg-[#171819] px-4 py-2 text-xs font-medium text-[#E4C783] hover:border-[#C6A052]"
                  >
                    <Monitor className="h-4 w-4" />
                    <span>Download Full Source + CLI + CI Bundle (.zip)</span>
                  </a>
                  <a
                    href="/api/download/setup-script"
                    download="IRNIX-SHUT-Setup.ps1"
                    className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]/45"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
                    <span>Download Desktop Setup Script (.ps1)</span>
                  </a>
                  <a
                    href="/api/download/cli-setup-script"
                    download="IRNIX-SHUT-CLI-Install.ps1"
                    className="irnix-transition flex w-full items-center justify-center gap-2 rounded-lg border border-[rgba(198,160,82,0.18)] bg-[#080909] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]/45"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
                    <span>Download Terminal CLI Installer (.ps1)</span>
                  </a>
                </div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-[rgba(198,160,82,0.16)] pt-4">
              <button
                type="button"
                onClick={() => (step > 1 ? setStep((step - 1) as 1 | 2) : onClose())}
                className="rounded-lg border border-[rgba(198,160,82,0.22)] px-4 py-1.5 text-xs font-medium text-[#A6A39B] hover:text-[#F4F0E7]"
              >
                {step === 1 ? 'Cancel' : 'Back'}
              </button>
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep((step + 1) as 2 | 3)}
                  className="rounded-lg bg-[#C6A052] px-5 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#171819] border border-[rgba(198,160,82,0.22)] px-5 py-1.5 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052]"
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
