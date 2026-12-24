"""Share one Windows Chrome pipe between MCP clients on this WSL account."""
import fcntl
import json
import os
from pathlib import Path
import selectors
import socket
import subprocess
import sys
import threading

root = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")) / "cache" / "playwright-fast"
root.mkdir(mode=0o700, parents=True, exist_ok=True)
version = json.loads((Path(__file__).resolve().parents[1] / ".codex-plugin/plugin.json").read_text())["version"]
address = str(root / (version + ".sock"))


def connect():
    # Serialize only discovery and bind. No TCP listener or Chrome debugging port.
    with (root / "startup.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        client = socket.socket(socket.AF_UNIX)
        try:
            client.connect(address)
        except (FileNotFoundError, ConnectionRefusedError):
            Path(address).unlink(missing_ok=True)
            with socket.socket(socket.AF_UNIX) as listener:
                listener.bind(address)
                os.chmod(address, 0o600)
                listener.listen()
                subprocess.Popen([sys.executable, __file__, "--host", str(listener.fileno()), *sys.argv[1:]],
                                 pass_fds=(listener.fileno(),), start_new_session=True,
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL)
                client.connect(address)
        return client


def host(listener, command):
    # Windows Node sees a stream of tagged lines. Preserve per-client order and IDs.
    worker = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    clients = {}
    counter = 0
    lock = threading.Lock()

    def forward(key, conn):
        try:
            for line in conn.makefile("rb"):
                with lock:
                    worker.stdin.write(key + b" " + line)
                    worker.stdin.flush()
        finally:
            conn.close()
            with lock:
                worker.stdin.write(key + b" \n")
                worker.stdin.flush()
            clients.pop(key, None)

    def responses():
        for line in worker.stdout:
            key, _, data = line.partition(b" ")
            client = clients.get(key)
            if client:
                try:
                    client.sendall(data)
                except OSError:
                    client.close()
        if listener.fileno() != -1:
            listener.shutdown(socket.SHUT_RDWR)

    threading.Thread(target=responses, daemon=True).start()
    listener.settimeout(1)
    try:
        while worker.poll() is None:
            try:
                conn, _ = listener.accept()
            except TimeoutError:
                if clients:
                    continue
                break
            counter += 1
            key = str(counter).encode()
            clients[key] = conn
            threading.Thread(target=forward, args=(key, conn), daemon=True).start()
    finally:
        with (root / "startup.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            listener.close()
            Path(address).unlink(missing_ok=True)
            worker.stdin.close()
            worker.wait()


def relay(conn):
    with selectors.DefaultSelector() as poll:
        poll.register(conn, selectors.EVENT_READ)
        poll.register(sys.stdin, selectors.EVENT_READ)
        while True:
            for key, _ in poll.select():
                if key.fileobj is conn:
                    data = conn.recv(65536)
                    if not data:
                        return
                    sys.stdout.buffer.write(data)
                    sys.stdout.buffer.flush()
                else:
                    data = os.read(0, 65536)
                    if not data:
                        return
                    conn.sendall(data)


if sys.argv[1] == "--host":
    host(socket.socket(fileno=int(sys.argv[2])), sys.argv[3:])
else:
    with connect() as channel:
        relay(channel)
