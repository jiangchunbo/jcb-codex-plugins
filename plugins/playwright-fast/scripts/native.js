const path = require('node:path');

// One persistent browser, with a separate native window for each MCP connection.
async function launch(chromium, executablePath, routing) {
  const profile = path.join(process.env.LOCALAPPDATA, 'PlaywrightFast', 'Chrome');
  const context = await chromium.launchPersistentContext(profile, {
    executablePath, headless: false, viewport: null, ignoreDefaultArgs: true,
    args: [
      '--user-data-dir=' + profile, '--remote-debugging-pipe', '--no-startup-window',
      '--no-first-run', '--no-default-browser-check', '--disable-background-mode',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion',
      '--disable-session-crashed-bubble', '--disable-notifications',
      '--disk-cache-size=67108864', '--media-cache-size=16777216', ...routing.browserArgs()
    ]
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const pid = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser').id;
  return {context, cdp, pid};
}

async function openWindow(host, context, browserContextId) {
  // Create minimized from the outset. Minimizing an already-visible window steals focus.
  const url = 'about:blank#' + crypto.randomUUID();
  const params = {url, newWindow:true, background:true, windowState:'minimized'};
  if (browserContextId) params.browserContextId = browserContextId;
  const created = context.waitForEvent('page', {predicate: p => p.url() === url, timeout:5000});
  const [page, target] = await Promise.all([created,host.cdp.send('Target.createTarget', params)]);
  const {windowId} = await host.cdp.send('Browser.getWindowForTarget', target);
  // A minimized Chrome otherwise stops compositor frames, stalling Playwright's
  // actionability checks and screenshots. Keep rendering without streaming a preview.
  const render = await context.newCDPSession(page);
  render.on('Page.screencastFrame', ({sessionId}) => {
    render.send('Page.screencastFrameAck', {sessionId}).catch(() => {});
  });
  await render.send('Page.startScreencast', {maxWidth:1, maxHeight:1, everyNthFrame:1000000});
  return {page, windowId};
}

module.exports = { launch, openWindow };

// Chrome restores a minimized window for target=_blank and window.open, even on
// Ctrl+click. Capture only the selected action, leaving ordinary user clicks alone.
async function backgroundClick(locator, options) {
  const guard = await locator.evaluateHandle(element => {
    const win = element.ownerDocument.defaultView;
    let url;
    const original = win.open;
    const capture = (value, target, ...rest) => {
      if (['_self','_parent','_top'].includes(target)) return original.call(win, value, target, ...rest);
      url = new URL(value || 'about:blank', element.baseURI).href;
      return null;
    };
    const restore = () => {
      win.removeEventListener('click', begin, true);
      win.removeEventListener('click', end);
      if (win.open === capture) win.open = original;
      return url;
    };
    const begin = event => {
      if (!event.composedPath().includes(element)) return;
      win.open = capture;
      win.addEventListener('click', end);
      win.setTimeout(restore, 0);
    };
    const end = event => {
      const link = event.target.closest?.('a[href]');
      if (link && !link.hasAttribute('download') && !event.defaultPrevented &&
          link.target && !['_self','_parent','_top'].includes(link.target)) {
        event.preventDefault();
        url = link.href;
      }
      restore();
    };
    win.addEventListener('click', begin, true);
    return restore;
  });
  let url;
  try { await locator.click(options); }
  finally {
    try { url = await guard.evaluate(restore => restore()); }
    catch (e) {
      if (!/Execution context was destroyed|Cannot find context|Frame was detached/.test(e.message)) throw e;
    } finally { await guard.dispose(); }
  }
  if (url && !/^https?:\/\//i.test(url) && url !== 'about:blank')
    throw new Error('Unsupported background popup URL scheme');
  return url;
}
module.exports.backgroundClick = backgroundClick;
