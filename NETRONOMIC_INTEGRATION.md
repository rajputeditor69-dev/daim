# Netronomic Tool Store Integration Guide — Image Resizer

## 1. ZIP Packaging & Manifest Discovery

Build the production bundle before creating the upload ZIP:

```bash
npm install
npm run build
```

The build produces a self-contained static bundle inside `dist/` with relative asset paths (`base: './'`) and copies `netronomic.manifest.json` into `dist/netronomic.manifest.json`.

Depending on whether your Netronomic Tool Store Admin Panel expects the **pre-built `dist/` ZIP** or the **full repository ZIP**, both the project root and `dist/` contain `netronomic.manifest.json` with:

- **Name**: `Image Resizer`
- **Category**: `Image Tools`
- **Description**: `Resize images online with custom dimensions, aspect ratio control and high-quality image export.`
- **Version**: `1.0.0`
- **Tool Type**: `non-ai` (`aiRequired: false`)
- **Entrypoint**: `index.html` (inside `dist/` when built)

---

## 2. Sandbox & Origin Isolation

To ensure uploaded ZIP JavaScript never executes on the main Netronomic origin:

1. Host the extracted `dist/` files on an isolated origin or subdomain (e.g., `https://sandbox.tools.netronomic.example/tools/image-resizer/`).
2. Render the tool inside a sandboxed `<iframe>` without `allow-same-origin`:

```html
<iframe
  src="https://sandbox.tools.netronomic.example/tools/image-resizer/index.html?hostOrigin=https%3A%2F%2Fapp.netronomic.example"
  sandbox="allow-scripts allow-downloads allow-forms"
  referrerpolicy="no-referrer"
  title="Image Resizer"
></iframe>
```

3. Never inject Firebase Admin SDK credentials, service accounts, or private API keys into the ZIP bundle.

---

## 3. Centralized Auth & Token Contract (`netronomic-postmessage-v1`)

All authentication and token checks remain on the Netronomic Tool Store parent & backend. The tool never stores or modifies token balances locally.

### Handshake Sequence

1. **Tool -> Host**: On load, the tool emits:
   ```json
   {
     "type": "NETRONOMIC_TOOL_READY",
     "protocol": "netronomic-postmessage-v1",
     "toolId": "image-resizer",
     "version": "1.0.0"
   }
   ```
   *(If `?hostOrigin=` is provided in the iframe URL, the tool targets that origin directly; otherwise it waits for `NETRONOMIC_HOST_INIT` from `window.parent`.)*

2. **Host -> Tool**: The Tool Store verifies the user's Firebase Auth session and responds with:
   ```json
   {
     "type": "NETRONOMIC_HOST_INIT",
     "protocol": "netronomic-postmessage-v1",
     "firebaseUid": "firebase_user_uid_123",
     "tokenPolicy": {
       "tokenRequired": true,
       "usesPerToken": 1,
       "tokensPerOperation": 1
     },
     "tokenBalance": 25
   }
   ```
   Upon receiving `NETRONOMIC_HOST_INIT` from `window.parent`, the tool pins `event.origin` as the trusted host origin for all subsequent messages.

### Resize Execution & Server-Side Token Deduction

1. **Tool -> Host (Pre-flight Authorization)** before Canvas processing starts:
   ```json
   {
     "type": "NETRONOMIC_AUTHORIZE_EXECUTION",
     "requestId": "uuid-v4",
     "toolId": "image-resizer",
     "action": "resize_image"
   }
   ```
   The Tool Store parent calls your authenticated backend (`POST /api/tools/image-resizer/authorize` with the user's Firebase ID token), which checks the user's token balance and creates a pending/reserved execution ID.

2. **Host -> Tool**:
   ```json
   {
     "type": "NETRONOMIC_AUTHORIZATION_RESULT",
     "requestId": "uuid-v4",
     "authorized": true,
     "executionId": "exec_abc123",
     "tokenBalance": 25,
     "reason": null
   }
   ```
   If `authorized` is `false`, the tool blocks processing and displays the backend reason.

3. **Browser-Side Processing**:
   The tool processes the image locally via `OffscreenCanvas` / `HTMLCanvasElement`. User images are never uploaded externally.

4. **Tool -> Host (Commit on Success / Abort on Failure)**:
   - **Only if processing succeeds** and produces a valid output `Blob`:
     ```json
     {
       "type": "NETRONOMIC_COMMIT_EXECUTION",
       "requestId": "uuid-v4",
       "executionId": "exec_abc123",
       "toolId": "image-resizer",
       "status": "success",
       "metadata": {
         "outputWidth": 1280,
         "outputHeight": 720,
         "format": "webp"
       }
     }
     ```
     The Tool Store backend (`POST /api/tools/image-resizer/commit`) atomically deducts the configured token(s) in Firestore/DB and responds with `NETRONOMIC_COMMIT_RESULT` containing the updated `tokenBalance`.

   - **If processing fails**:
     ```json
     {
       "type": "NETRONOMIC_ABORT_EXECUTION",
       "requestId": "uuid-v4",
       "executionId": "exec_abc123",
       "toolId": "image-resizer",
       "status": "failed",
       "reason": "Canvas processing failed"
     }
     ```
     No token is deducted.

---

## 4. Required Backend API Endpoints (Netronomic Host)

Implement these authenticated endpoints on your Netronomic Tool Store backend (verifying the user's Firebase ID token on every request):

| Endpoint | Responsibility |
| --- | --- |
| `POST /api/tools/image-resizer/authorize` | Verify Firebase UID, load admin-configured `tokenRequired` & `usesPerToken`, verify balance >= required cost, create pending `executionId`. |
| `POST /api/tools/image-resizer/commit` | Verify `executionId` belongs to `uid` and is pending; atomically deduct tokens in a database transaction; return updated `tokenBalance`. |
| `POST /api/tools/image-resizer/abort` | Mark pending `executionId` as aborted with zero token deduction. |
