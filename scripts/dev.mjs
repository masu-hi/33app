import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { spawn } from "node:child_process";

let port = 4173;
const root = process.cwd();
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

const sass = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "sass",
    "src/scss/style.scss:src/scss/style.css",
    "src/scss/sugoroku_map.scss:src/scss/sugoroku_map.css",
    "--watch",
    "--style=expanded",
    "--no-source-map",
  ],
  { stdio: "inherit" },
);

const server = createServer((request, response) => {
  const requestPath = decodeURIComponent(request.url?.split("?")[0] || "/");
  const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
  const filePath = normalize(join(root, relativePath));

  if (!filePath.startsWith(root) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("404 Not Found");
    return;
  }

  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
  });
  createReadStream(filePath).pipe(response);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE" && port < 4273) {
    console.log(`${port}番ポートは使用中です。${port + 1}番で起動します。`);
    port += 1;
    server.listen(port);
    return;
  }
  console.error("開発サーバーを起動できませんでした。", error.message);
  sass.kill("SIGTERM");
  process.exit(1);
});

server.on("listening", () => {
  console.log(`\nおしりーすを起動しました: http://localhost:${port}\n`);
});
server.listen(port);

const stop = () => {
  sass.kill("SIGTERM");
  server.close(() => process.exit(0));
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
