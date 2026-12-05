// Vercel Node.js function serving every route (see vercel.json rewrites).
import { createHandler, loadAppConfig } from "../lib/app.js";

const config = loadAppConfig();
for (const warning of config.warnings) console.warn(`[dogfood] ${warning}`);
const handle = createHandler(config);

export default function handler(req, res) {
  return handle(req, res);
}
