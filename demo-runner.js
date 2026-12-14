const { spawn } = require("node:child_process");
const process = require("node:process");

const port = Number(process.env.PORT || 3100);
const url = `http://localhost:${port}/demo`;
const server = spawn(process.execPath, ["server.js"], {
  cwd: __dirname,
  env: { ...process.env, PORT: String(port), DEMO_MODE: "1" },
  stdio: ["inherit", "pipe", "pipe"],
});

server.stdout.pipe(process.stdout);
server.stderr.pipe(process.stderr);

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://localhost:${port}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The demo server did not start in time.");
}

function openBrowser() {
  const command = process.platform === "win32"
    ? { file: "cmd", args: ["/c", "start", "", url] }
    : process.platform === "darwin"
      ? { file: "open", args: [url] }
      : { file: "xdg-open", args: [url] };
  const opener = spawn(command.file, command.args, { detached: true, stdio: "ignore" });
  opener.on("error", () => {
    console.error(`Could not open a browser automatically. Open ${url} manually.`);
  });
  opener.unref();
}

waitForServer()
  .then(() => {
    console.log(`\nOpening the 6-screen evaluation demo: ${url}\n`);
    openBrowser();
  })
  .catch((error) => {
    console.error(error.message);
    server.kill("SIGTERM");
  });

function shutdown() {
  if (!server.killed) server.kill("SIGTERM");
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
server.on("exit", (code) => process.exit(code || 0));
