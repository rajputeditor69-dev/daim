export type HostConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface NetronomicTokenPolicy {
  tokenRequired: boolean;
  usesPerToken: number;
  tokensPerOperation: number;
}

export interface NetronomicBridgeState {
  status: HostConnectionStatus;
  hostOrigin: string | null;
  firebaseUid: string | null;
  tokenBalance: number | null;
  tokenPolicy: NetronomicTokenPolicy | null;
  lastError: string | null;
}

export interface AuthorizationOutcome {
  authorized: boolean;
  mode: 'host-verified' | 'standalone-unconnected';
  executionId: string | null;
  reason?: string;
}

interface PendingRequest<T> {
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const PROTOCOL_VERSION = 'netronomic-postmessage-v1';
const TOOL_ID = 'image-resizer';
const TOOL_VERSION = '1.0.0';
const HANDSHAKE_TIMEOUT_MS = 700;
const RPC_TIMEOUT_MS = 10000;

function parseAllowedHostOriginParam(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('hostOrigin');
    if (!raw) return null;
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

class NetronomicBridge {
  private state: NetronomicBridgeState = {
    status: 'connecting',
    hostOrigin: null,
    firebaseUid: null,
    tokenBalance: null,
    tokenPolicy: null,
    lastError: null,
  };

  private configuredHostOrigin: string | null = null;
  private listeners = new Set<(state: NetronomicBridgeState) => void>();
  private pendingAuth = new Map<string, PendingRequest<AuthorizationOutcome>>();
  private pendingCommit = new Map<string, PendingRequest<{ tokenBalance: number | null }>>();
  private initialized = false;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;

  public start(): void {
    if (this.initialized) return;
    this.initialized = true;

    this.configuredHostOrigin = parseAllowedHostOriginParam();
    window.addEventListener('message', this.handleMessage);

    const isInIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    if (!isInIframe && !this.configuredHostOrigin) {
      this.setState({
        status: 'disconnected',
        hostOrigin: null,
        firebaseUid: null,
        tokenBalance: null,
        tokenPolicy: null,
        lastError: null,
      });
      return;
    }

    // Emit discovery ping with zero sensitive data so an embedding Netronomic host can respond with NETRONOMIC_HOST_INIT
    try {
      const targetOrigin = this.configuredHostOrigin ?? '*';
      window.parent.postMessage(
        {
          type: 'NETRONOMIC_TOOL_READY',
          protocol: PROTOCOL_VERSION,
          toolId: TOOL_ID,
          version: TOOL_VERSION,
        },
        targetOrigin
      );
    } catch {
      this.setState({
        status: 'disconnected',
        hostOrigin: null,
        firebaseUid: null,
        tokenBalance: null,
        tokenPolicy: null,
        lastError: null,
      });
      return;
    }

    this.handshakeTimer = setTimeout(() => {
      if (this.state.status === 'connecting') {
        this.setState({
          status: 'disconnected',
          hostOrigin: null,
          firebaseUid: null,
          tokenBalance: null,
          tokenPolicy: null,
          lastError: null,
        });
      }
    }, HANDSHAKE_TIMEOUT_MS);
  }

  public stop(): void {
    if (!this.initialized) return;
    this.initialized = false;
    window.removeEventListener('message', this.handleMessage);
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    this.pendingAuth.forEach((item) => {
      clearTimeout(item.timer);
      item.reject(new Error('Bridge stopped before authorization completed.'));
    });
    this.pendingAuth.clear();
    this.pendingCommit.forEach((item) => {
      clearTimeout(item.timer);
      item.reject(new Error('Bridge stopped before commit completed.'));
    });
    this.pendingCommit.clear();
  }

  public getState(): NetronomicBridgeState {
    return this.state;
  }

  public subscribe(listener: (state: NetronomicBridgeState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(next: NetronomicBridgeState): void {
    this.state = next;
    this.listeners.forEach((listener) => listener(this.state));
  }

  private handleMessage = (event: MessageEvent): void => {
    // Only accept messages directly from the embedding parent window
    if (event.source !== window.parent) return;
    if (!event.origin || event.origin === 'null') return;

    // If a specific hostOrigin was configured via URL param, enforce exact origin match
    if (this.configuredHostOrigin && event.origin !== this.configuredHostOrigin) {
      return;
    }

    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.protocol !== PROTOCOL_VERSION) return;

    if (data.type === 'NETRONOMIC_HOST_INIT') {
      if (this.handshakeTimer) {
        clearTimeout(this.handshakeTimer);
        this.handshakeTimer = null;
      }

      const rawUid = typeof data.firebaseUid === 'string' && data.firebaseUid.trim() ? data.firebaseUid.trim() : null;
      const rawBalance = typeof data.tokenBalance === 'number' && Number.isFinite(data.tokenBalance) ? data.tokenBalance : null;
      const rawPolicy = data.tokenPolicy && typeof data.tokenPolicy === 'object' ? data.tokenPolicy : null;

      const tokenPolicy: NetronomicTokenPolicy = {
        tokenRequired: Boolean(rawPolicy?.tokenRequired ?? true),
        usesPerToken:
          typeof rawPolicy?.usesPerToken === 'number' && rawPolicy.usesPerToken > 0
            ? rawPolicy.usesPerToken
            : 1,
        tokensPerOperation:
          typeof rawPolicy?.tokensPerOperation === 'number' && rawPolicy.tokensPerOperation >= 0
            ? rawPolicy.tokensPerOperation
            : 1,
      };

      this.setState({
        status: 'connected',
        hostOrigin: event.origin,
        firebaseUid: rawUid,
        tokenBalance: rawBalance,
        tokenPolicy,
        lastError: null,
      });
      return;
    }

    // All post-init messages must strictly match the pinned hostOrigin
    if (!this.state.hostOrigin || event.origin !== this.state.hostOrigin) {
      return;
    }

    if (data.type === 'NETRONOMIC_AUTHORIZATION_RESULT') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      const pending = this.pendingAuth.get(requestId);
      if (!pending) return;

      clearTimeout(pending.timer);
      this.pendingAuth.delete(requestId);

      if (typeof data.tokenBalance === 'number' && Number.isFinite(data.tokenBalance)) {
        this.setState({ ...this.state, tokenBalance: data.tokenBalance });
      }

      pending.resolve({
        authorized: Boolean(data.authorized),
        mode: 'host-verified',
        executionId: typeof data.executionId === 'string' ? data.executionId : null,
        reason: typeof data.reason === 'string' ? data.reason : undefined,
      });
      return;
    }

    if (data.type === 'NETRONOMIC_COMMIT_RESULT') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      const pending = this.pendingCommit.get(requestId);
      if (!pending) return;

      clearTimeout(pending.timer);
      this.pendingCommit.delete(requestId);

      const nextBalance =
        typeof data.tokenBalance === 'number' && Number.isFinite(data.tokenBalance)
          ? data.tokenBalance
          : this.state.tokenBalance;

      this.setState({
        ...this.state,
        tokenBalance: nextBalance,
        lastError: data.ok === false && typeof data.reason === 'string' ? data.reason : null,
      });

      pending.resolve({ tokenBalance: nextBalance });
    }
  };

  public async authorizeResizeExecution(): Promise<AuthorizationOutcome> {
    if (this.state.status !== 'connected' || !this.state.hostOrigin) {
      return {
        authorized: true,
        mode: 'standalone-unconnected',
        executionId: null,
      };
    }

    const requestId = createRequestId();
    const targetOrigin = this.state.hostOrigin;

    return new Promise<AuthorizationOutcome>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAuth.delete(requestId);
        reject(new Error('Netronomic Tool Store authorization timed out. Resize cancelled to protect token integrity.'));
      }, RPC_TIMEOUT_MS);

      this.pendingAuth.set(requestId, { resolve, reject, timer });

      window.parent.postMessage(
        {
          type: 'NETRONOMIC_AUTHORIZE_EXECUTION',
          protocol: PROTOCOL_VERSION,
          requestId,
          toolId: TOOL_ID,
          action: 'resize_image',
        },
        targetOrigin
      );
    });
  }

  public async commitResizeExecution(
    executionId: string | null,
    metadata: {
      inputWidth: number;
      inputHeight: number;
      outputWidth: number;
      outputHeight: number;
      format: string;
    }
  ): Promise<void> {
    if (this.state.status !== 'connected' || !this.state.hostOrigin || !executionId) {
      return;
    }

    const requestId = createRequestId();
    const targetOrigin = this.state.hostOrigin;

    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCommit.delete(requestId);
        reject(new Error('Timed out waiting for token deduction confirmation from Netronomic Tool Store.'));
      }, RPC_TIMEOUT_MS);

      this.pendingCommit.set(requestId, {
        resolve: () => resolve(),
        reject,
        timer,
      });

      window.parent.postMessage(
        {
          type: 'NETRONOMIC_COMMIT_EXECUTION',
          protocol: PROTOCOL_VERSION,
          requestId,
          executionId,
          toolId: TOOL_ID,
          status: 'success',
          metadata,
        },
        targetOrigin
      );
    });
  }

  public abortResizeExecution(executionId: string | null, reason: string): void {
    if (this.state.status !== 'connected' || !this.state.hostOrigin || !executionId) {
      return;
    }

    window.parent.postMessage(
      {
        type: 'NETRONOMIC_ABORT_EXECUTION',
        protocol: PROTOCOL_VERSION,
        requestId: createRequestId(),
        executionId,
        toolId: TOOL_ID,
        status: 'failed',
        reason,
      },
      this.state.hostOrigin
    );
  }
}

export const netronomicBridge = new NetronomicBridge();
