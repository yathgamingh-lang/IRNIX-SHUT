import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
function DesktopApp() {
    const [telemetry, setTelemetry] = useState(null);
    const [statusMessage, setStatusMessage] = useState('Ready on Windows 10/11 (x64)');
    const [emergencyStop, setEmergencyStop] = useState(false);
    useEffect(() => {
        window.irnixDesktop?.getTelemetry().then((res) => {
            if (res.ok && res.data)
                setTelemetry(res.data);
        });
        const unsub = window.irnixDesktop?.onHotkeyActivate?.(() => {
            setStatusMessage('Activated via Ctrl+Space global shortcut.');
        });
        return () => {
            unsub?.();
        };
    }, []);
    const runAction = async (fn) => {
        const promise = fn();
        if (!promise) {
            setStatusMessage('Desktop bridge unavailable.');
            return;
        }
        const res = await promise;
        setStatusMessage(res.message);
    };
    return (_jsxs("div", { style: { padding: 24, maxWidth: 960, margin: '0 auto' }, children: [_jsxs("div", { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }, children: [_jsxs("div", { children: [_jsx("h1", { style: { color: '#22ff88', margin: 0, fontSize: 22 }, children: "IRNIX CAPITAL \u2014 Windows Desktop" }), _jsx("p", { style: { color: '#a1a1aa', marginTop: 4, fontSize: 13 }, children: statusMessage })] }), _jsx("span", { style: { fontSize: 11, fontFamily: 'monospace', color: emergencyStop ? '#e11d48' : '#22ff88', border: '1px solid rgba(255,255,255,0.12)', padding: '4px 10px', borderRadius: 6 }, children: emergencyStop ? 'EMERGENCY STOP ACTIVE' : 'ONLINE · WINDOWS x64' })] }), _jsxs("div", { style: { display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20 }, children: [_jsx("button", { style: { background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }, onClick: () => runAction(() => window.irnixDesktop?.openApp('chrome')), children: "Open Chrome" }), _jsx("button", { style: { background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }, onClick: () => runAction(() => window.irnixDesktop?.openApp('vscode')), children: "Open VS Code" }), _jsx("button", { style: { background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }, onClick: () => runAction(() => window.irnixDesktop?.createFolder('Projects', 'Desktop')), children: "Create Projects Folder" }), _jsx("button", { style: { background: '#10141a', color: '#f4f4f5', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }, onClick: () => runAction(() => window.irnixDesktop?.adjustVolume('up', true)), children: "Volume Up" }), _jsx("button", { style: { background: emergencyStop ? '#e11d48' : 'rgba(225,29,72,0.16)', color: '#fff', border: '1px solid rgba(225,29,72,0.5)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }, onClick: async () => {
                            const next = !emergencyStop;
                            setEmergencyStop(next);
                            await window.irnixDesktop?.setEmergencyStop(next);
                            setStatusMessage(next ? 'Emergency Stop ACTIVE' : 'Emergency Stop Cleared');
                        }, children: emergencyStop ? 'Disable Emergency Stop' : 'Emergency Stop' })] }), telemetry && (_jsx("pre", { style: { background: '#0b0e12', padding: 16, borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }, children: JSON.stringify(telemetry, null, 2) }))] }));
}
createRoot(document.getElementById('root')).render(_jsx(DesktopApp, {}));
