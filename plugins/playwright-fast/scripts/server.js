const path = require("node:path");
const fs = require("node:fs");
const readline = require("node:readline");
const { compactOutputs } = require("./output");
const { observe } = require("../shared/observe");
const { Router } = require("./routing");
const {
  DEFAULT_NAVIGATION_TIMEOUT_MS,
  DEFAULT_TIMEOUT_MS,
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
const native = require("./native");
let host;
let lifecycle = Promise.resolve();
function exclusive(action) {
  const result = lifecycle.then(action);
  lifecycle = result.catch(() => {});
  return result;
}

async function closeHost() {
  if (!host) return;
  const prior = host;
  host = null;
  await prior.context.browser()?.close();
  await prior.routing.close();
  storage.endSession();
}

async function acquireHost() {
  if (host?.context.browser()?.isConnected()) return host;
  await closeHost();
  if (!chromium) ({ chromium } = require("playwright"));
  const routing = new Router();
  storage.beginSession();
  try {
    await routing.start();
    host = { ...await native.launch(chromium, BROWSER_EXECUTABLE_PATH, routing), routing };
    return host;
  } catch (error) {
    await routing.close();
    storage.endSession();
    throw error;
  }
}
const { playwrightVersion: PLAYWRIGHT_VERSION } = require("../runtime.json");
const BROWSER_EXECUTABLE_PATH = process.env.PLAYWRIGHT_FAST_BROWSER_EXECUTABLE_PATH;
let chromium;
let storage;

function windowsPath(file) {
  const drive = /^\/mnt\/([a-z])\//i.exec(file);
  if (drive) return path.resolve(drive[1] + ":/", file.slice(7));
  return file.startsWith("/") ? path.join(process.env.PLAYWRIGHT_FAST_ROOT, file.slice(1)) : file;
}

class PersistentRuntime {
  constructor() {
    this.isolated = false;
    this.pages = new Map();
    this.browser = null;
    this.context = null;
    this.page = null;
    this.routing = null;
    this.lastRoutingStatus = null;
    this.startedAt = null;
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

  attachPage(page) {
    page.setDefaultTimeout(this.defaultTimeoutMs);
    page.setDefaultNavigationTimeout(this.defaultNavigationTimeoutMs);
    if (this.attachedPages.has(page)) return;
    this.attachedPages.add(page);
    page.on("close", () => {
      this.pages.delete(page);
      if (page === this.page) this.page = [...this.pages.keys()].at(-1) || null;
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
  }

  async createWindow() {
    const {page, windowId} = await native.openWindow(host, this.context, this.browserContextId);
    this.pages.set(page, windowId);
    this.attachPage(page);
    return page;
  }

  async ensure() {
    if (this.isWarm()) return false;
    await exclusive(async () => {
      const shared = await acquireHost();
      this.browser = shared.context.browser();
      this.routing = shared.routing;
      this.context = shared.context;
      if (this.isolated) {
        const ids = async () => (await shared.cdp.send("Target.getBrowserContexts")).browserContextIds;
        const before = await ids();
        this.context = await this.browser.newContext({viewport:null});
        this.browserContextId = (await ids()).find(id => !before.includes(id));
        if (!this.browserContextId) throw new Error("Cannot identify isolated Chrome context");
      }
      this.adoptPage(await this.createWindow());
    });
    this.startedAt = Date.now();
    this.launches++;
    return true;
  }

  async dispose() {
    await exclusive(async () => {
      if (this.isolated && this.context) await this.context.close();
      else for (const page of this.pages.keys()) if (!page.isClosed()) await page.close();
      this.pages.clear();
      this.browser = this.context = this.page = this.browserContextId = null;
      this.startedAt = null;
      this.routing = null;
      if (host && !host.context.pages().length &&
          ![...clients.values()].some(client => client.runtime.isWarm())) await closeHost();
    });
  }

  async reset(warm = true, clearRouting = false) {
    const started = performance.now();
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
      uptimeMs: warm ? now - this.startedAt : 0,
      url: warm ? this.page.url() : null,
      viewport: warm ? this.page.viewportSize() : null,
      version: SERVER_VERSION,
      playwrightVersion: PLAYWRIGHT_VERSION,
      chromiumVersion: this.browser?.version(),
      nativeWindow: true,
      windowState: warm ? (await host.cdp.send("Browser.getWindowBounds", { windowId: this.pages.get(this.page) })).bounds.windowState : undefined,
      windowId: warm ? this.pages.get(this.page) : undefined,
      browserPid: warm ? host.pid : undefined,
      persistentProfile: !this.isolated,
      browserSource: "windows-chrome",
      browserExecutablePath: BROWSER_EXECUTABLE_PATH,
      launches: this.launches,
      resets: this.resets,
      runs: this.runs,
    };
  }

  async run(contract) {
    const started = performance.now();
    const evidence = contract?.evidence || "ultra";
    const wantsImage = !!contract?.screenshot || evidence === "visual" || evidence === "diag";
    const outputs = {};
    const observations = [];
    const routeCalls = [];
    const stepResults = [];
    const locatorFallbacks = [];
    const clickDestinations = [];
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
      await this.routing?.refreshNetwork();
      this.defaultTimeoutMs = contract.timeoutMs || DEFAULT_TIMEOUT_MS;
      this.defaultNavigationTimeoutMs = contract.navigationTimeoutMs || DEFAULT_NAVIGATION_TIMEOUT_MS;
      this.attachPage(this.page);
      flow = new FlowRuntime({
        context: this.context,
        page: this.page,
        backgroundClick: native.backgroundClick,
        openBackground: () => this.createWindow(),
        owns: request => {
          try { return this.pages.has(request.frame().page()); }
          catch { return false; }
        },
        onPage: (page) => this.adoptPage(page),
        defaultTimeoutMs: this.defaultTimeoutMs,
      });

      phase = "viewport";
      if (contract.viewport || this.page.viewportSize()) {
        await this.page.setViewportSize(resolveViewport(contract, this.page.viewportSize()));
      }
      if ((contract.routes || []).length > 0 || (contract.blockResourceTypes || []).length > 0) {
        phase = "routes";
        // Context routing updates every open page. Do not close another client's window mid-update.
        routeHandler = await exclusive(() => flow.installNetworkRules(contract, routeCalls));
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
        await this.page.addInitScript((storageEntries) => {
          for (const entry of storageEntries) {
            if (location.origin === entry.origin) localStorage.setItem(entry.name, entry.value);
          }
        }, contract.localStorage);
      }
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
        const stepStarted = performance.now();
        try {
          const stepMetadata = await flow.runStep(step, outputs);
          const stepResult = { index, op: step.op, ok: true, elapsedMs: Math.round(performance.now() - stepStarted) };
          if (stepMetadata?.destination) clickDestinations.push({ index, destination: stepMetadata.destination });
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
      for (const [index, expectation] of (contract.expect || []).entries()) {
        phase = `expect:${index}`;
        observations.push(await flow.checkExpectation(expectation));
      }
      if (responseCapture) {
        phase = "responses";
        await responseCapture.wait();
      }
      if (wantsImage) {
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
          windowId: this.pages.get(this.page),
          ...(clickDestinations.length ? { clickDestinations } : {}),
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
      const failureKind = localScreenshotFailure ? "locator" : classifyFailure(error, phase);
      let failureObservation;
      if (!localScreenshotFailure && failureKind === "locator" && this.page && !this.page.isClosed()) {
        try { failureObservation = await observe(this.page.locator("body"), { maxChars: 2500, timeoutMs: 500, preferDialog: true }); } catch {}
      }
      const evaluationTimeout = phase.endsWith(":evaluate") && compactError(error).startsWith("Evaluation timed out");
      // A failed screenshot already consumed its budget. Never repeat it for diagnostics.
      if (wantsImage && phase !== "screenshot" && !evaluationTimeout && failureKind !== "contract"
          && flow?.navigationFailure?.committed !== false && this.page && !this.page.isClosed()) {
        try {
          image = await flow.screenshot({ path: contract.screenshot?.path, lossless: contract.screenshot?.lossless },
            screenshotTimeoutMs(this.defaultTimeoutMs, this.defaultNavigationTimeoutMs));
        } catch {}
      }
      this.runs += 1;
      return {
        result: {
          ok: false,
          id: String(contract?.id || "flow").slice(0, 80),
          runtime: runtimeLabel(),
          windowId: this.pages.get(this.page),
          ...(clickDestinations.length ? { clickDestinations } : {}),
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
          ...(flow?.navigationFailure ? { navigation: flow.navigationFailure } : {}),
          nextAction: evaluationTimeout ? "Stop. Check the current page state before continuing. Do not replay the timed-out operation."
            : suggestedNextAction(failureKind, flow?.navigationFailure),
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
      if (routeHandler && this.context) await exclusive(() => this.context.unroute("**/*", routeHandler)).catch(() => {});
    }
  }
}

const tools = [
  {
    name: "run",
    description: "Batch known actions, reads and the final check. Omit url to continue. For links use popup:follow to stay with the destination. Observe with compact:true for names. Viewport previews are JPEG unless lossless:true.",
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
    description: "Return compact runtime warmth, versions, browser source, URL, and counters.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const { AsyncLocalStorage } = require("node:async_hooks");
const connections = new AsyncLocalStorage();
const clients = new Map();

function send(message) {
  process.stdout.write(`${connections.getStore().key} ${JSON.stringify(message)}\n`);
}

function respond(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function fail(id, code, message) {
  send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

async function callTool(name, args) {
  const {runtime} = connections.getStore();
  if (name === "run") {
    const { result, image } = await runtime.run(args || {});
    const compact = await compactOutputs(result, { tempDir: storage?.outputs });
    if (compact.outputArtifact?.path) {
      compact.outputArtifact.path = compact.outputArtifact.path.replace(/^([a-z]):/i, (_, drive) => "/mnt/" + drive.toLowerCase()).replaceAll("\\", "/");
    }
    const content = [{ type: "text", text: JSON.stringify(compact) }];
    if (image) content.push({ type: "image", data: image.toString("base64"), mimeType: image[0] === 0xff ? "image/jpeg" : "image/png" });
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
input.on("line", line => {
  const split = line.indexOf(" ");
  const key = line.slice(0, split);
  const body = line.slice(split + 1);
  if (!clients.has(key)) clients.set(key, { key, runtime: new PersistentRuntime(), queue: Promise.resolve() });
  const client = clients.get(key);
  client.queue = client.queue.then(() => connections.run(client, async () => {
    if (!body) {
      await client.runtime.dispose();
      clients.delete(key);
      return;
    }
    let message;
    try { message = JSON.parse(body); }
    catch (error) { return fail(null, -32700, compactError(error)); }
    await handle(message);
  })).catch(error => console.error(compactError(error)));
});

async function shutdown() {
  await Promise.all([...clients.values()].map(client => client.queue));
  await closeHost();
  process.exit(0);
}
input.once("close", shutdown);
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
