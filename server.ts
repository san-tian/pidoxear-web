import { execFileSync, spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { closeSync, createReadStream, mkdirSync, openSync, readFileSync, statSync } from "node:fs";
import { access, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, extname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type AgentSessionEvent,
	type CreateAgentSessionRuntimeFactory,
	type ExtensionUIContext,
	createAgentSessionFromServices,
	createAgentSessionRuntime,
	createAgentSessionServices,
	getAgentDir,
	SessionManager,
} from "@mariozechner/pi-coding-agent";

function looksLikePiCliInvocation(args: string[]): boolean {
	return args.includes("--mode") || args.includes("--no-session") || args.includes("-p") || args.includes("--print");
}

function buildForwardedPiEnv(): NodeJS.ProcessEnv {
	const env = { ...process.env };
	for (const key of Object.keys(env)) {
		if (key.startsWith("PI_WEB_")) {
			delete env[key];
		}
	}
	return env;
}

async function maybeForwardToPiCli(): Promise<never | void> {
	const args = process.argv.slice(2);
	if (!looksLikePiCliInvocation(args) || process.env.PI_WEB_ALLOW_CLI_FALLTHROUGH === "1") {
		return;
	}

	const exitCode = await new Promise<number>((resolve) => {
		const child = spawn("pi", args, {
			cwd: process.cwd(),
			env: buildForwardedPiEnv(),
			stdio: "inherit",
			shell: false,
		});

		child.on("close", (code) => resolve(code ?? 1));
		child.on("error", (error) => {
			console.error(`Failed to forward accidental Pi CLI invocation from apps/web/server.ts: ${serializeError(error).message}`);
			resolve(1);
		});
	});

	process.exit(exitCode);
}

await maybeForwardToPiCli();

// Let TUI-only companion extensions opt out when they are loaded into the web host runtime.
process.env.PI_WEB_RUNTIME = process.env.PI_WEB_RUNTIME ?? "1";

const host = process.env.PI_WEB_HOST ?? "0.0.0.0";
const port = Number.parseInt(process.env.PI_WEB_PORT ?? "13782", 10);
const webAuthEnabled = process.env.PI_WEB_AUTH !== "0";
const webAuthUsername = process.env.PI_WEB_USERNAME ?? "ccss";
const webAuthPassword = process.env.PI_WEB_PASSWORD ?? "ez4pex";
const runtimeSidecarMode = process.env.PI_WEB_RUNTIME_SIDECAR === "1";
const runtimeSidecarDisabled = process.env.PI_WEB_DISABLE_SIDECAR === "1";
const runtimeSidecarEnabled = !runtimeSidecarMode && !runtimeSidecarDisabled;
const runtimeSidecarHost = process.env.PI_WEB_RUNTIME_HOST ?? "127.0.0.1";
const runtimeSidecarPort = Number.parseInt(process.env.PI_WEB_RUNTIME_PORT ?? String(port + 1), 10);
const runtimeSidecarLog =
	process.env.PI_WEB_RUNTIME_LOG ?? join(homedir(), ".local", "share", "pi-web", `runtime-sidecar-${runtimeSidecarPort}.log`);
const currentFile = fileURLToPath(import.meta.url);
const appDir = dirname(currentFile);
const repoRoot = resolve(appDir);
const serverSourceMtimeMs = statSync(currentFile).mtimeMs;
const bootedAt = Date.now();
const initialCwd = resolve(getInitialCwdArg(process.argv.slice(2)) ?? repoRoot);
const agentDir = getAgentDir();
const publicDir = join(appDir, "public");
const filePreviewLimit = 48_000;
const editableFileLimit = 512_000;
const diffPreviewLimit = 64_000;
const directorySearchRoots = [repoRoot, dirname(initialCwd), homedir()];
const directorySearchDepth = 4;
const directorySearchLimit = 40;
const fileSearchLimit = 80;
const ignoredWorkspaceEntries = new Set([".git", "node_modules"]);

function getInitialCwdArg(args: string[]): string | undefined {
	if (process.env.PI_WEB_CWD) {
		return process.env.PI_WEB_CWD;
	}

	for (const arg of args) {
		if (!arg.startsWith("-") && isExistingDirectory(arg)) {
			return arg;
		}
	}

	return undefined;
}

function isExistingDirectory(inputPath: string): boolean {
	try {
		return statSync(resolve(inputPath)).isDirectory();
	} catch {
		return false;
	}
}

function isWebAuthRequired(): boolean {
	return webAuthEnabled && webAuthPassword.length > 0 && !runtimeSidecarMode;
}

const webAuthCookieName = "pi_web_auth";
const webAuthCookieValue = createHash("sha256").update(`${webAuthUsername}\0${webAuthPassword}`).digest("hex");

function constantTimeEqual(left: string, right: string): boolean {
	const leftBuffer = Buffer.from(left, "utf8");
	const rightBuffer = Buffer.from(right, "utf8");
	if (leftBuffer.length !== rightBuffer.length) {
		return false;
	}
	return timingSafeEqual(leftBuffer, rightBuffer);
}

function parseCookieHeader(header: string | undefined): Map<string, string> {
	const cookies = new Map<string, string>();
	if (!header) return cookies;
	for (const part of header.split(";")) {
		const [rawName, ...rawValue] = part.trim().split("=");
		if (!rawName || rawValue.length === 0) continue;
		cookies.set(rawName, rawValue.join("="));
	}
	return cookies;
}

type WebAuthState = {
	valid: boolean;
	viaBasic: boolean;
};

function getWebAuthState(request: IncomingMessage): WebAuthState {
	if (!isWebAuthRequired()) {
		return { valid: true, viaBasic: false };
	}
	const cookies = parseCookieHeader(request.headers.cookie);
	const cookieToken = cookies.get(webAuthCookieName);
	if (cookieToken && constantTimeEqual(cookieToken, webAuthCookieValue)) {
		return { valid: true, viaBasic: false };
	}
	const header = request.headers.authorization;
	if (!header?.startsWith("Basic ")) {
		return { valid: false, viaBasic: false };
	}
	let decoded = "";
	try {
		decoded = Buffer.from(header.slice("Basic ".length), "base64").toString("utf8");
	} catch {
		return { valid: false, viaBasic: false };
	}
	const separator = decoded.indexOf(":");
	if (separator < 0) {
		return { valid: false, viaBasic: false };
	}
	const username = decoded.slice(0, separator);
	const password = decoded.slice(separator + 1);
	const valid = constantTimeEqual(username, webAuthUsername) && constantTimeEqual(password, webAuthPassword);
	return { valid, viaBasic: valid };
}

function attachWebAuthCookie(response: ServerResponse): void {
	if (!isWebAuthRequired() || response.headersSent) return;
	response.setHeader("set-cookie", `${webAuthCookieName}=${webAuthCookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
}

function sendAuthChallenge(response: ServerResponse): void {
	response.writeHead(401, {
		"www-authenticate": 'Basic realm="Pi Web", charset="UTF-8"',
		"content-type": "text/plain; charset=utf-8",
		"cache-control": "no-store",
	});
	response.end("Authentication required");
}

const workspaceMimeTypes: Record<string, string> = {
	".aac": "audio/aac",
	".avif": "image/avif",
	".css": "text/css; charset=utf-8",
	".csv": "text/csv; charset=utf-8",
	".gif": "image/gif",
	".htm": "text/html; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".m4a": "audio/mp4",
	".md": "text/markdown; charset=utf-8",
	".mov": "video/quicktime",
	".mp3": "audio/mpeg",
	".mp4": "video/mp4",
	".mjs": "text/javascript; charset=utf-8",
	".pdf": "application/pdf",
	".png": "image/png",
	".svg": "image/svg+xml",
	".ts": "text/plain; charset=utf-8",
	".tsx": "text/plain; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".wav": "audio/wav",
	".webm": "video/webm",
	".webp": "image/webp",
	".xml": "application/xml; charset=utf-8",
	".yaml": "text/yaml; charset=utf-8",
	".yml": "text/yaml; charset=utf-8",
};

type WorkspaceChange = {
	file: string;
	status: string;
	additions: number;
	deletions: number;
	diff: string;
	truncated?: boolean;
};

type WorkspaceTreeEntry = {
	name: string;
	path: string;
	kind: "file" | "directory";
};

type DirectorySearchResult = {
	path: string;
	runtimeBusy?: boolean;
	runtimeLabel?: string;
	runtimeActive?: boolean;
	runtimeState?: RuntimePhase;
};

type SessionArchiveEntry = {
	archivedAt?: number;
};

type SessionMetadataStore = {
	version: 1;
	sessions: Record<string, SessionArchiveEntry>;
};

type WebRuntime = Awaited<ReturnType<typeof createAgentSessionRuntime>>;
type SessionListEntry = Awaited<ReturnType<typeof SessionManager.listAll>>[number] & {
	archivedAt?: number;
	lastUserMessage?: string;
	runtimeState?: RuntimePhase;
};

type RuntimePhase = "idle" | "running" | "bash" | "compacting" | "retrying" | "stale";

type RuntimeRecord = {
	runtimeId: string;
	runSeq: number;
	runId?: string;
	phase: RuntimePhase;
	lastEventType?: string;
	lastProgressAt: number;
	lastTransitionAt: number;
	lastTerminalAt?: number;
	sessionFileMtimeMs?: number;
	sessionFileSize?: number;
	staleReason?: "no_progress";
	completionSource?: "sdk_terminal" | "sdk_idle" | "reconcile";
};

type RuntimeSessionState = {
	runtimeBusy?: boolean;
	runtimeLabel?: string;
	runtimeActive?: boolean;
	runtimeState?: RuntimePhase;
};

type ExtensionNoticeLevel = "info" | "warning" | "error";

type ExtensionStatusEntry = {
	key: string;
	text: string;
};

type ExtensionNotice = {
	id: string;
	level: ExtensionNoticeLevel;
	message: string;
	timestamp: number;
};

type ExtensionUiState = {
	statuses: Map<string, string>;
	notices: ExtensionNotice[];
	nextNoticeId: number;
};

type ExtensionTraceEntry = {
	id: number;
	timestamp: number;
	event: string;
	runtimeId: string;
	sessionObjectId: string;
	sessionId: string;
	sessionFile?: string;
	runnerId?: string;
	runnerRefId?: string;
	runnerMatchesRef: boolean;
	runnerHasUI?: boolean;
	runnerRefHasUI?: boolean;
	hasBoundUiContext: boolean;
	cwd: string;
	details?: Record<string, unknown>;
};

const sessionCatalogTtlMs = 15_000;
const extensionTraceEnabled = process.env.PI_WEB_EXTENSION_TRACE === "1";
const extensionTraceLogToStderr = process.env.PI_WEB_EXTENSION_TRACE_STDERR === "1";
const extensionTraceLimit = 80;
const detachedRuntimeStaleMs = Number.parseInt(process.env.PI_WEB_DETACHED_RUNTIME_STALE_MS ?? "45000", 10);
const detachedRuntimeCompletionRepairMs = Number.parseInt(process.env.PI_WEB_DETACHED_RUNTIME_REPAIR_MS ?? "90000", 10);
const runtimeReconcileIntervalMs = Number.parseInt(process.env.PI_WEB_RUNTIME_RECONCILE_INTERVAL_MS ?? "5000", 10);

const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd, sessionManager, sessionStartEvent }) => {
	const services = await createAgentSessionServices({ cwd, agentDir });
	return {
		...(await createAgentSessionFromServices({
			services,
			sessionManager,
			sessionStartEvent,
		})),
		services,
		diagnostics: services.diagnostics,
	};
};

let currentCwd = initialCwd;
let runtime: WebRuntime;
const detachedRuntimes = new Map<string, { runtime: WebRuntime; unsubscribe?: () => void; parkedAt: number }>();
let pendingSwitchState: ReturnType<typeof buildPartialStateSnapshot> | null = null;
let pendingSwitchPromise: Promise<void> | null = null;
let cachedSessionCatalog: SessionListEntry[] = [];
let cachedSessionCatalogAt = 0;
let sessionCatalogRefreshPromise: Promise<SessionListEntry[]> | null = null;
const extensionUiStates = new WeakMap<WebRuntime, ExtensionUiState>();
const runtimeRecords = new WeakMap<WebRuntime, RuntimeRecord>();
const debugObjectIds = new WeakMap<object, string>();
const tracedAgents = new WeakSet<object>();
const extensionTraceEntries: ExtensionTraceEntry[] = [];
let nextDebugObjectId = 1;
let nextExtensionTraceId = 1;

const sseClients = new Set<ServerResponse>();
let unsubscribeFromSession: (() => void) | undefined;
let server: ReturnType<typeof createServer> | undefined;
let sidecarEnsurePromise: Promise<void> | null = null;
let cachedSidecarHealth: RuntimeSidecarHealth | null = null;
let cachedSidecarHealthAt = 0;
let runtimeReconcileTimer: ReturnType<typeof setInterval> | undefined;

if (runtimeSidecarEnabled && runtimeSidecarPort === port && runtimeSidecarHost === host) {
	throw new Error("PI web runtime sidecar port must differ from the public web port");
}

type RuntimeSidecarHealth = {
	ok: true;
	role: "runtime-sidecar";
	pid: number;
	cwd: string;
	sessionFile: string | null;
	bootedAt: number;
	sourceMtimeMs: number;
	registry?: {
		active: number;
		detached: number;
		busy: number;
		stale: number;
	};
};

function getCurrentSessionPath(targetRuntime = runtime) {
	return targetRuntime.session.sessionFile ? normalizeSessionPath(targetRuntime.session.sessionFile) : "";
}

function getDebugObjectId(value: object | undefined, prefix: string): string | undefined {
	if (!value) {
		return undefined;
	}
	let id = debugObjectIds.get(value);
	if (!id) {
		id = `${prefix}-${nextDebugObjectId++}`;
		debugObjectIds.set(value, id);
	}
	return id;
}

function isBusyPhase(phase: RuntimePhase): boolean {
	return phase === "running" || phase === "bash" || phase === "compacting" || phase === "retrying";
}

function runtimePhaseLabel(phase: RuntimePhase): string {
	switch (phase) {
		case "bash":
			return "Running shell";
		case "compacting":
			return "Compacting";
		case "retrying":
			return "Retrying";
		case "stale":
			return "Stale";
		case "running":
			return "Running";
		default:
			return "Idle";
	}
}

function deriveRuntimePhase(targetRuntime: WebRuntime): RuntimePhase {
	if (targetRuntime.session.isCompacting) return "compacting";
	if (targetRuntime.session.isRetrying) return "retrying";
	if (targetRuntime.session.isStreaming) return targetRuntime.session.isBashRunning ? "bash" : "running";
	if (targetRuntime.session.isBashRunning) return "bash";
	return "idle";
}

function readSessionFileEvidence(sessionPath: string | undefined): { mtimeMs: number; size: number } | null {
	if (!sessionPath) return null;
	try {
		const stats = statSync(sessionPath);
		return { mtimeMs: stats.mtimeMs, size: stats.size };
	} catch {
		return null;
	}
}

function ensureRuntimeRecord(targetRuntime: WebRuntime): RuntimeRecord {
	const existing = runtimeRecords.get(targetRuntime);
	if (existing) {
		return existing;
	}
	const phase = deriveRuntimePhase(targetRuntime);
	const now = Date.now();
	const evidence = readSessionFileEvidence(targetRuntime.session.sessionFile);
	const runtimeId = getDebugObjectId(targetRuntime, "runtime") ?? `runtime-${nextDebugObjectId++}`;
	const record: RuntimeRecord = {
		runtimeId,
		runSeq: isBusyPhase(phase) ? 1 : 0,
		runId: isBusyPhase(phase) ? `${runtimeId}:run-1` : undefined,
		phase,
		lastProgressAt: now,
		lastTransitionAt: now,
		sessionFileMtimeMs: evidence?.mtimeMs,
		sessionFileSize: evidence?.size,
	};
	runtimeRecords.set(targetRuntime, record);
	return record;
}

function startRuntimeRun(record: RuntimeRecord, phase: Exclude<RuntimePhase, "idle" | "stale">, now: number): void {
	record.runSeq += 1;
	record.runId = `${record.runtimeId}:run-${record.runSeq}`;
	record.phase = phase;
	record.lastTransitionAt = now;
	record.lastProgressAt = now;
	record.lastEventType = "run_start";
	record.lastTerminalAt = undefined;
	record.staleReason = undefined;
	record.completionSource = undefined;
}

function updateRuntimeEvidence(targetRuntime: WebRuntime, record = ensureRuntimeRecord(targetRuntime)): boolean {
	const evidence = readSessionFileEvidence(targetRuntime.session.sessionFile);
	if (!evidence) return false;
	const changed = record.sessionFileMtimeMs !== evidence.mtimeMs || record.sessionFileSize !== evidence.size;
	record.sessionFileMtimeMs = evidence.mtimeMs;
	record.sessionFileSize = evidence.size;
	return changed;
}

function noteRuntimeProgress(targetRuntime: WebRuntime, eventType: string, phaseOverride?: RuntimePhase): void {
	const record = ensureRuntimeRecord(targetRuntime);
	const now = Date.now();
	const nextPhase = phaseOverride ?? deriveRuntimePhase(targetRuntime);
	const fileChanged = updateRuntimeEvidence(targetRuntime, record);
	if (isBusyPhase(nextPhase)) {
		if (!record.runId || !isBusyPhase(record.phase)) {
			startRuntimeRun(record, nextPhase, now);
		} else if (record.phase !== nextPhase) {
			record.phase = nextPhase;
			record.lastTransitionAt = now;
			record.staleReason = undefined;
		}
	} else if (nextPhase === "idle" && isBusyPhase(record.phase)) {
		record.phase = "idle";
		record.lastTransitionAt = now;
		record.lastTerminalAt = now;
		record.completionSource = "sdk_idle";
		record.runId = undefined;
		record.staleReason = undefined;
	}
	record.lastEventType = eventType;
	if (fileChanged || eventType !== "runtime_snapshot") {
		record.lastProgressAt = now;
	}
	if (record.phase === "stale" && fileChanged) {
		record.phase = isBusyPhase(nextPhase) ? nextPhase : "idle";
		record.lastTransitionAt = now;
		record.staleReason = undefined;
		if (!isBusyPhase(nextPhase)) {
			record.lastTerminalAt = now;
			record.completionSource = "reconcile";
			record.runId = undefined;
		}
	}
}

function markRuntimeTerminal(
	targetRuntime: WebRuntime,
	eventType: string,
	source: RuntimeRecord["completionSource"] = "sdk_terminal",
): void {
	const record = ensureRuntimeRecord(targetRuntime);
	const now = Date.now();
	updateRuntimeEvidence(targetRuntime, record);
	record.phase = "idle";
	record.lastEventType = eventType;
	record.lastProgressAt = now;
	record.lastTransitionAt = now;
	record.lastTerminalAt = now;
	record.completionSource = source;
	record.staleReason = undefined;
	record.runId = undefined;
}

function runtimeViewState(targetRuntime: WebRuntime, active: boolean): RuntimeSessionState {
	const record = ensureRuntimeRecord(targetRuntime);
	const phase = record.phase;
	return {
		runtimeBusy: isBusyPhase(phase) || undefined,
		runtimeLabel: phase !== "idle" ? runtimePhaseLabel(phase) : undefined,
		runtimeActive: active || undefined,
		runtimeState: phase,
	};
}

function collectRuntimeRegistrySummary() {
	let active = 0;
	let detached = 0;
	let busy = 0;
	let stale = 0;
	const apply = (targetRuntime: WebRuntime, isActive: boolean) => {
		const record = ensureRuntimeRecord(targetRuntime);
		if (isActive) active += 1;
		else detached += 1;
		if (isBusyPhase(record.phase)) busy += 1;
		if (record.phase === "stale") stale += 1;
	};
	apply(runtime, true);
	for (const detachedRuntime of detachedRuntimes.values()) {
		apply(detachedRuntime.runtime, false);
	}
	return { active, detached, busy, stale };
}

function getRuntimeDebugSnapshot() {
	const now = Date.now();
	const entries = [
		{
			attachment: "active" as const,
			cwd: runtime.cwd,
			sessionPath: getCurrentSessionPath(runtime) || runtime.session.sessionFile || null,
			record: ensureRuntimeRecord(runtime),
		},
		...[...detachedRuntimes.values()].map((detached) => ({
			attachment: "detached" as const,
			cwd: detached.runtime.cwd,
			sessionPath: getCurrentSessionPath(detached.runtime) || detached.runtime.session.sessionFile || null,
			record: ensureRuntimeRecord(detached.runtime),
		})),
	];
	return entries
		.map((entry) => ({
			runtimeId: entry.record.runtimeId,
			runId: entry.record.runId,
			runSeq: entry.record.runSeq,
			attachment: entry.attachment,
			cwd: entry.cwd,
			sessionPath: entry.sessionPath,
			phase: entry.record.phase,
			lastEventType: entry.record.lastEventType,
			lastProgressAt: entry.record.lastProgressAt,
			lastProgressAgeMs: Math.max(0, now - entry.record.lastProgressAt),
			lastTransitionAt: entry.record.lastTransitionAt,
			lastTerminalAt: entry.record.lastTerminalAt,
			sessionFileMtimeMs: entry.record.sessionFileMtimeMs,
			sessionFileSize: entry.record.sessionFileSize,
			staleReason: entry.record.staleReason,
			completionSource: entry.record.completionSource,
		}))
		.sort((left, right) => {
			const attachmentCompare = left.attachment.localeCompare(right.attachment);
			if (attachmentCompare !== 0) return attachmentCompare;
			return (right.lastProgressAt ?? 0) - (left.lastProgressAt ?? 0);
		});
}

function reconcileRuntimeRecord(targetRuntime: WebRuntime, active: boolean): boolean {
	const record = ensureRuntimeRecord(targetRuntime);
	const previousPhase = record.phase;
	const now = Date.now();
	const sdkPhase = deriveRuntimePhase(targetRuntime);
	const fileChanged = updateRuntimeEvidence(targetRuntime, record);
	if (fileChanged) {
		record.lastProgressAt = now;
	}

	if (sdkPhase === "idle") {
		if (record.phase !== "idle") {
			markRuntimeTerminal(targetRuntime, "reconcile_idle", record.phase === "stale" ? "reconcile" : "sdk_idle");
		}
		return previousPhase !== record.phase;
	}

	if (!record.runId) {
		startRuntimeRun(record, sdkPhase, now);
		record.lastEventType = "reconcile_resume";
		return previousPhase !== record.phase;
	}

	if (record.phase === "stale" && fileChanged) {
		record.phase = sdkPhase;
		record.lastTransitionAt = now;
		record.lastEventType = "reconcile_progress";
		record.staleReason = undefined;
		record.completionSource = undefined;
		return previousPhase !== record.phase;
	}

	if (record.phase !== "stale" && record.phase !== sdkPhase) {
		record.phase = sdkPhase;
		record.lastTransitionAt = now;
		record.lastEventType = "reconcile_phase";
		record.staleReason = undefined;
	}

	if (!active) {
		const idleForMs = now - Math.max(record.lastProgressAt, record.lastTransitionAt);
		if (record.phase !== "stale" && idleForMs >= detachedRuntimeStaleMs) {
			record.phase = "stale";
			record.lastTransitionAt = now;
			record.lastEventType = "reconcile_stale";
			record.staleReason = "no_progress";
			return previousPhase !== record.phase;
		}
		if (record.phase === "stale" && idleForMs >= detachedRuntimeCompletionRepairMs) {
			markRuntimeTerminal(targetRuntime, "reconcile_terminal", "reconcile");
			return previousPhase !== record.phase;
		}
	}

	return previousPhase !== record.phase;
}

function reconcileRuntimeRegistry(): { changed: boolean; activeChanged: boolean } {
	let changed = false;
	let activeChanged = false;
	if (reconcileRuntimeRecord(runtime, true)) {
		changed = true;
		activeChanged = true;
	}
	for (const detachedRuntime of detachedRuntimes.values()) {
		if (reconcileRuntimeRecord(detachedRuntime.runtime, false)) {
			changed = true;
		}
	}
	return { changed, activeChanged };
}

function startRuntimeReconcileLoop(): void {
	if (runtimeReconcileTimer) return;
	runtimeReconcileTimer = setInterval(() => {
		const result = reconcileRuntimeRegistry();
		if (!result.changed) return;
		scheduleSessionBroadcast({ delayMs: 0 });
		if (result.activeChanged) {
			broadcastState({ full: false });
		}
	}, runtimeReconcileIntervalMs);
}

function stopRuntimeReconcileLoop(): void {
	if (!runtimeReconcileTimer) return;
	clearInterval(runtimeReconcileTimer);
	runtimeReconcileTimer = undefined;
}

function readRunnerHasUI(value: unknown): boolean | undefined {
	if (!value || typeof value !== "object") {
		return undefined;
	}
	const candidate = value as { hasUI?: () => boolean };
	if (typeof candidate.hasUI !== "function") {
		return undefined;
	}
	try {
		return Boolean(candidate.hasUI());
	} catch {
		return undefined;
	}
}

function extractTracePrompt(messages: unknown[]): string | undefined {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (!message || typeof message !== "object") {
			continue;
		}
		const role = "role" in message ? message.role : undefined;
		if (role !== "user") {
			continue;
		}
		const content = "content" in message ? message.content : undefined;
		if (typeof content === "string") {
			const text = content.trim();
			return text ? text.slice(0, 240) : undefined;
		}
		if (!Array.isArray(content)) {
			continue;
		}
		const text = content
			.map((part) => {
				if (!part || typeof part !== "object") {
					return "";
				}
				return typeof part.text === "string" ? part.text : "";
			})
			.filter(Boolean)
			.join("\n")
			.trim();
		if (text) {
			return text.slice(0, 240);
		}
	}
	return undefined;
}

function captureExtensionTraceState(targetRuntime: WebRuntime) {
	const session = targetRuntime.session as WebRuntime["session"] & {
		_extensionRunnerRef?: { current?: object };
		_extensionUIContext?: unknown;
	};
	const runner = targetRuntime.session.extensionRunner;
	const runnerRef = session._extensionRunnerRef?.current;
	return {
		runtimeId: getDebugObjectId(targetRuntime, "runtime") ?? "runtime-unknown",
		sessionObjectId: getDebugObjectId(targetRuntime.session, "session") ?? "session-unknown",
		sessionId: targetRuntime.session.sessionId,
		sessionFile: targetRuntime.session.sessionFile,
		runnerId: getDebugObjectId(runner, "runner"),
		runnerRefId: getDebugObjectId(runnerRef, "runner"),
		runnerMatchesRef: !!runner && runner === runnerRef,
		runnerHasUI: readRunnerHasUI(runner),
		runnerRefHasUI: readRunnerHasUI(runnerRef),
		hasBoundUiContext: Boolean(session._extensionUIContext),
		cwd: targetRuntime.cwd,
	};
}

function recordExtensionTrace(targetRuntime: WebRuntime, event: string, details?: Record<string, unknown>): void {
	if (!extensionTraceEnabled) {
		return;
	}
	const snapshot = captureExtensionTraceState(targetRuntime);
	const entry = {
		id: nextExtensionTraceId++,
		timestamp: Date.now(),
		event,
		...snapshot,
		details,
	} satisfies ExtensionTraceEntry;
	extensionTraceEntries.unshift(entry);
	if (extensionTraceEntries.length > extensionTraceLimit) {
		extensionTraceEntries.length = extensionTraceLimit;
	}
	if (extensionTraceLogToStderr) {
		console.error(`[pi-web trace] ${event} ${JSON.stringify({
			runtimeId: entry.runtimeId,
			sessionObjectId: entry.sessionObjectId,
			sessionId: entry.sessionId,
			sessionFile: entry.sessionFile,
			runnerId: entry.runnerId,
			runnerRefId: entry.runnerRefId,
			runnerMatchesRef: entry.runnerMatchesRef,
			runnerHasUI: entry.runnerHasUI,
			runnerRefHasUI: entry.runnerRefHasUI,
			hasBoundUiContext: entry.hasBoundUiContext,
			details: entry.details,
		})}`);
	}
}

function installRuntimeTraceHooks(targetRuntime: WebRuntime): void {
	if (!extensionTraceEnabled) {
		return;
	}
	const agent = targetRuntime.session.agent as {
		transformContext?: (messages: unknown[]) => Promise<unknown>;
		onPayload?: (payload: unknown, model: unknown) => Promise<unknown>;
	};
	if (tracedAgents.has(agent)) {
		return;
	}
	tracedAgents.add(agent);

	if (typeof agent.transformContext === "function") {
		const originalTransformContext = agent.transformContext.bind(agent);
		agent.transformContext = async (messages: unknown[]) => {
			const prompt = Array.isArray(messages) ? extractTracePrompt(messages) : undefined;
			recordExtensionTrace(targetRuntime, "transform_context:before", {
				messageCount: Array.isArray(messages) ? messages.length : undefined,
				prompt,
			});
			try {
				const result = await originalTransformContext(messages);
				recordExtensionTrace(targetRuntime, "transform_context:after", {
					messageCount: Array.isArray(messages) ? messages.length : undefined,
					resultCount: Array.isArray(result) ? result.length : undefined,
					prompt,
				});
				return result;
			} catch (error) {
				recordExtensionTrace(targetRuntime, "transform_context:error", {
					message: serializeError(error).message,
					prompt,
				});
				throw error;
			}
		};
	}

	if (typeof agent.onPayload === "function") {
		const originalOnPayload = agent.onPayload.bind(agent);
		agent.onPayload = async (payload: unknown, model: unknown) => {
			recordExtensionTrace(targetRuntime, "provider_payload:before", {
				model: stringifyErrorField(model),
			});
			try {
				const result = await originalOnPayload(payload, model);
				recordExtensionTrace(targetRuntime, "provider_payload:after");
				return result;
			} catch (error) {
				recordExtensionTrace(targetRuntime, "provider_payload:error", {
					message: serializeError(error).message,
				});
				throw error;
			}
		};
	}

	recordExtensionTrace(targetRuntime, "runtime_trace_hooks:installed");
}

function getExtensionTraceSnapshot() {
	return extensionTraceEntries.map((entry) => ({ ...entry }));
}

function stringifyErrorField(value: unknown): string {
	if (value == null) return "";
	if (typeof value === "string") return value.trim();
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	try {
		return JSON.stringify(value, null, 2).trim();
	} catch {
		return String(value).trim();
	}
}

function collectErrorDetails(error: unknown, seen = new Set<unknown>()): string[] {
	if (error == null || seen.has(error)) return [];
	if (typeof error === "object") seen.add(error);

	const details: string[] = [];
	if (error instanceof Error) {
		const title = error.name && error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
		if (title.trim()) details.push(title.trim());
		const withFields = error as Error & {
			code?: unknown;
			status?: unknown;
			statusCode?: unknown;
			type?: unknown;
			provider?: unknown;
			model?: unknown;
			modelId?: unknown;
			body?: unknown;
			data?: unknown;
			response?: { status?: unknown; statusText?: unknown; data?: unknown; body?: unknown };
			cause?: unknown;
			errors?: unknown;
		};
		for (const [label, value] of [
			["Code", withFields.code],
			["Status", withFields.statusCode ?? withFields.status],
			["Type", withFields.type],
			["Provider", withFields.provider],
			["Model", withFields.modelId ?? withFields.model],
		] as const) {
			const text = stringifyErrorField(value);
			if (text) details.push(`${label}: ${text}`);
		}
		if (withFields.response) {
			const responseStatus = stringifyErrorField(withFields.response.status);
			const responseStatusText = stringifyErrorField(withFields.response.statusText);
			if (responseStatus || responseStatusText) {
				details.push(`Response: ${[responseStatus, responseStatusText].filter(Boolean).join(" ")}`);
			}
			const responseBody = stringifyErrorField(withFields.response.data ?? withFields.response.body);
			if (responseBody) details.push(`Response body: ${responseBody}`);
		}
		const body = stringifyErrorField(withFields.body ?? withFields.data);
		if (body) details.push(`Details: ${body}`);
		if (Array.isArray(withFields.errors)) {
			for (const item of withFields.errors) {
				for (const nested of collectErrorDetails(item, seen)) {
					details.push(`Cause: ${nested}`);
				}
			}
		}
		for (const nested of collectErrorDetails(withFields.cause, seen)) {
			details.push(`Cause: ${nested}`);
		}
		return [...new Set(details.filter(Boolean))];
	}

	const text = stringifyErrorField(error);
	return text ? [text] : [];
}

function serializeError(error: unknown): { message: string } {
	const parts = collectErrorDetails(error);
	if (parts.length > 0) {
		return { message: parts.join("\n") };
	}
	return { message: "Unknown error" };
}

function normalizeSessionPath(sessionPath: string): string {
	return resolve(sessionPath);
}

function getSessionMetadataPath(sessionDir: string): string {
	return join(sessionDir, ".pi-web-session-meta.json");
}

async function readSessionMetadata(sessionDir: string): Promise<SessionMetadataStore> {
	try {
		const raw = await readFile(getSessionMetadataPath(sessionDir), "utf8");
		const parsed = JSON.parse(raw);
		const inputSessions =
			typeof parsed === "object" && parsed !== null && "sessions" in parsed && typeof parsed.sessions === "object" && parsed.sessions !== null
				? parsed.sessions
				: {};
		const sessions: Record<string, SessionArchiveEntry> = {};
		for (const [sessionPath, value] of Object.entries(inputSessions)) {
			if (!value || typeof value !== "object") continue;
			const archivedAt = "archivedAt" in value && typeof value.archivedAt === "number" ? value.archivedAt : undefined;
			if (archivedAt) {
				sessions[normalizeSessionPath(sessionPath)] = { archivedAt };
			}
		}
		return { version: 1, sessions };
	} catch {
		return { version: 1, sessions: {} };
	}
}

async function writeSessionMetadata(sessionDir: string, metadata: SessionMetadataStore): Promise<void> {
	await writeFile(getSessionMetadataPath(sessionDir), `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
}

async function setSessionArchived(sessionPath: string, archived: boolean): Promise<void> {
	const normalizedPath = normalizeSessionPath(sessionPath);
	const sessionDir = dirname(normalizedPath);
	const metadata = await readSessionMetadata(sessionDir);
	if (archived) {
		metadata.sessions[normalizedPath] = { archivedAt: Date.now() };
	} else {
		delete metadata.sessions[normalizedPath];
	}
	await writeSessionMetadata(sessionDir, metadata);
}

async function setSessionsArchived(sessionPaths: string[], archived: boolean): Promise<void> {
	const grouped = new Map<string, string[]>();
	for (const sessionPath of sessionPaths) {
		const normalizedPath = normalizeSessionPath(sessionPath);
		const sessionDir = dirname(normalizedPath);
		const items = grouped.get(sessionDir) ?? [];
		items.push(normalizedPath);
		grouped.set(sessionDir, items);
	}

	await Promise.all(
		[...grouped.entries()].map(async ([sessionDir, paths]) => {
			const metadata = await readSessionMetadata(sessionDir);
			for (const sessionPath of paths) {
				if (archived) {
					metadata.sessions[sessionPath] = { archivedAt: Date.now() };
				} else {
					delete metadata.sessions[sessionPath];
				}
			}
			await writeSessionMetadata(sessionDir, metadata);
		}),
	);
}

function writeSse(response: ServerResponse, payload: unknown): void {
	response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function getWorkspaceMimeType(path: string): string {
	return workspaceMimeTypes[extname(path).toLowerCase()] ?? "application/octet-stream";
}

function isTextMimeType(mimeType: string): boolean {
	return (
		mimeType.startsWith("text/") ||
		mimeType.includes("json") ||
		mimeType.includes("javascript") ||
		mimeType.includes("xml") ||
		mimeType.includes("yaml")
	);
}

function isBinaryBuffer(buffer: Buffer): boolean {
	if (buffer.includes(0)) return true;
	const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
	let suspicious = 0;
	for (const byte of sample) {
		if (byte === 9 || byte === 10 || byte === 13) continue;
		if (byte >= 32 && byte <= 126) continue;
		suspicious += 1;
	}
	return sample.length > 0 && suspicious / sample.length > 0.3;
}

function broadcast(payload: unknown): void {
	for (const client of sseClients) {
		writeSse(client, payload);
	}
}

function getExtensionUiState(targetRuntime: WebRuntime): ExtensionUiState {
	let state = extensionUiStates.get(targetRuntime);
	if (!state) {
		state = {
			statuses: new Map<string, string>(),
			notices: [],
			nextNoticeId: 1,
		};
		extensionUiStates.set(targetRuntime, state);
	}
	return state;
}

function buildExtensionUiSnapshot(targetRuntime: WebRuntime) {
	const state = getExtensionUiState(targetRuntime);
	return {
		extensionStatuses: [...state.statuses.entries()].map(([key, text]) => ({ key, text } satisfies ExtensionStatusEntry)),
		extensionNotices: state.notices,
	};
}

function broadcastActiveRuntimeState(targetRuntime: WebRuntime): void {
	if (targetRuntime === runtime) {
		broadcastState({ full: false });
	}
}

function setExtensionStatus(targetRuntime: WebRuntime, key: string, text: string | undefined): void {
	const normalizedKey = String(key || "").trim();
	if (!normalizedKey) {
		return;
	}
	const state = getExtensionUiState(targetRuntime);
	const normalizedText = typeof text === "string" ? text.trim() : "";
	if (normalizedText) {
		state.statuses.set(normalizedKey, normalizedText);
	} else {
		state.statuses.delete(normalizedKey);
	}
	recordExtensionTrace(targetRuntime, "ui_status", {
		key: normalizedKey,
		text: normalizedText || undefined,
	});
	broadcastActiveRuntimeState(targetRuntime);
}

function pushExtensionNotice(targetRuntime: WebRuntime, message: string, level: ExtensionNoticeLevel = "info"): void {
	const normalizedMessage = String(message || "").trim();
	if (!normalizedMessage) {
		return;
	}
	const state = getExtensionUiState(targetRuntime);
	const timestamp = Date.now();
	const latest = state.notices[0];
	if (latest && latest.level === level && latest.message === normalizedMessage && timestamp - latest.timestamp < 1500) {
		return;
	}
	const notice = {
		id: `extension-ui-${state.nextNoticeId++}`,
		level,
		message: normalizedMessage,
		timestamp,
	} satisfies ExtensionNotice;
	state.notices = [notice, ...state.notices].slice(0, 8);
	recordExtensionTrace(targetRuntime, "ui_notice", {
		level,
		message: normalizedMessage,
	});
	if (targetRuntime === runtime) {
		broadcast({ type: "extension_ui_notice", notice });
		broadcastState({ full: false });
	}
}

function createThemeStub(): ExtensionUIContext["theme"] {
	return new Proxy(
		{},
		{
			get: () => (...args: unknown[]) => String(args.at(-1) ?? ""),
		},
	) as ExtensionUIContext["theme"];
}

function createWebExtensionUiContext(targetRuntime: WebRuntime): ExtensionUIContext {
	const theme = createThemeStub();
	return {
		select: async () => undefined,
		confirm: async () => false,
		input: async () => undefined,
		notify: (message, type) => {
			pushExtensionNotice(targetRuntime, message, type ?? "info");
		},
		onTerminalInput: () => () => {},
		setStatus: (key, text) => {
			setExtensionStatus(targetRuntime, key, text);
		},
		setWorkingMessage: () => {},
		setHiddenThinkingLabel: () => {},
		setWidget: () => {},
		setFooter: () => {},
		setHeader: () => {},
		setTitle: () => {},
		custom: async () => undefined,
		pasteToEditor: () => {},
		setEditorText: () => {},
		getEditorText: () => "",
		editor: async () => undefined,
		setEditorComponent: () => {},
		get theme() {
			return theme;
		},
		getAllThemes: () => [],
		getTheme: () => undefined,
		setTheme: () => ({ success: false, error: "UI theming is not available in Pi Web" }),
		getToolsExpanded: () => false,
		setToolsExpanded: () => {},
	};
}

function buildRuntimeStateSnapshot(
	targetRuntime = runtime,
	options?: {
		includeMessages?: boolean;
		includeCatalogs?: boolean;
		loadingSession?: boolean;
	},
) {
	const session = targetRuntime.session;
	const snapshot = {
		cwd: targetRuntime.cwd,
		agentDir,
		sessionFile: session.sessionFile,
		sessionId: session.sessionId,
		sessionName: session.sessionName,
		isStreaming: session.isStreaming,
		isCompacting: session.isCompacting,
		isRetrying: session.isRetrying,
		isBashRunning: session.isBashRunning,
		autoCompactionEnabled: session.autoCompactionEnabled,
		autoRetryEnabled: session.autoRetryEnabled,
		steeringMode: session.steeringMode,
		followUpMode: session.followUpMode,
		thinkingLevel: session.thinkingLevel,
		model: session.model ?? null,
		pendingMessages: {
			steering: session.getSteeringMessages(),
			followUp: session.getFollowUpMessages(),
		},
		activeTools: session.getActiveToolNames(),
		contextUsage: session.getContextUsage() ?? null,
		stats: session.getSessionStats(),
		loadingSession: options?.loadingSession === true,
		...buildExtensionUiSnapshot(targetRuntime),
	};

	if (options?.includeMessages !== false) {
		Object.assign(snapshot, {
			messages: session.messages,
		});
	}

	if (options?.includeCatalogs !== false) {
		const resourceLoader = session.resourceLoader;
		const loadedExtensions = resourceLoader.getExtensions().extensions.map((extension) => {
			const extensionName = basename(extension.resolvedPath || extension.path).replace(/\.[^.]+$/, "") || basename(extension.path) || "extension";
			const metaParts = [] as string[];
			if (extension.tools.size > 0) metaParts.push(`${extension.tools.size} tool${extension.tools.size === 1 ? "" : "s"}`);
			if (extension.commands.size > 0) metaParts.push(`${extension.commands.size} command${extension.commands.size === 1 ? "" : "s"}`);
			if (extension.shortcuts.size > 0) metaParts.push(`${extension.shortcuts.size} shortcut${extension.shortcuts.size === 1 ? "" : "s"}`);
			return {
				name: extensionName,
				path: extension.resolvedPath || extension.path,
				source: extension.sourceInfo?.source,
				meta: metaParts.join(" · ") || undefined,
			};
		});
		const loadedSkills = resourceLoader.getSkills().skills.map((skill) => ({
			name: skill.name,
			path: skill.filePath,
			description: skill.description,
			source: skill.sourceInfo?.source,
			meta: skill.disableModelInvocation ? "manual only" : undefined,
		}));
		const loadedPromptTemplates = session.promptTemplates.map((template) => ({
			name: template.name,
			path: template.filePath,
			description: template.description,
			source: template.sourceInfo?.source,
		}));
		const loadedAgentsFiles = resourceLoader.getAgentsFiles().agentsFiles.map((file) => ({
			name: basename(file.path),
			path: file.path,
		}));
		Object.assign(snapshot, {
			availableThinkingLevels: session.getAvailableThinkingLevels(),
			supportsThinking: session.supportsThinking(),
			tools: session.getAllTools(),
			availableModels: session.modelRegistry.getAvailable(),
			resources: {
				extensions: loadedExtensions,
				skills: loadedSkills,
				promptTemplates: loadedPromptTemplates,
				agentsFiles: loadedAgentsFiles,
			},
		});
	}

	return snapshot;
}

function buildStateSnapshot() {
	return buildRuntimeStateSnapshot(runtime);
}

function buildPartialStateSnapshot(targetRuntime = runtime, options?: { loadingSession?: boolean }) {
	return buildRuntimeStateSnapshot(targetRuntime, {
		includeMessages: false,
		includeCatalogs: false,
		loadingSession: options?.loadingSession,
	});
}

function buildLightweightStateSnapshot(targetRuntime = runtime) {
	return buildPartialStateSnapshot(targetRuntime, { loadingSession: true });
}

function buildPendingSwitchState(sessionManager: SessionManager) {
	return {
		...buildPartialStateSnapshot(runtime, { loadingSession: true }),
		cwd: sessionManager.getCwd(),
		sessionFile: normalizeSessionPath(sessionManager.getSessionFile() || ""),
		sessionId: sessionManager.getSessionId(),
		sessionName: sessionManager.getSessionName(),
		isStreaming: false,
		isCompacting: false,
		isRetrying: false,
		isBashRunning: false,
		loadingSession: true,
	};
}

function reportedStateSnapshot() {
	return pendingSwitchState ?? buildStateSnapshot();
}

function isSessionBusy(session: WebRuntime["session"]) {
	return session.isStreaming || session.isCompacting || session.isRetrying || session.isBashRunning;
}

function withRuntimeStates(sessions: SessionListEntry[]) {
	reconcileRuntimeRegistry();
	const runtimeStateByPath = new Map<string, RuntimeSessionState>();
	const activePath = getCurrentSessionPath(runtime);
	if (activePath) {
		runtimeStateByPath.set(activePath, runtimeViewState(runtime, true));
	}
	for (const [sessionPath, detached] of detachedRuntimes) {
		runtimeStateByPath.set(sessionPath, runtimeViewState(detached.runtime, false));
	}
	return sessions
		.map((session) => {
			const normalizedPath = normalizeSessionPath(session.path);
			const runtimeState = runtimeStateByPath.get(normalizedPath);
			return {
				...session,
				runtimeBusy: runtimeState?.runtimeBusy,
				runtimeLabel: runtimeState?.runtimeLabel,
				runtimeActive: runtimeState?.runtimeActive,
				runtimeState: runtimeState?.runtimeState,
			};
		})
		.sort((left, right) => {
			const leftBusy = left.runtimeBusy ? 1 : 0;
			const rightBusy = right.runtimeBusy ? 1 : 0;
			if (leftBusy !== rightBusy) return rightBusy - leftBusy;
			const leftStale = left.runtimeState === "stale" ? 1 : 0;
			const rightStale = right.runtimeState === "stale" ? 1 : 0;
			if (leftStale !== rightStale) return rightStale - leftStale;
			const leftActive = left.runtimeActive ? 1 : 0;
			const rightActive = right.runtimeActive ? 1 : 0;
			if (leftActive !== rightActive) return rightActive - leftActive;
			const leftModified = Number(left.modified) || 0;
			const rightModified = Number(right.modified) || 0;
			if (leftModified !== rightModified) return rightModified - leftModified;
			return left.path.localeCompare(right.path, undefined, { sensitivity: "base" });
		});
}

function extractSessionTextContent(content: unknown) {
	if (typeof content === "string") return content.trim();
	if (!Array.isArray(content)) return "";
	return content
		.filter((block) => block && typeof block === "object" && "type" in block && (block as { type?: string }).type === "text")
		.map((block) => (typeof (block as { text?: unknown }).text === "string" ? (block as { text: string }).text : ""))
		.join(" ")
		.trim();
}

function readSessionEntriesFromFile(sessionPath: string) {
	const raw = readFileSync(sessionPath, "utf8");
	const entries: Array<{ type?: string; message?: { role?: string; content?: unknown } }> = [];
	for (const line of raw.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		entries.push(JSON.parse(trimmed) as { type?: string; message?: { role?: string; content?: unknown } });
	}
	return entries;
}

function readLastUserMessage(sessionPath: string) {
	try {
		const entries = readSessionEntriesFromFile(sessionPath);
		for (let index = entries.length - 1; index >= 0; index -= 1) {
			const entry = entries[index];
			if (entry.type !== "message") continue;
			const message = entry.message as { role?: string; content?: unknown } | undefined;
			if (!message || message.role !== "user") continue;
			const text = extractSessionTextContent(message.content);
			if (text) return text;
		}
	} catch {
		// Ignore malformed session files and fall back to the first-message preview.
	}
	return "";
}

function readLastUserMessageFromMessages(messages: unknown[]) {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index] as { role?: string; content?: unknown } | undefined;
		if (!message || message.role !== "user") continue;
		const text = extractSessionTextContent(message.content);
		if (text) return text;
	}
	return "";
}

function readFirstUserMessageFromMessages(messages: unknown[]) {
	for (const entry of messages) {
		const message = entry as { role?: string; content?: unknown } | undefined;
		if (!message || message.role !== "user") continue;
		const text = extractSessionTextContent(message.content);
		if (text) return text;
	}
	return "";
}

function buildSessionListEntryFromRuntime(targetRuntime: WebRuntime): SessionListEntry | null {
	const sessionPath = targetRuntime.session.sessionFile;
	if (!sessionPath) return null;
	const normalizedPath = normalizeSessionPath(sessionPath);
	const firstMessage = readFirstUserMessageFromMessages(targetRuntime.session.messages);
	const lastUserMessage = readLastUserMessageFromMessages(targetRuntime.session.messages);
	const allMessagesText = targetRuntime.session.messages
		.map((message) => extractSessionTextContent((message as { content?: unknown }).content))
		.filter(Boolean)
		.join(" ");
	const now = new Date();
	return {
		path: normalizedPath,
		id: targetRuntime.session.sessionId,
		cwd: targetRuntime.cwd,
		name: targetRuntime.session.sessionName,
		created: now,
		firstMessage: firstMessage || "(no messages)",
		lastUserMessage: lastUserMessage || firstMessage || undefined,
		modified: now,
		messageCount: targetRuntime.session.messages.length,
		allMessagesText,
		archivedAt: undefined,
	};
}

function upsertCachedSessionEntry(entry: SessionListEntry | null) {
	if (!entry || cachedSessionCatalog.length === 0) return;
	const normalizedTarget = normalizeSessionPath(entry.path);
	const index = cachedSessionCatalog.findIndex((session) => normalizeSessionPath(session.path) === normalizedTarget);
	if (index >= 0) {
		cachedSessionCatalog = cachedSessionCatalog.map((session, sessionIndex) => {
			if (sessionIndex !== index) return session;
			return {
				...session,
				...entry,
				archivedAt: entry.archivedAt ?? session.archivedAt,
			};
		});
	} else {
		cachedSessionCatalog = [entry, ...cachedSessionCatalog];
	}
	touchSessionCatalog();
}

async function refreshSessionCatalog(force = false) {
	if (!force && cachedSessionCatalog.length > 0 && Date.now() - cachedSessionCatalogAt < sessionCatalogTtlMs) {
		return cachedSessionCatalog;
	}
	if (sessionCatalogRefreshPromise) {
		return sessionCatalogRefreshPromise;
	}
		sessionCatalogRefreshPromise = (async () => {
			const sessions = await SessionManager.listAll();
			const sessionDirs = [...new Set(sessions.map((session) => dirname(normalizeSessionPath(session.path))))];
		const metadataBySessionDir = new Map<string, SessionMetadataStore>();
		await Promise.all(
			sessionDirs.map(async (sessionDir) => {
				metadataBySessionDir.set(sessionDir, await readSessionMetadata(sessionDir));
			}),
		);
			cachedSessionCatalog = sessions.map((session) => {
				const normalizedPath = normalizeSessionPath(session.path);
				const sessionDir = dirname(normalizedPath);
				const metadata = metadataBySessionDir.get(sessionDir);
				const lastUserMessage = readLastUserMessage(normalizedPath);
				return {
					...session,
					lastUserMessage: lastUserMessage || session.firstMessage,
					archivedAt: metadata?.sessions[normalizedPath]?.archivedAt,
				} satisfies SessionListEntry;
			});
		cachedSessionCatalogAt = Date.now();
		return cachedSessionCatalog;
	})().finally(() => {
		sessionCatalogRefreshPromise = null;
	});
	return sessionCatalogRefreshPromise;
}

async function ensureSessionCatalogLoaded() {
	if (cachedSessionCatalog.length > 0) {
		return cachedSessionCatalog;
	}
	return refreshSessionCatalog();
}

function touchSessionCatalog() {
	cachedSessionCatalogAt = Date.now();
}

async function updateCachedSessionArchiveState(sessionPaths: string[], archived: boolean) {
	const catalog = await ensureSessionCatalogLoaded();
	const pathSet = new Set(sessionPaths.map((sessionPath) => normalizeSessionPath(sessionPath)));
	const archivedAt = archived ? Date.now() : undefined;
	let changed = false;
	cachedSessionCatalog = catalog.map((session) => {
		const normalizedPath = normalizeSessionPath(session.path);
		if (!pathSet.has(normalizedPath)) {
			return session;
		}
		if (session.archivedAt === archivedAt) {
			return session;
		}
		changed = true;
		return {
			...session,
			archivedAt,
		};
	});
	if (changed) {
		touchSessionCatalog();
	}
}

async function updateCachedSessionName(sessionPath: string, name: string) {
	const catalog = await ensureSessionCatalogLoaded();
	const normalizedTarget = normalizeSessionPath(sessionPath);
	let changed = false;
	cachedSessionCatalog = catalog.map((session) => {
		if (normalizeSessionPath(session.path) !== normalizedTarget) {
			return session;
		}
		if ((session.name || "") === name) {
			return session;
		}
		changed = true;
		return {
			...session,
			name,
		};
	});
	if (changed) {
		touchSessionCatalog();
	}
}

async function listSessions(options?: { forceRefresh?: boolean }) {
	const catalog = await refreshSessionCatalog(options?.forceRefresh);
	return withRuntimeStates(catalog);
}

function markSessionCatalogStale() {
	cachedSessionCatalogAt = 0;
}

function broadcastState(options?: { full?: boolean }): void {
	const full = options?.full !== false;
	broadcast({
		type: "state",
		full,
		state: full ? buildStateSnapshot() : buildPartialStateSnapshot(),
	});
}

function isRuntimeBusy(targetRuntime: WebRuntime): boolean {
	return isBusyPhase(ensureRuntimeRecord(targetRuntime).phase);
}

function collectRuntimeWorkspaceStates() {
	reconcileRuntimeRegistry();
	const byCwd = new Map<string, RuntimeSessionState>();
	const apply = (targetRuntime: WebRuntime, active: boolean) => {
		const key = resolve(targetRuntime.cwd);
		const view = runtimeViewState(targetRuntime, active);
		const existing = byCwd.get(key);
		if (!existing) {
			byCwd.set(key, { ...view });
			return;
		}
		if (view.runtimeBusy && !existing.runtimeBusy) {
			existing.runtimeBusy = true;
			existing.runtimeLabel = view.runtimeLabel;
			existing.runtimeState = view.runtimeState;
		} else if (view.runtimeState === "stale" && !existing.runtimeBusy && existing.runtimeState !== "stale") {
			existing.runtimeLabel = view.runtimeLabel;
			existing.runtimeState = view.runtimeState;
		}
		if (active) existing.runtimeActive = true;
	};
	apply(runtime, true);
	for (const detached of detachedRuntimes.values()) {
		apply(detached.runtime, false);
	}
	return byCwd;
}

function runtimeStatusLabel(targetRuntime: WebRuntime) {
	return runtimePhaseLabel(ensureRuntimeRecord(targetRuntime).phase);
}

async function broadcastSessions(): Promise<void> {
	broadcast({ type: "sessions", sessions: await listSessions() });
}

async function broadcastSessionsFresh(): Promise<void> {
	broadcast({ type: "sessions", sessions: await listSessions({ forceRefresh: true }) });
}

let scheduledSessionBroadcastTimer: ReturnType<typeof setTimeout> | undefined;
let sessionBroadcastInFlight: Promise<void> | null = null;
let sessionBroadcastForceRefresh = false;

function scheduleSessionBroadcast(options?: { delayMs?: number; forceRefresh?: boolean }): void {
	if (options?.forceRefresh) {
		sessionBroadcastForceRefresh = true;
	}
	if (scheduledSessionBroadcastTimer) {
		return;
	}
	const delayMs = options?.delayMs ?? 60;
	scheduledSessionBroadcastTimer = setTimeout(() => {
		scheduledSessionBroadcastTimer = undefined;
		void flushScheduledSessionBroadcast();
	}, delayMs);
}

async function flushScheduledSessionBroadcast(): Promise<void> {
	if (sessionBroadcastInFlight) {
		scheduleSessionBroadcast();
		return;
	}
	const forceRefresh = sessionBroadcastForceRefresh;
	sessionBroadcastForceRefresh = false;
	sessionBroadcastInFlight = (forceRefresh ? broadcastSessionsFresh() : broadcastSessions())
		.catch((error) => {
			console.error(error);
		})
		.finally(() => {
			sessionBroadcastInFlight = null;
			if (sessionBroadcastForceRefresh) {
				scheduleSessionBroadcast();
			}
		});
	await sessionBroadcastInFlight;
}


function handleSessionEvent(sourceRuntime: WebRuntime, event: AgentSessionEvent): void {
	const sourceSessionPath = getCurrentSessionPath(sourceRuntime);
	const isActiveRuntimeEvent = sourceSessionPath === getCurrentSessionPath(runtime);
	switch (event.type) {
		case "agent_start":
			noteRuntimeProgress(sourceRuntime, event.type, deriveRuntimePhase(sourceRuntime));
			break;
		case "agent_end":
		case "compaction_end":
		case "auto_retry_end":
			markRuntimeTerminal(sourceRuntime, event.type);
			break;
		case "compaction_start":
		case "auto_retry_start":
		case "tool_execution_start":
		case "tool_execution_end":
		case "message_update":
			noteRuntimeProgress(sourceRuntime, event.type, deriveRuntimePhase(sourceRuntime));
			break;
		default:
			noteRuntimeProgress(sourceRuntime, event.type, deriveRuntimePhase(sourceRuntime));
			break;
	}
	if (
		event.type === "agent_start" ||
		event.type === "agent_end" ||
		event.type === "compaction_start" ||
		event.type === "compaction_end" ||
		event.type === "auto_retry_start" ||
		event.type === "auto_retry_end"
	) {
		upsertCachedSessionEntry(buildSessionListEntryFromRuntime(sourceRuntime));
	}
	if (isActiveRuntimeEvent) {
		broadcast({ type: "session_event", sessionPath: sourceSessionPath || undefined, event });
	}
	if (
		event.type === "agent_start" ||
		event.type === "agent_end" ||
		event.type === "compaction_start" ||
		event.type === "compaction_end" ||
		event.type === "auto_retry_start" ||
		event.type === "auto_retry_end" ||
		event.type === "tool_execution_start" ||
		event.type === "tool_execution_end"
	) {
		scheduleSessionBroadcast();
	}

	if (event.type === "message_update") {
		if (isActiveRuntimeEvent) {
			broadcast({
				type: "streaming_message",
				sessionPath: sourceRuntime.session.sessionFile,
				message: event.message,
				assistantMessageEvent: event.assistantMessageEvent,
			});
		}
		return;
	}

	if (event.type !== "tool_execution_update" && isActiveRuntimeEvent) {
		const needsFullState =
			event.type === "agent_end" ||
			event.type === "compaction_end" ||
			event.type === "auto_retry_end";
		broadcastState({ full: needsFullState });
	}
}

async function bindRuntime(targetRuntime: WebRuntime): Promise<() => void> {
	const session = targetRuntime.session;
	ensureRuntimeRecord(targetRuntime);
	noteRuntimeProgress(targetRuntime, "bind_runtime", deriveRuntimePhase(targetRuntime));
	recordExtensionTrace(targetRuntime, "bind_runtime:start");
	await session.bindExtensions({
		uiContext: createWebExtensionUiContext(targetRuntime),
		onError: (error) => {
			recordExtensionTrace(targetRuntime, "extension_error", { message: serializeError(error).message });
			broadcast({ type: "extension_error", error: serializeError(error) });
		},
	});
	installRuntimeTraceHooks(targetRuntime);
	recordExtensionTrace(targetRuntime, "bind_runtime:done");
	return session.subscribe((event) => {
		handleSessionEvent(targetRuntime, event);
	});
}

async function bindSession(): Promise<void> {
	recordExtensionTrace(runtime, "bind_session:start");
	unsubscribeFromSession?.();
	unsubscribeFromSession = await bindRuntime(runtime);
	recordExtensionTrace(runtime, "bind_session:done");
}

async function readJson(request: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) {
		chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	}

	if (chunks.length === 0) {
		return {};
	}

	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
	response.writeHead(statusCode, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
	});
	response.end(JSON.stringify(payload));
}

function getRuntimeSidecarUrl(pathname: string): URL {
	return new URL(pathname, `http://${runtimeSidecarHost}:${runtimeSidecarPort}`);
}

async function fetchRuntimeSidecarHealth(options?: { force?: boolean }): Promise<RuntimeSidecarHealth | null> {
	if (!options?.force && cachedSidecarHealthAt && Date.now() - cachedSidecarHealthAt < 1_000) {
		return cachedSidecarHealth;
	}
	try {
		const response = await fetch(getRuntimeSidecarUrl("/api/health"), {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(1_000),
		});
		if (!response.ok) {
			return null;
		}
		const payload = (await response.json()) as Partial<RuntimeSidecarHealth>;
		if (payload.role !== "runtime-sidecar" || payload.ok !== true || typeof payload.cwd !== "string") {
			return null;
		}
		cachedSidecarHealth = {
			ok: true,
			role: "runtime-sidecar",
			pid: typeof payload.pid === "number" ? payload.pid : 0,
			cwd: payload.cwd,
			sessionFile: typeof payload.sessionFile === "string" ? payload.sessionFile : null,
			bootedAt: typeof payload.bootedAt === "number" ? payload.bootedAt : 0,
			sourceMtimeMs: typeof payload.sourceMtimeMs === "number" ? payload.sourceMtimeMs : 0,
			registry:
				payload.registry && typeof payload.registry === "object"
					? {
						active: typeof payload.registry.active === "number" ? payload.registry.active : 0,
						detached: typeof payload.registry.detached === "number" ? payload.registry.detached : 0,
						busy: typeof payload.registry.busy === "number" ? payload.registry.busy : 0,
						stale: typeof payload.registry.stale === "number" ? payload.registry.stale : 0,
					}
					: undefined,
		};
		cachedSidecarHealthAt = Date.now();
		return cachedSidecarHealth;
	} catch {
		cachedSidecarHealth = null;
		cachedSidecarHealthAt = Date.now();
		return null;
	}
}

function spawnRuntimeSidecar(): void {
	mkdirSync(dirname(runtimeSidecarLog), { recursive: true });
	const logFd = openSync(runtimeSidecarLog, "a");
	const child = spawn(process.execPath, [...process.execArgv, currentFile, ...process.argv.slice(2)], {
		cwd: process.cwd(),
		detached: true,
		env: {
			...process.env,
			PI_WEB_RUNTIME_SIDECAR: "1",
			PI_WEB_DISABLE_SIDECAR: "1",
			PI_WEB_HOST: runtimeSidecarHost,
			PI_WEB_PORT: String(runtimeSidecarPort),
		},
		stdio: ["ignore", logFd, logFd],
	});
	child.unref();
	closeSync(logFd);
}

async function waitForRuntimeSidecarReady(): Promise<void> {
	const startedAt = Date.now();
	while (Date.now() - startedAt < 10_000) {
		if (await fetchRuntimeSidecarHealth({ force: true })) {
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error(`Timed out waiting for runtime sidecar on ${runtimeSidecarHost}:${runtimeSidecarPort}`);
}

async function ensureRuntimeSidecar(): Promise<void> {
	if (!runtimeSidecarEnabled) {
		return;
	}
	if (await fetchRuntimeSidecarHealth()) {
		return;
	}
	if (!sidecarEnsurePromise) {
		sidecarEnsurePromise = (async () => {
			if (await fetchRuntimeSidecarHealth({ force: true })) {
				return;
			}
			spawnRuntimeSidecar();
			await waitForRuntimeSidecarReady();
		})().finally(() => {
			sidecarEnsurePromise = null;
		});
	}
	await sidecarEnsurePromise;
}

async function proxyRuntimeRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
	await ensureRuntimeSidecar();
	const headers = { ...request.headers };
	delete headers.authorization;
	await new Promise<void>((resolve, reject) => {
		const proxy = httpRequest(
			{
				hostname: runtimeSidecarHost,
				port: runtimeSidecarPort,
				path: request.url ?? "/",
				method: request.method,
				headers: {
					...headers,
					host: `${runtimeSidecarHost}:${runtimeSidecarPort}`,
					"x-pi-web-gateway": "1",
				},
			},
			(proxyResponse) => {
				response.writeHead(proxyResponse.statusCode ?? 502, proxyResponse.headers);
				proxyResponse.pipe(response);
				proxyResponse.on("end", resolve);
				proxyResponse.on("error", reject);
			},
		);

		proxy.on("error", reject);
		request.on("aborted", () => proxy.destroy());
		response.on("close", () => {
			if (!response.writableEnded) {
				proxy.destroy();
			}
		});
		request.pipe(proxy);
	});
}

function resolveWorkspacePath(requestPath: string): string | null {
	const absolutePath = resolve(currentCwd, requestPath);
	const safeRoot = `${currentCwd}${process.platform === "win32" ? "" : "/"}`;
	if (absolutePath === currentCwd || absolutePath.startsWith(safeRoot)) {
		return absolutePath;
	}
	return null;
}

function toWorkspaceRelativePath(absolutePath: string): string {
	const path = relative(currentCwd, absolutePath).replaceAll("\\", "/");
	return path === "." ? "" : path;
}

function runGit(args: string[]): string | null {
	try {
		return execFileSync("git", args, {
			cwd: currentCwd,
			encoding: "utf8",
			maxBuffer: 8 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"],
		});
	} catch {
		return null;
	}
}

function normalizeDirectory(value: string) {
	return resolve(value.trim() || currentCwd);
}

function inSearchScope(path: string) {
	return directorySearchRoots.some((root) => {
		const absoluteRoot = resolve(root);
		const safeRoot = `${absoluteRoot}${process.platform === "win32" ? "" : "/"}`;
		return path === absoluteRoot || path.startsWith(safeRoot);
	});
}

async function searchDirectories(query: string) {
	const normalizedQuery = query.trim().toLowerCase();
	const runtimeStateByCwd = collectRuntimeWorkspaceStates();
	const roots = Array.from(new Set([currentCwd, dirname(currentCwd), repoRoot, homedir()].map((item) => resolve(item))));
	const queue = roots.map((root) => ({ path: root, depth: 0 }));
	const seen = new Set(queue.map((item) => item.path));
	const results: DirectorySearchResult[] = [];

	while (queue.length > 0 && results.length < directorySearchLimit) {
		const current = queue.shift();
		if (!current) break;
		const base = basename(current.path).toLowerCase();
		if (!normalizedQuery || current.path.toLowerCase().includes(normalizedQuery) || base.includes(normalizedQuery)) {
			results.push({ path: current.path, ...runtimeStateByCwd.get(resolve(current.path)) });
		}
		if (current.depth >= directorySearchDepth) continue;
		let entries: Awaited<ReturnType<typeof readdir>>;
		try {
			entries = await readdir(current.path, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			if (!entry.isDirectory()) continue;
			if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".tmp") continue;
			const nextPath = resolve(current.path, entry.name);
			if (!inSearchScope(nextPath) || seen.has(nextPath)) continue;
			seen.add(nextPath);
			queue.push({ path: nextPath, depth: current.depth + 1 });
		}
	}

	return results
		.sort((left, right) => {
			const leftBusy = left.runtimeBusy ? 1 : 0;
			const rightBusy = right.runtimeBusy ? 1 : 0;
			if (leftBusy !== rightBusy) return rightBusy - leftBusy;
			const leftActive = left.runtimeActive ? 1 : 0;
			const rightActive = right.runtimeActive ? 1 : 0;
			if (leftActive !== rightActive) return rightActive - leftActive;
			return left.path.localeCompare(right.path, undefined, { sensitivity: "base" });
		})
		.slice(0, directorySearchLimit);
}

async function rebuildRuntime(nextCwd: string, options?: { createNewSession?: boolean; broadcastMode?: "sync" | "async" }) {
	const resolvedCwd = normalizeDirectory(nextCwd);
	const broadcastMode = options?.broadcastMode ?? "sync";
	recordExtensionTrace(runtime, "rebuild_runtime:start", {
		nextCwd: resolvedCwd,
		createNewSession: Boolean(options?.createNewSession),
		broadcastMode,
	});
	const detachedCandidates = [...detachedRuntimes.entries()].filter(([, detached]) => detached.runtime.cwd === resolvedCwd);
	const preferredDetached = detachedCandidates
		.sort((left, right) => {
			const leftBusy = isRuntimeBusy(left[1].runtime) ? 1 : 0;
			const rightBusy = isRuntimeBusy(right[1].runtime) ? 1 : 0;
			if (leftBusy !== rightBusy) return rightBusy - leftBusy;
			return right[1].parkedAt - left[1].parkedAt;
		})
		.at(0);

	if (preferredDetached && (!options?.createNewSession || isRuntimeBusy(preferredDetached[1].runtime))) {
		recordExtensionTrace(preferredDetached[1].runtime, "rebuild_runtime:reuse_detached", {
			sessionPath: preferredDetached[0],
		});
		activateDetachedRuntime(preferredDetached[0]);
		broadcastState({ full: broadcastMode !== "async" });
		if (broadcastMode === "async") {
			scheduleSessionBroadcast({ forceRefresh: true, delayMs: 0 });
		} else {
			await broadcastSessions();
		}
		return resolvedCwd;
	}

	parkCurrentRuntime();
	runtime = await createAgentSessionRuntime(createRuntime, {
		cwd: resolvedCwd,
		agentDir,
		sessionManager: SessionManager.create(resolvedCwd),
	});
	currentCwd = resolvedCwd;
	unsubscribeFromSession = await bindRuntime(runtime);
	if (options?.createNewSession) {
		const result = await runtime.newSession();
		if (!result.cancelled) {
			unsubscribeFromSession?.();
			unsubscribeFromSession = await bindRuntime(runtime);
		}
	}
	broadcastState({ full: broadcastMode !== "async" });
	if (broadcastMode === "async") {
		scheduleSessionBroadcast({ forceRefresh: true, delayMs: 0 });
		return resolvedCwd;
	}
	await broadcastSessions();
	return resolvedCwd;
}

function parkCurrentRuntime() {
	const sessionPath = getCurrentSessionPath(runtime);
	if (!sessionPath) return;
	ensureRuntimeRecord(runtime);
	recordExtensionTrace(runtime, "runtime:park", { sessionPath });
	detachedRuntimes.set(sessionPath, { runtime, unsubscribe: unsubscribeFromSession, parkedAt: Date.now() });
	unsubscribeFromSession = undefined;
}

function activateDetachedRuntime(sessionPath: string) {
	const detached = detachedRuntimes.get(sessionPath);
	if (!detached) return false;
	parkCurrentRuntime();
	runtime = detached.runtime;
	unsubscribeFromSession = detached.unsubscribe;
	currentCwd = runtime.cwd;
	detachedRuntimes.delete(sessionPath);
	if (process.cwd() !== currentCwd) {
		process.chdir(currentCwd);
	}
	noteRuntimeProgress(runtime, "runtime_activate_detached", deriveRuntimePhase(runtime));
	recordExtensionTrace(runtime, "runtime:activate_detached", { sessionPath });
	return true;
}

async function createAndActivateRuntime(
	options: Parameters<typeof createAgentSessionRuntime>[1],
	broadcastMode: "sync" | "async" = "sync",
) {
	recordExtensionTrace(runtime, "runtime:create_activate:start", {
		cwd: options.cwd,
		broadcastMode,
		sessionFile: options.sessionManager.getSessionFile?.(),
	});
	parkCurrentRuntime();
	runtime = await createAgentSessionRuntime(createRuntime, options);
	unsubscribeFromSession = await bindRuntime(runtime);
	currentCwd = runtime.cwd;
	recordExtensionTrace(runtime, "runtime:create_activate:done", { broadcastMode });
	broadcastState({ full: broadcastMode !== "async" });
	if (broadcastMode === "async") {
		scheduleSessionBroadcast();
		return;
	}
	await broadcastSessions();
}

function scheduleBackgroundSessionSwitch(sessionManager: SessionManager, previousSessionFile: string | undefined): void {
	const pendingState = buildPendingSwitchState(sessionManager);
	pendingSwitchState = pendingState;
	const switchPromise = createAndActivateRuntime({
		cwd: sessionManager.getCwd(),
		agentDir,
		sessionManager,
		sessionStartEvent: { type: "session_start", reason: "resume", previousSessionFile },
	}, "async")
		.then(() => {
			if (pendingSwitchPromise !== switchPromise) return;
			pendingSwitchState = null;
			broadcastState();
			scheduleSessionBroadcast({ delayMs: 0 });
		})
		.catch((error) => {
			console.error(error);
			if (pendingSwitchPromise !== switchPromise) return;
			pendingSwitchState = null;
			broadcast({ type: "server_error", error: serializeError(error) });
			broadcastState({ full: false });
		})
		.finally(() => {
			if (pendingSwitchPromise === switchPromise) {
				pendingSwitchPromise = null;
			}
		});
	pendingSwitchPromise = switchPromise;
}

function parseGitStatusPath(rawPath: string): string {
	const trimmed = rawPath.trim();
	if (!trimmed.includes(" -> ")) return trimmed;
	return trimmed.split(" -> ").at(-1)?.trim() ?? trimmed;
}

function parseNumstat(output: string | null): { additions: number; deletions: number } {
	if (!output) return { additions: 0, deletions: 0 };
	const [line] = output.trim().split(/\r?\n/);
	if (!line) return { additions: 0, deletions: 0 };
	const [additions, deletions] = line.split("\t");
	return {
		additions: Number.parseInt(additions ?? "0", 10) || 0,
		deletions: Number.parseInt(deletions ?? "0", 10) || 0,
	};
}

async function getWorkspaceState() {
	const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"])?.trim() || undefined;
	const statusOutput = runGit(["status", "--short", "--untracked-files=all"]);
	if (!statusOutput) {
		return { branch, clean: true, changes: [] as WorkspaceChange[] };
	}

	const lines = statusOutput
		.split(/\r?\n/)
		.map((line) => line.trimEnd())
		.filter(Boolean);

	const changes = await Promise.all(
		lines.slice(0, 40).map(async (line) => {
			const status = line.slice(0, 2);
			const file = parseGitStatusPath(line.slice(3));
			const numstat = parseNumstat(runGit(["diff", "--numstat", "--", file]) ?? runGit(["diff", "--cached", "--numstat", "--", file]));
			let diff = runGit(["diff", "--no-ext-diff", "--unified=3", "--", file]) ?? "";
			if (!diff.trim()) {
				diff = runGit(["diff", "--cached", "--no-ext-diff", "--unified=3", "--", file]) ?? "";
			}
			if (!diff.trim() && status.includes("?")) {
				const absolutePath = resolveWorkspacePath(file);
				if (absolutePath) {
					try {
						const content = await readFile(absolutePath, "utf8");
						diff = content;
					} catch {
						diff = "Unable to preview file contents.";
					}
				}
			}

			const truncated = diff.length > diffPreviewLimit;
			return {
				file,
				status,
				additions: numstat.additions,
				deletions: numstat.deletions,
				diff: truncated ? `${diff.slice(0, diffPreviewLimit)}\n\n... diff truncated ...` : diff,
				truncated: truncated || undefined,
			} satisfies WorkspaceChange;
		}),
	);

	return {
		branch,
		clean: changes.length === 0,
		changes,
	};
}

async function listWorkspaceFiles(path = "") {
	const absolutePath = resolveWorkspacePath(path);
	if (!absolutePath) {
		return { path, entries: [] as WorkspaceTreeEntry[] };
	}

	try {
		const entries = await readdir(absolutePath, { withFileTypes: true });
		const items = entries
			.filter((entry) => !ignoredWorkspaceEntries.has(entry.name))
			.filter((entry) => entry.isDirectory() || entry.isFile())
			.map((entry) => {
				const nextAbsolutePath = resolve(absolutePath, entry.name);
				return {
					name: entry.name,
					path: toWorkspaceRelativePath(nextAbsolutePath),
					kind: entry.isDirectory() ? "directory" : "file",
				} satisfies WorkspaceTreeEntry;
			})
			.sort((left, right) => {
				if (left.kind !== right.kind) return left.kind === "directory" ? -1 : 1;
				return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
			});

		return {
			path: toWorkspaceRelativePath(absolutePath),
			entries: items,
		};
	} catch {
		return { path, entries: [] as WorkspaceTreeEntry[] };
	}
}

async function searchWorkspaceFiles(query: string) {
	const normalizedQuery = query.trim().toLowerCase();
	if (!normalizedQuery) {
		return [] as string[];
	}

	try {
		const output = execFileSync(
			"rg",
			["--files", "--hidden", "-g", "!.git", "-g", "!node_modules"],
			{
				cwd: currentCwd,
				encoding: "utf8",
				maxBuffer: 8 * 1024 * 1024,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);

		return output
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter(Boolean)
			.filter((line) => line.toLowerCase().includes(normalizedQuery))
			.slice(0, fileSearchLimit);
	} catch {
		const results: string[] = [];
		const queue = [""];

		while (queue.length > 0 && results.length < fileSearchLimit) {
			const next = queue.shift() ?? "";
			const listed = await listWorkspaceFiles(next);
			for (const entry of listed.entries) {
				if (entry.kind === "directory") {
					queue.push(entry.path);
					if (entry.path.toLowerCase().includes(normalizedQuery)) {
						results.push(entry.path);
					}
					continue;
				}

				if (entry.path.toLowerCase().includes(normalizedQuery)) {
					results.push(entry.path);
				}

				if (results.length >= fileSearchLimit) break;
			}
		}

		return results.slice(0, fileSearchLimit);
	}
}

async function getWorkspaceFile(path: string, options?: { forEditing?: boolean }) {
	const absolutePath = resolveWorkspacePath(path);
	if (!absolutePath) return { exists: false, path, content: "" };
	try {
		const buffer = await readFile(absolutePath);
		const mimeType = getWorkspaceMimeType(absolutePath);
		const binary = isBinaryBuffer(buffer) && !isTextMimeType(mimeType);
		if (binary) {
			return {
				exists: true,
				path,
				content: "",
				editable: false,
				binary: true,
				mimeType,
				contentUrl: `/api/file-content?path=${encodeURIComponent(path)}`,
				size: buffer.length,
			};
		}

		const content = buffer.toString("utf8");
		if (options?.forEditing && content.length > editableFileLimit) {
			return {
				exists: true,
				path,
				content: "",
				editable: false,
				tooLarge: true,
				mimeType,
				size: content.length,
			};
		}

		const limit = options?.forEditing ? content.length : filePreviewLimit;
		const truncated = content.length > limit;
		return {
			exists: true,
			path,
			content: truncated ? `${content.slice(0, limit)}\n\n... file truncated ...` : content,
			editable: options?.forEditing ? true : undefined,
			mimeType,
			contentUrl: `/api/file-content?path=${encodeURIComponent(path)}`,
			size: content.length,
			truncated: truncated || undefined,
		};
	} catch {
		return { exists: false, path, content: "" };
	}
}

async function serveStatic(pathname: string, response: ServerResponse): Promise<void> {
	const requestedPath = pathname === "/" ? "/index.html" : pathname;
	const normalizedPath = normalize(requestedPath).replace(/^\/+/, "");
	const absolutePath = join(publicDir, normalizedPath);
	const safeRoot = `${publicDir}${process.platform === "win32" ? "" : "/"}`;
	const safePath = absolutePath.startsWith(safeRoot) || absolutePath === publicDir;
	if (!safePath) {
		sendJson(response, 403, { error: "Forbidden" });
		return;
	}

	try {
		await access(absolutePath);
	} catch {
		sendJson(response, 404, { error: "Not found" });
		return;
	}

	const mimeType = getWorkspaceMimeType(absolutePath);

	response.writeHead(200, {
		"content-type": mimeType,
		"cache-control": "no-store",
	});
	createReadStream(absolutePath).pipe(response);
}

async function handlePrompt(message: string, streamingBehavior?: "steer" | "followUp"): Promise<void> {
	try {
		recordExtensionTrace(runtime, "prompt:start", {
			message: message.slice(0, 240),
			streamingBehavior,
			busy: isSessionBusy(runtime.session),
		});
		if (streamingBehavior && isSessionBusy(runtime.session)) {
			if (streamingBehavior === "followUp") {
				await runtime.session.followUp(message);
			} else {
				await runtime.session.steer(message);
			}
			recordExtensionTrace(runtime, "prompt:queued", { streamingBehavior });
			return;
		}
		await runtime.session.prompt(message, {
			source: "rpc",
			streamingBehavior,
		});
		recordExtensionTrace(runtime, "prompt:done", {
			message: message.slice(0, 240),
			streamingBehavior,
		});
	} catch (error) {
		recordExtensionTrace(runtime, "prompt:error", {
			message: serializeError(error).message,
			prompt: message.slice(0, 240),
		});
		broadcast({ type: "server_error", error: serializeError(error) });
		broadcastState({ full: false });
	}
}

async function router(request: IncomingMessage, response: ServerResponse): Promise<void> {
	const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);
	const pathname = url.pathname;
	const method = request.method ?? "GET";

	if (method === "GET" && pathname === "/api/health") {
		reconcileRuntimeRegistry();
		sendJson(response, 200, {
			ok: true,
			role: "runtime-sidecar",
			pid: process.pid,
			cwd: currentCwd,
			sessionFile: runtime.session.sessionFile ?? null,
			bootedAt,
			sourceMtimeMs: serverSourceMtimeMs,
			registry: collectRuntimeRegistrySummary(),
		} satisfies RuntimeSidecarHealth);
		return;
	}

	if (method === "GET" && pathname === "/api/bootstrap") {
		await refreshSessionCatalog();
		sendJson(response, 200, {
			state: reportedStateSnapshot(),
			sessions: await listSessions(),
			workspace: await getWorkspaceState(),
			extensionTrace: extensionTraceEnabled ? getExtensionTraceSnapshot() : undefined,
		});
		return;
	}

	if (method === "GET" && pathname === "/api/state") {
		sendJson(response, 200, { state: reportedStateSnapshot() });
		return;
	}

	if (method === "GET" && pathname === "/api/workspace") {
		sendJson(response, 200, await getWorkspaceState());
		return;
	}

	if (method === "GET" && pathname === "/api/files") {
		const requestPath = url.searchParams.get("path")?.trim() ?? "";
		sendJson(response, 200, await listWorkspaceFiles(requestPath));
		return;
	}

	if (method === "GET" && pathname === "/api/file") {
		const requestPath = url.searchParams.get("path")?.trim();
		const mode = url.searchParams.get("mode");
		if (!requestPath) {
			sendJson(response, 400, { error: "path is required" });
			return;
		}
		sendJson(response, 200, await getWorkspaceFile(requestPath, { forEditing: mode === "edit" }));
		return;
	}

	if (method === "GET" && pathname === "/api/file-content") {
		const requestPath = url.searchParams.get("path")?.trim();
		if (!requestPath) {
			sendJson(response, 400, { error: "path is required" });
			return;
		}
		const absolutePath = resolveWorkspacePath(requestPath);
		if (!absolutePath) {
			sendJson(response, 404, { error: "File not found" });
			return;
		}
		try {
			await access(absolutePath);
		} catch {
			sendJson(response, 404, { error: "File not found" });
			return;
		}

		response.writeHead(200, {
			"content-type": getWorkspaceMimeType(absolutePath),
			"cache-control": "no-store",
		});
		createReadStream(absolutePath).pipe(response);
		return;
	}

	if (method === "GET" && pathname === "/api/file-search") {
		const query = url.searchParams.get("query") ?? "";
		sendJson(response, 200, { query, results: await searchWorkspaceFiles(query) });
		return;
	}

	if (method === "POST" && pathname === "/api/file") {
		const body = await readJson(request);
		const requestPath =
			typeof body === "object" && body !== null && "path" in body && typeof body.path === "string"
				? body.path.trim()
				: "";
		const content =
			typeof body === "object" && body !== null && "content" in body && typeof body.content === "string"
				? body.content
				: undefined;

		if (!requestPath || content == null) {
			sendJson(response, 400, { error: "path and content are required" });
			return;
		}

		const absolutePath = resolveWorkspacePath(requestPath);
		if (!absolutePath) {
			sendJson(response, 403, { error: "Forbidden" });
			return;
		}

		await writeFile(absolutePath, content, "utf8");
		sendJson(response, 200, await getWorkspaceFile(requestPath, { forEditing: true }));
		return;
	}

	if (method === "GET" && pathname === "/api/directories") {
		const query = url.searchParams.get("query") ?? "";
		sendJson(response, 200, {
			cwd: currentCwd,
			results: await searchDirectories(query),
		});
		return;
	}

	if (method === "GET" && pathname === "/api/events") {
		response.writeHead(200, {
			"content-type": "text/event-stream",
			"cache-control": "no-store",
			connection: "keep-alive",
		});
		sseClients.add(response);
		writeSse(response, { type: "hello" });
		writeSse(response, { type: "state", full: true, state: reportedStateSnapshot() });
		response.on("close", () => {
			sseClients.delete(response);
		});
		return;
	}

	if (method === "GET" && pathname === "/api/sessions") {
		sendJson(response, 200, { sessions: await listSessions() });
		return;
	}

	if (method === "GET" && pathname === "/api/debug/extension-trace") {
		sendJson(response, 200, {
			enabled: extensionTraceEnabled,
			entries: getExtensionTraceSnapshot(),
		});
		return;
	}

	if (method === "GET" && pathname === "/api/debug/runtimes") {
		reconcileRuntimeRegistry();
		sendJson(response, 200, {
			bootedAt,
			sourceMtimeMs: serverSourceMtimeMs,
			registry: collectRuntimeRegistrySummary(),
			runtimes: getRuntimeDebugSnapshot(),
		});
		return;
	}

	if (method === "POST" && pathname === "/api/prompt") {
		const body = await readJson(request);
		const message =
			typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
				? body.message.trim()
				: "";
		const streamingBehavior =
			typeof body === "object" &&
			body !== null &&
			"streamingBehavior" in body &&
			(body.streamingBehavior === "steer" || body.streamingBehavior === "followUp")
				? body.streamingBehavior
				: undefined;

		if (!message) {
			sendJson(response, 400, { error: "Message is required" });
			return;
		}

		if (isSessionBusy(runtime.session) && !streamingBehavior) {
			sendJson(response, 409, { error: "Session is busy. Abort or wait for the current turn to finish." });
			return;
		}

		void handlePrompt(message, streamingBehavior);
		sendJson(response, 202, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/abort") {
		await runtime.session.abort();
		broadcastState({ full: false });
		sendJson(response, 200, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/session/new") {
		const previousSessionFile = runtime.session.sessionFile;
		const sessionDir = runtime.session.sessionManager.getSessionDir();
		const sessionManager = SessionManager.create(currentCwd, sessionDir);
		await createAndActivateRuntime({
			cwd: currentCwd,
			agentDir,
			sessionManager,
			sessionStartEvent: { type: "session_start", reason: "new", previousSessionFile },
		}, "async");
		const nextSession = buildSessionListEntryFromRuntime(runtime);
		if (nextSession) {
			upsertCachedSessionEntry(nextSession);
		}
		sendJson(response, 200, {
			cancelled: false,
			state: buildStateSnapshot(),
			session: nextSession ? withRuntimeStates([nextSession])[0] : undefined,
		});
		scheduleSessionBroadcast({ forceRefresh: true, delayMs: 0 });
		return;
	}

	if (method === "POST" && pathname === "/api/workspace/open") {
		const body = await readJson(request);
		const cwd =
			typeof body === "object" && body !== null && "cwd" in body && typeof body.cwd === "string"
				? body.cwd.trim()
				: "";
		const createNewSession =
			typeof body === "object" && body !== null && "createNewSession" in body ? Boolean(body.createNewSession) : true;

		if (!cwd) {
			sendJson(response, 400, { error: "cwd is required" });
			return;
		}

		markSessionCatalogStale();
		const resolvedCwd = await rebuildRuntime(cwd, { createNewSession, broadcastMode: "async" });
		sendJson(response, 200, {
			ok: true,
			cwd: resolvedCwd,
			state: buildLightweightStateSnapshot(),
		});
		return;
	}

	if (method === "POST" && pathname === "/api/workspace/archive-sessions") {
		const body = await readJson(request);
		const cwd =
			typeof body === "object" && body !== null && "cwd" in body && typeof body.cwd === "string"
				? body.cwd.trim()
				: currentCwd;
		const archived = !(typeof body === "object" && body !== null && "archived" in body) || Boolean(body.archived);

		const sessions = await listSessions();
		const targetSessions = sessions.filter((session) => session.cwd === cwd).map((session) => session.path);
		if (targetSessions.length === 0) {
			sendJson(response, 404, { error: "No sessions found for that workspace." });
			return;
		}

		await setSessionsArchived(targetSessions, archived);
		await updateCachedSessionArchiveState(targetSessions, archived);
		sendJson(response, 200, { ok: true, count: targetSessions.length, cwd, archived });
		scheduleSessionBroadcast({ delayMs: 0 });
		return;
	}

	if (method === "POST" && pathname === "/api/session/switch") {
		const body = await readJson(request);
		const sessionPath =
			typeof body === "object" && body !== null && "sessionPath" in body && typeof body.sessionPath === "string"
				? body.sessionPath
				: undefined;

		if (!sessionPath) {
			sendJson(response, 400, { error: "sessionPath is required" });
			return;
		}

		const currentSessionPath = runtime.session.sessionFile ? normalizeSessionPath(runtime.session.sessionFile) : undefined;
		const normalizedTarget = normalizeSessionPath(sessionPath);
		if (currentSessionPath && normalizedTarget === currentSessionPath) {
			sendJson(response, 200, { cancelled: false, alreadyCurrent: true, state: buildStateSnapshot() });
			return;
		}

		let switchedState = buildLightweightStateSnapshot(runtime);
		if (!activateDetachedRuntime(normalizedTarget)) {
			const sessionManager = SessionManager.open(sessionPath);
			switchedState = buildPendingSwitchState(sessionManager);
			scheduleBackgroundSessionSwitch(sessionManager, currentSessionPath);
		} else {
			switchedState = buildLightweightStateSnapshot(runtime);
		}

		sendJson(response, 200, { cancelled: false, live: true, state: switchedState });
		if (!switchedState.loadingSession) {
			setTimeout(() => {
				broadcastState();
			}, 0);
			scheduleSessionBroadcast({ delayMs: 0 });
		}
		return;
	}

	if (method === "POST" && pathname === "/api/session/name") {
		const body = await readJson(request);
		const name =
			typeof body === "object" && body !== null && "name" in body && typeof body.name === "string"
				? body.name.trim()
				: "";
		const sessionPath =
			typeof body === "object" && body !== null && "sessionPath" in body && typeof body.sessionPath === "string"
				? body.sessionPath.trim()
				: "";
		const currentSessionPath = runtime.session.sessionFile ? normalizeSessionPath(runtime.session.sessionFile) : undefined;
		if (sessionPath && (!currentSessionPath || normalizeSessionPath(sessionPath) !== currentSessionPath)) {
			SessionManager.open(sessionPath).appendSessionInfo(name);
			await updateCachedSessionName(sessionPath, name);
			sendJson(response, 200, { ok: true });
			scheduleSessionBroadcast({ delayMs: 0 });
		} else {
			runtime.session.setSessionName(name);
			if (currentSessionPath) {
				await updateCachedSessionName(currentSessionPath, name);
			}
			sendJson(response, 200, { ok: true });
			void (async () => {
				broadcastState({ full: false });
				await broadcastSessions();
			})().catch((error) => {
				console.error(error);
			});
		}
		return;
	}

	if (method === "POST" && pathname === "/api/session/archive") {
		const body = await readJson(request);
		const sessionPath =
			typeof body === "object" && body !== null && "sessionPath" in body && typeof body.sessionPath === "string"
				? body.sessionPath.trim()
				: "";
		const archived = !(typeof body === "object" && body !== null && "archived" in body) || Boolean(body.archived);

		if (!sessionPath) {
			sendJson(response, 400, { error: "sessionPath is required" });
			return;
		}

		const normalizedPath = normalizeSessionPath(sessionPath);
		const currentSessionPath = runtime.session.sessionFile ? normalizeSessionPath(runtime.session.sessionFile) : undefined;
		const archivingCurrentSession = archived && currentSessionPath && normalizedPath === currentSessionPath;

		if (archivingCurrentSession && (runtime.session.isStreaming || runtime.session.isCompacting || runtime.session.isRetrying || runtime.session.isBashRunning)) {
			sendJson(response, 409, { error: "Wait until the current run is idle before archiving this session." });
			return;
		}

		await setSessionArchived(sessionPath, archived);
		await updateCachedSessionArchiveState([sessionPath], archived);
		sendJson(response, 200, { ok: true });

		if (archivingCurrentSession) {
			void (async () => {
				const fallbackSessions = (await listSessions()).filter(
					(session) =>
						session.cwd === currentCwd &&
						!session.archivedAt &&
						normalizeSessionPath(session.path) !== normalizedPath,
				);
				if (fallbackSessions[0]) {
					const result = await runtime.switchSession(fallbackSessions[0].path);
					if (!result.cancelled) {
						await bindSession();
					}
				} else {
					const result = await runtime.newSession();
					if (!result.cancelled) {
						await bindSession();
					}
				}
				broadcastState();
				await broadcastSessions();
			})().catch((error) => {
				console.error(error);
			});
			return;
		}

		scheduleSessionBroadcast({ delayMs: 0 });
		return;
	}

	if (method === "POST" && pathname === "/api/model") {
		const body = await readJson(request);
		const provider =
			typeof body === "object" && body !== null && "provider" in body && typeof body.provider === "string"
				? body.provider
				: undefined;
		const modelId =
			typeof body === "object" && body !== null && "modelId" in body && typeof body.modelId === "string"
				? body.modelId
				: undefined;

		if (!provider || !modelId) {
			sendJson(response, 400, { error: "provider and modelId are required" });
			return;
		}

		const model = runtime.session.modelRegistry.find(provider, modelId);
		if (!model) {
			sendJson(response, 404, { error: `Model not found: ${provider}/${modelId}` });
			return;
		}

		await runtime.session.setModel(model);
		broadcastState({ full: false });
		sendJson(response, 200, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/thinking") {
		const body = await readJson(request);
		const level =
			typeof body === "object" && body !== null && "level" in body && typeof body.level === "string"
				? body.level
				: undefined;

		if (!level) {
			sendJson(response, 400, { error: "level is required" });
			return;
		}

		runtime.session.setThinkingLevel(level as never);
		broadcastState({ full: false });
		sendJson(response, 200, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/tools") {
		const body = await readJson(request);
		const toolNames =
			typeof body === "object" && body !== null && Array.isArray(body.toolNames)
				? body.toolNames.filter((value): value is string => typeof value === "string")
				: undefined;

		if (!toolNames) {
			sendJson(response, 400, { error: "toolNames must be an array of strings" });
			return;
		}

		runtime.session.setActiveToolsByName(toolNames);
		broadcastState({ full: false });
		sendJson(response, 200, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/modes") {
		const body = await readJson(request);
		const steeringMode =
			typeof body === "object" &&
			body !== null &&
			"steeringMode" in body &&
			(body.steeringMode === "all" || body.steeringMode === "one-at-a-time")
				? body.steeringMode
				: undefined;
		const followUpMode =
			typeof body === "object" &&
			body !== null &&
			"followUpMode" in body &&
			(body.followUpMode === "all" || body.followUpMode === "one-at-a-time")
				? body.followUpMode
				: undefined;

		if (!steeringMode && !followUpMode) {
			sendJson(response, 400, { error: "steeringMode or followUpMode is required" });
			return;
		}

		if (steeringMode) {
			runtime.session.setSteeringMode(steeringMode);
		}
		if (followUpMode) {
			runtime.session.setFollowUpMode(followUpMode);
		}

		broadcastState({ full: false });
		sendJson(response, 200, { ok: true });
		return;
	}

	if (method === "POST" && pathname === "/api/compact") {
		if (runtime.session.isStreaming) {
			sendJson(response, 409, { error: "Abort the active run before compacting." });
			return;
		}

		if (runtime.session.isCompacting) {
			sendJson(response, 409, { error: "Compaction is already running." });
			return;
		}

		const body = await readJson(request);
		const instructions =
			typeof body === "object" && body !== null && "instructions" in body && typeof body.instructions === "string"
				? body.instructions.trim() || undefined
				: undefined;

		const result = await runtime.session.compact(instructions);
		broadcastState();
		sendJson(response, 200, { ok: true, result });
		return;
	}

	if (pathname.startsWith("/api/")) {
		sendJson(response, 404, { error: "Unknown API endpoint" });
		return;
	}

	await serveStatic(pathname, response);
}

async function gatewayRouter(request: IncomingMessage, response: ServerResponse): Promise<void> {
	const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);
	const pathname = url.pathname;
	const method = request.method ?? "GET";

	if (method === "GET" && pathname === "/api/health") {
		await ensureRuntimeSidecar();
		sendJson(response, 200, {
			ok: true,
			role: "gateway",
			pid: process.pid,
			bootedAt,
			sourceMtimeMs: serverSourceMtimeMs,
			sidecar: await fetchRuntimeSidecarHealth(),
		});
		return;
	}

	if (pathname.startsWith("/api/")) {
		await proxyRuntimeRequest(request, response);
		return;
	}

	await serveStatic(pathname, response);
}

function startHttpServer(handler: typeof router | typeof gatewayRouter): Promise<void> {
	server = createServer((request, response) => {
		const authState = getWebAuthState(request);
		if (!authState.valid) {
			sendAuthChallenge(response);
			return;
		}
		if (authState.viaBasic) {
			attachWebAuthCookie(response);
		}
		void handler(request, response).catch((error) => {
			console.error(error);
			if (!response.headersSent) {
				sendJson(response, 500, { error: serializeError(error).message });
				return;
			}
			response.end();
		});
	});

	return new Promise((resolve) => {
		server?.listen(port, host, () => {
			console.log(`pi SDK web example listening on http://${host}:${port}`);
			if (isWebAuthRequired()) {
				console.log(`Web auth enabled for username: ${webAuthUsername}`);
			}
			console.log(`Workspace cwd: ${currentCwd}`);
			console.log(`Agent dir: ${agentDir}`);
			if (runtimeSidecarMode) {
				console.log("Mode: runtime sidecar");
			} else if (runtimeSidecarEnabled) {
				console.log(`Mode: gateway -> ${runtimeSidecarHost}:${runtimeSidecarPort}`);
			}
			resolve();
		});
	});
}

async function startRuntimeServer(): Promise<void> {
	runtime = await createAgentSessionRuntime(createRuntime, {
		cwd: currentCwd,
		agentDir,
		sessionManager: SessionManager.create(currentCwd),
	});
	await bindSession();
	startRuntimeReconcileLoop();
	await startHttpServer(router);
}

async function startGatewayServer(): Promise<void> {
	await ensureRuntimeSidecar();
	const sidecarHealth = await fetchRuntimeSidecarHealth();
	if (sidecarHealth?.cwd) {
		currentCwd = sidecarHealth.cwd;
	}
	await startHttpServer(gatewayRouter);
}

if (runtimeSidecarMode) {
	await startRuntimeServer();
} else if (runtimeSidecarEnabled) {
	await startGatewayServer();
} else {
	await startRuntimeServer();
}

async function shutdown(): Promise<void> {
	if (runtimeSidecarMode || !runtimeSidecarEnabled) {
		stopRuntimeReconcileLoop();
		unsubscribeFromSession?.();
		for (const detached of detachedRuntimes.values()) {
			detached.unsubscribe?.();
			await detached.runtime.dispose();
		}
		detachedRuntimes.clear();
		await runtime.dispose();
	}
	for (const client of sseClients) {
		client.end();
	}
	await new Promise<void>((resolve) => {
		if (!server) {
			resolve();
			return;
		}
		server.close(() => resolve());
	});
}

process.on("SIGINT", () => {
	void shutdown().finally(() => process.exit(0));
});

process.on("SIGTERM", () => {
	void shutdown().finally(() => process.exit(0));
});
