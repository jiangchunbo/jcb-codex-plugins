const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { wsServer } = require('playwright-core/lib/utilsBundle');

const port = 17441;
class Monitor {
  constructor(runtime) {
    this.runtime = runtime;
    this.clients = new Set();
    this.inputs = Promise.resolve();
    this.manual = false;
    this.busy = false;
  }

  async start() {
    const html = fs.readFileSync(path.join(__dirname, 'monitor.html'));
    const server = http.createServer((req, res) => {
      if (req.headers.host !== this.host || req.url !== '/' || req.method !== 'GET')
        return res.writeHead(404).end();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src ws://" + this.host + "; frame-ancestors 'none'",
      }).end(html);
    });
    await new Promise((resolve, reject) => {
      server.once('error', e => {
        if (e.code !== 'EADDRINUSE') return reject(e);
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      server.listen(port, '127.0.0.1', resolve);
    });
    this.primary = server.address().port === port;
    this.host = '127.0.0.1:' + server.address().port;
    this.url = 'http://' + this.host;
    const sockets = new wsServer({ server, maxPayload: 65536, perMessageDeflate: false,
      verifyClient: ({origin, req}) => origin === this.url && req.headers.host === this.host && req.url === '/live' });
    sockets.on('connection', socket => this.connect(socket));
  }

  state() {
    for (const socket of this.clients) socket.send(JSON.stringify({
      active: this.runtime.isWarm(), manual: this.manual, busy: this.busy,
      mine: this.owner === socket, taken: !!this.owner
    }));
  }

  connect(socket) {
    this.clients.add(socket);
    this.state();
    if (this.frame) socket.send(this.frame);
    this.sync();
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      this.clients.delete(socket);
      if (this.owner === socket) this.owner = null; // Keep AI paused until explicit release.
      this.state();
      this.sync();
    });
    socket.on('message', bytes => {
      this.inputs = this.inputs.then(() => this.input(socket, JSON.parse(bytes))).catch(error => {
        socket.send(JSON.stringify({error: error.message}));
      });
    });
  }

  async input(socket, event) {
    if (!this.clients.has(socket)) return;
    if (event.op === 'take' && !this.owner && this.runtime.isWarm()) {
      this.manual = true;
      this.owner = socket;
      return this.state();
    }
    if (socket !== this.owner || this.busy) return;
    if (event.op === 'release') {
      this.manual = false;
      this.owner = null;
      this.runtime.touch();
      return this.state();
    }
    const page = this.runtime.page;
    const {width, height} = page.viewportSize();
    const x = event.x * width, y = event.y * height;
    switch (event.op) {
      case 'click': return page.mouse.click(x, y);
      case 'wheel':
        await page.mouse.move(x, y);
        return page.mouse.wheel(event.dx, event.dy);
      case 'key': return page.keyboard.press(event.key);
      case 'text': return page.keyboard.insertText(event.text);
    }
  }

  // Rebind only when the active tab or the first/last subscriber changes.
  sync() {
    const page = this.clients.size && this.runtime.isWarm() ? this.runtime.page : null;
    if (page === this.page) return;
    this.page = page;
    this.frame = null;
    this.state();
    this.binding = (this.binding || Promise.resolve()).then(async () => {
      if (this.session) {
        await this.session.detach().catch(() => {}); // A closed tab detaches automatically.
        this.session = null;
      }
      if (!page || page !== this.page) return;
      const cdp = this.session = await page.context().newCDPSession(page);
      cdp.on('Page.screencastFrame', ({data, sessionId}) => {
        cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => {});
        if (this.page !== page || this.session !== cdp) return;
        this.frame = Buffer.from(data, 'base64');
        for (const socket of this.clients)
          if (socket.bufferedAmount < 512 * 1024) socket.send(this.frame);
      });
      await cdp.send('Page.startScreencast', {format:'jpeg', quality:75});
    }).catch(error => {
      if (page === this.page) for (const socket of this.clients)
        socket.send(JSON.stringify({error: error.message}));
    });
  }
}
module.exports = { Monitor };
