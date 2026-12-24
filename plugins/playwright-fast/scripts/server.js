const path = require("node:path");
const fs = require("node:fs");
const readline = require("node:readline");
const { compactOutputs } = require("./output");
const { observe } = require("../shared/observe");
const { Router } = require("./routing");
const {
  DEFAULT_NAVIGATION_TIMEOUT_MS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_VIEWPORT,
  FlowRuntime,
  classifyFailure,
  compactError,
  contractSchema,
  recordRequestFailure,
  resolveViewport,
  screenshotTimeoutMs,
  suggestedNextAction,
  validateContract,
} = require("../shared/contract");

const SERVER_NAME = "playwright-fast";
const { version: SERVER_VERSION } = require("../.codex-plugin/plugin.json");
const DEFAULT_TTL_MS = 30 * 60 * 1000;
const { playwrightVersion: PLAYWRIGHT_VERSION } = require("../runtime.json");
const BROWSER_EXECUTABLE_PATH = process.env.PLAYWRIGHT_FAST_BROWSER_EXECUTABLE_PATH;
let chromium;
let storage;

function windowsPath(file) {
  const drive = /^\/mnt\/([a-z])\//i.exec(file);
  if (drive) return path.resolve(drive[1] + ":/", file.slice(7));
  return file.startsWith("/") ? path.join(process.env.PLAYWRIGHT_FAST_ROOT, file.slice(1)) : file;
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

class PersistentRuntime {
  constructor() {
    this.isolated = false;
    this.ttlMs = positiveInteger(process.env.PLAYWRIGHT_FAST_TTL_MS, DEFAULT_TTL_MS);
    this.browser = null;
    this.context = null;
    this.page = null;
    this.launchPromise = null;
    this.routing = null;
    this.lastRoutingStatus = null;
    this.expiryTimer = null;
    this.startedAt = null;
    this.lastUsedAt = null;
    this.launches = 0;
    this.resets = 0;
    this.runs = 0;
    this.consoleErrors = [];
    this.pageErrors = [];
    this.requestFailures = [];
    this.attachedPages = new WeakSet();
    this.defaultTimeoutMs = DEFAULT_TIMEOUT_MS;
    this.defaultNavigationTimeoutMs = DEFAULT_NAVIGATION_TIMEOUT_MS;
  }

  isWarm() {
    return Boolean(this.browser?.isConnected() && this.context && this.page && !this.page.isClosed());
  }

  touch() {
    this.lastUsedAt = Date.now();
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = setTimeout(() => {
      if (this.monitor?.manual || this.monitor?.busy) return this.touch();
      this.dispose().catch((error) => {
        process.stderr.write(`${SERVER_NAME}: idle disposal failed: ${compactError(error)}\n`);
      });
    }, this.ttlMs);
    this.expiryTimer.unref();
  }

  attachPage(page) {
    page.setDefaultTimeout(this.defaultTimeoutMs);
    page.setDefaultNavigationTimeout(this.defaultNavigationTimeoutMs);
    if (this.attachedPages.has(page)) return;
    this.attachedPages.add(page);
    if (this.monitor) page.on("close", () => {
      if (page !== this.page) return;
      const previous = this.context?.pages().at(-1);
      if (previous) return this.adoptPage(previous);
      this.monitor.manual = false;
      this.monitor.owner = null;
      this.monitor.sync();
      this.monitor.state();
    });
    page.on("console", (message) => {
      if (message.type() === "error") this.consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => this.pageErrors.push(error.message));
    page.on("request", request => this.routing?.noteBrowserRequest(request));
    page.on("requestfailed", (request) => {
      recordRequestFailure(this.requestFailures, request);
      this.routing?.noteBrowserFailure(request);
    });
  }

  adoptPage(page) {
    this.page = page;
    this.attachPage(page);
    this.monitor?.sync();
  }

  async createContext() {
    const options = {
      viewport: DEFAULT_VIEWPORT,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    };
    const launch = { headless: true, executablePath: BROWSER_EXECUTABLE_PATH, args: ["--disk-cache-size=67108864", "--media-cache-size=16777216", ...this.routing.browserArgs()] };
    if (this.monitor?.primary && !this.isolated) {
      const profile = path.join(process.env.LOCALAPPDATA, "PlaywrightFast", "Chrome");
      this.context = await chromium.launchPersistentContext(profile, { ...options, ...launch });
      this.browser = this.context.browser();
    } else {
      this.browser = await chromium.launch(launch);
      this.context = await this.browser.newContext(options);
    }
    this.adoptPage(this.context.pages()[0] || await this.context.newPage());
    if (this.monitor) {
      this.context.on("page", page => {
        if (this.monitor.manual && !this.monitor.busy) this.adoptPage(page);
      });
    }
  }

  async launch() {
    await this.dispose();
    if (!chromium) ({ chromium } = require("playwright"));
    this.routing = new Router();
    try {
      await this.routing.start();
      if (!this.monitor) {
        const { Monitor } = require("./monitor");
        const monitor = new Monitor(this);
        await monitor.start();
        this.monitor = monitor;
      }
      storage.beginSession();
      await this.createContext();
    } catch (error) { await this.dispose(); throw error; }
    this.startedAt = Date.now();
    this.launches += 1;
    this.touch();
  }

  async ensure() {
    if (this.isWarm()) {
      this.touch();
      return false;
    }
    if (!this.launchPromise) {
      this.launchPromise = this.launch().finally(() => { this.launchPromise = null; });
    }
    await this.launchPromise;
    return true;
  }

  async dispose() {
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    const browser = this.browser;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.monitor?.sync();
    this.startedAt = null;
    this.lastUsedAt = null;
    if (browser) await browser.close();
    storage.endSession();
    if (this.routing) {
      await this.routing.close();
      this.lastRoutingStatus = this.routing.status();
      this.routing = null;
    }
  }

  async reset(warm = true, clearRouting = false) {
    const started = performance.now();
    if (this.launchPromise) await this.launchPromise.catch(() => {});
    await this.dispose();
    if (clearRouting) {
      const router = new Router();
      await router.clear();
      this.lastRoutingStatus = router.status();
      await router.close();
    }
    this.isolated = true;
    this.resets += 1;
    if (warm) await this.ensure();
    return { ...(await this.status()), elapsedMs: Math.round(performance.now() - started) };
  }

  async status() {
    const warm = this.isWarm();
    const now = Date.now();
    return {
      warm,
      routing: this.routing?.status() || this.lastRoutingStatus || { mode: "not-started" },
      ttlMs: this.ttlMs,
      expiresInMs: warm ? Math.max(0, this.ttlMs - (now - this.lastUsedAt)) : 0,
      uptimeMs: warm ? now - this.startedAt : 0,
      url: warm ? this.page.url() : null,
      viewport: warm ? this.page.viewportSize() : null,
      version: SERVER_VERSION,
      playwrightVersion: PLAYWRIGHT_VERSION,
      chromiumVersion: this.browser?.version(),
      monitorUrl: this.monitor?.url,
      manual: this.monitor?.manual,
      viewers: this.monitor?.clients.size,
      persistentProfile: !!this.monitor?.primary && !this.isolated,
      browserSource: "windows-chrome",
      browserExecutablePath: BROWSER_EXECUTABLE_PATH,
      launches: this.launches,
      resets: this.resets,
      runs: this.runs,
    };
  }

  checkControl() {
    if (this.monitor?.manual) throw new Error("Human control active. Stop and wait for handback. Do not replay completed steps. " + this.monitor.url);
  }

  async run(contract) {
    const started = performance.now();
    const evidence = contract?.evidence || "ultra";
    const outputs = {};
    const observations = [];
    const routeCalls = [];
    const stepResults = [];
    const locatorFallbacks = [];
    let phase = "contract";
    let routeHandler;
    let responseCapture;
    let flow;
    let image;
    let coldStarted = false;
    const runtimeLabel = () => coldStarted ? "cold" : this.isWarm() ? "warm" : "idle";
    this.consoleErrors = [];
    this.pageErrors = [];
    this.requestFailures = [];

    try {
      validateContract(contract);
      for (const step of contract.steps || []) {
        if (step.op !== "setInputFiles") continue;
        const key = step.files ? "files" : "paths";
        step[key] = step[key].map(windowsPath);
      }
      if (contract.screenshot?.path) contract.screenshot.path = windowsPath(contract.screenshot.path);
      coldStarted = contract.reset ? (await this.reset(true), true) : await this.ensure();
      if (this.monitor) {
        this.monitor.busy = true;
        this.monitor.state();
      }
      await this.routing?.refreshNetwork();
      this.defaultTimeoutMs = positiveInteger(contract.timeoutMs, DEFAULT_TIMEOUT_MS);
      this.defaultNavigationTimeoutMs = positiveInteger(contract.navigationTimeoutMs, DEFAULT_NAVIGATION_TIMEOUT_MS);
      this.attachPage(this.page);
      flow = new FlowRuntime({
        context: this.context,
        page: this.page,
        onPage: (page) => this.adoptPage(page),
        defaultTimeoutMs: this.defaultTimeoutMs,
      });

      phase = "viewport";
      await this.page.setViewportSize(resolveViewport(contract, this.page.viewportSize()));
      if ((contract.routes || []).length > 0 || (contract.blockResourceTypes || []).length > 0) {
        phase = "routes";
        routeHandler = await flow.installNetworkRules(contract, routeCalls);
      }
      if ((contract.captureResponses || []).length > 0) {
        phase = "responses";
        responseCapture = flow.installResponseCaptures(contract, outputs, this.defaultTimeoutMs);
      }
      if ((contract.cookies || []).length > 0) {
        phase = "cookies";
        await this.context.addCookies(contract.cookies);
      }
      if ((contract.localStorage || []).length > 0) {
        phase = "localStorage";
        await this.context.addInitScript((storageEntries) => {
          for (const entry of storageEntries) {
            if (location.origin === entry.origin) localStorage.setItem(entry.name, entry.value);
          }
        }, contract.localStorage);
      }
      this.checkControl();
      if (contract.url) {
        phase = "navigation";
        const navigationStarted = performance.now();
        let outcome = "ok";
        try {
          await flow.navigate(contract.url, {
            waitUntil: contract.waitUntil,
            timeoutMs: this.defaultNavigationTimeoutMs,
          });
        } catch (error) { outcome = "failed"; throw error; }
        finally { this.routing?.recordMetric({ kind: "navigation", outcome, navigationMs: performance.now() - navigationStarted }); }
      }
      if (contract.ready) {
        phase = "ready";
        observations.push(await flow.checkExpectation(contract.ready));
      }
      for (const [index, step] of (contract.steps || []).entries()) {
        phase = `step:${index}:${step.op}`;
        this.checkControl();
        const stepStarted = performance.now();
        try {
          const stepMetadata = await flow.runStep(step, outputs);
          const stepResult = { index, op: step.op, ok: true, elapsedMs: Math.round(performance.now() - stepStarted) };
          if (stepMetadata?.locatorFallback) {
            stepResult.locatorFallback = stepMetadata.locatorFallback;
            locatorFallbacks.push({ index, strategy: stepMetadata.locatorFallback });
          }
          stepResults.push(stepResult);
        } catch (error) {
          stepResults.push({ index, op: step.op, ok: false, elapsedMs: Math.round(performance.now() - stepStarted) });
          throw error;
        }
      }
      this.checkControl();
      for (const [index, expectation] of (contract.expect || []).entries()) {
        phase = `expect:${index}`;
        observations.push(await flow.checkExpectation(expectation));
      }
      if (responseCapture) {
        phase = "responses";
        await responseCapture.wait();
      }
      if (evidence === "visual" || evidence === "diag") {
        phase = "screenshot";
        image = await flow.screenshot(contract.screenshot,
          screenshotTimeoutMs(this.defaultTimeoutMs, this.defaultNavigationTimeoutMs));
      }

      const healthFailure =
        (evidence === "health" || evidence === "diag") &&
        (this.consoleErrors.length > 0 || this.pageErrors.length > 0);
      this.runs += 1;
      return {
        result: {
          ok: !healthFailure,
          id: String(contract.id || "flow").slice(0, 80),
          runtime: runtimeLabel(),
          monitorUrl: this.monitor?.url,
          ...(evidence === "diag" ? { routing: this.routing?.status() } : {}),
          ...(this.routing?.config.warnings.length ? { routingWarnings: this.routing.config.warnings } : {}),
          elapsedMs: Math.round(performance.now() - started),
          url: this.page.url(),
          viewport: this.page.viewportSize(),
          outputs,
          observations,
          ...(locatorFallbacks.length > 0 ? { locatorFallbacks } : {}),
          ...(healthFailure ? { failureKind: "page" } : {}),
          ...(evidence === "health" || evidence === "diag" ? { consoleErrors: this.consoleErrors, pageErrors: this.pageErrors } : {}),
          ...((evidence === "health" || evidence === "diag") && this.requestFailures.length > 0 ? { requestFailures: this.requestFailures } : {}),
          ...(image ? { screenshotBytes: image.length } : {}),
          ...(contract.captureRouteCalls ? { routeCalls } : {}),
        },
        image,
      };
    } catch (error) {
      const localScreenshotFailure = phase === "screenshot" && contract?.screenshot?.target;
      const failureKind = this.monitor?.manual ? "manual" : localScreenshotFailure ? "locator" : classifyFailure(error, phase);
      let failureObservation;
      if (!localScreenshotFailure && failureKind === "locator" && this.page && !this.page.isClosed()) {
        try { failureObservation = await observe(this.page.locator("body"), { maxChars: 2500, timeoutMs: 500, preferDialog: true }); } catch {}
      }
      if (!this.monitor?.manual && !localScreenshotFailure && failureKind !== "contract" && (evidence === "visual" || evidence === "diag") && !image && this.page && !this.page.isClosed()) {
        try {
          image = await this.page.screenshot({
            ...(contract?.screenshot?.path ? { path: contract.screenshot.path } : {}),
            fullPage: false,
            timeout: screenshotTimeoutMs(this.defaultTimeoutMs, this.defaultNavigationTimeoutMs),
          });
        } catch {}
      }
      this.runs += 1;
      return {
        result: {
          ok: false,
          id: String(contract?.id || "flow").slice(0, 80),
          runtime: runtimeLabel(),
          monitorUrl: this.monitor?.url,
          ...(evidence === "diag" ? { routing: this.routing?.status() } : {}),
          ...(this.routing?.config.warnings.length ? { routingWarnings: this.routing.config.warnings } : {}),
          phase,
          failureKind,
          ...(failureObservation ? { failureObservation } : {}),
          elapsedMs: Math.round(performance.now() - started),
          url: this.page?.url() || null,
          viewport: this.page?.viewportSize() || null,
          error: compactError(error),
          ...(error.issues ? { contractErrors: error.issues } : {}),
          nextAction: failureKind === "manual" ? "Wait for handback and inspect the current page before continuing." : suggestedNextAction(failureKind),
          ...(stepResults.length > 0 ? { stepResults } : {}),
          ...(Object.keys(outputs).length > 0 ? { outputs } : {}),
          ...(observations.length > 0 ? { observations } : {}),
          ...(locatorFallbacks.length > 0 ? { locatorFallbacks } : {}),
          ...(evidence === "health" || evidence === "diag" ? { consoleErrors: this.consoleErrors, pageErrors: this.pageErrors } : {}),
          ...(this.requestFailures.length > 0 ? { requestFailures: this.requestFailures } : {}),
          ...(image ? { screenshotBytes: image.length } : {}),
          ...(contract?.captureRouteCalls ? { routeCalls } : {}),
        },
        image,
      };
    } finally {
      responseCapture?.dispose();
      if (routeHandler && this.context) await this.context.unroute("**/*", routeHandler).catch(() => {});
      if (this.isWarm()) this.touch();
      if (this.monitor) {
        this.monitor.busy = false;
        this.monitor.state();
      }
    }
  }
}

const tools = [
  {
    name: "run",
    description: "Run one batched Playwright contract on the persistent page. Browser and storage state can persist; request routes and resource blocking are scoped to this call.",
    inputSchema: contractSchema,
  },
  {
    name: "reset",
    description: "Discard corrupted or explicitly unwanted browser state. Do not call before an ordinary flow: run starts or reuses Chromium automatically, and reset:true on run provides atomic isolation when required.",
    inputSchema: {
      type: "object",
      properties: { warm: { type: "boolean", description: "Relaunch immediately; defaults true." }, clearRouting: { type: "boolean", description: "Clear learned routing statistics for this machine; defaults false." } },
      additionalProperties: false,
    },
  },
  {
    name: "status",
    description: "Return compact runtime warmth, versions, browser source, URL, and counters without extending the TTL.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const runtime = new PersistentRuntime();

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function respond(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function fail(id, code, message) {
  send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

async function callTool(name, args) {
  if (name !== "status") runtime.checkControl();
  if (name === "run") {
    const { result, image } = await runtime.run(args || {});
    const compact = await compactOutputs(result, { tempDir: storage?.outputs });
    if (compact.outputArtifact?.path) {
      compact.outputArtifact.path = compact.outputArtifact.path.replace(/^([a-z]):/i, (_, drive) => "/mnt/" + drive.toLowerCase()).replaceAll("\\", "/");
    }
    const content = [{ type: "text", text: JSON.stringify(compact) }];
    if (image) content.push({ type: "image", data: image.toString("base64"), mimeType: "image/png" });
    const toolExecutionFailed = !result.ok && ["contract", "runtime"].includes(result.failureKind);
    return { content, isError: toolExecutionFailed };
  }
  if (name === "reset") {
    const result = await runtime.reset(args?.warm !== false, args?.clearRouting === true);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  }
  if (name === "status") return { content: [{ type: "text", text: JSON.stringify(await runtime.status()) }] };
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  const { id, method, params = {} } = message;
  if (method === "initialize") {
    respond(id, {
      protocolVersion: params.protocolVersion || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    });
    return;
  }
  if (method === "notifications/initialized") return;
  if (method === "ping") {
    respond(id, {});
    return;
  }
  if (method === "tools/list") {
    respond(id, { tools });
    setImmediate(() => { ({ chromium } = require("playwright")); });
    return;
  }
  if (method === "tools/call") {
    try {
      respond(id, await callTool(params.name, params.arguments || {}));
    } catch (error) {
      respond(id, { content: [{ type: "text", text: JSON.stringify({ ok: false, error: compactError(error) }) }], isError: true });
    }
    return;
  }
  if (method?.startsWith("notifications/")) return;
  fail(id, -32601, `Method not found: ${method}`);
}

if (process.platform !== "win32" || !fs.existsSync(BROWSER_EXECUTABLE_PATH)) {
  throw new Error("Start the Windows Chrome MCP via scripts/start.sh");
}
if (require("playwright/package.json").version !== PLAYWRIGHT_VERSION) {
  throw new Error("Run scripts/install-runtime.sh to restore the pinned Playwright library");
}
if (process.argv[2] === "--check") process.exit(0);
storage = require("./storage").prepareStorage();
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue = Promise.resolve();
input.on("line", (line) => {
  if (!line.trim()) return;
  queue = queue.then(async () => {
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      fail(null, -32700, `Parse error: ${compactError(error)}`);
      return;
    }
    await handle(message);
  });
});

input.on("close", () => {
  queue.finally(() => runtime.dispose()).finally(() => process.exit(0));
});

async function shutdown() {
  await runtime.dispose();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
