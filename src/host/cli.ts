import { spawn } from "node:child_process";
import { defaultStorePath, openStore } from "../store/index.js";
import { createHostServer, listen } from "./server.js";

const port = Number(process.env.PORT ?? "8787");
const storePath = process.env.CAO_STORE_PATH ?? defaultStorePath();
const workbuddyHome = process.env.WORKBUDDY_CONFIG_DIR;
const apiKey = process.env.DEEPSEEK_API_KEY;

const store = openStore(storePath);
const server = createHostServer({
  store,
  workbuddyHome,
  apiKey,
});

const { port: bound } = await listen(server, port);
const url = `http://127.0.0.1:${bound}`;
console.log(`编码代理可观测性已启动：${url}`);
console.log(`本机库：${storePath}`);
console.log(apiKey ? "DeepSeek：已配置 Key" : "DeepSeek：未配置 DEEPSEEK_API_KEY（导入仍可用，不自动打分）");

if (process.platform === "darwin") {
  spawn("open", [url], { stdio: "ignore", detached: true }).unref();
}

const shutdown = () => {
  store.close();
  server.close(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
