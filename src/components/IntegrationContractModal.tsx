import React, { useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import type { NetronomicBridgeState } from '../integration/netronomicBridge';

interface IntegrationContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  bridgeState: NetronomicBridgeState;
}

export const IntegrationContractModal: React.FC<IntegrationContractModalProps> = ({
  isOpen,
  onClose,
  bridgeState,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="integration-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-blue-600" aria-hidden="true" />
            <h2 id="integration-modal-title" className="text-base font-semibold text-slate-900">
              Netronomic Tool Store Integration Contract
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close integration contract"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm text-slate-700">
          {/* Live Bridge Status */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Live Host Bridge Status</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <span className="text-slate-500 block">Connection State</span>
                <span className="font-mono-tabular font-medium text-slate-900">
                  {bridgeState.status === 'connected'
                    ? 'Connected (Verified Parent Host)'
                    : bridgeState.status === 'connecting'
                      ? 'Connecting...'
                      : 'Not Connected (Standalone Preview)'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Trusted Host Origin</span>
                <span className="font-mono-tabular font-medium text-slate-900 break-all">
                  {bridgeState.hostOrigin ?? 'None (awaiting NETRONOMIC_HOST_INIT)'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Firebase UID</span>
                <span className="font-mono-tabular font-medium text-slate-900">
                  {bridgeState.firebaseUid ?? 'Provided by Tool Store host'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Server Token Balance</span>
                <span className="font-mono-tabular font-medium text-slate-900">
                  {bridgeState.tokenBalance !== null ? `${bridgeState.tokenBalance} tokens` : 'Unavailable (no client-side mock)'}
                </span>
              </div>
            </div>
          </section>

          {/* Tool Manifest Summary */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">ZIP Manifest (netronomic.manifest.json)</h3>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Tool Name & Category</span>
                <span className="font-medium text-slate-900">Image Resizer · Image Tools</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Tool Type & AI API</span>
                <span className="font-medium text-slate-900">Non-AI Tool · No AI API Required</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Entrypoint & Sandbox</span>
                <span className="font-mono-tabular text-slate-900">dist/index.html · Isolated iframe</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">Default Token Policy</span>
                <span className="font-medium text-slate-900">1 token = 1 successful resize (admin configurable)</span>
              </div>
            </div>
          </section>

          {/* PostMessage Protocol */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Sandboxed iframe postMessage Protocol</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This tool runs inside an isolated iframe (<code className="font-mono-tabular bg-slate-100 px-1 py-0.5 rounded">sandbox="allow-scripts allow-downloads allow-forms"</code>) and never accesses main-origin storage or Firebase credentials.
            </p>
            <div className="p-3.5 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono-tabular overflow-x-auto space-y-1.5">
              <div>1. Tool -&gt; Host: NETRONOMIC_TOOL_READY (toolId: "image-resizer")</div>
              <div>2. Host -&gt; Tool: NETRONOMIC_HOST_INIT (firebaseUid, tokenPolicy, tokenBalance)</div>
              <div>3. Tool -&gt; Host: NETRONOMIC_AUTHORIZE_EXECUTION (before Canvas resize)</div>
              <div>4. Host -&gt; Tool: NETRONOMIC_AUTHORIZATION_RESULT (authorized, executionId)</div>
              <div>5. Tool -&gt; Host: NETRONOMIC_COMMIT_EXECUTION (only on valid output Blob)</div>
              <div>6. Tool -&gt; Host: NETRONOMIC_ABORT_EXECUTION (if processing fails; 0 deduction)</div>
            </div>
          </section>

          {/* Backend Endpoints */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Required Tool Store Backend Endpoints</h3>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
              <div className="px-4 py-2.5">
                <div className="font-mono-tabular font-medium text-slate-900">POST /api/tools/image-resizer/authorize</div>
                <p className="text-slate-600 mt-0.5">Verify Firebase ID token, check admin token policy and balance, reserve executionId.</p>
              </div>
              <div className="px-4 py-2.5">
                <div className="font-mono-tabular font-medium text-slate-900">POST /api/tools/image-resizer/commit</div>
                <p className="text-slate-600 mt-0.5">Verify executionId ownership, atomically deduct tokens in Firestore, return new balance.</p>
              </div>
              <div className="px-4 py-2.5">
                <div className="font-mono-tabular font-medium text-slate-900">POST /api/tools/image-resizer/abort</div>
                <p className="text-slate-600 mt-0.5">Cancel reserved executionId on processing failure with zero token deduction.</p>
              </div>
            </div>
          </section>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
